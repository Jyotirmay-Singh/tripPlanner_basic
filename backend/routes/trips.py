import logging

from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Body

from database import db
from services.settlement_write_guard import reject_legacy_write, activated
from models.financial_correction import CorrectionCreate
from services import financial_corrections
from models.trip import TripIn, TripUpdate, AdminGrant, OwnershipTransfer
from models.join import JoinRequest, JoinPreviewRequest
from utils.common import gen_id, gen_trip_code
from utils.date_rules import assert_valid_range, ensure_date_range
from utils.deps import get_current_user, _trip_or_404, _trip_admin_or_403, _trip_owner_or_403
from utils.email_rules import assert_gmail, normalize_email
from utils.permissions import can_change_debt_simplification, can_view, is_super_admin
from utils.members import (
    assert_unique_email_in_trip,
    assign_family_member_ids,
    find_own_stubs,
    find_own_sub_stub,
    member_has_financial_history,
    family_member_has_financial_history,
    padded_family_member_ids,
)
from services.chat_realtime import chat_connections
from services.join_requests import (
    active_request as active_join_request,
    cancel_pending_after_join,
    existing_people,
    request_payload as join_request_payload,
)
from services.invites import TRIP_PUBLIC_PROJECTION, record_invite_use, require_join_access, resolve_join_credential, revoke_trip_invites
from services.push_notifications import enqueue_notification_event
from services.admin_audit import record_admin_action
from services.receipts import delete_receipts_for_trip
from services.ledger_snapshot import load_ledger
from services.ledger_transactions import run_optional_transaction
from services.trip_deletion import TRIP_DELETION_FORBIDDEN, require_trip_deletion_allowed
from services.money_audit import record_money_normalizations
from services.trip_activity import (
    activity_timestamp,
    ensure_activity_payload,
    with_trip_activity,
)
from services.mobile_claims import (
    enrich_trip_mobile_numbers,
    release_trip_claims,
    reserve_linked_mobile,
    rollback_claim,
    sync_mobile_claim,
)
from utils.money_policy import (
    AmountRoundsToZeroError,
    amount_rounds_to_zero_detail,
    MONEY_POLICY_VERSION,
    normalization_change,
    whole_money,
)

router = APIRouter()
logger = logging.getLogger(__name__)


def _write_changed(result) -> bool:
    """Read Motor's UpdateResult while staying tolerant of lightweight route-test doubles."""
    modified_count = getattr(result, "modified_count", None)
    return modified_count > 0 if isinstance(modified_count, int) else True


