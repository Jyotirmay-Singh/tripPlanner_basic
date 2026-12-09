from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Response
from pymongo.errors import DuplicateKeyError

from config import CATEGORIES, MULTI_CURRENCY_EXPENSES_ENABLED
from database import db
from services.settlement_write_guard import reject_legacy_write, activated
from models.financial_correction import CorrectionCreate
from services import reviewed_adapters
from services.coverage_journal import store_new_share_revision
from models.expense import ExpenseIn, ExpenseUpdate
from models.exchange_rate import ConversionRequest, ReconvertIn
from utils.common import gen_id
from utils.deps import get_current_user, _trip_or_404, _expense_modify_or_403
from services.receipts import delete_receipts_for_expense
from services.expense_shares import expense_share_breakdown
from services.chat import resolve_chat_sender
from services.push_notifications import (
    dispatch_outbox_event, enqueue_notification_event, notification_event_key,
)
from services.admin_audit import record_admin_action
from services.money_audit import record_money_normalizations
from services.ledger_transactions import (
    TransactionUnavailableError, run_optional_transaction, run_required_transaction,
)
from services.expense_idempotency import (
    disable_expense_protocol, expense_protocol_ready, intent_fingerprint, receipt_key,
    replay_or_conflict, verify_roster,
)
from services.exchange_rates import ExchangeRateError, decimal_value, error_detail
from services.expense_conversion import (
    convert_create_body,
    convert_expense,
    locked_exact_reallocation_update,
    serialize_bson,
    stored_original_amount,
    stored_original_currency,
    stored_original_custom_amounts,
)
from services.custom_split import ExactSplitValidationError
from utils.money_policy import (
    AmountRoundsToZeroError,
    amount_rounds_to_zero_detail,
    whole_money,
)
from utils.permissions import is_super_admin
from services.trip_activity import activity_timestamp, touch_trip_activity_safely, with_trip_activity

router = APIRouter()

_EXPENSE_CREATE_AUDIT_FIELDS = {
    "amount", "currency", "category", "description", "note", "date", "time",
    "paid_by_member_id", "split_member_ids", "split_mode",
}


def _write_changed(result) -> bool:
    count = getattr(result, "modified_count", None)
    return count != 0 if isinstance(count, int) else True


def _delete_changed(result) -> bool:
    count = getattr(result, "deleted_count", None)
    return count != 0 if isinstance(count, int) else True


def _trip_changed() -> HTTPException:
    return HTTPException(409, detail={
        "code": "eligibility_changed",
        "message": "The group changed while this transaction was being saved. Refresh and try again.",
        "retryable": True,
    })


async def _claim_trip_version(trip: dict, timestamp: str, session) -> None:
    query = {"id": trip["id"]}
    if "version" in trip:
        query["version"] = trip.get("version", 0)
    result = await db.trips.update_one(
        query,
        with_trip_activity({"$inc": {"version": 1}}, timestamp),
        session=session,
    )
    if getattr(result, "matched_count", 1) == 0:
        raise _trip_changed()


def _conversion_http_error(exc: Exception):
    if isinstance(exc, ExchangeRateError):
        raise HTTPException(exc.status_code, error_detail(exc))
    if isinstance(exc, AmountRoundsToZeroError):
        raise HTTPException(422, amount_rounds_to_zero_detail(exc))
    if isinstance(exc, ExactSplitValidationError):
        raise HTTPException(422, {
            "code": "invalid_exact_split", "message": str(exc), "retryable": False,
        })
    raise HTTPException(422, {
        "code": "invalid_conversion", "message": str(exc), "retryable": False,
    })


def _foreign_disabled():
    raise HTTPException(409, {
        "code": "multi_currency_disabled",
        "message": "Exchange rate support is required to use a currency other than the group's official currency",
        "retryable": False,
    })


def _confirmation_required(message: str):
    raise HTTPException(428, {
        "code": "conversion_confirmation_required",
        "message": message,
        "retryable": False,
    })


def _conversion_conflict():
    raise HTTPException(409, {
        "code": "conversion_conflict",
        "message": "This expense's conversion changed on another device. Reload it and try again.",
        "retryable": False,
    })


def _same_money(left, right) -> bool:
    try:
        return decimal_value(left) == decimal_value(right)
    except (TypeError, ValueError):
        return False


def _same_amount_map(left, right) -> bool:
    left = left or {}
    right = right or {}
    if set(left) != set(right):
        return False
    try:
        return all(
            decimal_value(left[key]) == decimal_value(right[key])
            for key in left
        )
    except Exception:
        return False


