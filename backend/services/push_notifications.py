"""Durable, privacy-preserving Android push delivery through the Expo Push Service.

Business writes only enqueue an idempotent event. A best-effort FastAPI background task sends it
immediately, while the single-process dispatcher reclaims due or interrupted work from MongoDB.
Rich activity events may snapshot compact display labels plus canonical payment amount/currency
metadata. Chat text, payment notes, email, receipt, credential, and push-token material is never
copied into notification copy or logs.
"""

import asyncio
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Optional

import httpx
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from config import (
    EXPO_PUSH_ACCESS_TOKEN,
    PUSH_NOTIFICATIONS_ENABLED,
    logger,
)
from database import db
from services.chat import LEGACY_SERVICE_ACTIVITY_NAME
from utils.common import now_utc
from utils.display_names import SERVICE_DISPLAY_NAME


EXPO_SEND_URL = "https://exp.host/--/api/v2/push/send"
EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts"
PUSH_CHANNEL_ID = "trip_activity"
TRIP_NAME_MAX_LENGTH = 60
ACTOR_NAME_MAX_LENGTH = 60
EXPENSE_HEADING_MAX_LENGTH = 80
PARTY_NAME_MAX_LENGTH = 60
NOTIFICATION_AMOUNT_MAX_LENGTH = 80
JOIN_TITLE_MAX_LENGTH = 72
TRIP_NAME_FALLBACK = "One of your groups"

# Keep this presentation-only map aligned with frontend/src/currencies.ts. The ISO code and exact
# decimal text are snapshotted in the outbox; formatting is deterministic and locale-independent.
CURRENCY_SYMBOLS = {
    "INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "AED": "د.إ", "JPY": "¥",
    "SGD": "S$", "AUD": "A$", "CAD": "C$", "CHF": "CHF", "CNY": "¥", "HKD": "HK$",
    "NZD": "NZ$", "SAR": "﷼", "QAR": "ر.ق", "KWD": "د.ك", "BHD": "د.ب",
    "OMR": "ر.ع.", "THB": "฿", "MYR": "RM", "IDR": "Rp", "KRW": "₩",
    "TRY": "₺", "ZAR": "R", "LKR": "Rs", "NPR": "रू",
}
PAYMENT_CLASSIFICATIONS = frozenset(("partial", "settled"))
_RICH_CONTEXT_EVENT_TYPES = frozenset((
    "chat.message.created",
    "expense.created",
    "payment.recorded",
    "settlement.paid",
    "payment_attempt.confirmed",
))
_PAYMENT_EVENT_TYPES = frozenset((
    "payment.recorded",
    "settlement.paid",
    "payment_attempt.confirmed",
))

# This map is the notification contract. Callers provide an event type and source id; routing,
# lock-screen copy, and the type-specific payload key are derived here so they cannot drift apart.
_EVENT_DEFINITIONS = {
    "settlement.approval_requested": {
        "title": "Review expense allocations", "target": "settle_up", "id_key": "intentId",
    },
    "settlement.allocation_applied": {
        "title": "Expense coverage approved", "target": "settle_up", "id_key": "intentId",
    },
    "settlement.allocation_declined": {
        "title": "Offset approval declined", "target": "settle_up", "id_key": "intentId",
    },
    "settlement.review_required": {
        "title": "Payment review updated",
        "target": "settle_up",
        "id_key": "intentId",
    },
    "financial_review.updated": {
        "title": "Financial review updated",
        "target": "settle_up",
        "id_key": "correctionId",
    },
    "expense.created": {
        "title": "Expense added",
        "target": "trip_expenses",
        "id_key": "expenseId",
    },
    "payment.recorded": {
        "title": "Payment recorded",
        "target": "settle_up",
        "id_key": "paymentId",
    },
    "settlement.paid": {
        "title": "Settlement marked paid",
        "target": "settle_up",
        "id_key": "settlementId",
    },
    "payment_attempt.confirmation_requested": {
        "title": "Confirm a UPI payment",
        "target": "settle_up",
        "id_key": "paymentAttemptId",
    },
    "payment_attempt.confirmed": {
        "title": "UPI payment confirmed",
        "target": "settle_up",
        "id_key": "paymentAttemptId",
    },
    "payment_attempt.not_received": {
        "title": "UPI payment needs review",
        "target": "settle_up",
        "id_key": "paymentAttemptId",
    },
    "payment_attempt.review_closed": {
        "title": "UPI payment review closed",
        "target": "settle_up",
        "id_key": "paymentAttemptId",
    },
    "chat.message.created": {
        "title": "New group message",
        "target": "trip_chat",
        "id_key": "messageId",
    },
    "join.request.created": {
        "title": "Join request received",
        "target": "trip_members",
        "id_key": "requestId",
        "admin_only": True,
    },
    "join.request.approved": {
        "title": "Join request approved",
        "target": "trip_summary",
        "id_key": "requestId",
    },
    "join.request.rejected": {
        "title": "Join request declined",
        "target": "join_request",
        "id_key": "requestId",
    },
    "join.request.approved_for_admins": {
        "title": "Join request approved",
        "target": "trip_members",
        "id_key": "requestId",
        "admin_only": True,
    },
    "join.request.rejected_for_admins": {
        "title": "Join request declined",
        "target": "trip_members",
        "id_key": "requestId",
        "admin_only": True,
    },
    "join.member.joined": {
        "title": "Member joined",
        "target": "trip_members",
        "id_key": "membershipChangeId",
        "admin_only": True,
    },
}

