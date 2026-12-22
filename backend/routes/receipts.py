import hashlib
import io
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, Header, UploadFile, File
from fastapi.responses import StreamingResponse

from database import db
from utils.deps import get_current_user, require_super_admin, _trip_or_404, _expense_or_404, _expense_modify_or_403
from utils.security import decode_token, validate_session
from services.receipts import (
    validate_receipt_upload,
    store_receipt,
    read_receipt,
    delete_receipt,
    delete_receipts_for_expense,
    decode_data_uri,
)
from services.admin_audit import record_admin_action
from services.settlement_write_guard import activated
from services.receipt_versions import switch
from services.community_safety import require_community_access

router = APIRouter()

_CACHE_HEADERS = {"Cache-Control": "private, no-store"}


# ---------- Receipts (bill images) ----------
async def _resolve_user(token: Optional[str], authorization: Optional[str]) -> dict:
    """Resolve the requesting user from a Bearer header OR a ``?token=`` query param.

    Mirrors the ``report.xlsx`` pattern so a React Native ``<Image>`` (which can't easily set
    headers) and a plain browser link can both fetch a receipt.
    """
    raw = None
    if authorization and authorization.startswith("Bearer "):
        raw = authorization[7:]
    elif token:
        raw = token
    if not raw:
        raise HTTPException(401, "Not authenticated")
    payload = decode_token(raw)
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0})
    if not user:
        raise HTTPException(401, "User not found")
    validate_session(payload, user)
    return user


@router.get("/admin/safety/reports/{case_id}/receipt")
async def inspect_reported_receipt(case_id: str, token: Optional[str] = None,
                                  authorization: Optional[str] = Header(None)):
    user = await _resolve_user(token, authorization)
    await require_super_admin(user)
    case = await db.community_reports.find_one({"id": case_id, "target_type": "receipt"})
    if not case:
        raise HTTPException(404, "Receipt report not found")
    revision = case.get("receipt_revision")
    result = None
    if revision and revision != "legacy":
        result = await read_receipt(revision)
    elif revision == "legacy" and case.get("receipt_legacy_fingerprint"):
        expense = await db.expenses.find_one({"id": case["target_id"], "trip_id": case["trip_id"]})
        inline = (expense or {}).get("receipt_base64")
        if inline and hashlib.sha256(inline.encode()).hexdigest() == case["receipt_legacy_fingerprint"]:
            result = decode_data_uri(inline)
    # Replacements may delete the old file. Never substitute the current receipt for the report.
    if not result:
        raise HTTPException(404, "The reported receipt revision is no longer available")
    data, content_type = result
    return StreamingResponse(io.BytesIO(data), media_type=content_type, headers=_CACHE_HEADERS)


@router.post("/trips/{trip_id}/expenses/{expense_id}/receipt")
async def upload_receipt(trip_id: str, expense_id: str, file: UploadFile = File(...),
                         user=Depends(get_current_user)):
    # Only the expense creator, their family, or an admin may attach/replace.
    trip, _expense = await _expense_modify_or_403(trip_id, expense_id, user)
    await require_community_access(db, user, "receipts")
    data = await file.read()
    validate_receipt_upload(file.content_type, len(data))
    versioned = activated(trip)
    if not versioned:
        await delete_receipts_for_expense(expense_id)
    receipt_id = await store_receipt(
        expense_id=expense_id, trip_id=trip_id, user_id=user["id"],
        filename=file.filename, content_type=file.content_type, data=data,
    )
    try:
        if versioned:
            result = await switch(trip_id, expense_id, receipt_id, user)
        else:
            updated = await db.expenses.update_one(
                {"id": expense_id, "trip_id": trip_id},
                {"$set": {"receipt_id": receipt_id}, "$unset": {"receipt_base64": "", "receipt_hidden_at": ""}},
            )
            if not updated.matched_count:
                raise HTTPException(404, "Expense not found")
            result = {"receipt_id": receipt_id}
        # A file upload can finish after the group deletion has passed the GridFS scan.
        visible_trip = await db.trips.find_one(
            {"id": trip_id, "admin_deletion_id": {"$exists": False}}, {"_id": 1},
        )
        if not visible_trip:
            raise HTTPException(404, "Group not found")
    except HTTPException:
        await delete_receipt(receipt_id)
        raise
    if versioned:
        return result
    await record_admin_action(
        user, "receipt.uploaded", trip=trip, resource_type="expense_receipt",
        resource_id=expense_id, changed_fields=("receipt_id",),
    )
    return result


@router.get("/trips/{trip_id}/expenses/{expense_id}/receipt")
async def get_receipt(trip_id: str, expense_id: str, token: Optional[str] = None,
                      authorization: Optional[str] = Header(None), version_id: Optional[str] = None):
    # Any trip member may view; auth accepted via header or ?token= query.
    user = await _resolve_user(token, authorization)
    await _trip_or_404(trip_id, user)
    await require_community_access(db, user, "receipts")
    expense = await _expense_or_404(trip_id, expense_id)
    if expense.get("receipt_hidden_at"):
        raise HTTPException(404, "Receipt unavailable after moderation")
    if version_id:
        version = await db.receipt_versions.find_one({"id": version_id, "expense_id": expense_id, "trip_id": trip_id}, {"_id": 0})
        if not version:
            raise HTTPException(404, "Receipt version not found")
        expense = {"receipt_id": version.get("receipt_id"), "receipt_base64": version.get("legacy_inline")}

    hidden = await db.community_hidden_receipts.find_one({
        "trip_id": trip_id, "expense_id": expense_id,
        "revision": expense.get("receipt_id") or "legacy",
    })
    if hidden:
        raise HTTPException(404, "Receipt unavailable after moderation")

    receipt_id = expense.get("receipt_id")
    if receipt_id:
        result = await read_receipt(receipt_id)
        if result:
            data, content_type = result
            return StreamingResponse(io.BytesIO(data), media_type=content_type, headers=_CACHE_HEADERS)

    # Legacy fallback: stream a pre-Step-22 inline base64 receipt.
    legacy = decode_data_uri(expense.get("receipt_base64"))
    if legacy:
        data, content_type = legacy
        return StreamingResponse(io.BytesIO(data), media_type=content_type, headers=_CACHE_HEADERS)

    raise HTTPException(404, "No receipt for this expense")


@router.delete("/trips/{trip_id}/expenses/{expense_id}/receipt")
async def remove_receipt(trip_id: str, expense_id: str, user=Depends(get_current_user)):
    # Only the expense creator, their family, or an admin may remove. Idempotent.
    trip, expense = await _expense_modify_or_403(trip_id, expense_id, user)
    if activated(trip):
        return await switch(trip_id, expense_id, None, user)
    had_receipt = bool(expense.get("receipt_id") or expense.get("receipt_base64"))
    await delete_receipts_for_expense(expense_id)
    await db.expenses.update_one(
        {"id": expense_id, "trip_id": trip_id},
        {"$unset": {"receipt_id": "", "receipt_base64": ""}},
    )
    if had_receipt:
        await record_admin_action(
            user, "receipt.deleted", trip=trip, resource_type="expense_receipt",
            resource_id=expense_id, changed_fields=("receipt_id",),
        )
    return {"ok": True}
