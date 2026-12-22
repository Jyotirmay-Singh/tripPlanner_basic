"""Immutable, privacy-conscious audit events for application-super-admin mutations."""

from typing import Iterable, Optional

from config import logger
from database import db
from utils.common import gen_id, now_utc
from utils.permissions import is_super_admin


async def record_admin_action(
    user: dict,
    action: str,
    *,
    trip: Optional[dict] = None,
    trip_id: Optional[str] = None,
    trip_name: Optional[str] = None,
    resource_type: str = "trip",
    resource_id: Optional[str] = None,
    changed_fields: Optional[Iterable[str]] = None,
    reason: Optional[str] = None,
    event_id: Optional[str] = None,
    session=None,
    required: bool = False,
) -> None:
    """Best-effort append after a mutation, or strict insert within its transaction.

    The log records operation metadata and an explicit deletion reason when supplied.
    """
    if not is_super_admin(user):
        return
    resolved_trip_id = trip_id or (trip or {}).get("id")
    resolved_trip_name = trip_name or (trip or {}).get("name")
    document = {
        "id": event_id or gen_id(),
        "actor_user_id": user["id"],
        "actor_email": user["email"],
        "action": action,
        "trip_id": resolved_trip_id,
        "trip_name": resolved_trip_name,
        "resource_type": resource_type,
        "resource_id": resource_id or resolved_trip_id,
        "changed_fields": sorted({str(field) for field in (changed_fields or []) if field}),
        "created_at": now_utc().isoformat(),
    }
    if reason is not None:
        document["reason"] = reason
    try:
        options = {"session": session} if session is not None else {}
        await db.admin_audit_logs.insert_one(document, **options)
    except Exception:
        if session is not None or required:
            raise
        # The domain mutation has already committed.  Never turn a successful write into a retryable
        # 500 (which could duplicate money movement); surface the audit outage to operators instead.
        logger.exception(
            "super_admin.audit_failed action=%s trip_id=%s resource_id=%s",
            action,
            resolved_trip_id,
            document["resource_id"],
        )
