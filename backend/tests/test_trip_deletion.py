"""Group deletion checks use current settlement state and current ownership."""

import asyncio
from copy import deepcopy
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from config import SUPER_ADMIN_EMAIL
from models.financial_correction import CorrectionPreview
from routes import trips
from services import financial_corrections, reconciliation_cases
from services.coverage_allocations import plan_direct_allocations
from services.coverage_support import CoverageError, fingerprint
from services.expense_coverage import build_coverage_snapshot
from services.ledger_snapshot import LedgerSnapshot
from services.trip_deletion import require_trip_deletion_allowed, trip_is_settled
from tests.test_expense_coverage import applied, expense, ledger, share, trip
from tests.test_financial_corrections import planned, version_two
from utils import deps
from utils.balances import project_ledger_balances
from utils.common import now_utc


OWNER = {"id": "admin"}
APPLICATION_ADMIN = {"id": "application-admin", "email": SUPER_ADMIN_EMAIL, "role": "super_admin"}
UNSETTLED_MESSAGE = "Settle outstanding balances and resolve any pending payments or financial reviews before deleting this group."


def deletion_ledger(expense_amount=None):
    group = trip()
    group["admin_ids"].append("group-admin")
    group["user_ids"].append("group-admin")
    expenses = [] if expense_amount is None else [expense(amount=expense_amount)]
    return LedgerSnapshot(group, expenses)


def covered_ledger():
    initial = build_coverage_snapshot(ledger())
    covered = applied(initial, plan_direct_allocations(
        initial, [{"share_id": share(initial)["id"], "amount": "100"}],
    ))
    return version_two(covered.ledger)


@pytest.mark.parametrize("settled,viewer,status", [
    (True, OWNER, None),
    (False, OWNER, 409),
    (True, APPLICATION_ADMIN, 403),
    (False, APPLICATION_ADMIN, 403),
    (True, {"id": "group-admin"}, 403),
    (False, {"id": "group-admin"}, 403),
    (True, {"id": "u_b"}, 403),
    (False, {"id": "u_b"}, 403),
    (True, {"id": "stranger"}, 403),
    (False, {"id": "stranger"}, 403),
    (False, {"id": "admin", "is_super_admin": True}, 409),
    (False, {"id": "admin", "role": "super_admin", "email": "other@gmail.com"}, 409),
])
def test_deletion_permission_matrix(settled, viewer, status):
    data = deletion_ledger(None if settled else 100)
    before = deepcopy(data)
    if status is None:
        require_trip_deletion_allowed(data, viewer)
    else:
        with pytest.raises(HTTPException) as error:
            require_trip_deletion_allowed(data, viewer)
        assert error.value.status_code == status
        assert error.value.detail == (
            UNSETTLED_MESSAGE if status == 409 else "You don’t have permission to delete this group."
        )
    assert data == before


@pytest.mark.parametrize("settled", [True, False])
def test_application_admin_can_delete_their_own_group(settled):
    data = deletion_ledger(None if settled else 100)
    data.trip["owner_id"] = APPLICATION_ADMIN["id"]
    data.trip["user_ids"].append(APPLICATION_ADMIN["id"])
    if settled:
        require_trip_deletion_allowed(data, APPLICATION_ADMIN)
    else:
        with pytest.raises(HTTPException) as error:
            require_trip_deletion_allowed(data, APPLICATION_ADMIN)
        assert error.value.status_code == 409


@pytest.mark.parametrize("viewer_id", ["u_b", "group-admin"])
def test_deletion_by_member_or_group_admin_is_rejected_before_loading_the_ledger(monkeypatch, viewer_id):
    data = deletion_ledger(100)
    monkeypatch.setattr(deps, "_trip_or_404", AsyncMock(return_value=data.trip))
    load_ledger = AsyncMock()
    monkeypatch.setattr(trips, "load_ledger", load_ledger)

    with pytest.raises(HTTPException) as error:
        asyncio.run(trips.delete_trip(data.trip["id"], user={"id": viewer_id}))

    assert error.value.status_code == 403
    assert error.value.detail == "You don’t have permission to delete this group."
    load_ledger.assert_not_awaited()