def _conversion_write_filter(trip_id: str, expense_id: str, expense: dict,
                             current_version: int) -> dict:
    query = {"id": expense_id, "trip_id": trip_id}
    if "conversion_version" in expense:
        query["conversion_version"] = current_version
    else:
        query["$or"] = [
            {"conversion_version": {"$exists": False}},
            {"conversion_version": 0},
        ]
    return query


async def _trip_spend(trip_id: str, *, excluding_expense_id: str | None = None,
                      session=None) -> float:
    match = {"trip_id": trip_id, "deleted_at": None}
    if excluding_expense_id:
        match["id"] = {"$ne": excluding_expense_id}
    options = {"session": session} if session is not None else {}
    rows = await db.expenses.aggregate([
        {"$match": match},
        {"$group": {"_id": None, "sum": {"$sum": "$amount"}}},
    ], **options).to_list(1)
    return float(rows[0]["sum"]) if rows else 0.0


def _budget_warning_details(
    trip: dict,
    current: float,
    candidate: float,
) -> dict[str, str | int] | None:
    budget = trip.get("budget")
    if budget is None or current + candidate <= budget:
        return None
    currency = trip.get("currency", "INR")
    over = whole_money(
        (current + candidate) - budget,
        label="Budget overage",
        reject_nonzero_to_zero=False,
    )
    if over <= 0:
        return None
    return {
        "warning": f"This expense puts you {over:,} {currency} over the group budget.",
        "budget_overage": over,
        "currency": currency,
    }


def _clean_family_participants(raw, split_mode, split_ids, members):
    """Normalize the incoming family_participants map to genuine intra-family restrictions.

    Keeps an entry only when: a known split mode (PER_CAPITA or PER_FAMILY), the family is in the
    split, and the recorded participant ids are a proper, non-empty subset of that family's current
    roster ids. Anything else (all members, unknown families/ids) collapses to None => all participate
    (back-compat). In both modes only the family's INTERNAL per-member display split is affected; the
    family's entity total and every other entity are untouched.
    """
    if not raw or split_mode not in ("PER_CAPITA", "PER_FAMILY"):
        return None
    member_by_id = {m["id"]: m for m in members}
    split_set = set(split_ids)
    clean = {}
    for fam_id, pids in raw.items():
        if fam_id not in split_set:
            continue
        fam = member_by_id.get(fam_id)
        if not fam or fam.get("kind") != "family":
            continue
        roster = [str(x) for x in (fam.get("family_member_ids") or [])]
        roster_set = set(roster)
        kept = [p for p in (pids or []) if p in roster_set]
        if kept and len(kept) < len(roster):  # only a real (proper, non-empty) restriction
            clean[fam_id] = kept
    return clean or None


async def _create_retryable_expense(trip_id, body, user, doc, converted, force,
                                    fingerprint, background_tasks):
    mutation_id = str(body.client_mutation_id)
    key = receipt_key(user["id"], mutation_id)
    response_expense = serialize_bson(doc)

    async def transactional_write(session):
        live_trip = await db.trips.find_one({"id": trip_id}, {"_id": 0}, session=session)
        if live_trip is None:
            raise HTTPException(404, "Group not found")
        if not is_super_admin(user) and user["id"] not in live_trip.get("user_ids", []):
            raise HTTPException(403, "Not a member of this group")
        if activated(live_trip):
            from services import settlement_intents as workflow
            live_trip, current_actor = await workflow.context(trip_id, user, session)
            await db.users.update_one({"id": current_actor["id"]}, {"$inc": {"settlement_action_version": 1}}, session=session)
        verify_roster(live_trip, body)

        current = await _trip_spend(trip_id, session=session) if live_trip.get("budget") is not None else 0.0
        budget_warning = _budget_warning_details(live_trip, current, converted["amount"])
        if budget_warning and not force:
            return {"requires_confirmation": True, **budget_warning}

        response = {
            "expense": response_expense,
            "warning": budget_warning["warning"] if budget_warning else None,
        }
        await db.expense_mutation_receipts.insert_one({
            **key,
            "trip_id": trip_id,
            "fingerprint": fingerprint,
            "resource_id": doc["id"],
            "response": response,
            "created_at": doc["created_at"],
        }, session=session)
        await _claim_trip_version(live_trip, doc["created_at"], session)
        await db.expenses.insert_one(doc, session=session)
        if activated(live_trip):
            await store_new_share_revision(doc, live_trip["members"], trip_id, session=session)
        await record_money_normalizations(
            converted.get("normalizations", []),
            actor_user_id=user["id"], trip_id=trip_id,
            resource_type="expense", resource_id=doc["id"], session=session,
        )
        await record_admin_action(
            user, "expense.created", trip=live_trip, resource_type="expense",
            resource_id=doc["id"],
            changed_fields=_EXPENSE_CREATE_AUDIT_FIELDS & doc.keys(),
            event_id=f"expense.created:{doc['id']}", session=session,
        )
        actor = resolve_chat_sender(live_trip, user["id"])
        actor_name = actor.get("sender_name") if actor else None
        if not actor_name and is_super_admin(user):
            actor_name = "Application Admin"
        await enqueue_notification_event(
            event_type="expense.created", source_id=doc["id"], trip_id=trip_id,
            actor_user_id=user["id"], actor_name=actor_name,
            expense_heading=(body.description or "").strip() or body.category,
            session=session,
        )
        return response

    try:
        result = await run_required_transaction(transactional_write)
    except TransactionUnavailableError as exc:
        disable_expense_protocol()
        raise HTTPException(503, detail={"code": "expense_retry_unavailable"}) from exc
    except DuplicateKeyError:
        receipt = await db.expense_mutation_receipts.find_one(key)
        if receipt is None:
            raise
        return replay_or_conflict(receipt, trip_id, fingerprint)

    if "expense" in result:
        background_tasks.add_task(
            dispatch_outbox_event, notification_event_key("expense.created", doc["id"]),
        )
    return result


