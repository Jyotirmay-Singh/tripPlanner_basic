"""Private one-image attachments for recorded payments and reported transfers."""

from datetime import timedelta
from io import BytesIO
from typing import Literal

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from database import db
from services.ledger_transactions import run_optional_transaction
from services.receipts import MAX_RECEIPT_BYTES, delete_receipt, store_private_image
from utils.common import gen_id, now_utc
from utils.permissions import can_record_payment, can_view
from utils.upi_attempt_permissions import can_initiate_upi_attempt, can_view_upi_attempt


ProofKind = Literal["payment", "attempt"]


def normalize_proof(data: bytes) -> bytes:
    if not data or len(data) > MAX_RECEIPT_BYTES:
        raise HTTPException(400, "Choose an image up to 5 MB.")
    try:
        with Image.open(BytesIO(data)) as image:
            if image.format not in {"JPEG", "PNG", "WEBP"} or image.width * image.height > 24_000_000:
                raise HTTPException(400, "Choose a JPEG, PNG, or WebP image up to 24 megapixels.")
            ImageOps.exif_transpose(image, in_place=True)
            image.thumbnail((2400, 2400))
            output = BytesIO()
            image.convert("RGB").save(output, format="JPEG", quality=92)
            return output.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(400, "This image could not be opened.") from exc


async def proof_source(trip: dict, kind: ProofKind, source_id: str, user: dict, *, write=False, session=None):
    options = {"session": session} if session is not None else {}
    trip_id = trip["id"]
    if not can_view(trip, user):
        raise HTTPException(403, "Group access unavailable")
    query = {"id": source_id, "trip_id": trip_id, "deleted_at": None}
    if kind == "payment":
        payment = await db.payments.find_one(query, {"_id": 0}, **options)
        if not payment:
            raise HTTPException(404, "Payment not found")
        attempt_id = payment.get("payment_attempt_id")
        if not attempt_id:
            reviewer = can_record_payment(trip, payment.get("to_member_id"), user)
            viewable = reviewer or can_initiate_upi_attempt(trip, payment.get("from_member_id"), user)
            attachable = reviewer and payment.get("recorded_by") == user["id"]
            if not viewable or (write and not attachable):
                raise HTTPException(403, "Payment proof access unavailable")
            return {"trip_id": trip_id, "kind": kind, "source_id": source_id}, attachable
        source_id = attempt_id

    attempt = await db.payment_attempts.find_one(
        {"id": source_id, "trip_id": trip_id}, {"_id": 0}, **options,
    )
    if not attempt or attempt.get("status") == "voided":
        raise HTTPException(404, "Payment report not found")
    reporter_id = attempt.get("reported_by") or attempt.get("sender_reported_by")
    attachable = reporter_id == user["id"]
    if not can_view_upi_attempt(trip, attempt, user) or (write and not attachable):
        raise HTTPException(403, "Payment proof access unavailable")
    return {"trip_id": trip_id, "kind": "attempt", "source_id": source_id}, attachable


async def attach_proof(trip: dict, kind: ProofKind, source_id: str, user: dict, data: bytes) -> dict:
    key, _ = await proof_source(trip, kind, source_id, user, write=True)
    previous = await db.payment_proofs.find_one(key)
    if previous:
        return previous
    file_id = await store_private_image(
        trip_id=trip["id"], user_id=user["id"], filename=None, content_type="image/jpeg",
        data=data, metadata={"pending_payment_proof": True},
    )
    document = {
        **key, "id": gen_id(), "file_id": file_id, "uploaded_by": user["id"], "created_at": now_utc(),
    }

    async def link(session):
        options = {"session": session} if session is not None else {}
        current = await db.trips.find_one_and_update(
            {"id": trip["id"], "user_ids": user["id"], "admin_deletion_id": {"$exists": False}},
            {"$inc": {"payment_proof_version": 1}}, return_document=ReturnDocument.AFTER, **options,
        )
        if not current:
            raise HTTPException(404, "Group not found")
        live_key, _ = await proof_source(current, kind, source_id, user, write=True, session=session)
        if live_key != key:
            raise HTTPException(409, "The payment changed. Reopen its proof and try again.")
        proof = await db.payment_proofs.find_one_and_update(
            key, {"$setOnInsert": document}, upsert=True,
            return_document=ReturnDocument.AFTER, **options,
        )
        if proof["file_id"] == file_id:
            await db["receipts.files"].update_one(
                {"_id": file_id}, {"$unset": {"metadata.pending_payment_proof": ""}}, **options,
            )
        return proof

    try:
        try:
            return await run_optional_transaction(link, lambda: link(None))
        except DuplicateKeyError:
            existing = await db.payment_proofs.find_one(key)
            if existing:
                return existing
            raise
    finally:
        if not await db.payment_proofs.find_one({"file_id": file_id}, {"_id": 1}):
            await delete_receipt(file_id)


async def reported_proof(trip: dict, proof_id: str, user: dict) -> dict:
    proof = await db.payment_proofs.find_one({"id": proof_id, "trip_id": trip["id"], "hidden_at": None})
    if not proof:
        raise HTTPException(404, "Payment proof not found")
    await proof_source(trip, proof["kind"], proof["source_id"], user)
    return proof


async def discard_abandoned_proof_uploads() -> None:
    """Recover GridFS uploads left in progress by an interrupted request."""
    files = db["receipts.files"]
    old_uploads = files.find({
        "metadata.pending_payment_proof": True,
        "uploadDate": {"$lt": now_utc() - timedelta(days=1)},
    }, {"_id": 1}).limit(100)
    async for row in old_uploads:
        file_id = row["_id"]
        if await db.payment_proofs.find_one({"file_id": file_id}, {"_id": 1}):
            await files.update_one({"_id": file_id}, {"$unset": {"metadata.pending_payment_proof": ""}})
        else:
            await delete_receipt(file_id)
