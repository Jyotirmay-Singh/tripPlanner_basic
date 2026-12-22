from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from database import db
from services.community_safety import require_community_access
from services.payment_proofs import ProofKind, attach_proof, normalize_proof, proof_source
from services.receipts import MAX_RECEIPT_BYTES, read_receipt
from utils.deps import _trip_or_404, get_current_user, require_super_admin

router = APIRouter()
PATH = "/trips/{trip_id}/payment-proofs/{kind}/{source_id}"
PRIVATE_HEADERS = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


@router.get(PATH)
async def payment_proof_status(trip_id: str, kind: ProofKind, source_id: str, response: Response,
                               user=Depends(get_current_user)):
    trip = await _trip_or_404(trip_id, user)
    await require_community_access(db, user, "receipts")
    key, attachable = await proof_source(trip, kind, source_id, user)
    proof = await db.payment_proofs.find_one(key, {"_id": 0, "id": 1, "hidden_at": 1})
    response.headers["Cache-Control"] = "no-store"
    return {
        "id": proof["id"] if proof and not proof.get("hidden_at") else None,
        "can_attach": attachable and proof is None,
    }


@router.put(PATH)
async def upload_payment_proof(trip_id: str, kind: ProofKind, source_id: str, file: UploadFile = File(...),
                               user=Depends(get_current_user)):
    trip = await _trip_or_404(trip_id, user)
    await require_community_access(db, user, "receipts")
    await proof_source(trip, kind, source_id, user, write=True)
    data = await run_in_threadpool(normalize_proof, await file.read(MAX_RECEIPT_BYTES + 1))
    proof = await attach_proof(trip, kind, source_id, user, data)
    return {"id": proof["id"] if not proof.get("hidden_at") else None, "can_attach": False}


async def _image(file_id: str) -> Response:
    result = await read_receipt(file_id)
    if not result:
        raise HTTPException(404, "Payment proof image unavailable")
    return Response(result[0], media_type=result[1], headers=PRIVATE_HEADERS)


@router.get(PATH + "/image")
async def view_payment_proof(trip_id: str, kind: ProofKind, source_id: str, user=Depends(get_current_user)):
    trip = await _trip_or_404(trip_id, user)
    await require_community_access(db, user, "receipts")
    key, _ = await proof_source(trip, kind, source_id, user)
    proof = await db.payment_proofs.find_one({**key, "hidden_at": None}, {"_id": 0, "file_id": 1})
    if not proof:
        raise HTTPException(404, "Payment proof image unavailable")
    return await _image(proof["file_id"])


@router.get("/admin/safety/reports/{case_id}/payment-proof")
async def view_reported_payment_proof(case_id: str, _user=Depends(require_super_admin)):
    case = await db.community_reports.find_one({"id": case_id, "target_type": "payment_proof"})
    if not case or not case.get("receipt_revision"):
        raise HTTPException(404, "Payment proof report not found")
    return await _image(case["receipt_revision"])
