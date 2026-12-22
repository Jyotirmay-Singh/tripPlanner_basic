"""Application-super-admin overview and immutable activity APIs."""

import base64
import json
import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from database import db
from services.admin_audit import record_admin_action
from services.admin_trip_removal import (
    ConfirmGroupDeletion, confirm_group_deletion, preview_group_deletion, retry_group_deletion,
)
from services.money_audit import serialize_money_audit_value
from utils.deps import is_trip_admin, require_super_admin


router = APIRouter(prefix="/admin", tags=["application-admin"])


def _encode_cursor(document: dict) -> str:
    raw = json.dumps(
        [document.get("created_at") or "", document.get("id") or ""],
        separators=(",", ":"),
    ).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _decode_cursor(raw: Optional[str]) -> Optional[tuple[str, str]]:
    if not raw:
        return None
    try:
        padded = raw + "=" * (-len(raw) % 4)
        value = json.loads(base64.urlsafe_b64decode(padded.encode()).decode())
        if not isinstance(value, list) or len(value) != 2 or not all(
            isinstance(part, str) for part in value
        ):
            raise ValueError
        return value[0], value[1]
    except Exception as exc:
        raise HTTPException(400, "Invalid pagination cursor") from exc


def _after_cursor(cursor: tuple[str, str], created_at_field: str = "created_at") -> dict:
    created_at, document_id = cursor
    return {"$or": [
        {created_at_field: {"$lt": created_at}},
        {created_at_field: created_at, "id": {"$lt": document_id}},
    ]}


def _creator_lookup() -> list[dict]:
    return [
        {"$lookup": {
            "from": "admin_audit_logs",
            "localField": "id",
            "foreignField": "trip_id",
            "pipeline": [{"$match": {"action": "trip.created"}},
                         {"$sort": {"created_at": 1}}, {"$limit": 1},
                         {"$project": {"_id": 0, "actor_user_id": 1}}],
            "as": "creation_event",
        }},
        {"$set": {"_creator_id": {"$ifNull": [
            "$creator_id", {"$arrayElemAt": ["$creation_event.actor_user_id", 0]},
        ]}}},
        {"$lookup": {
            "from": "users",
            "localField": "_creator_id",
            "foreignField": "id",
            "pipeline": [{"$project": {"_id": 0, "name": 1}}],
            "as": "creator_rows",
        }},
        {"$set": {"creator_name": {"$ifNull": [{"$arrayElemAt": ["$creator_rows.name", 0]}, None]}}},
    ]


def _count_lookup(collection: str, target: str, match: dict, *, limit: int | None = None) -> dict:
    pipeline = [{"$match": match}]
    if limit:
        pipeline.append({"$limit": limit})
    pipeline.append({"$count": "count"})
    return {"$lookup": {
        "from": collection,
        "localField": "id",
        "foreignField": "trip_id",
        "let": {"chat_cutoff": {"$ifNull": [{"$arrayElemAt": ["$chat_state.cleared_through_sequence", 0]}, 0]}},
        "pipeline": pipeline,
        "as": target,
    }}