def _validated_budget(value, currency: str):
    if value is None:
        return None
    try:
        return whole_money(value, label="Budget")
    except AmountRoundsToZeroError as exc:
        raise HTTPException(422, amount_rounds_to_zero_detail(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, {
            "code": "invalid_currency_amount",
            "message": str(exc),
            "currency": currency,
            "retryable": False,
        }) from exc


# ---------- Trips ----------
def _build_owner_member(body: TripIn, user) -> dict:
    """The creator's own member doc. Phase 26: individual (default, full back-compat) OR one member
    inside a family the creator sets up here. In the family case the creator's login email + account
    attach to a SINGLE member slot (self_index); the family entity itself carries NO email/user_id
    (emails identify a person, never a family)."""
    if body.self_kind == "family":
        names = [n.strip() for n in (body.family_members or []) if n and n.strip()]
        if not (body.family_name or "").strip():
            raise HTTPException(400, "Family name is required")
        if not names:
            raise HTTPException(400, "Add at least one family member")
        idx = body.self_index if body.self_index is not None else 0
        if idx < 0 or idx >= len(names):
            raise HTTPException(400, "self_index is out of range")
        emails = [None] * len(names)
        uids = [None] * len(names)
        emails[idx] = user["email"]
        uids[idx] = user["id"]
        return {
            "id": gen_id(), "name": body.family_name.strip(), "kind": "family",
            "family_members": names,
            "family_member_ids": assign_family_member_ids(names),
            "family_member_emails": emails,
            "family_member_user_ids": uids,
            "email": None, "user_id": None,
        }
    # Individual (default): the creator is a standalone member carrying their own login email/account.
    return {
        "id": gen_id(), "name": user["name"], "kind": "individual",
        "family_members": [], "email": user["email"], "user_id": user["id"],
    }


@router.post("/trips")
async def create_trip(body: TripIn, user=Depends(get_current_user)):
    # Dates are optional. Supplied calendar dates are normalized to 'YYYY-MM-DD', and a complete
    # range must still be chronological.
    start_date, end_date = assert_valid_range(body.start_date, body.end_date)
    tid = gen_id()
    code = gen_trip_code()
    while await db.trips.find_one({"code": code}):
        code = gen_trip_code()
    # Create the owner's member automatically. Phase 26: the creator declares whether they're a
    # standalone individual (default, legacy behavior) or ONE member inside a family they set up here.
    owner_member = _build_owner_member(body, user)
    currency = body.currency or "INR"
    budget = _validated_budget(body.budget, currency)
    budget_change = normalization_change("budget", body.budget, budget) \
        if body.budget is not None else None
    created_at = activity_timestamp()
    doc = {
        "id": tid, "code": code, "name": body.name,
        "start_date": start_date, "end_date": end_date,
        "budget": budget, "currency": currency,
        "simplify_debts": body.simplify_debts,
        "owner_id": user["id"], "creator_id": user["id"], "user_ids": [user["id"]],
        "admin_ids": [user["id"]],
        "members": [owner_member],
        "created_at": created_at,
        "last_activity_at": created_at,
        # Stable invitation links are derived from this counter; admins reset a link by advancing it.
        "invite_generation": 0,
        # Optimistic-concurrency counter for the payment-write guard (Phase 20 BUG-2 fix).
        "version": 0,
        "money_policy_version": MONEY_POLICY_VERSION,
    }
    await db.trips.insert_one(doc)
    doc.pop("_id", None)
    try:
        await sync_mobile_claim(doc, user)
    except Exception:
        # The trip has no externally-visible dependent rows yet, so creation can compensate cleanly.
        await db.trips.delete_one({"id": tid})
        raise
    await record_money_normalizations(
        [budget_change],
        actor_user_id=user["id"],
        trip_id=tid,
        resource_type="trip",
        resource_id=tid,
    )
    await record_admin_action(
        user, "trip.created", trip=doc, resource_type="trip", resource_id=tid,
        changed_fields=("name", "start_date", "end_date", "budget", "currency", "simplify_debts"),
    )
    return doc


@router.get("/trips")
async def list_trips(user=Depends(get_current_user)):
    cur = db.trips.find({"user_ids": user["id"], "admin_deletion_id": {"$exists": False}}, TRIP_PUBLIC_PROJECTION).sort([
        ("last_activity_at", -1), ("created_at", -1), ("id", -1),
    ])
    trips = await cur.to_list(None)
    for trip in trips:
        trip.setdefault("simplify_debts", True)
    return [ensure_activity_payload(ensure_date_range(t)) for t in trips]


@router.get("/trips/{trip_id}")
async def get_trip(trip_id: str, user=Depends(get_current_user)):
    trip = ensure_activity_payload(ensure_date_range(await _trip_or_404(trip_id, user)))
    trip.setdefault("simplify_debts", True)
    return await enrich_trip_mobile_numbers(trip)


@router.patch("/trips/{trip_id}")
async def update_trip(trip_id: str, body: TripUpdate, user=Depends(get_current_user)):
    # Step 23: editing trip settings is an Owner/Admin capability; a plain member is rejected.
    trip = await _trip_admin_or_403(trip_id, user)
    supplied = body.model_dump(exclude_unset=True)
    if "simplify_debts" in supplied and not can_change_debt_simplification(trip, user):
        raise HTTPException(403, "You don’t have permission to change debt simplification.")
    mode_changed = "simplify_debts" in supplied \
        and supplied["simplify_debts"] != trip.get("simplify_debts", True)
    # Explicit null clears an optional date; other null fields retain the legacy "no change"
    # behavior.
    updates = {
        k: v for k, v in supplied.items()
        if v is not None or k in {"start_date", "end_date"}
    }
    # The currency selected at creation is the trip's permanent accounting currency. Reject at the
    # API boundary as well as rendering it read-only in the client so older clients cannot mutate it.
    if "currency" in updates:
        if updates["currency"] != trip.get("currency", "INR"):
            raise HTTPException(409, "Official currency cannot be changed after group creation")
        updates.pop("currency")
    if "budget" in updates:
        submitted_budget = updates["budget"]
        updates["budget"] = _validated_budget(
            updates["budget"], trip.get("currency", "INR")
        )
        budget_change = normalization_change("budget", submitted_budget, updates["budget"])
    else:
        budget_change = None
    # If either date is changing, validate the resulting range against the existing values.
    if "start_date" in updates or "end_date" in updates:
        existing = ensure_date_range(dict(trip))
        new_start = updates.get("start_date", existing.get("start_date"))
        new_end = updates.get("end_date", existing.get("end_date"))
        normalized_start, normalized_end = assert_valid_range(new_start, new_end)
        if "start_date" in updates:
            updates["start_date"] = normalized_start
        if "end_date" in updates:
            updates["end_date"] = normalized_end
    modified = False
    if updates:
        query = {"id": trip_id}
        mutation = {"$set": updates}
        if "simplify_debts" in supplied:
            query["owner_id"] = user["id"]
        if "simplify_debts" in supplied:
            query["version"] = trip["version"] if "version" in trip else {"$exists": False}
        if mode_changed:
            mutation["$inc"] = {"version": 1}
        result = await db.trips.update_one(query, mutation)
        if getattr(result, "matched_count", None) == 0 or (mode_changed and not _write_changed(result)):
            raise HTTPException(409, "Group settings or balances changed. Refresh and try again.")
        modified = _write_changed(result)
    saved = ensure_activity_payload(
        ensure_date_range(await db.trips.find_one({"id": trip_id}, TRIP_PUBLIC_PROJECTION))
    )
    saved.setdefault("simplify_debts", True)
    if modified:
        await record_money_normalizations(
            [budget_change],
            actor_user_id=user["id"],
            trip_id=trip_id,
            resource_type="trip",
            resource_id=trip_id,
        )
        await record_admin_action(
            user, "trip.updated", trip=saved, resource_type="trip", resource_id=trip_id,
            changed_fields=updates.keys(),
        )
    return saved


@router.delete("/trips/{trip_id}")
async def delete_trip(trip_id: str, user=Depends(get_current_user), body: CorrectionCreate | None = None):
    if body:
        return await financial_corrections.create(trip_id, body, user,
            binding={"target_id": trip_id, "operations": {"archive_trip"}})
    await _trip_owner_or_403(trip_id, user, denial_message=TRIP_DELETION_FORBIDDEN)

    async def delete_ledger(session):
        options = {"session": session} if session is not None else {}
        ledger = await load_ledger(trip_id, db, session=session, coverage=True)
        trip = ledger.trip
        reject_legacy_write(trip, code="settlement_correction_required")
        require_trip_deletion_allowed(ledger, user)
        result = await db.trips.delete_one({
            "id": trip_id,
            "owner_id": trip["owner_id"],
            "version": trip["version"] if "version" in trip else {"$exists": False},
        }, **options)
        if result.deleted_count != 1:
            raise HTTPException(409, "Group settings or balances changed. Refresh and try again.")
        for collection in (
            "expenses", "settlements", "payments", "payment_attempts", "payment_proofs", "join_requests",
            "notification_outbox", "chat_messages", "chat_reads", "chat_counters",
        ):
            await getattr(db, collection).delete_many({"trip_id": trip_id}, **options)
        return trip

    trip = await run_optional_transaction(delete_ledger, lambda: delete_ledger(None))
    await revoke_trip_invites(trip_id, user["id"])
    await delete_receipts_for_trip(trip_id)
    await release_trip_claims(trip_id)
    await chat_connections.disconnect_trip(trip_id)
    await record_admin_action(
        user, "trip.deleted", trip=trip, resource_type="trip", resource_id=trip_id,
    )
    return {"ok": True}


async def _claim_member(trip, members, user, user_email, body) -> bool:
    """action='claim': self-serve link of the caller to an existing member carrying the
    caller's OWN verified email. Keeps the member id (preserving every expense/settlement
    reference) and never recalculates a family's split (matches the §5 "App User Identity
    Mapping" rule). Idempotent; atomic against a concurrent claim of the same row.

    RBAC note: unlike admin-only member creation, claim is self-serve — but strictly limited
    to the stub carrying the caller's OWN email, so no one can hijack another person's profile.
    """
    if not body.member_id:
        raise HTTPException(400, "member_id is required to claim")
    if body.family_member_id:
        return await _claim_sub_member(trip, members, user, user_email, body)
    target = next((m for m in members if m["id"] == body.member_id), None)
    if not target:
        raise HTTPException(404, "Member not found")
    if target.get("user_id") == user["id"]:
        await sync_mobile_claim(trip, user)
        return False  # idempotent: same account re-claiming its own profile
    if normalize_email(target.get("email")) != user_email:
        raise HTTPException(403, "You can only claim the profile matching your email")
    reservation = await reserve_linked_mobile(
        trip, user, member_id=target["id"], member_name=target.get("name") or "Group member",
    )
    try:
        # Atomic claim: succeeds only while the row is still unclaimed (closes the TOCTOU race).
        res = await db.trips.update_one(
            {
                "id": trip["id"],
                "user_ids": {"$ne": user["id"]},
                "admin_deletion_id": {"$exists": False},
                "members": {"$elemMatch": {"id": target["id"], "user_id": None, "email": target.get("email")}},
            },
            with_trip_activity({
                "$addToSet": {"user_ids": user["id"]},
                "$set": {"members.$.user_id": user["id"]},
            }),
        )
    except Exception:
        await rollback_claim(reservation)
        raise
    if res.modified_count == 0:
        # Lost the race (or already linked): succeed only if it ended up linked to US.
        fresh = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})
        cur = next((m for m in (fresh or {}).get("members", []) if m["id"] == target["id"]), None)
        if cur and cur.get("user_id") == user["id"]:
            return False
        await rollback_claim(reservation)
        raise HTTPException(409, "This profile is already linked to another account")
    return True