_ACTIVE_EVENT_STATUSES = ("pending", "waiting", "processing")
_LEASE_SECONDS = 120
_RECEIPT_DELAY_SECONDS = 15 * 60
_RECEIPT_RETRY_SECONDS = 5 * 60
_MAX_ATTEMPTS = 8
_MAX_AGE = timedelta(hours=24)
_RETRY_DELAYS = (60, 5 * 60, 15 * 60, 60 * 60, 6 * 60 * 60)
_RETRYABLE_TICKET_ERRORS = {
    "MessageRateExceeded",
    "InvalidCredentials",
    "MismatchSenderId",
}

_dispatcher_task: Optional[asyncio.Task] = None
_dispatcher_stop: Optional[asyncio.Event] = None


def recipient_user_ids(trip: dict, actor_user_id: str) -> list[str]:
    """Return current linked accounts, once each, preserving trip order and excluding the actor."""
    seen: set[str] = set()
    recipients: list[str] = []
    for raw_user_id in trip.get("user_ids", []):
        if raw_user_id is None:
            continue
        user_id = str(raw_user_id).strip()
        if not user_id or user_id == actor_user_id or user_id in seen:
            continue
        seen.add(user_id)
        recipients.append(user_id)
    return recipients


def _join_admin_recipients(trip: dict, actor_user_id: str) -> list[str]:
    admins = {trip.get("owner_id"), *(trip.get("admin_ids") or [])}
    return [uid for uid in recipient_user_ids(trip, actor_user_id) if uid in admins]


def notification_event_key(event_type: str, source_id: str) -> str:
    """Return the stable deduplication key for one committed business event."""
    return f"{event_type}:{source_id}"


def notification_label(value: Any, max_length: int) -> Optional[str]:
    """Return a compact, single-line, bounded notification label."""
    if not isinstance(value, str):
        return None
    clean = re.sub(r"\s+", " ", value).strip()
    if not clean:
        return None
    if len(clean) > max_length:
        return clean[:max_length - 1].rstrip() + "…"
    return clean


def notification_trip_name(value: Any) -> Optional[str]:
    """Return a compact trip label suitable for Android notification chrome."""
    return notification_label(value, TRIP_NAME_MAX_LENGTH)


def canonical_notification_amount(value: Any) -> Optional[str]:
    """Return bounded exact decimal text, preserving legacy fractional evidence when present."""
    if isinstance(value, bool):
        return None
    try:
        if hasattr(value, "to_decimal"):
            value = value.to_decimal()
        parsed = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    except (InvalidOperation, TypeError, ValueError):
        return None
    if not parsed.is_finite() or parsed <= 0:
        return None
    canonical = format(parsed, "f")
    return canonical if len(canonical) <= NOTIFICATION_AMOUNT_MAX_LENGTH else None


def canonical_notification_currency(value: Any) -> Optional[str]:
    if not isinstance(value, str):
        return None
    code = value.strip().upper()
    return code if code in CURRENCY_SYMBOLS else None


def format_notification_money(amount: Any, currency: Any) -> Optional[str]:
    """Format a canonical major-unit amount with grouping and the app's currency symbol."""
    canonical_amount = canonical_notification_amount(amount)
    canonical_currency = canonical_notification_currency(currency)
    if canonical_amount is None or canonical_currency is None:
        return None
    grouped = format(Decimal(canonical_amount), ",f")
    return f"{CURRENCY_SYMBOLS[canonical_currency]}{grouped}"


def classify_payment_notification(amount: Any, payable: Any, tolerance: Any) -> Optional[str]:
    """Classify one payment only against its pre-payment payer-to-recipient payable."""
    try:
        paid = Decimal(str(amount))
        due = Decimal(str(payable))
        allowed_tolerance = Decimal(str(tolerance))
    except (InvalidOperation, TypeError, ValueError):
        return None
    if not all(value.is_finite() for value in (paid, due, allowed_tolerance)):
        return None
    if paid <= 0 or due <= 0 or allowed_tolerance < 0:
        return None
    return "settled" if paid + allowed_tolerance >= due else "partial"


def _notification_body(event: dict) -> str:
    trip_name = notification_trip_name(event.get("trip_name")) or TRIP_NAME_FALLBACK
    if event.get("event_type") in _RICH_CONTEXT_EVENT_TYPES:
        return f"({trip_name})"
    return trip_name


