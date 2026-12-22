"""One stable, resettable invitation link for each trip.

Existing links use their stored invite generation until the first code reset. After that, the
signed link is bound to the current group code without exposing the code in the URL.
"""

import base64
import hashlib
import hmac
import logging
import re
from datetime import timedelta
from typing import Optional

from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from config import INVITE_BASE_URL, INVITE_LINKS_ENABLED, JWT_SECRET
from database import db
from utils.common import gen_trip_code, now_utc


AUDIT_RETENTION = timedelta(days=90)
INVITE_TOKEN_CONTEXT = b"trip-splitter:stable-invite:v1:"
INVITE_CODE_CONTEXT = b"trip-splitter:invite-code:v1:"
INVITE_SIGNATURE_LENGTH = 43
INVITE_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{32,128}$")
INVITE_CODE_VERSION_PATTERN = re.compile(r"^c[A-Za-z0-9_-]{22}$")
MAX_CODE_ATTEMPTS = 32
RETIRED_INVITE_CODES = "retired_invite_codes"
TRIP_PUBLIC_PROJECTION = {"_id": 0, RETIRED_INVITE_CODES: 0, "creator_id": 0,
                          "payment_proof_version": 0, "safety_report_version": 0, "chat_write_version": 0}
INVITE_LINK_PROJECTION = {"_id": 0, "id": 1, "name": 1, "code": 1, "invite_generation": 1, RETIRED_INVITE_CODES: 1}
logger = logging.getLogger(__name__)


def hash_invite_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _b64encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def _b64decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def invite_generation(trip: dict) -> int:
    try:
        return max(0, int(trip.get("invite_generation", 0)))
    except (TypeError, ValueError):
        return 0


def _invite_version(trip: dict) -> int | str:
    if not trip.get(RETIRED_INVITE_CODES):
        return invite_generation(trip)
    code_tag = hmac.new(
        str(JWT_SECRET).encode("utf-8"),
        INVITE_CODE_CONTEXT + f'{trip["id"]}:{trip["code"]}'.encode("utf-8"),
        hashlib.sha256,
    ).digest()[:16]
    # The tag fits in the existing URL and is authenticated by the token signature.
    return "c" + _b64encode(code_tag)


def create_signed_invite_token(trip: dict) -> str:
    """Return the stable token for the current invite credentials."""
    payload = _b64encode(f'{trip["id"]}:{_invite_version(trip)}'.encode("utf-8"))
    signature = hmac.new(
        str(JWT_SECRET).encode("utf-8"), INVITE_TOKEN_CONTEXT + payload.encode("ascii"), hashlib.sha256,
    ).digest()
    return f"{payload}_{_b64encode(signature)}"


def decode_signed_invite_token(raw: str) -> Optional[tuple[str, int | str]]:
    """Verify a stable invite token and return its group ID and version."""
    token = (raw or "").strip()
    # The signature is always 43 base64url characters. Using its fixed width avoids ambiguity
    # because underscores are valid inside both halves of the token.
    if (
        not INVITE_TOKEN_PATTERN.fullmatch(token)
        or len(token) <= INVITE_SIGNATURE_LENGTH + 1
        or token[-(INVITE_SIGNATURE_LENGTH + 1)] != "_"
    ):
        return None
    payload = token[:-(INVITE_SIGNATURE_LENGTH + 1)]
    supplied_signature = token[-INVITE_SIGNATURE_LENGTH:]
    expected_signature = _b64encode(hmac.new(
        str(JWT_SECRET).encode("utf-8"), INVITE_TOKEN_CONTEXT + payload.encode("ascii"), hashlib.sha256,
    ).digest())
    if not hmac.compare_digest(supplied_signature, expected_signature):
        return None
    try:
        decoded = _b64decode(payload).decode("utf-8")
        trip_id, version = decoded.rsplit(":", 1)
        if not trip_id:
            return None
        if INVITE_CODE_VERSION_PATTERN.fullmatch(version):
            return trip_id, version
        generation = int(version)
    except (ValueError, UnicodeDecodeError):
        return None
    if generation < 0:
        return None
    return trip_id, generation


def current_invite_link(trip: dict) -> dict:
    token = create_signed_invite_token(trip)
    return {"url": f"{INVITE_BASE_URL}/invite/{token}", "code": trip["code"]}