# ---------- Expenses ----------
@router.post("/trips/{trip_id}/expenses")
async def add_expense(trip_id: str, body: ExpenseIn, background_tasks: BackgroundTasks,
                      force: bool = False,
                      user=Depends(get_current_user)):
    fingerprint = None
    if body.client_mutation_id is not None:
        fingerprint = intent_fingerprint(body)
        key = receipt_key(user["id"], str(body.client_mutation_id))
        receipt = await db.expense_mutation_receipts.find_one(key)
        if receipt is not None:
            return replay_or_conflict(receipt, trip_id, fingerprint)
        if not expense_protocol_ready():
            raise HTTPException(503, detail={"code": "expense_retry_unavailable"})

    trip = await _trip_or_404(trip_id, user)
    if activated(trip):
        if trip.get("expense_settlement_activation_version") != 1 or trip.get("financial_write_guard_version") not in {1, 2}:
            raise HTTPException(409, detail={"code": "group_not_ready"})
        if not body.client_mutation_id:
            raise HTTPException(428, detail={"code": "settlement_client_upgrade_required"})
    if fingerprint is not None:
        verify_roster(trip, body)
    trip_currency = trip.get("currency", "INR")
    source_currency = body.original_currency or body.currency or trip_currency
    if source_currency != trip_currency and not MULTI_CURRENCY_EXPENSES_ENABLED:
        _foreign_disabled()
    if body.category not in CATEGORIES:
        raise HTTPException(400, "Invalid category")
    member_ids = {m["id"] for m in trip["members"]}
    if body.paid_by_member_id not in member_ids:
        raise HTTPException(400, "paid_by_member_id invalid")
    split_ids = body.split_member_ids or [m["id"] for m in trip["members"]]
    for sid in split_ids:
        if sid not in member_ids:
            raise HTTPException(400, f"split member {sid} invalid")

    # Intra-family participation (PER_CAPITA and PER_FAMILY): keep only genuine restrictions — a family
    # that is in the split, and a proper non-empty subset of its current roster ids. Everything else
    # collapses to None (=> all members participate), preserving exact back-compat.
    family_participants = _clean_family_participants(body.family_participants, body.split_mode,
                                                     split_ids, trip["members"])

    # Phase 22 — EXACT: the per-person amounts MUST sum to the total (422 otherwise). Persist the
    # normalized whole-unit amounts so the ledger, breakdown, and report always foot exactly.
    try:
        converted = await convert_create_body(body, trip, user["id"])
    except (ExchangeRateError, ValueError) as exc:
        _conversion_http_error(exc)
    custom_amounts = converted["custom_amounts"]

    # budget over-check (net spend vs budget). Sums ALL rows; a negative amount (money back) nets the
    # running total down and never trips the warning.
    current = await _trip_spend(trip_id) if trip.get("budget") is not None else 0.0
    budget_warning = _budget_warning_details(trip, current, converted["amount"])
    warning = budget_warning["warning"] if budget_warning else None
    if budget_warning and not force:
        return {"requires_confirmation": True, **budget_warning}

    eid = gen_id()
    created_at = activity_timestamp()
    doc = {
        "id": eid, "trip_id": trip_id,
        "amount": converted["amount"], "currency": trip_currency, "category": body.category,
        "description": body.description or "",
        "date": body.date,
        "time": body.time,  # optional wall-clock "HH:MM" (24h); None = no time
        "paid_by_member_id": body.paid_by_member_id,
        "split_member_ids": split_ids,
        "split_mode": body.split_mode,
        "weight_snapshots": body.weight_snapshots or None,
        "family_participants": family_participants,
        "custom_amounts": custom_amounts,  # Phase 22 — EXACT only; None otherwise
        # Step 22: receipts are no longer stored inline; the client uploads the bill image to
        # POST /trips/{id}/expenses/{eid}/receipt after the expense is created, which sets receipt_id.
        "created_by": user["id"], "created_at": created_at,
    }
    if body.note is not None:
        doc["note"] = body.note
    doc.update(converted["metadata"])
    doc["conversion_history"] = [converted["history"]]
    if fingerprint is not None:
        return await _create_retryable_expense(
            trip_id, body, user, doc, converted, force, fingerprint, background_tasks,
        )

    async def transactional_write(session):
        # Claim the same trip row used by self-service departure before inserting the child row.
        # Whichever transaction loses the race aborts without leaving a partial expense.
        await _claim_trip_version(trip, created_at, session)
        await db.expenses.insert_one(doc, session=session)
        if activated(trip):
            await store_new_share_revision(doc, trip["members"], trip_id, session=session)

    async def standalone_write():
        await db.expenses.insert_one(doc)
        await touch_trip_activity_safely(db, trip_id, timestamp=created_at)

    if activated(trip):
        try:
            await run_required_transaction(transactional_write)
        except TransactionUnavailableError as exc:
            raise HTTPException(503, detail={"code": "settlement_transactions_unavailable"}) from exc
    else:
        await run_optional_transaction(transactional_write, standalone_write)
    doc.pop("_id", None)
    await record_money_normalizations(
        converted.get("normalizations", []),
        actor_user_id=user["id"],
        trip_id=trip_id,
        resource_type="expense",
        resource_id=eid,
    )
    await record_admin_action(
        user, "expense.created", trip=trip, resource_type="expense", resource_id=eid,
        changed_fields=_EXPENSE_CREATE_AUDIT_FIELDS & doc.keys(),
    )
    actor = resolve_chat_sender(trip, user["id"])
    actor_name = actor.get("sender_name") if actor else None
    if not actor_name and is_super_admin(user):
        # Match the existing privileged trip identity used by group chat.
        actor_name = "Application Admin"
    description = (body.description or "").strip()
    expense_heading = description or body.category
    await enqueue_notification_event(
        event_type="expense.created",
        source_id=eid,
        trip_id=trip_id,
        actor_user_id=user["id"],
        actor_name=actor_name,
        expense_heading=expense_heading,
        background_tasks=background_tasks,
    )
    return {"expense": serialize_bson(doc), "warning": warning}