def build_expo_message(event: dict, delivery: dict) -> dict:
    """Build an allowlisted payload with an action title and compact trip context."""
    definition = _EVENT_DEFINITIONS.get(event.get("event_type"))
    if not definition:
        raise ValueError("unsupported notification event type")
    title = definition["title"]
    event_type = event.get("event_type")
    if event_type == "chat.message.created":
        sender_name = notification_label(event.get("sender_name"), ACTOR_NAME_MAX_LENGTH)
        if sender_name == LEGACY_SERVICE_ACTIVITY_NAME:
            sender_name = SERVICE_DISPLAY_NAME
        if sender_name:
            title = f"Message from {sender_name}"
    elif event_type == "expense.created":
        actor_name = notification_label(event.get("actor_name"), ACTOR_NAME_MAX_LENGTH)
        if actor_name == LEGACY_SERVICE_ACTIVITY_NAME:
            actor_name = SERVICE_DISPLAY_NAME
        expense_heading = notification_label(
            event.get("expense_heading"), EXPENSE_HEADING_MAX_LENGTH,
        )
        if actor_name and expense_heading:
            title = f"{actor_name} added “{expense_heading}”"
    elif event_type in _PAYMENT_EVENT_TYPES:
        payer_name = notification_label(event.get("payer_name"), PARTY_NAME_MAX_LENGTH)
        recipient_name = notification_label(event.get("recipient_name"), PARTY_NAME_MAX_LENGTH)
        money = format_notification_money(event.get("amount"), event.get("currency"))
        classification = event.get("payment_classification")
        if (
            payer_name and recipient_name and money
            and classification in PAYMENT_CLASSIFICATIONS
        ):
            if classification == "partial":
                title = f"{payer_name} partly paid {money} to {recipient_name}"
            else:
                title = f"{payer_name} settled {money} to {recipient_name}"
    if event.get("payment_method") in {"cash", "bank"} and event["event_type"].startswith("payment_attempt."):
        title = {"payment_attempt.confirmation_requested": "Confirm a reported payment",
                 "payment_attempt.confirmed": "Payment receipt confirmed",
                 "payment_attempt.not_received": "Payment receipt needs review"}.get(event["event_type"], title)
    if event.get("event_id") and event_type == "payment_attempt.confirmed":
        title = "Payment receipt confirmed"
    source_id = event["source_id"]
    data = {
        "payloadVersion": 2 if event.get("event_id") else 1,
        "eventKey": event["event_key"],
        "eventType": event["event_type"],
        "tripId": event["trip_id"],
        "target": definition["target"],
        "sourceId": source_id,
        definition["id_key"]: source_id,
    }
    if event.get("event_id"):
        data["eventId"] = event["event_id"]
    message = {
        "to": delivery["token"],
        "title": title,
        "sound": "default",
        "channelId": PUSH_CHANNEL_ID,
        "priority": "high",
        "data": data,
    }
    if event_type.startswith("join."):
        separator = " · "
        group = notification_label(event.get("trip_name"), JOIN_TITLE_MAX_LENGTH - len(title + separator))
        if group:
            message["title"] = f"{title}{separator}{group}"
    else:
        message["body"] = _notification_body(event)
    return message


