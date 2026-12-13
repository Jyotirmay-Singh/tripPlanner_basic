"""Report endpoints: unchanged download contracts, one reconciled snapshot per export."""

import io
import re
import unicodedata
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Depends
from fastapi.responses import StreamingResponse

from database import db
from utils.deps import get_current_user, _trip_or_404, is_trip_admin
from utils.date_rules import ensure_date_range
from utils.balances import _compute_balances, project_ledger_balances
from utils.security import decode_token, validate_session
from utils.money_policy import whole_money
from services.report_model import ReportSnapshot, ReportReconciliationError, build_report_data, validate_report_currency
from services.report_xlsx import build_report_xlsx
from services.report_pdf import build_report_pdf
from services.community_safety import require_community_access

router = APIRouter()


def _money_value(value, currency: str = "INR") -> int:
    return whole_money(value, reject_nonzero_to_zero=False)


def _download_disposition(name: str, extension: str) -> str:
    # HTTP headers are Latin-1; RFC 6266/5987 carries Unicode names in filename*.
    # Strip path/header delimiters without changing the group name in the report.
    stem = re.sub(r'[\x00-\x1f\x7f/\\:"<>|?*\ud800-\udfff]', '_', str(name or 'Group')).strip()
    stem = stem.replace(' ', '_')[:150] or 'Group'
    filename = f'{stem}_report.{extension}'
    if re.fullmatch(r'[A-Za-z0-9_.-]+', filename):
        return f'attachment; filename={filename}'
    fallback = unicodedata.normalize('NFKD', stem).encode('ascii', 'ignore').decode('ascii')
    fallback = re.sub(r'[^A-Za-z0-9_.-]', '_', fallback).strip('._-') or 'Group'
    return f'attachment; filename="{fallback}_report.{extension}"; filename*=UTF-8\'\'{quote(filename, safe="")}'


async def _load_report_expenses(trip_id: str) -> list:
    """Load the complete transaction set, including money-back entries."""
    return await db.expenses.find({"trip_id": trip_id}, {"_id": 0}).to_list(length=None)


async def _load_report_transfers(trip_id: str) -> tuple[list, list]:
    settlements = await db.settlements.find(
        {"trip_id": trip_id, "status": {"$ne": "pending"}}, {"_id": 0}
    ).to_list(None)
    payments = await db.payments.find({"trip_id": trip_id}, {"_id": 0}).to_list(None)
    return [row for row in settlements if row.get("status") != "pending"], payments


async def _effective_report(trip, user):
    if trip.get("expense_settlement_schema_version") != 2:
        return None
    from services.effective_reads import read_effective_ledger
    return await read_effective_ledger(trip["id"], user, db, coverage=True)


def _review_explanations(ledger):
    if ledger is None:
        return []
    from services.expense_coverage import build_coverage_snapshot
    from services.coverage_support import money
    from services.settlement_engine import to_scaled
    snapshot = build_coverage_snapshot(ledger, infer_history=False)
    rows = [f"Correction {row.get('proposal_id', row['id'])}: {row['operation']}; {row['reason']}"
            for row in ledger.corrections]
    rows += [f"Retained credit {key}: {money(to_scaled(source['amount']) - snapshot.claimed.get(key, 0))} {ledger.trip['currency']}"
             for key, source in snapshot.sources.items() if to_scaled(source['amount']) > snapshot.claimed.get(key, 0)]
    rows += [f"Payment review {row['id']}: {row['status']}" for row in snapshot.pending_reports]
    return rows


async def _load_migration_adjustment(trip_id: str):
    collection = getattr(db, "money_migration_adjustments", None)
    if collection is None:
        return None
    return await collection.find_one({"trip_id": trip_id}, {"_id": 0})


async def _download_report_data(trip_id: str, token: str):
    payload = decode_token(token)
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0})
    if not user:
        raise HTTPException(401, "User not found")
    validate_session(payload, user)
    await require_community_access(db, user, "account")
    trip = ensure_date_range(await _trip_or_404(trip_id, user))
    effective = await _effective_report(trip, user)
    if effective:
        trip = {**effective.trip, "members": effective.accounting_members or effective.trip["members"]}
        expenses = effective.expenses
        settlements = [row for row in effective.settlements if row.get("status") != "pending"]
        payments = effective.payments
        migration = {"vector": effective.adjustments} if effective.adjustments else None
    else:
        expenses = await _load_report_expenses(trip_id)
        settlements, payments = await _load_report_transfers(trip_id)
        migration = await _load_migration_adjustment(trip_id)
    snapshot = ReportSnapshot(trip, tuple(expenses), tuple(settlements), tuple(payments), migration,
                              financial_review=tuple(_review_explanations(effective)))
    try:
        return build_report_data(snapshot, diagnostic=is_trip_admin(trip, user))
    except ReportReconciliationError as exc:
        raise HTTPException(
            409, "This report could not be reconciled with the group's balances. "
            "Ask the group owner to review the source records. " + str(exc)
        ) from exc


@router.get("/trips/{trip_id}/report")
async def report(trip_id: str, user=Depends(get_current_user)):
    await require_community_access(db, user, "account")
    trip = ensure_date_range(await _trip_or_404(trip_id, user))
    effective = await _effective_report(trip, user)
    if effective:
        trip = effective.trip
        expenses = effective.expenses
        settlements = [row for row in effective.settlements if row.get("status") != "pending"]
        payments = effective.payments
    else:
        expenses = await _load_report_expenses(trip_id)
        settlements, payments = await _load_report_transfers(trip_id)
    try:
        currency = validate_report_currency(trip, expenses=expenses, settlements=settlements, payments=payments)
    except ReportReconciliationError as exc:
        raise HTTPException(409, str(exc)) from exc
    bal = project_ledger_balances(effective) if effective else await _compute_balances(
        trip_id, diagnostic=is_trip_admin(trip, user))
    # category breakdown — signed amounts net together (a refund reduces its category + the total).
    by_cat = {}
    by_date = {}
    total_expense = 0.0
    for e in expenses:
        by_cat[e["category"]] = by_cat.get(e["category"], 0) + e["amount"]
        by_date[e["date"]] = by_date.get(e["date"], 0) + e["amount"]
        total_expense += e["amount"]
    return {
        "trip": trip,
        "total_expense": _money_value(total_expense, currency),
        "budget": trip.get("budget"),
        "by_category": [
            {"category": k, "amount": _money_value(v, currency)}
            for k, v in by_cat.items()
        ],
        "by_date": [
            {"date": k, "amount": _money_value(v, currency)}
            for k, v in sorted(by_date.items())
        ],
        "balances": bal,
    }


@router.get("/trips/{trip_id}/report.xlsx")
async def report_xlsx(trip_id: str, token: str, _unused=None):
    data = await _download_report_data(trip_id, token)
    return StreamingResponse(
        io.BytesIO(build_report_xlsx(data)),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": _download_disposition(data.snapshot.trip.get('name'), 'xlsx')},
    )


@router.get("/trips/{trip_id}/report.pdf")
async def report_pdf(trip_id: str, token: str, _unused=None):
    data = await _download_report_data(trip_id, token)
    return StreamingResponse(
        io.BytesIO(build_report_pdf(data)),
        media_type="application/pdf",
        headers={"Content-Disposition": _download_disposition(data.snapshot.trip.get('name'), 'pdf')},
    )