@router.get("/trips/{trip_id}/expenses")
async def list_expenses(
    trip_id: str, response: Response, include_metadata: bool = False, user=Depends(get_current_user)
):
    trip = await _trip_or_404(trip_id, user)
    # Step 22: never return the heavy receipt bytes in the list. Expose a lightweight
    # `has_receipt` flag (true for a GridFS receipt_id OR a legacy inline blob) so the client
    # can render a thumbnail via the streamed GET endpoint without downloading bytes here.
    cur = db.expenses.aggregate([
        {"$match": {"trip_id": trip_id}},
        {"$sort": {"created_at": -1}},
        {"$addFields": {"has_receipt": {"$or": [
            {"$ifNull": ["$receipt_id", False]},
            {"$ifNull": ["$receipt_base64", False]},
        ]}}},
        {"$project": {"_id": 0, "receipt_base64": 0, "conversion_history": 0}},
    ])
    expenses = await cur.to_list(None)
    if trip.get("expense_settlement_schema_version") == 2:
        from services.effective_reads import read_effective_ledger
        expenses = (await read_effective_ledger(trip_id, user, db)).expenses
    for e in expenses:
        e["currency"] = e.get("currency") or trip.get("currency", "INR")
        e["split_mode"] = e.get("split_mode", "PER_CAPITA")
        e["has_receipt"] = bool(e.get("has_receipt")) and not bool(e.get("receipt_hidden_at"))
        # Additive, DISPLAY-only: per-expense participant share breakdown, re-derived from the SAME
        # calculator the ledger uses (services.expense_shares). Read-time only — never persisted,
        # never feeds balances/settle-up. No existing field is removed or changed.
        e["shares"] = expense_share_breakdown(e, trip["members"])
    response.headers["X-Expense-List-Complete"] = "true"
    items = serialize_bson([{key: value for key, value in row.items() if not key.startswith("_")} for row in expenses])
    # Opt-in body metadata works even when a browser or proxy cannot expose the legacy header.
    if include_metadata:
        return {"items": items, "complete": True}
    return items