async def enqueue_notification_event(
    *,
    event_type: str,
    source_id: str,
    trip_id: str,
    actor_user_id: str,
    recipient_user_ids_override: Optional[list[str]] = None,
    sender_name: Optional[str] = None,
    actor_name: Optional[str] = None,
    expense_heading: Optional[str] = None,
    payer_name: Optional[str] = None,
    recipient_name: Optional[str] = None,
    amount: Any = None,
    currency: Optional[str] = None,
    payment_classification: Optional[str] = None,
    background_tasks: Any = None,
    session=None,
    event_id: Optional[str] = None,
    payment_method: Optional[str] = None,
) -> bool:
    """Persist one event; session-bound inserts fail atomically with the business operation."""
    # Reviewed reports may have several durable actions against the same attempt.
    # Keep deduplication tied to the action and navigation tied to the attempt.
    stable_event_key = notification_event_key(event_type, event_id or source_id)
    if not PUSH_NOTIFICATIONS_ENABLED:
        logger.info(
            "push.event_skipped event_key=%s event_type=%s trip_id=%s reason=disabled",
            stable_event_key, event_type, trip_id,
        )
        return False
    definition = _EVENT_DEFINITIONS.get(event_type)
    if not definition:
        logger.error(
            "push.event_rejected event_key=%s event_type=%s trip_id=%s reason=invalid_type",
            stable_event_key, event_type, trip_id,
        )
        return False

    timestamp = now_utc()
    explicit_recipients = None
    if not definition.get("admin_only") and recipient_user_ids_override is not None:
        explicit_recipients = list(dict.fromkeys(
            str(uid).strip() for uid in recipient_user_ids_override
            if uid and str(uid).strip() != actor_user_id
        ))
    document = {
        "event_key": stable_event_key,
        "event_type": event_type,
        "source_id": source_id,
        "trip_id": trip_id,
        # Filled from the authoritative trip during delivery preparation. Keeping the snapshot in
        # the outbox makes retries use the same concise supporting line without logging the name.
        "trip_name": None,
        "actor_user_id": actor_user_id,
        # Explicit audiences come from authoritative workflow records. Admin-only join event
        # audiences are resolved from the live group at delivery time.
        "recipient_user_ids": explicit_recipients,
        "target": definition["target"],
        "status": "pending",
        "attempts": 0,
        "next_attempt_at": timestamp,
        "lease_until": None,
        "delivery_snapshot_at": None,
        "deliveries": [],
        "last_error": None,
        "created_at": timestamp,
        "updated_at": timestamp,
        "completed_at": None,
    }
    if event_id:
        document["event_id"] = event_id
    if payment_method in {"upi", "cash", "bank"}:
        document["payment_method"] = payment_method
    if event_type == "chat.message.created":
        clean_sender_name = notification_label(sender_name, ACTOR_NAME_MAX_LENGTH)
        if clean_sender_name:
            document["sender_name"] = clean_sender_name
    elif event_type == "expense.created":
        clean_actor_name = notification_label(actor_name, ACTOR_NAME_MAX_LENGTH)
        clean_expense_heading = notification_label(
            expense_heading, EXPENSE_HEADING_MAX_LENGTH,
        )
        if clean_actor_name:
            document["actor_name"] = clean_actor_name
        if clean_expense_heading:
            document["expense_heading"] = clean_expense_heading
    elif event_type in _PAYMENT_EVENT_TYPES:
        clean_payer_name = notification_label(payer_name, PARTY_NAME_MAX_LENGTH)
        clean_recipient_name = notification_label(recipient_name, PARTY_NAME_MAX_LENGTH)
        clean_amount = canonical_notification_amount(amount)
        clean_currency = canonical_notification_currency(currency)
        clean_classification = (
            payment_classification
            if payment_classification in PAYMENT_CLASSIFICATIONS
            else None
        )
        if clean_payer_name:
            document["payer_name"] = clean_payer_name
        if clean_recipient_name:
            document["recipient_name"] = clean_recipient_name
        if clean_amount:
            document["amount"] = clean_amount
        if clean_currency:
            document["currency"] = clean_currency
        if clean_classification:
            document["payment_classification"] = clean_classification
    if session is not None:
        await db.notification_outbox.insert_one(document, session=session)
        return True

    inserted = False
    for attempt in range(1, 4):
        try:
            await db.notification_outbox.insert_one(document)
            inserted = True
            break
        except DuplicateKeyError:
            # A retry of the originating API call must not fan out a second notification.
            break
        except Exception as exc:
            if attempt == 3:
                logger.error(
                    "push.event_enqueue_failed event_key=%s event_type=%s trip_id=%s "
                    "attempt=%s error_type=%s",
                    stable_event_key, event_type, trip_id, attempt, type(exc).__name__,
                )
                return False
            logger.warning(
                "push.event_enqueue_retry event_key=%s event_type=%s trip_id=%s "
                "attempt=%s error_type=%s",
                stable_event_key, event_type, trip_id, attempt, type(exc).__name__,
            )
            await asyncio.sleep(0.05 * attempt)

    logger.info(
        "push.event_enqueued event_key=%s event_type=%s trip_id=%s inserted=%s",
        stable_event_key, event_type, trip_id, inserted,
    )

    if background_tasks is not None:
        try:
            background_tasks.add_task(dispatch_outbox_event, stable_event_key)
        except Exception as exc:
            logger.error(
                "push.event_schedule_failed event_key=%s event_type=%s trip_id=%s "
                "error_type=%s",
                stable_event_key, event_type, trip_id, type(exc).__name__,
            )
    return inserted


async def enqueue_financial_event(
    *,
    event_key: str,
    event_type: str,
    source_id: str,
    trip_id: str,
    actor_user_id: str,
    target: str,
    background_tasks: Any = None,
) -> bool:
    """Backward-compatible wrapper for callers deployed with the original internal contract."""
    definition = _EVENT_DEFINITIONS.get(event_type)
    if not definition or event_key != notification_event_key(event_type, source_id) \
            or target != definition["target"]:
        logger.error(
            "push.event_rejected event_key=%s event_type=%s trip_id=%s reason=contract_mismatch",
            event_key, event_type, trip_id,
        )
        return False
    return await enqueue_notification_event(
        event_type=event_type,
        source_id=source_id,
        trip_id=trip_id,
        actor_user_id=actor_user_id,
        background_tasks=background_tasks,
    )


async def _expo_post(url: str, payload: Any) -> tuple[int, Any]:
    headers = {
        "Accept": "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
    }
    if EXPO_PUSH_ACCESS_TOKEN:
        headers["Authorization"] = f"Bearer {EXPO_PUSH_ACCESS_TOKEN}"
    async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:
        response = await client.post(url, json=payload, headers=headers)
    try:
        body = response.json()
    except ValueError:
        body = None
    return response.status_code, body


def _aware(value: Any, fallback: datetime) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return fallback


def _is_expired(attempts: int, started_at: Any, timestamp: datetime) -> bool:
    return attempts >= _MAX_ATTEMPTS or timestamp - _aware(started_at, timestamp) >= _MAX_AGE


def _retry_delay(attempts: int) -> int:
    index = max(0, min(attempts - 1, len(_RETRY_DELAYS) - 1))
    return _RETRY_DELAYS[index]


def _retry_delivery(delivery: dict, code: str, event: dict, timestamp: datetime) -> None:
    delivery["last_error"] = code[:120]
    if _is_expired(delivery.get("attempts", 0), event.get("created_at"), timestamp):
        delivery["status"] = "dead"
        delivery["next_attempt_at"] = None
        return
    delivery["status"] = "retry"
    delivery["next_attempt_at"] = timestamp + timedelta(
        seconds=_retry_delay(delivery.get("attempts", 1)),
    )