@pytest.mark.parametrize("simplify_debts", [True, False], ids=["simplified", "direct"])
@pytest.mark.parametrize("amounts,projection_status", [
    pytest.param(("0.49",), "settled_within_rounding", id="below-half-unit"),
    pytest.param(("0.50",), "settled_within_rounding", id="half-unit-tie"),
    pytest.param(("0.51",), "open", id="above-half-unit"),
    pytest.param(("-0.49",), "settled_within_rounding", id="rounding-only-refund"),
    pytest.param(("-0.51",), "open", id="payable-refund"),
    pytest.param(("0.30", "0.30"), "open", id="fractional-expenses-combine"),
])
def test_owner_deletion_follows_whole_unit_transfers(simplify_debts, amounts, projection_status):
    data = deletion_ledger()
    data.trip["simplify_debts"] = simplify_debts
    data.expenses = [expense(f"legacy-{index}", amount) for index, amount in enumerate(amounts)]
    before = deepcopy(data)

    balances = project_ledger_balances(data)
    assert balances["settlement_projection"]["status"] == projection_status
    if projection_status == "open":
        assert [row["amount"] for row in balances["transfers"]] == [1]
        with pytest.raises(HTTPException) as error:
            require_trip_deletion_allowed(data, OWNER)
        assert error.value.status_code == 409
    else:
        assert balances["transfers"] == []
        require_trip_deletion_allowed(data, OWNER)
    assert data == before


@pytest.mark.parametrize("payment_kind", ["payments", "settlements"])
@pytest.mark.parametrize("expense_amount", [100, "100.49"])
def test_recorded_payment_can_settle_the_group_for_deletion(payment_kind, expense_amount):
    data = deletion_ledger(expense_amount)
    getattr(data, payment_kind).append({
        "id": "paid", "amount": 100, "from_member_id": "b", "to_member_id": "a", "status": "paid",
    })
    require_trip_deletion_allowed(data, OWNER)
    with pytest.raises(HTTPException) as error:
        require_trip_deletion_allowed(data, APPLICATION_ADMIN)
    assert error.value.status_code == 403


@pytest.mark.parametrize("collection,row", [
    ("attempts", {"id": "pending", "status": "awaiting_confirmation"}),
    ("attempts", {"id": "sent", "status": "expired", "sender_reported_by": "u_b"}),
    ("settlements", {"id": "pending", "status": "pending", "amount": 100}),
])
@pytest.mark.parametrize("expense_amount", [None, "0.49"], ids=["exact-zero", "rounded-zero"])
def test_legacy_pending_payment_keeps_group_unsettled(collection, row, expense_amount):
    data = deletion_ledger(expense_amount)
    getattr(data, collection).append({**row, "from_member_id": "b", "to_member_id": "a"})
    with pytest.raises(HTTPException) as error:
        require_trip_deletion_allowed(data, OWNER)
    assert error.value.status_code == 409
    assert not trip_is_settled(data)


def test_direct_debt_cycle_is_unsettled_despite_zero_net_balances():
    data = deletion_ledger()
    data.trip["simplify_debts"] = False
    data.expenses = [
        expense(), expense("second", 100, "b", ("c",)), expense("third", 100, "c", ("a",)),
    ]
    balances = project_ledger_balances(data)
    assert not any(balances["net"].values())
    assert balances["transfers"]
    with pytest.raises(HTTPException) as error:
        require_trip_deletion_allowed(data, OWNER)
    assert error.value.status_code == 409
    assert not trip_is_settled(data)


def test_reviewed_group_with_open_shares_is_unsettled_despite_zero_net():
    data = version_two(ledger([expense(), expense("reverse", 100, "b", ("a",))]))
    with pytest.raises(HTTPException) as error:
        require_trip_deletion_allowed(data, OWNER)
    assert error.value.status_code == 409
    assert not trip_is_settled(data)


def test_reviewed_settled_group_can_be_archived_by_its_owner(monkeypatch):
    data = covered_ledger()
    proposal = planned(data, "archive_trip", data.trip["id"])
    archive_fields = proposal["event"]["trip_change"]["after"]
    assert archive_fields["archived_at"]
    plan_hash = fingerprint(proposal)
    reason = proposal["event"]["reason"]
    correction = {
        "id": proposal["event"]["id"],
        "operation": "archive_trip",
        "plan": proposal,
        "plan_hash": plan_hash,
        "reason": reason,
        "expires_at": (now_utc() + timedelta(minutes=1)).isoformat(),
        "approvals": [{
            "actor_user_id": OWNER["id"], "action": "admin_approve", "plan_hash": plan_hash, "reason": reason,
        }],
    }
    database = SimpleNamespace(
        trips=SimpleNamespace(
            update_one=AsyncMock(),
            find_one=AsyncMock(return_value={**data.trip, **archive_fields}),
        ),
        financial_correction_events=SimpleNamespace(insert_one=AsyncMock()),
    )
    monkeypatch.setattr(financial_corrections, "db", database)
    monkeypatch.setattr(financial_corrections, "load_ledger", AsyncMock(return_value=data))
    monkeypatch.setattr(reconciliation_cases, "resolve_evidenced_cases", AsyncMock())

    assert asyncio.run(financial_corrections.apply(data.trip, OWNER, correction, "archive-session"))
    assert correction["status"] == "applied"
    database.trips.update_one.assert_awaited_once_with(
        {"id": data.trip["id"]}, {"$set": archive_fields}, session="archive-session",
    )
    database.financial_correction_events.insert_one.assert_awaited_once()