@router.get("/trips")
async def list_all_trips(
    query: str = Query(default="", max_length=120),
    limit: int = Query(default=25, ge=1, le=100),
    cursor: Optional[str] = Query(default=None, max_length=512),
    _admin=Depends(require_super_admin),
):
    decoded = _decode_cursor(cursor)
    pipeline: list[dict] = _creator_lookup()
    # Legacy trips may predate created_at. Give them a stable final page instead of dropping
    # them when a cursor predicate is applied.
    pipeline.append({"$set": {
        "_admin_created_at": {"$convert": {
            "input": "$created_at", "to": "string", "onError": "", "onNull": "",
        }},
    }})
    term = query.strip()
    if term:
        regex = {"$regex": re.escape(term), "$options": "i"}
        pipeline.append({"$match": {"$or": [
            {"name": regex},
            {"creator_name": regex},
        ]}})

    total_pipeline = [*pipeline, {"$count": "count"}]
    total_rows = await db.trips.aggregate(total_pipeline).to_list(1)
    total = int(total_rows[0]["count"]) if total_rows else 0

    if decoded:
        pipeline.append({"$match": _after_cursor(decoded, "_admin_created_at")})
    pipeline.extend([
        {"$sort": {"_admin_created_at": -1, "id": -1}},
        {"$limit": limit + 1},
        {"$lookup": {
            "from": "expenses",
            "localField": "id",
            "foreignField": "trip_id",
            "pipeline": [
                {"$match": {"deleted_at": None}},
                {"$lookup": {
                    "from": "community_hidden_receipts",
                    "localField": "id",
                    "foreignField": "expense_id",
                    "let": {"trip": "$trip_id", "revision": {"$ifNull": ["$receipt_id", "legacy"]}},
                    "pipeline": [{"$match": {"$expr": {"$and": [
                        {"$eq": ["$trip_id", "$$trip"]}, {"$eq": ["$revision", "$$revision"]},
                    ]}}}, {"$limit": 1}, {"$project": {"_id": 1}}],
                    "as": "_hidden",
                }},
                {"$group": {"_id": None, "count": {"$sum": 1}, "receipts": {"$sum": {"$cond": [
                    {"$and": [
                        {"$not": [{"$ifNull": ["$receipt_hidden_at", False]}]},
                        {"$eq": [{"$size": "$_hidden"}, 0]},
                        {"$or": [
                            {"$ne": [{"$ifNull": ["$receipt_id", ""]}, ""]},
                            {"$ne": [{"$ifNull": ["$receipt_base64", ""]}, ""]},
                        ]},
                    ]},
                    1, 0,
                ]}}}},
            ],
            "as": "expense_metrics",
        }},
        {"$lookup": {
            "from": "chat_counters", "localField": "id", "foreignField": "trip_id",
            "pipeline": [{"$project": {"_id": 0, "cleared_through_sequence": 1}}],
            "as": "chat_state",
        }},
        _count_lookup("chat_messages", "chat_metrics", {
            "deleted_at": None, "$expr": {"$gt": ["$sequence", "$$chat_cutoff"]},
        }, limit=1000),
        {"$lookup": {
            "from": "payment_proofs", "localField": "id", "foreignField": "trip_id",
            "pipeline": [
                {"$match": {"hidden_at": None}},
                {"$lookup": {
                    "from": "payments", "localField": "source_id", "foreignField": "id",
                    "pipeline": [{"$match": {"deleted_at": None}}, {"$project": {"_id": 1}}],
                    "as": "_payments",
                }},
                {"$lookup": {
                    "from": "payment_attempts", "localField": "source_id", "foreignField": "id",
                    "pipeline": [{"$match": {"status": {"$ne": "voided"}}}, {"$project": {"_id": 1}}],
                    "as": "_attempts",
                }},
                {"$match": {"$or": [
                    {"kind": "payment", "_payments.0": {"$exists": True}},
                    {"kind": "attempt", "_attempts.0": {"$exists": True}},
                ]}},
                {"$count": "count"},
            ],
            "as": "proof_metrics",
        }},
        {"$project": {
            "_id": 0,
            "id": 1,
            "name": 1,
            "creator_name": 1,
            "created_at": "$_admin_created_at",
            "last_activity_at": {"$ifNull": ["$last_activity_at", None]},
            "status": {"$switch": {"branches": [
                {"case": {"$ifNull": ["$admin_deletion_id", False]}, "then": "deleting"},
                {"case": {"$ifNull": ["$archived_at", False]}, "then": "archived"},
            ], "default": "active"}},
            "member_count": {"$sum": {"$map": {
                "input": {"$ifNull": ["$members", []]},
                "as": "member",
                "in": {"$cond": [
                    {"$eq": ["$$member.kind", "family"]},
                    {"$size": {"$ifNull": ["$$member.family_members", []]}},
                    1,
                ]},
            }}},
            "expense_count": {"$ifNull": [
                {"$arrayElemAt": ["$expense_metrics.count", 0]}, 0,
            ]},
            "receipt_count": {"$ifNull": [{"$arrayElemAt": ["$expense_metrics.receipts", 0]}, 0]},
            "payment_proof_count": {"$ifNull": [{"$arrayElemAt": ["$proof_metrics.count", 0]}, 0]},
            "chat_bucket": {"$let": {
                "vars": {"count": {"$ifNull": [{"$arrayElemAt": ["$chat_metrics.count", 0]}, 0]}},
                "in": {"$switch": {"branches": [
                    {"case": {"$eq": ["$$count", 0]}, "then": "0"},
                    {"case": {"$lt": ["$$count", 100]}, "then": "1–99"},
                    {"case": {"$lt": ["$$count", 1000]}, "then": "100–999"},
                ], "default": "1,000+"}},
            }},
        }},
    ])
    rows = await db.trips.aggregate(pipeline).to_list(limit + 1)
    has_more = len(rows) > limit
    items = rows[:limit]
    return {
        "items": items,
        "total": total,
        "next_cursor": _encode_cursor(items[-1]) if has_more and items else None,
    }


@router.post("/trips/{trip_id}/joining-code")
async def reveal_joining_code(trip_id: str, response: Response, admin=Depends(require_super_admin)):
    trip = await db.trips.find_one(
        {"id": trip_id, "admin_deletion_id": {"$exists": False}},
        {"_id": 0, "id": 1, "name": 1, "code": 1},
    )
    if not trip or not trip.get("code"):
        raise HTTPException(404, "Joining code unavailable")
    await record_admin_action(admin, "trip.joining_code_revealed", trip=trip, required=True)
    response.headers["Cache-Control"] = "no-store"
    return {"code": trip["code"]}