def _retry_receipt(delivery: dict, code: str, timestamp: datetime) -> None:
    delivery["last_error"] = code[:120]
    receipt_attempts = delivery.get("receipt_attempts", 0)
    if _is_expired(receipt_attempts, delivery.get("ticketed_at"), timestamp):
        # Expo accepted the message but never returned a terminal receipt. Preserve that distinction
        # instead of incorrectly claiming either delivery or failure.
        delivery["status"] = "receipt_unavailable"
        delivery["receipt_check_at"] = None
        return
    delivery["status"] = "ticketed"
    delivery["receipt_check_at"] = timestamp + timedelta(seconds=_RECEIPT_RETRY_SECONDS)


async def _deactivate_delivery_device(delivery: dict) -> None:
    await db.push_devices.update_one(
        {
            "installation_id": delivery["installation_id"],
            "token": delivery["token"],
            "active": True,
        },
        {"$set": {
            "active": False,
            "disabled_reason": "device_not_registered",
            "updated_at": now_utc(),
        }},
    )
    logger.info(
        "push.device_deactivated installation_id=%s reason=device_not_registered",
        delivery["installation_id"],
    )


async def _prepare_deliveries(event: dict, timestamp: datetime) -> bool:
    if event.get("delivery_snapshot_at") is not None:
        return True

    trip = await db.trips.find_one(
        {"id": event["trip_id"]}, {"_id": 0, "user_ids": 1, "name": 1, "owner_id": 1, "admin_ids": 1},
    )
    if not trip:
        await db.notification_outbox.update_one(
            {"event_key": event["event_key"]},
            {"$set": {
                "status": "dead",
                "last_error": "trip_missing",
                "lease_until": None,
                "completed_at": timestamp,
                "updated_at": timestamp,
            }},
        )
        logger.warning(
            "push.delivery_snapshot_failed event_key=%s event_type=%s trip_id=%s "
            "reason=trip_missing",
            event["event_key"], event.get("event_type"), event["trip_id"],
        )
        return False

    explicit_recipients = event.get("recipient_user_ids")
    actor_user_id = event.get("actor_user_id")
    definition = _EVENT_DEFINITIONS[event["event_type"]]
    if definition.get("admin_only"):
        recipients = _join_admin_recipients(trip, actor_user_id or "")
    elif event["event_type"].startswith("join.") or isinstance(explicit_recipients, list):
        recipients = [uid for uid in (explicit_recipients or []) if uid and uid != actor_user_id]
    else:
        recipients = recipient_user_ids(trip, actor_user_id or "")
    devices: list[dict] = []
    if recipients:
        cursor = db.push_devices.find(
            {"user_id": {"$in": recipients}, "active": True, "platform": "android"},
            {"_id": 0},
        )
        devices = await cursor.to_list(length=5000)

    deliveries = []
    seen_tokens: set[str] = set()
    for device in devices:
        token = device.get("token")
        installation = device.get("installation_id")
        if not token or not installation or token in seen_tokens:
            continue
        seen_tokens.add(token)
        deliveries.append({
            "installation_id": installation,
            "user_id": device.get("user_id"),
            "token": token,
            "status": "pending",
            "attempts": 0,
            "receipt_attempts": 0,
            "ticket_id": None,
            "ticketed_at": None,
            "receipt_check_at": None,
            "next_attempt_at": timestamp,
            "last_error": None,
        })

    event["deliveries"] = deliveries
    event["trip_name"] = (
        notification_label(trip.get("name"), JOIN_TITLE_MAX_LENGTH)
        if event["event_type"].startswith("join.") else notification_trip_name(trip.get("name"))
    )
    event["delivery_snapshot_at"] = timestamp
    await db.notification_outbox.update_one(
        {"event_key": event["event_key"]},
        {"$set": {
            "deliveries": deliveries,
            "trip_name": event["trip_name"],
            "delivery_snapshot_at": timestamp,
            "updated_at": timestamp,
        }},
    )
    logger.info(
        "push.delivery_snapshot event_key=%s event_type=%s trip_id=%s "
        "recipient_count=%s device_count=%s",
        event["event_key"], event.get("event_type"), event["trip_id"],
        len(recipients), len(deliveries),
    )
    return True


async def _handle_ticket(
    event: dict,
    delivery: dict,
    ticket: Any,
    timestamp: datetime,
) -> None:
    if not isinstance(ticket, dict):
        _retry_delivery(delivery, "malformed_expo_ticket", event, timestamp)
        return
    if ticket.get("status") == "ok" and isinstance(ticket.get("id"), str):
        delivery.update({
            "status": "ticketed",
            "ticket_id": ticket["id"],
            "ticketed_at": timestamp,
            "receipt_check_at": timestamp + timedelta(seconds=_RECEIPT_DELAY_SECONDS),
            "next_attempt_at": None,
            "last_error": None,
        })
        return

    details = ticket.get("details") if isinstance(ticket.get("details"), dict) else {}
    error_code = details.get("error")
    if error_code == "DeviceNotRegistered":
        delivery.update({"status": "dead", "next_attempt_at": None,
                         "last_error": "DeviceNotRegistered"})
        await _deactivate_delivery_device(delivery)
    elif error_code in _RETRYABLE_TICKET_ERRORS or not error_code:
        _retry_delivery(delivery, error_code or "expo_ticket_error", event, timestamp)
    else:
        delivery.update({"status": "dead", "next_attempt_at": None,
                         "last_error": str(error_code)[:120]})