@router.get("/trips/{trip_id}/expenses/{expense_id}")
async def get_expense(trip_id: str, expense_id: str, user=Depends(get_current_user)):
    trip = await _trip_or_404(trip_id, user)
    expense = await db.expenses.find_one(
        {"id": expense_id, "trip_id": trip_id}, {"_id": 0}
    )
    if not expense:
        raise HTTPException(404, "Expense not found")
    if trip.get("expense_settlement_schema_version") == 2 and not expense.get("deleted_at"):
        from services.effective_reads import read_effective_ledger
        expense = next(row for row in (await read_effective_ledger(trip_id, user, db)).expenses if row["id"] == expense_id)
    expense["currency"] = expense.get("currency") or trip.get("currency", "INR")
    expense["split_mode"] = expense.get("split_mode", "PER_CAPITA")
    expense["has_receipt"] = bool(expense.get("receipt_id") or expense.get("receipt_base64")) \
        and not bool(expense.get("receipt_hidden_at"))
    expense.pop("receipt_base64", None)
    expense["shares"] = None if expense.get("deleted_at") else expense_share_breakdown(expense, trip["members"])
    return serialize_bson({key: value for key, value in expense.items() if not key.startswith("_")})


@router.patch("/trips/{trip_id}/expenses/{expense_id}")
async def update_expense(trip_id: str, expense_id: str, body: CorrectionCreate | ExpenseUpdate,
                         user=Depends(get_current_user)):
    if isinstance(body, CorrectionCreate):
        return await reviewed_adapters.correct(trip_id, expense_id, {"replace_expense"}, body, user)
    trip, expense = await _expense_modify_or_403(trip_id, expense_id, user)
    if activated(trip):
        from services.harmless_updates import expense_metadata
        return await expense_metadata(trip_id, expense_id, body, user)
    raw = body.model_dump(exclude_unset=True)
    force = bool(raw.pop("force", False))
    if not raw:
        return serialize_bson(expense)
    if raw.keys() == {"note"}:
        return await _persist_expense_update(trip, expense_id, user, raw)

    trip_currency = trip.get("currency", "INR")
    stored_source_amount = stored_original_amount(expense)
    stored_source_currency = stored_original_currency(expense, trip_currency)
    stored_original_custom = stored_original_custom_amounts(expense)
    has_conversion = expense.get("conversion_version") is not None
    current_version = int(expense.get("conversion_version") or 0)
    field_names = set(body.model_fields_set)

    # amount/currency are backend-managed canonical fields for converted foreign expenses. Old
    # clients may echo unchanged values; changed values cannot be trusted as conversion inputs.
    canonical_amount_changed = "amount" in field_names and not _same_money(
        body.amount, expense.get("amount")
    )
    if "currency" in field_names and body.currency != trip_currency:
        if not MULTI_CURRENCY_EXPENSES_ENABLED:
            _foreign_disabled()
        _confirmation_required(
            "Use original_currency and approve a conversion quote; the ledger currency is fixed"
        )
    if stored_source_currency != trip_currency and canonical_amount_changed:
        _confirmation_required(
            "A converted expense's canonical amount cannot be edited directly; change the original "
            "amount and approve a new quote"
        )

    if "original_amount" in field_names and body.original_amount is None:
        raise HTTPException(422, {
            "code": "invalid_conversion", "message": "original_amount cannot be cleared",
            "retryable": False,
        })
    if "original_currency" in field_names and body.original_currency is None:
        raise HTTPException(422, {
            "code": "invalid_conversion", "message": "original_currency cannot be cleared",
            "retryable": False,
        })

    effective_source_amount = body.original_amount \
        if "original_amount" in field_names else stored_source_amount
    legacy_amount_change = (
        canonical_amount_changed
        and stored_source_currency == trip_currency
        and "original_amount" not in field_names
    )
    if legacy_amount_change:
        effective_source_amount = body.amount
    effective_source_currency = body.original_currency \
        if "original_currency" in field_names else stored_source_currency
    effective_date = body.date if "date" in field_names else expense.get("date")
    if not effective_date:
        raise HTTPException(422, {
            "code": "invalid_conversion", "message": "Expense date is required",
            "retryable": False,
        })

    original_amount_changed = not _same_money(effective_source_amount, stored_source_amount)
    original_currency_changed = effective_source_currency != stored_source_currency
    date_changed = effective_date != expense.get("date")
    explicit_reconversion = "conversion" in field_names and body.conversion is not None
    conversion_inputs_changed = (
        original_amount_changed or original_currency_changed or date_changed
        or explicit_reconversion or legacy_amount_change
    )

    effective_mode = body.split_mode \
        if "split_mode" in field_names else expense.get("split_mode", "PER_CAPITA")
    canonical_custom_sent = "custom_amounts" in field_names
    original_custom_sent = "original_custom_amounts" in field_names
    if canonical_custom_sent and stored_source_currency != trip_currency:
        if not _same_amount_map(body.custom_amounts, expense.get("custom_amounts")):
            _confirmation_required(
                "Enter EXACT allocations in the original currency; canonical allocations are locked"
            )
        canonical_custom_sent = False

    effective_original_custom = stored_original_custom
    if original_custom_sent:
        effective_original_custom = body.original_custom_amounts
    elif canonical_custom_sent:
        # Backward-compatible same-currency edit. Refund UIs may echo signed canonical shares;
        # original allocation inputs are stored as positive magnitudes.
        effective_original_custom = {}
        for member_id, value in (body.custom_amounts or {}).items():
            parsed = decimal_value(value)
            if decimal_value(effective_source_amount) < 0 and parsed < 0:
                parsed = -parsed
            effective_original_custom[member_id] = parsed

    allocation_changed = not _same_amount_map(
        effective_original_custom, stored_original_custom
    )
    entering_exact = effective_mode == "EXACT" and expense.get("split_mode") != "EXACT"
    allocation_write = effective_mode == "EXACT" and (allocation_changed or entering_exact)
    conversion_write = conversion_inputs_changed or allocation_write

    if conversion_write and effective_source_currency != trip_currency \
            and not MULTI_CURRENCY_EXPENSES_ENABLED:
        _foreign_disabled()

    new_contract_write = bool({
        "original_amount", "original_currency", "conversion", "original_custom_amounts",
    } & field_names)
    if conversion_write:
        expected = body.expected_conversion_version
        requires_expected = has_conversion and (
            stored_source_currency != trip_currency or new_contract_write
        )
        if (expected is not None and expected != current_version) \
                or (expected is None and requires_expected):
            _conversion_conflict()

    managed_fields = {
        "amount", "currency", "original_amount", "original_currency", "conversion",
        "expected_conversion_version", "custom_amounts", "original_custom_amounts",
    }
    updates = {key: value for key, value in raw.items() if key not in managed_fields}

    if "category" in updates and updates["category"] not in CATEGORIES:
        raise HTTPException(400, "Invalid category")
    member_ids = {member["id"] for member in trip["members"]}
    payer_id = updates.get("paid_by_member_id", expense.get("paid_by_member_id"))
    if payer_id not in member_ids:
        raise HTTPException(400, "paid_by_member_id invalid")
    if "split_member_ids" in updates:
        split_ids = updates["split_member_ids"] or [member["id"] for member in trip["members"]]
        for split_id in split_ids:
            if split_id not in member_ids:
                raise HTTPException(400, f"split member {split_id} invalid")
        updates["split_member_ids"] = split_ids
    else:
        split_ids = expense.get("split_member_ids") or [member["id"] for member in trip["members"]]

    if {"family_participants", "split_mode", "split_member_ids"} & field_names:
        raw_family = body.family_participants \
            if "family_participants" in field_names else expense.get("family_participants")
        updates["family_participants"] = _clean_family_participants(
            raw_family, effective_mode, split_ids, trip["members"]
        )

    # Preserve backend-managed size-freeze pins across client edits.
    if "weight_snapshots" in updates:
        frozen = expense.get("weight_frozen") or []
        old_snaps = expense.get("weight_snapshots") or {}
        new_snaps = dict(updates["weight_snapshots"] or {})
        for frozen_id in frozen:
            if frozen_id in old_snaps and frozen_id not in new_snaps:
                new_snaps[frozen_id] = old_snaps[frozen_id]
        updates["weight_snapshots"] = new_snaps or None

    history = None
    normalizations: list[dict] = []
    next_version = current_version + 1
    try:
        if conversion_inputs_changed:
            converted = await convert_expense(
                user_id=user["id"], trip_currency=trip_currency, date=effective_date,
                split_mode=effective_mode, members=trip["members"],
                original_amount=effective_source_amount,
                original_currency=effective_source_currency,
                original_custom_amounts=effective_original_custom,
                conversion=body.conversion, version=next_version, reason="inputs_changed",
                paid_by_member_id=payer_id,
            )
            updates.update({
                "amount": converted["amount"], "currency": trip_currency,
                "custom_amounts": converted["custom_amounts"], **converted["metadata"],
            })
            history = converted["history"]
            normalizations = converted.get("normalizations", [])
        elif allocation_write:
            if has_conversion:
                reallocated = locked_exact_reallocation_update(
                    expense=expense,
                    original_custom_amounts=effective_original_custom or {},
                    members=trip["members"], user_id=user["id"], version=next_version,
                )
                updates.update({
                    "custom_amounts": reallocated["custom_amounts"],
                    **reallocated["metadata"],
                })
                history = reallocated["history"]
                normalizations = reallocated.get("normalizations", [])
            else:
                # Lazily upgrade a legacy same-currency EXACT expense to precise metadata.
                converted = await convert_expense(
                    user_id=user["id"], trip_currency=trip_currency, date=effective_date,
                    split_mode=effective_mode, members=trip["members"],
                    original_amount=effective_source_amount,
                    original_currency=effective_source_currency,
                    original_custom_amounts=effective_original_custom,
                    conversion=None, version=1, reason="legacy_exact_upgraded",
                    paid_by_member_id=payer_id,
                )
                updates.update({
                    "amount": converted["amount"], "currency": trip_currency,
                    "custom_amounts": converted["custom_amounts"], **converted["metadata"],
                })
                history = converted["history"]
                normalizations = converted.get("normalizations", [])
        elif "split_mode" in updates and effective_mode != "EXACT":
            updates["custom_amounts"] = None
            updates["original_custom_amounts"] = None
    except (ExchangeRateError, ValueError) as exc:
        _conversion_http_error(exc)

    warning = None
    if conversion_write and trip.get("budget") is not None:
        canonical_candidate = float(updates.get("amount", expense.get("amount")))
        current = await _trip_spend(trip_id, excluding_expense_id=expense_id)
        budget_warning = _budget_warning_details(trip, current, canonical_candidate)
        warning = budget_warning["warning"] if budget_warning else None
        if budget_warning and not force:
            return {"requires_confirmation": True, **budget_warning}

    if not updates and history is None:
        return serialize_bson(expense)
    conversion_filter = _conversion_write_filter(
        trip_id, expense_id, expense, current_version
    ) if conversion_write else None
    return await _persist_expense_update(
        trip, expense_id, user, updates, conversion_filter=conversion_filter,
        history=history, normalizations=normalizations,
    )