def test_pending_payment_report_keeps_reviewed_group_unsettled():
    data = covered_ledger()
    data.attempts.append({
        "id": "pending", "status": "awaiting_confirmation", "from_member_id": "b", "to_member_id": "a",
    })
    with pytest.raises(HTTPException) as error:
        require_trip_deletion_allowed(data, OWNER)
    assert error.value.status_code == 409
    assert not trip_is_settled(data)


def test_reviewed_archive_preview_rejects_unsettled_owner():
    data = version_two(ledger())
    with pytest.raises(HTTPException) as error:
        planned(data, "archive_trip", data.trip["id"])
    assert error.value.status_code == 409
    assert error.value.detail == UNSETTLED_MESSAGE


@pytest.mark.parametrize("blocker", ["unallocated-credit", "open-review"])
def test_reviewed_archive_requires_financial_work_to_clear_even_with_zero_transfers(blocker):
    data = covered_ledger()
    if blocker == "unallocated-credit":
        data.payments.extend([
            {"id": "extra-out", "from_member_id": "b", "to_member_id": "a", "amount": 1},
            {"id": "extra-in", "from_member_id": "a", "to_member_id": "b", "amount": 1},
        ])
    else:
        data.reconciliation_cases.append({"id": "open-review", "status": "open", "evidence": {}})
    assert project_ledger_balances(data)["transfers"] == []

    with pytest.raises(HTTPException) as error:
        planned(data, "archive_trip", data.trip["id"])
    assert error.value.status_code == 409
    assert error.value.detail == UNSETTLED_MESSAGE


@pytest.mark.parametrize("settled", [False, True])
def test_reviewed_archive_requires_ordinary_group_ownership(settled):
    data = covered_ledger() if settled else version_two(ledger())
    current = build_coverage_snapshot(data, infer_history=False)
    body = CorrectionPreview(expected_snapshot_id=current.snapshot_id, operation="archive_trip",
        target_id=data.trip["id"], changes={}, reason="Remove the group after administrator review")
    operation = financial_corrections.plan(
        data.trip, APPLICATION_ADMIN, data, body, "deletion", now_utc().isoformat(),
    )
    with pytest.raises(HTTPException) as error:
        asyncio.run(operation)
    assert error.value.status_code == 403


@pytest.mark.parametrize("settled,viewer,status", [
    (False, OWNER, 409),
    (True, APPLICATION_ADMIN, 403),
    (True, {"id": "u_b"}, 403),
])
def test_reviewed_archive_application_rechecks_current_authority(monkeypatch, settled, viewer, status):
    data = covered_ledger() if settled else version_two(ledger())
    monkeypatch.setattr(financial_corrections, "load_ledger", AsyncMock(return_value=data))
    database = MagicMock()
    monkeypatch.setattr(financial_corrections, "db", database)
    correction = {
        "operation": "archive_trip", "plan": {"basis_hash": financial_corrections.basis(data)},
        "expires_at": (now_utc() + timedelta(minutes=1)).isoformat(),
    }
    with pytest.raises(HTTPException) as error:
        asyncio.run(financial_corrections.apply(data.trip, viewer, correction, None))
    assert error.value.status_code == status
    assert database.mock_calls == []


def test_reviewed_archive_rejects_a_pending_payment_added_after_preview(monkeypatch):
    data = covered_ledger()
    proposal = planned(data, "archive_trip", data.trip["id"])
    data.attempts.append({
        "id": "new-attempt", "status": "awaiting_confirmation", "from_member_id": "b", "to_member_id": "a",
    })
    correction = {
        "operation": "archive_trip", "plan": proposal,
        "expires_at": (now_utc() + timedelta(minutes=1)).isoformat(),
    }
    database = MagicMock()
    monkeypatch.setattr(financial_corrections, "db", database)
    monkeypatch.setattr(financial_corrections, "load_ledger", AsyncMock(return_value=data))

    with pytest.raises(CoverageError) as error:
        asyncio.run(financial_corrections.apply(data.trip, OWNER, correction, None))
    assert error.value.code == "correction_dependencies_changed"
    assert database.mock_calls == []