async def _claim_sub_member(trip, members, user, user_email, body) -> bool:
    """action='claim' + family_member_id: link the caller to ONE family sub-member (Phase 25).

    Stamps that member's per-member linked-account slot (``family_member_user_ids[idx]``) and grants
    the caller trip access — it NEVER touches the family entity's ``user_id`` and NEVER recalculates
    the family's split, so several members of one family can each link their own account independently
    and every balance stays byte-identical. Self-serve but strictly limited to the slot carrying the
    caller's OWN verified email; idempotent; atomic against a concurrent claim of the same slot.
    """
    family = next((m for m in members if m["id"] == body.member_id), None)
    if not family or family.get("kind") != "family":
        raise HTTPException(404, "Family not found")
    ids = padded_family_member_ids(family)
    if body.family_member_id not in ids:
        raise HTTPException(404, "Family member not found")
    idx = ids.index(body.family_member_id)
    stored_ids = family.get("family_member_ids") or []
    stored_slot_id = stored_ids[idx] if idx < len(stored_ids) else None
    emails = family.get("family_member_emails") or []
    uids = family.get("family_member_user_ids") or []
    sub_email = emails[idx] if idx < len(emails) else None
    cur_uid = uids[idx] if idx < len(uids) else None
    if cur_uid == user["id"]:
        await sync_mobile_claim(trip, user)
        return False  # idempotent: same account re-claiming its own member slot
    if normalize_email(sub_email) != user_email:
        raise HTTPException(403, "You can only claim the member matching your email")
    if cur_uid:
        raise HTTPException(409, "This member is already linked to another account")
    names = family.get("family_members") or []
    reservation = await reserve_linked_mobile(
        trip,
        user,
        member_id=family["id"],
        family_member_id=body.family_member_id,
        member_name=names[idx] if idx < len(names) else family.get("name") or "Group member",
    )
    try:
        # Atomic: only while this exact slot is still unclaimed (null or absent). Set just the one
        # index so a concurrent claim of a different slot in the same family is not clobbered.
        res = await db.trips.update_one(
            {"id": trip["id"], "user_ids": {"$ne": user["id"]}, "admin_deletion_id": {"$exists": False},
             "members": {"$elemMatch": {"id": family["id"], f"family_member_ids.{idx}": stored_slot_id,
                                       f"family_member_user_ids.{idx}": None,
                                       f"family_member_emails.{idx}": sub_email}}},
            with_trip_activity({
                "$addToSet": {"user_ids": user["id"]},
                "$set": {f"members.$.family_member_user_ids.{idx}": user["id"]},
            }),
        )
    except Exception:
        await rollback_claim(reservation)
        raise
    if res.modified_count == 0:
        # Lost the race (or already linked): succeed only if this slot ended up linked to US.
        fresh = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})
        fam = next((m for m in (fresh or {}).get("members", []) if m["id"] == family["id"]), None)
        fu = (fam or {}).get("family_member_user_ids") or []
        if idx < len(fu) and fu[idx] == user["id"]:
            return False
        await rollback_claim(reservation)
        raise HTTPException(409, "This member is already linked to another account")
    return True