async def _persist_expense_update(
    trip, expense_id, user, updates, *, conversion_filter=None, history=None, normalizations=(),
):
    trip_id = trip["id"]
    conversion_write = conversion_filter is not None
    query = conversion_filter if conversion_write else {"id": expense_id, "trip_id": trip_id}
    mutation = {"$set": updates}
    if history is not None:
        mutation["$push"] = {"conversion_history": history}
    activity_at = activity_timestamp()
    trip_version = trip.get("version", 0)

    async def transactional_write(session):
        result = await db.expenses.update_one(query, mutation, session=session)
        if conversion_write and getattr(result, "matched_count", 1) == 0:
            _conversion_conflict()
        if not _write_changed(result):
            return result
        trip_snapshot = {**trip, "version": trip_version}
        await _claim_trip_version(trip_snapshot, activity_at, session)
        return result

    async def standalone_write():
        result = await db.expenses.update_one(query, mutation)
        if conversion_write and getattr(result, "matched_count", 1) == 0:
            _conversion_conflict()
        if _write_changed(result):
            await touch_trip_activity_safely(db, trip_id, timestamp=activity_at)
        return result

    result = await run_optional_transaction(transactional_write, standalone_write)
    if conversion_write and getattr(result, "matched_count", 1) == 0:
        _conversion_conflict()
    changed = _write_changed(result)
    saved = await db.expenses.find_one(
        {"id": expense_id, "trip_id": trip_id}, {"_id": 0}
    )
    if changed:
        await record_money_normalizations(
            normalizations,
            actor_user_id=user["id"],
            trip_id=trip_id,
            resource_type="expense",
            resource_id=expense_id,
        )
        await record_admin_action(
            user, "expense.updated", trip=trip, resource_type="expense", resource_id=expense_id,
            changed_fields=updates.keys(),
        )
    return serialize_bson(saved)