async def reset_invite_link(trip_id: str, expected_code: str) -> tuple[dict, bool]:
    """Replace the code and link together, or return the winner of a competing reset."""
    trip = await db.trips.find_one({"id": trip_id}, INVITE_LINK_PROJECTION)
    if not trip:
        raise HTTPException(404, "Group not found")
    if trip["code"] != expected_code:
        return current_invite_link(trip), False

    used_codes = set(trip.get(RETIRED_INVITE_CODES, [])) | {expected_code}
    for _ in range(MAX_CODE_ATTEMPTS):
        code = gen_trip_code()
        if code in used_codes:
            continue
        try:
            updated = await db.trips.find_one_and_update(
                {"id": trip_id, "code": expected_code},
                {"$set": {"code": code}, "$addToSet": {RETIRED_INVITE_CODES: expected_code}},
                projection=INVITE_LINK_PROJECTION,
                return_document=ReturnDocument.AFTER,
            )
        except DuplicateKeyError:
            # The trips.code unique index also covers codes assigned during group creation.
            continue
        if updated:
            logger.info("invite.reset trip_id=%s", trip_id)
            return current_invite_link(updated), True
        current = await db.trips.find_one({"id": trip_id}, INVITE_LINK_PROJECTION)
        if not current:
            raise HTTPException(404, "Group not found")
        return current_invite_link(current), False

    raise HTTPException(503, "Could not assign a new group code. Try again.")


async def revoke_trip_invites(trip_id: str, revoked_by: str) -> None:
    """Revoke every live link before a trip is deleted and retain that audit event for 90 days."""
    timestamp = now_utc()
    result = await db.trip_invites.update_many(
        {"trip_id": trip_id, "revoked_at": None},
        {"$set": {
            "active": False,
            "revoked_at": timestamp,
            "revoked_by": revoked_by,
            "revocation_reason": "trip_deleted",
            "audit_expires_at": timestamp + AUDIT_RETENTION,
        }},
    )
    logger.info(
        "invite.trip_revoked trip_id=%s revoked_by=%s count=%s",
        trip_id,
        revoked_by,
        getattr(result, "modified_count", 0),
    )


async def retire_legacy_invites() -> None:
    """Invalidate every pre-singleton invite while retaining its internal audit record."""
    timestamp = now_utc()
    result = await db.trip_invites.update_many(
        {"revoked_at": None},
        {"$set": {
            "active": False,
            "revoked_at": timestamp,
            "revoked_by": "system",
            "revocation_reason": "single_link_migration",
            "audit_expires_at": timestamp + AUDIT_RETENTION,
        }},
    )
    logger.info("invite.legacy_retired count=%s", getattr(result, "modified_count", 0))


def _invite_error(status: str) -> HTTPException:
    messages = {
        "revoked": "This invitation link was replaced. Ask the person who invited you for a new link.",
        "invalid": "This invitation is not valid.",
        "disabled": "Invitation links are temporarily unavailable.",
    }
    status_code = 503 if status == "disabled" else 410 if status == "revoked" else 404
    return HTTPException(status_code, detail={"code": f"invite_{status}", "message": messages[status]})


async def find_invite(raw: str) -> Optional[dict]:
    token = (raw or "").strip()
    if len(token) < 32 or len(token) > 128:
        return None
    return await db.trip_invites.find_one({"token_hash": hash_invite_token(token)}, {"_id": 0})


async def _resolve_invite_trip(raw: str, projection: dict) -> dict:
    if not INVITE_LINKS_ENABLED:
        raise _invite_error("disabled")
    resolved = decode_signed_invite_token(raw)
    if not resolved:
        if await find_invite(raw):
            logger.info("invite.resolve_rejected reason=legacy_retired")
            raise _invite_error("revoked")
        logger.warning("invite.resolve_rejected reason=invalid")
        raise _invite_error("invalid")
    trip_id, version = resolved
    trip = await db.trips.find_one({"id": trip_id, "admin_deletion_id": {"$exists": False}}, projection)
    if not trip or _invite_version(trip) != version:
        raise _invite_error("revoked")
    trip.pop(RETIRED_INVITE_CODES, None)
    return trip


async def public_invite_status(raw: str) -> dict:
    trip = await _resolve_invite_trip(raw, INVITE_LINK_PROJECTION)
    return {"status": "active", "trip_name": trip["name"]}


def require_join_access(trip: dict, viewer: dict, *, assigned_profile: bool = False) -> None:
    from utils.permissions import can_view, is_super_admin

    if trip.get("admin_deletion_id"):
        raise HTTPException(404, "Group not found")
    if not assigned_profile and is_super_admin(viewer) and not can_view(trip, viewer):
        raise HTTPException(403, "This group needs to link your account before you can join.")


async def resolve_join_credential(code: Optional[str], invite_token: Optional[str]) -> tuple[dict, Optional[dict]]:
    if code:
        normalized = code.upper().strip()
        trip = await db.trips.find_one({"code": normalized}, TRIP_PUBLIC_PROJECTION)
        if not trip:
            raise HTTPException(404, "Group not found")
        return trip, None

    trip = await _resolve_invite_trip(invite_token or "", {"_id": 0})
    # A truthy marker keeps invite-based previews from exposing the six-character fallback code.
    return trip, {"kind": "stable_link"}


async def record_invite_use(invite: Optional[dict]) -> None:
    """Compatibility hook retained for join callers; stable links keep no use history."""
    return None
