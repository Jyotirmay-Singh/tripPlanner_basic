from typing import Optional

from fastapi import Depends, HTTPException, Header

from database import db
from services.invites import TRIP_PUBLIC_PROJECTION
from utils.display_names import account_display_name
from utils.permissions import role_of, can_record_payment, can_modify_expense, is_super_admin, viewer_id
from utils.security import decode_token, validate_session


async def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Not authenticated")
    payload = decode_token(authorization[7:])
    # Keep excluding the retired hash defensively while every deployment completes its cleanup.
    user = await db.users.find_one(
        {"id": payload["sub"]}, {"_id": 0, "password_hash": 0, "pin_hash": 0}
    )
    if not user:
        raise HTTPException(401, "User not found")
    validate_session(payload, user)
    user["is_super_admin"] = is_super_admin(user)
    if "name" in user:
        user["name"] = account_display_name(user)
    return user


async def require_super_admin(user=Depends(get_current_user)) -> dict:
    if not is_super_admin(user):
        raise HTTPException(403, "You don’t have permission to access this area.")
    return user


async def require_community_account(user=Depends(get_current_user)) -> None:
    from services.community_safety import require_community_access
    await require_community_access(db, user, "account")


async def _trip_or_404(trip_id: str, viewer, *, include_invite_history: bool = False) -> dict:
    projection = {"_id": 0} if include_invite_history else TRIP_PUBLIC_PROJECTION
    trip = await db.trips.find_one({"id": trip_id}, projection)
    if not trip:
        raise HTTPException(404, "Group not found")
    user_id = viewer_id(viewer)
    if not is_super_admin(viewer) and user_id not in trip.get("user_ids", []):
        raise HTTPException(403, "Not a member of this group")
    trip.setdefault("simplify_debts", True)
    return trip


def is_trip_admin(trip: dict, viewer) -> bool:
    # Owner is always seeded into admin_ids; role_of treats owner as admin-or-above.
    return role_of(trip, viewer) in ("super_admin", "owner", "admin")


async def _trip_admin_or_403(trip_id: str, viewer) -> dict:
    trip = await _trip_or_404(trip_id, viewer)
    if not is_trip_admin(trip, viewer):
        raise HTTPException(403, "You don’t have permission to make this change.")
    return trip


async def _trip_owner_or_403(
    trip_id: str, viewer, *, denial_message: str = "You don’t have permission to perform this action."
) -> dict:
    trip = await _trip_or_404(trip_id, viewer)
    if role_of(trip, viewer) not in ("super_admin", "owner"):
        raise HTTPException(403, denial_message)
    return trip


async def _expense_or_404(trip_id: str, expense_id: str) -> dict:
    expense = await db.expenses.find_one({"id": expense_id, "trip_id": trip_id}, {"_id": 0})
    if not expense:
        raise HTTPException(404, "Expense not found")
    return expense


async def _expense_modify_or_403(trip_id: str, expense_id: str, viewer) -> tuple[dict, dict]:
    trip = await _trip_or_404(trip_id, viewer)
    expense = await _expense_or_404(trip_id, expense_id)
    if not can_modify_expense(trip, expense, viewer):
        raise HTTPException(403, "You don’t have permission to change this transaction.")
    return trip, expense


def can_mark_settlement_paid(trip: dict, settlement: dict, viewer) -> bool:
    # Phase 10: a settlement may be flipped pending->paid only by a trip admin (owner is always
    # seeded into admin_ids) or by the LENDER — the app user linked to the creditor member
    # (to_member_id). The lender is who actually knows the money arrived; this stops a borrower
    # from self-marking their own debt paid. Returns False for unmatched/missing ids.
    return can_record_payment(trip, settlement.get("to_member_id"), viewer)


async def _settlement_mark_paid_or_403(trip_id: str, settlement_id: str, viewer) -> tuple[dict, dict]:
    trip = await _trip_or_404(trip_id, viewer)
    settlement = await db.settlements.find_one({"id": settlement_id, "trip_id": trip_id}, {"_id": 0})
    if not settlement:
        raise HTTPException(404, "Settlement not found")
    if not can_mark_settlement_paid(trip, settlement, viewer):
        raise HTTPException(403, "You don’t have permission to mark this settlement as paid.")
    return trip, settlement


async def _payment_or_403(trip_id: str, payment_id: str, viewer) -> tuple[dict, dict]:
    # Phase 20: edit/delete guard for a recorded payment. Gated (via can_record_payment on the stored
    # doc's creditor member) to the RECEIVER or a trip admin — the payer can never touch it.
    trip = await _trip_or_404(trip_id, viewer)
    payment = await db.payments.find_one({"id": payment_id, "trip_id": trip_id}, {"_id": 0})
    if not payment:
        raise HTTPException(404, "Payment not found")
    if not can_record_payment(trip, payment.get("to_member_id"), viewer):
        raise HTTPException(403, "You don’t have permission to change this payment.")
    return trip, payment