async def _persist_delivery_state(event: dict, timestamp: datetime) -> None:
    """Narrow the crash window between an Expo response and the event-level finalization."""
    await db.notification_outbox.update_one(
        {"event_key": event["event_key"]},
        {"$set": {"deliveries": event.get("deliveries", []), "updated_at": timestamp}},
    )


async def _recheck_join_deliveries(event: dict, due: list[dict]) -> list[dict]:
    event_type = event["event_type"]
    trip = await db.trips.find_one(
        {"id": event["trip_id"]}, {"_id": 0, "user_ids": 1, "owner_id": 1, "admin_ids": 1},
    )
    recipients: set[str] = set()
    if trip:
        if _EVENT_DEFINITIONS[event_type].get("admin_only"):
            recipients.update(_join_admin_recipients(trip, event.get("actor_user_id") or ""))
        else:
            recipients.update(event.get("recipient_user_ids") or [])
            if event_type == "join.request.approved":
                recipients.intersection_update(trip.get("user_ids", []))

    bindings = [
        {key: delivery[key] for key in ("installation_id", "user_id", "token")}
        for delivery in due if delivery.get("user_id") in recipients
    ]
    active = set()
    if bindings:
        rows = await db.push_devices.find(
            {"active": True, "platform": "android", "$or": bindings},
            {"_id": 0, "installation_id": 1, "user_id": 1, "token": 1},
        ).to_list(length=len(bindings))
        active = {(row["installation_id"], row["user_id"], row["token"]) for row in rows}

    permitted = []
    for delivery in due:
        if (delivery["installation_id"], delivery.get("user_id"), delivery["token"]) in active:
            permitted.append(delivery)
        else:
            delivery.update({"status": "dead", "last_error": "join_delivery_no_longer_eligible",
                             "next_attempt_at": None})
    return permitted


async def _send_due_deliveries(event: dict, timestamp: datetime) -> None:
    deliveries = event.get("deliveries", [])
    due = [
        delivery for delivery in deliveries
        if delivery.get("status") in ("pending", "retry")
        and _aware(delivery.get("next_attempt_at"), timestamp) <= timestamp
    ][:100]
    if not due:
        return

    if event["event_type"].startswith("join."):
        permitted = await _recheck_join_deliveries(event, due)
        if len(permitted) != len(due):
            await _persist_delivery_state(event, timestamp)
        due = permitted
        if not due:
            return
    elif event.get("event_type") == "chat.message.created":
        from services.community_safety import chat_recipient_allowed

        trip = await db.trips.find_one({"id": event["trip_id"]}, {"_id": 0, "user_ids": 1})
        member_ids = set((trip or {}).get("user_ids", []))
        permitted = []
        for delivery in due:
            user_id = delivery["user_id"]
            if user_id in member_ids and await chat_recipient_allowed(db, user_id):
                permitted.append(delivery)
            else:
                delivery.update({"status": "dead", "last_error": "community_access_restricted",
                                 "next_attempt_at": None})
        due = permitted
        if not due:
            await _persist_delivery_state(event, timestamp)
            return

    for delivery in due:
        delivery["attempts"] = delivery.get("attempts", 0) + 1
    messages = [build_expo_message(event, delivery) for delivery in due]
    logger.info(
        "push.dispatch_started event_key=%s event_type=%s trip_id=%s delivery_count=%s",
        event["event_key"], event.get("event_type"), event["trip_id"], len(due),
    )
    try:
        status_code, response = await _expo_post(EXPO_SEND_URL, messages)
    except Exception as exc:
        code = f"push_request_{type(exc).__name__}"
        for delivery in due:
            _retry_delivery(delivery, code, event, timestamp)
        await _persist_delivery_state(event, timestamp)
        logger.warning(
            "push.dispatch_retry event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=%s",
            event["event_key"], event.get("event_type"), event["trip_id"], len(due), code,
        )
        return

    if status_code == 429 or status_code >= 500 or status_code in (401, 403):
        for delivery in due:
            _retry_delivery(delivery, f"expo_http_{status_code}", event, timestamp)
        await _persist_delivery_state(event, timestamp)
        logger.warning(
            "push.dispatch_retry event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=expo_http_%s",
            event["event_key"], event.get("event_type"), event["trip_id"],
            len(due), status_code,
        )
        return
    if status_code >= 400:
        for delivery in due:
            delivery.update({"status": "dead", "next_attempt_at": None,
                             "last_error": f"expo_http_{status_code}"})
        await _persist_delivery_state(event, timestamp)
        logger.error(
            "push.dispatch_rejected event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=expo_http_%s",
            event["event_key"], event.get("event_type"), event["trip_id"],
            len(due), status_code,
        )
        return

    tickets = response.get("data") if isinstance(response, dict) else None
    if not isinstance(tickets, list) or len(tickets) != len(due):
        for delivery in due:
            _retry_delivery(delivery, "malformed_expo_response", event, timestamp)
        await _persist_delivery_state(event, timestamp)
        logger.warning(
            "push.dispatch_retry event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=malformed_expo_response",
            event["event_key"], event.get("event_type"), event["trip_id"], len(due),
        )
        return
    for delivery, ticket in zip(due, tickets):
        await _handle_ticket(event, delivery, ticket, timestamp)
    await _persist_delivery_state(event, timestamp)
    status_counts: dict[str, int] = {}
    for delivery in due:
        status = str(delivery.get("status", "unknown"))
        status_counts[status] = status_counts.get(status, 0) + 1
    logger.info(
        "push.dispatch_ticketed event_key=%s event_type=%s trip_id=%s statuses=%s",
        event["event_key"], event.get("event_type"), event["trip_id"], status_counts,
    )