@router.post("/trips/{trip_id}/expenses/{expense_id}/reconvert")
async def reconvert_expense(trip_id: str, expense_id: str, body: CorrectionCreate | ReconvertIn,
                            user=Depends(get_current_user)):
    if isinstance(body, CorrectionCreate):
        return await reviewed_adapters.correct(trip_id, expense_id, {"replace_expense"}, body, user)
    trip, expense = await _expense_modify_or_403(trip_id, expense_id, user)
    reject_legacy_write(trip, code="settlement_correction_required")
    if not MULTI_CURRENCY_EXPENSES_ENABLED:
        _foreign_disabled()
    current_version = int(expense.get("conversion_version") or 0)
    if body.expected_conversion_version != current_version:
        _conversion_conflict()
    trip_currency = trip.get("currency", "INR")
    source_currency = stored_original_currency(expense, trip_currency)
    if source_currency == trip_currency:
        raise HTTPException(422, {
            "code": "invalid_conversion",
            "message": "Same-currency expenses always use rate 1 and do not need reconversion",
            "retryable": False,
        })
    try:
        converted = await convert_expense(
            user_id=user["id"], trip_currency=trip_currency, date=expense.get("date"),
            split_mode=expense.get("split_mode", "PER_CAPITA"), members=trip["members"],
            original_amount=stored_original_amount(expense),
            original_currency=source_currency,
            original_custom_amounts=stored_original_custom_amounts(expense),
            conversion=ConversionRequest(
                mode="automatic", quote_id=body.quote_id, approved=body.approved,
                allow_stale=body.allow_stale,
            ),
            version=current_version + 1,
            reason="explicit_reconversion",
            paid_by_member_id=expense.get("paid_by_member_id"),
        )
    except (ExchangeRateError, ValueError) as exc:
        _conversion_http_error(exc)

    current = await _trip_spend(trip_id, excluding_expense_id=expense_id) \
        if trip.get("budget") is not None else 0.0
    budget_warning = _budget_warning_details(trip, current, converted["amount"])
    warning = budget_warning["warning"] if budget_warning else None
    if budget_warning and not body.force:
        return {"requires_confirmation": True, **budget_warning}
    updates = {
        "amount": converted["amount"], "currency": trip_currency,
        "custom_amounts": converted["custom_amounts"], **converted["metadata"],
    }
    query = _conversion_write_filter(trip_id, expense_id, expense, current_version)
    mutation = {"$set": updates, "$push": {"conversion_history": converted["history"]}}
    activity_at = activity_timestamp()

    async def transactional_write(session):
        result = await db.expenses.update_one(query, mutation, session=session)
        if getattr(result, "matched_count", 1) == 0:
            _conversion_conflict()
        if _write_changed(result):
            await _claim_trip_version(trip, activity_at, session)
        return result

    async def standalone_write():
        result = await db.expenses.update_one(query, mutation)
        if getattr(result, "matched_count", 1) == 0:
            _conversion_conflict()
        if _write_changed(result):
            await touch_trip_activity_safely(db, trip_id, timestamp=activity_at)
        return result

    result = await run_optional_transaction(transactional_write, standalone_write)
    if getattr(result, "matched_count", 1) == 0:
        _conversion_conflict()
    changed = _write_changed(result)
    saved = await db.expenses.find_one(
        {"id": expense_id, "trip_id": trip_id}, {"_id": 0}
    )
    if changed:
        await record_money_normalizations(
            converted.get("normalizations", []),
            actor_user_id=user["id"],
            trip_id=trip_id,
            resource_type="expense",
            resource_id=expense_id,
        )
        await record_admin_action(
            user, "expense.reconverted", trip=trip, resource_type="expense",
            resource_id=expense_id,
            changed_fields=(
                "amount", "currency", "custom_amounts", "conversion_history", "conversion_version",
            ),
        )
    return {"expense": serialize_bson(saved), "warning": warning}