async def _resolve_clean_stub_for_join_new(trip, own_stubs, user_email, body):
    """Before a join-as-new, remove the caller's OWN clean stub so no duplicate remains.

    SERVER-AUTHORITATIVE: resolves the stub itself (not the client's hint), so the
    financial-history guard fires regardless of what the client sends — even when
    replace_member_id is omitted or wrong. Never deletes a stub with financial history
    (forces a claim), and never deletes someone else's profile.
    """
    own_ids = {s["id"] for s in own_stubs}
    if body.replace_member_id and body.replace_member_id not in own_ids:
        raise HTTPException(403, "You can only replace your own profile")
    if own_stubs and body.replace_family_member_id:
        raise HTTPException(403, "You can only replace your own profile")
    if not own_stubs:
        sub = find_own_sub_stub(trip.get("members", []), user_email)
        if not sub:
            if body.replace_family_member_id:
                raise HTTPException(403, "You can only replace your own profile")
            return
        if (
            body.replace_family_member_id
            and body.replace_family_member_id != sub["member_id"]
        ):
            raise HTTPException(403, "You can only replace your own profile")
        family = next(
            (m for m in trip.get("members", []) if m.get("id") == sub["family_id"]),
            None,
        )
        if not family:
            return
        if await family_member_has_financial_history(trip["id"], family, sub["member_id"]):
            raise HTTPException(
                409,
                "This family member has financial history. Ask the group owner to update the saved Gmail address.",
            )
        idx = sub["member_index"]
        result = await db.trips.update_one(
            {"id": trip["id"], "members": {"$elemMatch": {
                "id": family["id"],
                f"family_member_user_ids.{idx}": None,
                f"family_member_emails.{idx}": user_email,
            }}},
            with_trip_activity({
                "$set": {f"members.$.family_member_emails.{idx}": None},
            }),
        )
        if result.modified_count == 0:
            raise HTTPException(409, "This family member changed. Enter the group code again.")
        return
    if len(own_stubs) > 1:
        # Legacy duplicate-email data: surface + warn, never auto-destroy.
        logger.warning("join_new: %d duplicate-email stubs for %s in trip %s; not auto-removing",
                       len(own_stubs), user_email, trip["id"])
        raise HTTPException(409, "Multiple profiles match your Gmail. Ask the group owner to check the member list.")
    stub = own_stubs[0]
    if await member_has_financial_history(trip["id"], stub["id"]):
        raise HTTPException(409, "This profile has expense history — claim it instead of joining as new")
    # Clean stub => zero expense/settlement references => a plain $pull is balance-neutral.
    await db.trips.update_one(
        {"id": trip["id"], "members.id": stub["id"]},
        with_trip_activity({"$pull": {"members": {"id": stub["id"]}}}),
    )