async def _handle_receipt(delivery: dict, receipt: Any, timestamp: datetime) -> None:
    if not isinstance(receipt, dict):
        _retry_receipt(delivery, "malformed_expo_receipt", timestamp)
        return
    if receipt.get("status") == "ok":
        delivery.update({
            "status": "receipt_ok",
            "receipt_check_at": None,
            "last_error": None,
        })
        return

    details = receipt.get("details") if isinstance(receipt.get("details"), dict) else {}
    error_code = details.get("error")
    if error_code == "DeviceNotRegistered":
        delivery.update({"status": "dead", "receipt_check_at": None,
                         "last_error": "DeviceNotRegistered"})
        await _deactivate_delivery_device(delivery)
    elif error_code in _RETRYABLE_TICKET_ERRORS or not error_code:
        _retry_receipt(delivery, error_code or "expo_receipt_error", timestamp)
    else:
        delivery.update({"status": "dead", "receipt_check_at": None,
                         "last_error": str(error_code)[:120]})


async def _poll_due_receipts(event: dict, timestamp: datetime) -> None:
    deliveries = event.get("deliveries", [])
    due = [
        delivery for delivery in deliveries
        if delivery.get("status") == "ticketed"
        and _aware(delivery.get("receipt_check_at"), timestamp) <= timestamp
        and delivery.get("ticket_id")
    ][:100]
    if not due:
        return

    for delivery in due:
        delivery["receipt_attempts"] = delivery.get("receipt_attempts", 0) + 1
    ticket_ids = [delivery["ticket_id"] for delivery in due]
    try:
        status_code, response = await _expo_post(EXPO_RECEIPTS_URL, {"ids": ticket_ids})
    except Exception as exc:
        code = f"receipt_request_{type(exc).__name__}"
        for delivery in due:
            _retry_receipt(delivery, code, timestamp)
        await _persist_delivery_state(event, timestamp)
        logger.warning(
            "push.receipt_retry event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=%s",
            event["event_key"], event.get("event_type"), event["trip_id"], len(due), code,
        )
        return

    if status_code == 429 or status_code >= 500 or status_code in (401, 403):
        for delivery in due:
            _retry_receipt(delivery, f"expo_receipt_http_{status_code}", timestamp)
        await _persist_delivery_state(event, timestamp)
        logger.warning(
            "push.receipt_retry event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=expo_http_%s",
            event["event_key"], event.get("event_type"), event["trip_id"],
            len(due), status_code,
        )
        return
    if status_code >= 400:
        for delivery in due:
            delivery.update({"status": "dead", "receipt_check_at": None,
                             "last_error": f"expo_receipt_http_{status_code}"})
        await _persist_delivery_state(event, timestamp)
        logger.error(
            "push.receipt_rejected event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=expo_http_%s",
            event["event_key"], event.get("event_type"), event["trip_id"],
            len(due), status_code,
        )
        return

    receipts = response.get("data") if isinstance(response, dict) else None
    if not isinstance(receipts, dict):
        for delivery in due:
            _retry_receipt(delivery, "malformed_expo_receipts_response", timestamp)
        await _persist_delivery_state(event, timestamp)
        logger.warning(
            "push.receipt_retry event_key=%s event_type=%s trip_id=%s delivery_count=%s "
            "reason=malformed_expo_response",
            event["event_key"], event.get("event_type"), event["trip_id"], len(due),
        )
        return
    for delivery in due:
        receipt = receipts.get(delivery["ticket_id"])
        if receipt is None:
            _retry_receipt(delivery, "expo_receipt_not_ready", timestamp)
        else:
            await _handle_receipt(delivery, receipt, timestamp)
    await _persist_delivery_state(event, timestamp)
    status_counts: dict[str, int] = {}
    for delivery in due:
        status = str(delivery.get("status", "unknown"))
        status_counts[status] = status_counts.get(status, 0) + 1
    logger.info(
        "push.receipts_checked event_key=%s event_type=%s trip_id=%s statuses=%s",
        event["event_key"], event.get("event_type"), event["trip_id"], status_counts,
    )