@pytest.mark.parametrize("expense_amount,viewer,deleted_count,status,detail", [
    (100, OWNER, 1, 409, UNSETTLED_MESSAGE),
    (None, APPLICATION_ADMIN, 1, 403, "You don’t have permission to delete this group."),
    ("0.49", OWNER, 0, 409, "Group settings or balances changed. Refresh and try again."),
])
def test_rejected_deletion_performs_no_cleanup(monkeypatch, expense_amount, viewer, deleted_count, status, detail):
    data = deletion_ledger(expense_amount)
    database = MagicMock()
    database.trips.delete_one = AsyncMock(return_value=SimpleNamespace(deleted_count=deleted_count))
    monkeypatch.setattr(trips, "db", database)
    monkeypatch.setattr(trips, "_trip_owner_or_403", AsyncMock(return_value=data.trip))
    monkeypatch.setattr(trips, "load_ledger", AsyncMock(return_value=data))
    monkeypatch.setattr(trips, "run_optional_transaction", lambda _, fallback: fallback())
    revoke = AsyncMock()
    receipts = AsyncMock()
    monkeypatch.setattr(trips, "revoke_trip_invites", revoke)
    monkeypatch.setattr(trips, "delete_receipts_for_trip", receipts)

    with pytest.raises(HTTPException) as error:
        asyncio.run(trips.delete_trip(data.trip["id"], user=viewer))
    assert error.value.status_code == status
    assert error.value.detail == detail
    revoke.assert_not_awaited()
    receipts.assert_not_awaited()
    if deleted_count == 0:
        database.trips.delete_one.assert_awaited_once()
        assert len(database.mock_calls) == 1
    else:
        assert database.mock_calls == []


def test_rounding_only_deletion_rechecks_ownership_in_the_ledger(monkeypatch):
    data = deletion_ledger("0.49")
    monkeypatch.setattr(deps, "_trip_or_404", AsyncMock(return_value=deepcopy(data.trip)))
    data.trip["owner_id"] = "group-admin"
    monkeypatch.setattr(trips, "load_ledger", AsyncMock(return_value=data))
    monkeypatch.setattr(trips, "run_optional_transaction", lambda _, fallback: fallback())
    database = MagicMock()
    monkeypatch.setattr(trips, "db", database)

    with pytest.raises(HTTPException) as error:
        asyncio.run(trips.delete_trip(data.trip["id"], user=OWNER))
    assert error.value.status_code == 403
    assert database.mock_calls == []


@pytest.mark.parametrize("expense_amount,viewer", [(None, OWNER), ("0.49", OWNER)])
@pytest.mark.parametrize("session", [None, "deletion-session"])
def test_permitted_deletion_checks_snapshot_and_cleans_group(monkeypatch, expense_amount, viewer, session):
    data = deletion_ledger(expense_amount)
    data.trip["version"] = 7
    names = (
        "expenses", "settlements", "payments", "payment_attempts", "payment_proofs", "join_requests",
        "notification_outbox", "chat_messages", "chat_reads", "chat_counters",
    )
    collections = {name: SimpleNamespace(delete_many=AsyncMock()) for name in names}
    collections["trips"] = SimpleNamespace(delete_one=AsyncMock(
        return_value=SimpleNamespace(deleted_count=1),
    ))
    monkeypatch.setattr(trips, "db", SimpleNamespace(**collections))
    monkeypatch.setattr(deps, "_trip_or_404", AsyncMock(return_value=data.trip))
    loader = AsyncMock(return_value=data)
    monkeypatch.setattr(trips, "load_ledger", loader)

    async def transaction(callback, fallback):
        return await callback(session) if session is not None else await fallback()

    monkeypatch.setattr(trips, "run_optional_transaction", transaction)
    for name in ("revoke_trip_invites", "delete_receipts_for_trip", "release_trip_claims", "record_admin_action"):
        monkeypatch.setattr(trips, name, AsyncMock())
    monkeypatch.setattr(trips, "chat_connections", SimpleNamespace(disconnect_trip=AsyncMock()))

    app = FastAPI()
    app.include_router(trips.router, prefix="/api")
    app.dependency_overrides[trips.get_current_user] = lambda: viewer
    with TestClient(app) as client:
        response = client.delete(f"/api/trips/{data.trip['id']}")
    assert response.status_code == 200
    assert response.json() == {"ok": True}
    loader.assert_awaited_once_with(data.trip["id"], trips.db, session=session, coverage=True)
    options = {"session": session} if session is not None else {}
    collections["trips"].delete_one.assert_awaited_once_with({
        "id": data.trip["id"], "owner_id": data.trip["owner_id"], "version": 7,
    }, **options)
    for name in names:
        collections[name].delete_many.assert_awaited_once_with({"trip_id": data.trip["id"]}, **options)
    trips.revoke_trip_invites.assert_awaited_once_with(data.trip["id"], viewer["id"])
    trips.delete_receipts_for_trip.assert_awaited_once_with(data.trip["id"])
    trips.release_trip_claims.assert_awaited_once_with(data.trip["id"])
    trips.chat_connections.disconnect_trip.assert_awaited_once_with(data.trip["id"])