async def _apply_mode(trip, members, user, user_email, body) -> bool:
    """Create or link the joiner's OWN membership per body.mode. Shared by the legacy
    (action=None) and join_new flows; callers must have already resolved any conflicting clean
    stub. mode=None => legacy auto-claim a matching own-email stub (EITHER kind), else a new
    individual.
    """
    reject_legacy_write(trip, code="settlement_correction_required")
    mode = body.mode
    if mode is None:
        # ---- Legacy auto: auto-claim a matching own-email stub (individual OR family) ----
        stubs = find_own_stubs(members, user_email)
        stub = stubs[0] if stubs else None
        if stub:
            reservation = await reserve_linked_mobile(
                trip, user, member_id=stub["id"],
                member_name=stub.get("name") or "Group member",
            )
            try:
                result = await db.trips.update_one(
                    {
                        "id": trip["id"],
                        "user_ids": {"$ne": user["id"]},
                        "members": {"$elemMatch": {"id": stub["id"], "user_id": None}},
                    },
                    with_trip_activity({
                        "$addToSet": {"user_ids": user["id"]},
                        "$set": {"members.$.user_id": user["id"]},
                    }),
                )
            except Exception:
                await rollback_claim(reservation)
                raise
            if result.modified_count == 0:
                fresh = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})
                if not fresh or user["id"] not in fresh.get("user_ids", []):
                    await rollback_claim(reservation)
                    raise HTTPException(409, "This profile is already linked to another account")
        else:
            # One-email invariant: a genuine new individual can't reuse an email already in the trip
            # (member entity, another family's sub-member email, or a claimed account) — this also
            # steers a caller whose email sits on an unclaimed sub-member toward claiming it (Phase 25).
            if user_email:
                assert_gmail(user_email)
                await assert_unique_email_in_trip(trip, user_email)
            new_member = {
                "id": gen_id(), "name": user["name"],
                "kind": "individual", "family_members": [],
                "email": user_email, "user_id": user["id"],
            }
            reservation = await reserve_linked_mobile(
                trip, user, member_id=new_member["id"], member_name=new_member["name"],
            )
            try:
                result = await db.trips.update_one(
                    {"id": trip["id"], "user_ids": {"$ne": user["id"]}},
                    with_trip_activity({
                        "$addToSet": {"user_ids": user["id"]},
                        "$push": {"members": new_member},
                    }),
                )
            except Exception:
                await rollback_claim(reservation)
                raise
            if result.modified_count == 0:
                fresh = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})
                if not fresh or user["id"] not in fresh.get("user_ids", []):
                    await rollback_claim(reservation)
                    raise HTTPException(409, "The group changed before you could join")

    elif mode == "individual":
        if user_email:
            assert_gmail(user_email)
            await assert_unique_email_in_trip(trip, user_email)
        new_member = {
            "id": gen_id(), "name": user["name"],
            "kind": "individual", "family_members": [],
            "email": user_email, "user_id": user["id"],
        }
        reservation = await reserve_linked_mobile(
            trip, user, member_id=new_member["id"], member_name=new_member["name"],
        )
        try:
            result = await db.trips.update_one(
                {"id": trip["id"], "user_ids": {"$ne": user["id"]}},
                with_trip_activity({
                    "$addToSet": {"user_ids": user["id"]},
                    "$push": {"members": new_member},
                }),
            )
        except Exception:
            await rollback_claim(reservation)
            raise
        if result.modified_count == 0:
            fresh = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})
            if not fresh or user["id"] not in fresh.get("user_ids", []):
                await rollback_claim(reservation)
                raise HTTPException(409, "The group changed before you could join")

    elif mode == "family":
        # Phase 27: "join existing family" links the caller to a specific UNCLAIMED member SLOT
        # (family_member_user_ids[idx]), never the family entity — a family carries no account/email of
        # its own. Balance-neutral (no size change). One-gmail-per-trip preserved: a slot may be taken
        # only when it has no email or that email is already the joiner's; an empty slot is stamped
        # with the joiner's email.
        if not body.family_id:
            raise HTTPException(400, "family_id is required to link into a family")
        target = next((m for m in members if m["id"] == body.family_id), None)
        if not target:
            raise HTTPException(404, "Family not found")
        if target.get("kind") != "family":
            raise HTTPException(400, "Target member is not a family")
        if not body.family_member_id:
            raise HTTPException(400, "family_member_id is required to link into a family")
        ids = padded_family_member_ids(target)
        if body.family_member_id not in ids:
            raise HTTPException(404, "Family member not found")
        idx = ids.index(body.family_member_id)
        emails = target.get("family_member_emails") or []
        uids = target.get("family_member_user_ids") or []
        cur_uid = uids[idx] if idx < len(uids) else None
        if cur_uid and cur_uid != user["id"]:
            raise HTTPException(400, "This member is already linked to another account")
        slot_email = normalize_email(emails[idx] if idx < len(emails) else None)
        set_fields = {f"members.$.family_member_user_ids.{idx}": user["id"]}
        if not user_email or slot_email != user_email:
            raise HTTPException(409, detail={
                "code": "approval_required",
                "message": "Your request to join as this family member is waiting for review.",
            })
        names = target.get("family_members") or []
        reservation = await reserve_linked_mobile(
            trip,
            user,
            member_id=target["id"],
            family_member_id=body.family_member_id,
            member_name=names[idx] if idx < len(names) else target.get("name") or "Group member",
        )
        try:
            # Atomic: only while this exact slot is still unclaimed (null matches null OR missing),
            # so a concurrent claim of the same slot loses.
            result = await db.trips.update_one(
                {"id": trip["id"], "user_ids": {"$ne": user["id"]}, "members": {"$elemMatch": {
                    "id": target["id"], f"family_member_user_ids.{idx}": None}}},
                with_trip_activity({
                    "$addToSet": {"user_ids": user["id"]}, "$set": set_fields,
                }),
            )
        except Exception:
            await rollback_claim(reservation)
            raise
        if result.modified_count == 0:
            fresh = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})
            if not fresh or user["id"] not in fresh.get("user_ids", []):
                await rollback_claim(reservation)
                raise HTTPException(409, "This member is already linked to another account")

    elif mode == "new_family":
        if not body.family_name:
            raise HTTPException(400, "family_name is required to create a new family")
        if not body.family_members:
            raise HTTPException(400, "Add at least one family member")
        # Duplicate family names are allowed (disambiguated at display time); only the
        # one-email invariant is enforced (members + claimed users' account emails).
        if user_email:
            assert_gmail(user_email)
            await assert_unique_email_in_trip(trip, user_email)
        # Phase 26/27: the family entity carries NO email/account — the joiner is member slot 0
        # (they list themselves first), so their email + account attach to THAT slot.
        n = len(body.family_members)
        emails = [None] * n
        uids = [None] * n
        emails[0] = user_email
        uids[0] = user["id"]
        family_member_ids = assign_family_member_ids(body.family_members)
        new_member = {
            "id": gen_id(), "name": body.family_name, "kind": "family",
            "family_members": body.family_members,
            "family_member_ids": family_member_ids,
            "family_member_emails": emails,
            "family_member_user_ids": uids,
            "email": None, "user_id": None,
        }
        reservation = await reserve_linked_mobile(
            trip,
            user,
            member_id=new_member["id"],
            family_member_id=family_member_ids[0],
            member_name=body.family_members[0],
        )
        try:
            result = await db.trips.update_one(
                {"id": trip["id"], "user_ids": {"$ne": user["id"]}},
                with_trip_activity({
                    "$addToSet": {"user_ids": user["id"]},
                    "$push": {"members": new_member},
                }),
            )
        except Exception:
            await rollback_claim(reservation)
            raise
        if result.modified_count == 0:
            fresh = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})
            if not fresh or user["id"] not in fresh.get("user_ids", []):
                await rollback_claim(reservation)
                raise HTTPException(409, "The group changed before you could join")

    return result.modified_count > 0