@router.post("/trips/{trip_id}/deletion/preview")
async def preview_deletion(trip_id: str, admin=Depends(require_super_admin)):
    return await preview_group_deletion(trip_id, admin)


@router.post("/trips/{trip_id}/deletion")
async def confirm_deletion(trip_id: str, body: ConfirmGroupDeletion, admin=Depends(require_super_admin)):
    return await confirm_group_deletion(trip_id, body, admin)


@router.post("/trips/{trip_id}/deletion/retry")
async def retry_deletion(trip_id: str, admin=Depends(require_super_admin)):
    return await retry_group_deletion(trip_id, admin)


@router.get("/audit")
async def list_admin_activity(
    limit: int = Query(default=50, ge=1, le=100),
    cursor: Optional[str] = Query(default=None, max_length=512),
    trip_id: Optional[str] = None,
    action: Optional[str] = Query(default=None, max_length=100),
    _admin=Depends(require_super_admin),
):
    match: dict = {}
    if trip_id:
        match["trip_id"] = trip_id
    if action:
        match["action"] = action
    total = await db.admin_audit_logs.count_documents(match)
    decoded = _decode_cursor(cursor)
    if decoded:
        match = {"$and": [match, _after_cursor(decoded)]} if match else _after_cursor(decoded)
    rows = await db.admin_audit_logs.find(match, {"_id": 0}).sort([
        ("created_at", -1), ("id", -1),
    ]).limit(limit + 1).to_list(limit + 1)
    has_more = len(rows) > limit
    items = rows[:limit]
    return {
        "items": items,
        "total": total,
        "next_cursor": _encode_cursor(items[-1]) if has_more and items else None,
    }


@router.get("/money-audit")
async def list_money_audit(
    limit: int = Query(default=50, ge=1, le=100),
    cursor: Optional[str] = Query(default=None, max_length=512),
    trip_id: Optional[str] = None,
    record_type: Optional[str] = Query(default=None, max_length=32),
    _admin=Depends(require_super_admin),
):
    """Show financial evidence only for groups the operator actually belongs to."""

    allowed = {"normalization", "migration", "adjustment"}
    if record_type and record_type not in allowed:
        raise HTTPException(400, "Invalid money-audit record type")
    selected = {record_type} if record_type else allowed
    base_match = {"trip_id": trip_id} if trip_id else {}
    decoded = _decode_cursor(cursor)
    cursor_match = _after_cursor(decoded) if decoded else None
    match = {"$and": [base_match, cursor_match]} if base_match and cursor_match \
        else (cursor_match or base_match)

    rows: list[dict] = []
    total = 0
    sources = (
        ("normalization", db.money_normalization_audits),
        ("migration", db.money_migration_audits),
    )
    for kind, collection in sources:
        if kind not in selected:
            continue
        total += await collection.count_documents(base_match)
        found = await collection.find(match, {"_id": 0}).sort([
            ("created_at", -1), ("id", -1),
        ]).limit(limit + 1).to_list(limit + 1)
        rows.extend({**row, "record_type": kind} for row in found)

    if "adjustment" in selected:
        adjustment_rows = await db.money_migration_adjustments.find(
            base_match, {"_id": 0}
        ).to_list(None)
        normalized_adjustments = []
        for row in adjustment_rows:
            normalized = {
                **row,
                "id": f"adjustment:{row.get('trip_id', '')}",
                "record_type": "adjustment",
            }
            if decoded and (
                normalized.get("created_at") or "",
                normalized["id"],
            ) >= decoded:
                continue
            normalized_adjustments.append(normalized)
        total += len(adjustment_rows)
        rows.extend(normalized_adjustments)

    rows.sort(key=lambda row: (row.get("created_at") or "", row.get("id") or ""), reverse=True)
    has_more = len(rows) > limit
    items = rows[:limit]
    trip_ids = sorted({row.get("trip_id") for row in items if row.get("trip_id")})
    trip_rows = await db.trips.find(
        {"id": {"$in": trip_ids}},
        {"_id": 0, "id": 1, "name": 1, "currency": 1, "user_ids": 1,
         "owner_id": 1, "admin_ids": 1, "admin_deletion_id": 1},
    ).to_list(None) if trip_ids else []
    trip_meta = {row["id"]: row for row in trip_rows}
    for index, item in enumerate(items):
        meta = trip_meta.get(item.get("trip_id")) or {}
        if not is_trip_admin(meta, _admin):
            items[index] = {key: item[key] for key in (
                "id", "record_type", "created_at", "trip_id", "policy_version",
            ) if key in item} | {"trip_name": meta.get("name")}
            continue
        item["trip_name"] = meta.get("name")
        item["currency"] = meta.get("currency")
    items = [serialize_money_audit_value(item) for item in items]
    return {
        "items": items,
        "total": total,
        "next_cursor": _encode_cursor(items[-1]) if has_more and items else None,
    }