@router.delete("/trips/{trip_id}/expenses/{expense_id}")
async def delete_expense(trip_id: str, expense_id: str, user=Depends(get_current_user),
                         body: CorrectionCreate | None = None):
    if body is not None:
        return await reviewed_adapters.correct(trip_id, expense_id, {"void_expense"}, body, user)
    # Creator, their family, or an admin may delete (404 if missing, 403 otherwise).
    trip, _expense = await _expense_modify_or_403(trip_id, expense_id, user)
    reject_legacy_write(trip, code="settlement_correction_required")
    activity_at = activity_timestamp()

    async def transactional_write(session):
        result = await db.expenses.delete_one(
            {"id": expense_id, "trip_id": trip_id}, session=session,
        )
        if _delete_changed(result):
            await _claim_trip_version(trip, activity_at, session)
        return result

    async def standalone_write():
        result = await db.expenses.delete_one({"id": expense_id, "trip_id": trip_id})
        if _delete_changed(result):
            await touch_trip_activity_safely(db, trip_id, timestamp=activity_at)
        return result

    result = await run_optional_transaction(transactional_write, standalone_write)
    if _delete_changed(result):
        # GridFS cleanup follows the committed domain delete. A failed membership race therefore
        # cannot strip a receipt from an expense that still exists.
        await delete_receipts_for_expense(expense_id)
        await record_admin_action(
            user, "expense.deleted", trip=trip, resource_type="expense", resource_id=expense_id,
        )
    return {"ok": True}