async def _assigned_join_profiles(trip, user):
    if trip.get("admin_deletion_id") or activated(trip):
        require_join_access(trip, user)
    return [row for row in await existing_people(trip, user["email"]) if row["resolution"] == "direct"]


@router.post("/trips/join")
async def join_trip(body: JoinRequest, user=Depends(get_current_user), background_tasks: BackgroundTasks = None):
    # Step 12 + Phase 11: join is self-service (the trip code is the authorization); the joiner
    # may only create/link their OWN membership — every other member mutation stays behind
    # _trip_admin_or_403. Phase 11 enforces "one gmail == at most one person per trip" on EVERY
    # path: when the caller's own email already has a profile they must CLAIM it (or explicitly
    # join-as-new, which removes a CLEAN stub) — the server never silently creates a second
    # same-email identity. action=claim/join_new drive the wizard; action=None keeps the legacy
    # contract, hardened the same way.
    trip, invite = await resolve_join_credential(body.code, body.invite_token)
    assigned_profile = False
    if is_super_admin(user) and not can_view(trip, user) and body.action == "claim":
        assigned_profile = any(
            (row["member_id"], row.get("family_member_id")) == (body.member_id, body.family_member_id)
            for row in await _assigned_join_profiles(trip, user)
        )
    require_join_access(trip, user, assigned_profile=assigned_profile)
    if user["id"] in trip.get("user_ids", []):
        await sync_mobile_claim(trip, user)
        await cancel_pending_after_join(trip["id"], user["id"])
        return trip  # idempotent — already a member, regardless of action/mode

    # Guard before claims, provisional mobile reservations, or clean-stub replacement.
    reject_legacy_write(trip, code="settlement_correction_required")
    members = trip.get("members", [])
    user_email = normalize_email(user["email"])

    if body.action == "claim":
        membership_added = await _claim_member(trip, members, user, user_email, body)
    elif body.action == "join_new":
        if body.mode not in ("individual", "new_family"):
            raise HTTPException(400, "join_new mode must be individual or new_family")
        own_stubs = find_own_stubs(members, user_email)
        # Hold the number before removing a clean email stub. _apply_mode replaces this provisional
        # identity with the actual minted member/slot; failures restore the pre-join claim state.
        provisional = await reserve_linked_mobile(
            trip,
            user,
            member_id=f"pending:{user['id']}",
            member_name=user.get("name") or "Group member",
        )
        try:
            await _resolve_clean_stub_for_join_new(trip, own_stubs, user_email, body)
            trip = await db.trips.find_one({"id": trip["id"]}, {"_id": 0})  # fresh after any $pull
            members = trip.get("members", [])
            membership_added = await _apply_mode(trip, members, user, user_email, body)
        except Exception:
            await rollback_claim(provisional)
            raise
    else:
        # The legacy default auto-claims a matching stub. Explicit modes only get to link an
        # existing identity when the caller chooses their own family slot.
        own_stubs = find_own_stubs(members, user_email)
        creates_duplicate = body.mode is not None and own_stubs and not (
            body.mode == "family" and body.family_id in {s["id"] for s in own_stubs}
        )
        if creates_duplicate:
            if len(own_stubs) > 1:
                logger.warning("join: %d duplicate-email stubs for %s in trip %s",
                               len(own_stubs), user_email, trip["id"])
            raise HTTPException(
                409,
                "Your email already has a profile in this group. Claim it, or choose "
                "'join as someone new' to replace it.",
            )
        membership_added = await _apply_mode(trip, members, user, user_email, body)

    if membership_added:
        await enqueue_notification_event(
            event_type="join.member.joined", source_id=gen_id(), trip_id=trip["id"],
            actor_user_id=user["id"], background_tasks=background_tasks,
        )
    joined = await db.trips.find_one({"id": trip["id"]}, TRIP_PUBLIC_PROJECTION)
    await cancel_pending_after_join(trip["id"], user["id"])
    await record_invite_use(invite)
    return joined


