"""Review and resume permanent group removal by an application admin."""

from datetime import timedelta

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints
from typing import Annotated

from database import db
from services.admin_audit import record_admin_action
from services.chat_realtime import chat_connections
from services.coverage_support import fingerprint
from services.financial_corrections import INDEXES as FINANCIAL_COLLECTIONS
from services.ledger_snapshot import load_ledger
from services.ledger_transactions import TransactionUnavailableError, run_required_transaction
from services.receipts import delete_receipts_for_trip
from utils.common import gen_id, now_utc


OPEN_REPORT = {"status": {"$in": ["open", "action_pending"]}}
REVIEW_CHANGED = "The group changed after your review. Open a new review and try again."
GROUP_COLLECTIONS = (
    "expenses", "payments", "settlements", "payment_attempts", "payment_proofs",
    "expense_mutation_receipts", "payment_mutation_receipts",
    "expense_share_revisions", "expense_coverage_events", "settlement_intents",
    "settlement_intent_actions", "settlement_quotes",
    "trip_invites", "trip_mobile_claims", "join_requests", "notification_outbox",
    "chat_messages", "chat_reads", "chat_counters", "community_hidden_receipts",
    "exchange_rate_quotes", "money_normalization_audits", "money_migration_adjustments", "money_migration_audits",
    *FINANCIAL_COLLECTIONS,
)


class ConfirmGroupDeletion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    review_id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    group_name: str
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]


async def _guarded_read(trip_id: str, session=None):
    options = {"session": session} if session is not None else {}
    trip = await db.trips.find_one({"id": trip_id}, {"_id": 0}, **options)
    if not trip or trip.get("admin_deletion_id"):
        raise HTTPException(404, "Group not found")
    if await db.community_reports.find_one({"trip_id": trip_id, **OPEN_REPORT}, {"_id": 1}, **options):
        return trip, "Resolve this group's open safety reports before deleting it."
    return trip, None


async def _review_basis(trip: dict, session=None) -> str:
    # A review must detect ledger changes even when the financial projection cannot be computed.
    ledger = await load_ledger(trip["id"], db, trip=trip, session=session, coverage=True, effective=False)
    return fingerprint({
        # Chat read receipts serialize with deletion without invalidating an otherwise current review.
        "trip": {key: value for key, value in trip.items() if key != "chat_write_version"},
        "ledger": {
            field: sorted(fingerprint(row) for row in getattr(ledger, field))
            for field in (
                "expenses", "settlements", "payments", "revisions", "events", "intents", "attempts",
                "corrections", "identities", "reconciliation_cases",
            )
        },
        "adjustments": ledger.adjustments,
    })


async def preview_group_deletion(trip_id: str, admin: dict) -> dict:
    job = await db.admin_group_deletions.find_one({"_id": trip_id})
    if job:
        return {"status": job["status"], "group_name": job["group_name"], "review_id": job["review_id"]}
    trip, blocked = await _guarded_read(trip_id)
    name = trip["name"]
    if blocked:
        return {"status": "blocked", "group_name": name, "message": blocked}
    review = {
        "id": gen_id(),
        "trip_id": trip_id,
        "actor_user_id": admin["id"],
        "basis": await _review_basis(trip),
        "expires_at": now_utc() + timedelta(minutes=15),
    }
    await db.admin_group_delete_reviews.insert_one(review)
    return {"status": "ready", "group_name": name, "review_id": review["id"]}


async def _require_transaction(callback):
    try:
        return await run_required_transaction(callback)
    except TransactionUnavailableError as exc:
        raise HTTPException(503, "Group deletion requires a database replica set.") from exc


async def confirm_group_deletion(trip_id: str, body: ConfirmGroupDeletion, admin: dict) -> dict:
    async def claim(session):
        previous = await db.admin_group_deletions.find_one({"_id": trip_id}, session=session)
        if previous:
            if previous["review_id"] != body.review_id or previous["actor_user_id"] != admin["id"]:
                raise HTTPException(409, "Group deletion already started. Refresh to see its status.")
            return previous
        review = await db.admin_group_delete_reviews.find_one({
            "id": body.review_id, "trip_id": trip_id, "actor_user_id": admin["id"],
            "expires_at": {"$gt": now_utc()},
        }, session=session)
        if not review:
            raise HTTPException(409, REVIEW_CHANGED)
        trip, blocked = await _guarded_read(trip_id, session)
        if blocked:
            raise HTTPException(409, blocked)
        if trip["name"] != body.group_name or review["basis"] != await _review_basis(trip, session):
            raise HTTPException(409, REVIEW_CHANGED)

        updated = await db.trips.update_one({
            "id": trip_id, "admin_deletion_id": {"$exists": False},
            "version": trip.get("version", {"$exists": False}),
        }, {"$set": {"admin_deletion_id": body.review_id}, "$inc": {"version": 1}}, session=session)
        if updated.matched_count != 1:
            raise HTTPException(409, REVIEW_CHANGED)
        job = {
            "_id": trip_id, "review_id": body.review_id, "group_name": trip["name"],
            "actor_user_id": admin["id"], "status": "deleting",
        }
        await db.admin_group_deletions.insert_one(job, session=session)
        await record_admin_action(
            admin, "trip.deletion_started", trip=trip, reason=body.reason, session=session,
        )
        return job

    job = await _require_transaction(claim)
    return await _finish(trip_id, job, admin)


async def retry_group_deletion(trip_id: str, admin: dict) -> dict:
    job = await db.admin_group_deletions.find_one({"_id": trip_id})
    if not job:
        raise HTTPException(404, "Group deletion not found")
    return await _finish(trip_id, job, admin)


async def _finish(trip_id: str, job: dict, admin: dict) -> dict:
    if job["status"] == "deleted":
        return {"status": "deleted"}
    await chat_connections.disconnect_trip(trip_id)
    # Proof files use the same private GridFS bucket and trip metadata as expense receipts.
    await delete_receipts_for_trip(trip_id)

    # The trip is already unavailable. Idempotent collection cleanup can resume
    # after an interruption without fitting the whole group's history in one transaction.
    for name in GROUP_COLLECTIONS:
        await db[name].delete_many({"trip_id": trip_id})
    await db.admin_group_delete_reviews.delete_many({"trip_id": trip_id})

    async def finalize(session):
        current = await db.admin_group_deletions.find_one({"_id": trip_id}, session=session)
        if current["status"] == "deleted":
            return
        await db.trips.delete_one({"id": trip_id, "admin_deletion_id": job["review_id"]}, session=session)
        await db.admin_group_deletions.update_one(
            {"_id": trip_id}, {"$set": {"status": "deleted", "completed_at": now_utc()}},
            session=session,
        )
        await record_admin_action(
            admin, "trip.deleted", trip_id=trip_id, trip_name=job["group_name"], session=session,
        )

    await _require_transaction(finalize)
    return {"status": "deleted"}