async def _finalize_event(event: dict, timestamp: datetime) -> None:
    deliveries = event.get("deliveries", [])
    next_actions: list[datetime] = []
    for delivery in deliveries:
        if delivery.get("status") in ("pending", "retry"):
            next_actions.append(_aware(delivery.get("next_attempt_at"), timestamp))
        elif delivery.get("status") == "ticketed":
            next_actions.append(_aware(delivery.get("receipt_check_at"), timestamp))

    if next_actions:
        status = "waiting"
        next_attempt_at: Optional[datetime] = min(next_actions)
        completed_at = None
        last_error = None
    else:
        all_failed = bool(deliveries) and all(
            delivery.get("status") == "dead" for delivery in deliveries
        )
        status = "dead" if all_failed else "complete"
        next_attempt_at = None
        completed_at = timestamp
        last_error = "all_deliveries_failed" if all_failed else None

    event.update({
        "status": status,
        "next_attempt_at": next_attempt_at,
        "lease_until": None,
        "completed_at": completed_at,
        "last_error": last_error,
        "updated_at": timestamp,
    })
    await db.notification_outbox.update_one(
        {"event_key": event["event_key"]},
        {"$set": {
            "deliveries": deliveries,
            "status": status,
            "next_attempt_at": next_attempt_at,
            "lease_until": None,
            "completed_at": completed_at,
            "last_error": last_error,
            "updated_at": timestamp,
        }},
    )
    logger.info(
        "push.event_state event_key=%s event_type=%s trip_id=%s status=%s "
        "delivery_count=%s last_error=%s",
        event["event_key"], event.get("event_type"), event["trip_id"], status,
        len(deliveries), last_error,
    )


async def _claim_due_event(event_key: Optional[str] = None) -> Optional[dict]:
    timestamp = now_utc()
    query: dict[str, Any] = {
        "status": {"$in": list(_ACTIVE_EVENT_STATUSES)},
        "next_attempt_at": {"$lte": timestamp},
        "$or": [
            {"lease_until": None},
            {"lease_until": {"$exists": False}},
            {"lease_until": {"$lte": timestamp}},
        ],
    }
    if event_key is not None:
        query["event_key"] = event_key
    return await db.notification_outbox.find_one_and_update(
        query,
        {"$set": {
            "status": "processing",
            "lease_until": timestamp + timedelta(seconds=_LEASE_SECONDS),
            "updated_at": timestamp,
        }, "$inc": {"attempts": 1}},
        sort=[("next_attempt_at", 1)],
        return_document=ReturnDocument.AFTER,
    )


async def _process_claimed_event(event: dict) -> None:
    timestamp = now_utc()
    if not await _prepare_deliveries(event, timestamp):
        return
    await _poll_due_receipts(event, timestamp)
    await _send_due_deliveries(event, timestamp)
    await _finalize_event(event, timestamp)


async def dispatch_outbox_event(event_key: str) -> bool:
    """Best-effort immediate dispatch for a just-committed outbox event."""
    if not PUSH_NOTIFICATIONS_ENABLED:
        return False
    event = await _claim_due_event(event_key)
    if not event:
        return False
    try:
        await _process_claimed_event(event)
    except Exception as exc:
        # Leave the processing lease intact. The durable loop will reclaim it after expiry.
        logger.error(
            "Push event %s dispatch failed (%s)", event_key, type(exc).__name__,
        )
        return False
    return True


async def dispatch_due_notifications(limit: int = 20) -> int:
    """Drain up to ``limit`` due outbox claims, including receipt work and expired leases."""
    if not PUSH_NOTIFICATIONS_ENABLED:
        return 0
    processed = 0
    for _ in range(limit):
        event = await _claim_due_event()
        if not event:
            break
        try:
            await _process_claimed_event(event)
        except Exception as exc:
            logger.error(
                "Push outbox dispatch failed for event %s (%s)",
                event.get("event_key", "unknown"), type(exc).__name__,
            )
        processed += 1
    return processed


async def _dispatcher_loop(stop_event: asyncio.Event) -> None:
    while not stop_event.is_set():
        try:
            processed = await dispatch_due_notifications()
        except Exception as exc:
            logger.error("Push dispatcher loop failed (%s)", type(exc).__name__)
            processed = 0
        timeout = 1 if processed >= 20 else 30
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=timeout)
        except asyncio.TimeoutError:
            pass


async def start_push_dispatcher() -> None:
    global _dispatcher_task, _dispatcher_stop
    if not PUSH_NOTIFICATIONS_ENABLED:
        logger.info(
            "push.dispatcher_config enabled=false expo_access_token_configured=%s",
            bool(EXPO_PUSH_ACCESS_TOKEN),
        )
        return
    if _dispatcher_task and not _dispatcher_task.done():
        return
    logger.info(
        "push.dispatcher_config enabled=true expo_access_token_configured=%s",
        bool(EXPO_PUSH_ACCESS_TOKEN),
    )
    if not EXPO_PUSH_ACCESS_TOKEN:
        logger.warning(
            "Push notifications are enabled without EXPO_PUSH_ACCESS_TOKEN; "
            "Expo enhanced push security must remain disabled until it is configured."
        )
    _dispatcher_stop = asyncio.Event()
    _dispatcher_task = asyncio.create_task(
        _dispatcher_loop(_dispatcher_stop), name="push-notification-dispatcher",
    )
    logger.info("Push notification dispatcher started")


async def stop_push_dispatcher() -> None:
    global _dispatcher_task, _dispatcher_stop
    if not _dispatcher_task:
        return
    if _dispatcher_stop:
        _dispatcher_stop.set()
    try:
        await _dispatcher_task
    finally:
        _dispatcher_task = None
        _dispatcher_stop = None