@router.post("/trips/join/preview")
async def join_preview(body: JoinPreviewRequest, user=Depends(get_current_user)):
    # Step 12: read-only context for the join wizard. Resolve by code (no membership
    # required — the code is the authorization) and surface the family link targets.
    trip, invite = await resolve_join_credential(body.code, body.invite_token)
    assigned_only = is_super_admin(user) and not can_view(trip, user)
    assigned = await _assigned_join_profiles(trip, user) if assigned_only else []
    require_join_access(trip, user, assigned_profile=bool(assigned))
    ensure_date_range(trip)
    members = [] if assigned_only else trip.get("members", [])
    user_email = normalize_email(user["email"])
    # Phase 27: emails identify a person, never a family, so "join existing family" links to a
    # specific UNCLAIMED member slot. Surface each family's open slots (a slot with no linked account)
    # so the wizard can offer them; `size` stays for the count, `linked` for back-compat (always
    # False now — a family carries no entity account).
    families = []
    for m in members:
        if m.get("kind") != "family":
            continue
        names = m.get("family_members", []) or []
        ids = padded_family_member_ids(m)
        uids = m.get("family_member_user_ids") or []
        open_slots = [
            {"id": ids[i], "name": names[i]}
            for i in range(len(names))
            if not (uids[i] if i < len(uids) else None)
        ]
        families.append({
            "id": m["id"], "name": m["name"], "size": len(names),
            "linked": bool(m.get("user_id")), "open_slots": open_slots,
        })
    # V2 exposes every unlinked person without revealing their saved email. Exact-email matches
    # remain immediate claims; blank/different-email rows are approval requests.
    people = assigned if assigned_only else await existing_people(trip, user_email)
    direct_matches = [row for row in people if row["resolution"] == "direct"]
    if direct_matches:
        direct = direct_matches[0]
        match = {
            "member_id": direct["member_id"],
            "member_type": direct["kind"],
            "member_name": direct["name"],
            "family_id": direct.get("family_id"),
            "family_name": direct.get("family_name"),
            "family_member_id": direct.get("family_member_id"),
            "has_financial_history": direct.get("has_financial_history", False),
            "can_replace": not assigned_only and direct.get("can_replace", False),
        }
        match_conflicts = [
            {
                "member_id": row["member_id"],
                "member_name": row["name"],
                "member_type": row["kind"],
                "family_member_id": row.get("family_member_id"),
            }
            for row in direct_matches[1:]
        ] or None
    else:
        match = None
        match_conflicts = None
    pending = None if assigned_only else await active_join_request(trip["id"], user["id"])
    # Back-compat: `matched_family` (the retired whole-family-entity match) is always null now.
    matched_family = None
    return {
        "trip": {
            "id": trip["id"], "name": trip["name"],
            **({"code": trip["code"]} if not invite else {}),
            "start_date": None if assigned_only else trip.get("start_date"),
            "end_date": None if assigned_only else trip.get("end_date"),
            "currency": None if assigned_only else trip.get("currency"),
            "member_count": len(members),
        },
        "already_member": user["id"] in trip.get("user_ids", []),
        "matched_family": matched_family,
        "families": families,
        "existing_people": people,
        "match": match,
        "match_conflicts": match_conflicts,
        "active_request": (
            join_request_payload(pending, include_code=not bool(invite)) if pending else None
        ),
    }


# ---------- Trip Admins ----------
def _admin_payload(trip: dict) -> dict:
    # Resolve each admin app-user id to the PERSON it links to: a standalone individual (entity
    # user_id) OR a specific family sub-member (family_member_user_ids[i]). An email/account
    # identifies a person, never a family, so a family entity is never itself an admin.
    by_uid: dict = {}
    for m in trip.get("members", []):
        if m.get("kind") == "family":
            names = m.get("family_members", []) or []
            ids = padded_family_member_ids(m)
            emails = m.get("family_member_emails") or []
            uids = m.get("family_member_user_ids") or []
            for i in range(len(names)):
                uid = uids[i] if i < len(uids) else None
                if uid and uid not in by_uid:
                    by_uid[uid] = {
                        "id": ids[i], "name": names[i],
                        "email": emails[i] if i < len(emails) else None,
                        "family_id": m["id"], "family_name": m["name"],
                    }
        elif m.get("user_id") and m["user_id"] not in by_uid:
            by_uid[m["user_id"]] = {
                "id": m["id"], "name": m.get("name"), "email": m.get("email"),
                "family_id": None, "family_name": None,
            }
    admins = [
        {"user_id": uid,
         "id": (by_uid.get(uid) or {}).get("id"),
         "name": (by_uid.get(uid) or {}).get("name"),
         "email": (by_uid.get(uid) or {}).get("email"),
         "family_id": (by_uid.get(uid) or {}).get("family_id"),
         "family_name": (by_uid.get(uid) or {}).get("family_name")}
        for uid in trip.get("admin_ids", [])
    ]
    return {"owner_id": trip["owner_id"], "admin_ids": trip.get("admin_ids", []), "admins": admins}


@router.get("/trips/{trip_id}/admins")
async def list_admins(trip_id: str, user=Depends(get_current_user)):
    trip = await _trip_or_404(trip_id, user)
    return _admin_payload(trip)


@router.post("/trips/{trip_id}/admins")
async def add_admin(trip_id: str, body: CorrectionCreate | AdminGrant, user=Depends(get_current_user)):
    if isinstance(body, CorrectionCreate):
        return await financial_corrections.create(trip_id, body, user,
            binding={"target_id": None, "operations": {"grant_admin"}})
    # Step 23: only the trip owner or application admin can manage trip admins.
    trip = await _trip_owner_or_403(trip_id, user)
    reject_legacy_write(trip, code="settlement_correction_required")
    if body.user_id not in trip.get("user_ids", []):
        raise HTTPException(400, "User is not a member of this group")
    result = await db.trips.update_one(
        {"id": trip_id}, {"$addToSet": {"admin_ids": body.user_id}, "$inc": {"version": 1}}
    )
    trip = await db.trips.find_one({"id": trip_id}, {"_id": 0})
    if _write_changed(result):
        await record_admin_action(
            user, "trip.admin_added", trip=trip, resource_type="trip_admin",
            resource_id=body.user_id, changed_fields=("admin_ids",),
        )
    return _admin_payload(trip)


@router.delete("/trips/{trip_id}/admins/{user_id}")
async def remove_admin(trip_id: str, user_id: str, user=Depends(get_current_user), body: CorrectionCreate | None = None):
    if body:
        return await financial_corrections.create(trip_id, body, user,
            binding={"target_id": user_id, "operations": {"revoke_admin"}})
    # Step 23: only the trip owner or application admin can manage trip admins.
    trip = await _trip_owner_or_403(trip_id, user)
    reject_legacy_write(trip, code="settlement_correction_required")
    if user_id == trip["owner_id"]:
        raise HTTPException(400, "The group owner’s access is required while they own the group.")
    result = await db.trips.update_one({"id": trip_id}, {"$pull": {"admin_ids": user_id}, "$inc": {"version": 1}})
    trip = await db.trips.find_one({"id": trip_id}, {"_id": 0})
    if _write_changed(result):
        await record_admin_action(
            user, "trip.admin_removed", trip=trip, resource_type="trip_admin",
            resource_id=user_id, changed_fields=("admin_ids",),
        )
    return _admin_payload(trip)


@router.post("/trips/{trip_id}/transfer-ownership")
async def transfer_ownership(trip_id: str, body: CorrectionCreate | OwnershipTransfer, user=Depends(get_current_user)):
    if isinstance(body, CorrectionCreate):
        return await financial_corrections.create(trip_id, body, user,
            binding={"target_id": None, "operations": {"transfer_owner"}})
    # Step 23: owner-or-application-admin only. Reassigns owner_id and keeps the new owner in admin_ids; the
    # previous owner stays an admin (never dropped to plain member). Touches only the
    # owner_id / admin_ids fields — no member, family, or split data changes.
    trip = await _trip_owner_or_403(trip_id, user)
    reject_legacy_write(trip, code="settlement_correction_required")
    if body.user_id == trip["owner_id"]:
        raise HTTPException(400, "Already the owner")
    if body.user_id not in trip.get("user_ids", []):
        raise HTTPException(400, "User is not a member of this group")
    await db.trips.update_one(
        {"id": trip_id},
        {"$set": {"owner_id": body.user_id}, "$addToSet": {"admin_ids": body.user_id}, "$inc": {"version": 1}},
    )
    trip = await db.trips.find_one({"id": trip_id}, {"_id": 0})
    await record_admin_action(
        user, "trip.ownership_transferred", trip=trip, resource_type="trip_owner",
        resource_id=body.user_id, changed_fields=("owner_id", "admin_ids"),
    )
    return _admin_payload(trip)
