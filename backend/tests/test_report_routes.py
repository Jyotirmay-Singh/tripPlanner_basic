"""Download contracts, access checks, and one-load-per-collection regression coverage."""

import asyncio
import io
from urllib.parse import unquote
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from pypdf import PdfReader

from routes import reports
from services.report_model import ReportReconciliationError, build_report_data
from scripts.generate_report_samples import sample_snapshot
from utils import balances as balance_service


@pytest.mark.parametrize('kind', ['xlsx', 'pdf'])
@pytest.mark.parametrize('name', ['दिवाली यात्रा 🚗', 'Family; "friends" / trip\r\n'])
def test_unicode_and_delimited_group_names_download_with_safe_filenames(monkeypatch, kind, name):
    source, _ = install(monkeypatch)
    source.trip['name'] = name
    response = asyncio.run(getattr(reports, 'report_' + kind)('sample-group', 'token'))
    content = asyncio.run(payload(response))
    disposition = response.headers['content-disposition']
    assert disposition.startswith('attachment; filename=')
    assert 'filename*=UTF-8\'\'' in disposition
    assert '\r' not in disposition and '\n' not in disposition
    assert disposition.encode('ascii')
    filename = unquote(disposition.split("filename*=UTF-8''", 1)[1])
    assert filename.endswith('_report.' + kind)
    assert '/' not in filename and '"' not in filename
    if kind == 'xlsx':
        assert load_workbook(io.BytesIO(content))['Summary']['A1'].value == name.replace('\r\n', '\n')
    else:
        assert content.startswith(b'%PDF')


class Cursor:
    def __init__(self, rows):
        self.rows = rows
        self.lengths = []

    async def to_list(self, length=None):
        self.lengths.append(length)
        return list(self.rows)


class Collection:
    def __init__(self, rows=(), one=None):
        self.cursor = Cursor(rows)
        self.find = Mock(return_value=self.cursor)
        self.find_one = AsyncMock(return_value=one)


def install(monkeypatch, snapshot=None):
    snapshot = snapshot or sample_snapshot()
    snapshot.trip['owner_id'] = 'owner'
    fake = SimpleNamespace(
        users=Collection(one={'id': 'owner', 'community_age_band': '18_plus', 'community_terms_version': '2026-11-13'}),
        trips=Collection(one=snapshot.trip),
        expenses=Collection(snapshot.expenses),
        settlements=Collection(snapshot.settlements),
        payments=Collection(snapshot.payments),
        money_migration_adjustments=Collection(one=snapshot.migration_adjustment),
    )
    monkeypatch.setattr(reports, 'db', fake)
    monkeypatch.setattr(reports, 'decode_token', Mock(return_value={'sub': 'owner'}))
    monkeypatch.setattr(reports, '_trip_or_404', AsyncMock(return_value=snapshot.trip))
    return snapshot, fake


async def payload(response):
    return b''.join([chunk async for chunk in response.body_iterator])


@pytest.mark.parametrize('kind,mime', [('xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), ('pdf', 'application/pdf')])
def test_download_loads_each_source_once_and_preserves_public_contract(monkeypatch, kind, mime):
    source, fake = install(monkeypatch)
    note = 'Shared in the app only'
    source.expenses[0]['note'] = note
    source.expenses[0].update(actor_role='super_admin', actor_name_snapshot='Application Admin')
    monkeypatch.setattr(reports, '_compute_balances', AsyncMock(side_effect=AssertionError('Export must reuse preloaded records')))
    route = getattr(reports, 'report_' + kind)
    response = asyncio.run(route('sample-group', 'token'))
    content = asyncio.run(payload(response))
    assert response.media_type == mime
    assert response.headers['content-disposition'] == 'attachment; filename=Coastal_Journey_-_Sample_report.' + kind
    reports.decode_token.assert_called_once_with('token')
    reports._trip_or_404.assert_awaited_once_with('sample-group', {
        'id': 'owner',
        'community_age_band': '18_plus',
        'community_terms_version': '2026-11-13',
    })
    fake.users.find_one.assert_awaited_once()
    for collection in (fake.expenses, fake.settlements, fake.payments):
        collection.find.assert_called_once()
        assert collection.cursor.lengths == [None]
    fake.money_migration_adjustments.find_one.assert_awaited_once()
    assert 'status' in fake.settlements.find.call_args.args[0]
    if kind == 'xlsx':
        wb = load_workbook(io.BytesIO(content))
        assert wb.sheetnames == ['Summary', 'Members & Families', 'Transactions', 'Payments']
        assert wb['Summary']['B9'].value == build_report_data(source).net
        assert not any(note in str(cell) for sheet in wb for row in sheet.values for cell in row)
        assert not any('Application Admin' in str(cell) for sheet in wb for row in sheet.values for cell in row)
    else:
        assert content.startswith(b'%PDF')
        pages = PdfReader(io.BytesIO(content)).pages
        assert len(pages) >= 4
        assert note not in ' '.join(page.extract_text() for page in pages)
        assert 'Application Admin' not in ' '.join(page.extract_text() for page in pages)


@pytest.mark.parametrize('kind', ['xlsx', 'pdf'])
def test_export_rejects_unknown_user_before_loading_group_records(monkeypatch, kind):
    _, fake = install(monkeypatch)
    fake.users.find_one.return_value = None
    with pytest.raises(HTTPException) as error:
        asyncio.run(getattr(reports, 'report_' + kind)('sample-group', 'token'))
    assert error.value.status_code == 401
    reports._trip_or_404.assert_not_awaited()
    fake.expenses.find.assert_not_called()


@pytest.mark.parametrize('kind', ['xlsx', 'pdf'])
def test_export_preserves_group_access_check(monkeypatch, kind):
    _, fake = install(monkeypatch)
    reports._trip_or_404.side_effect = HTTPException(403, 'Not a group member')
    with pytest.raises(HTTPException) as error:
        asyncio.run(getattr(reports, 'report_' + kind)('sample-group', 'token'))
    assert error.value.status_code == 403
    fake.expenses.find.assert_not_called()


@pytest.mark.parametrize('kind', ['xlsx', 'pdf'])
def test_reconciliation_failure_returns_409_before_starting_download(monkeypatch, kind):
    install(monkeypatch)
    monkeypatch.setattr(reports, 'build_report_data', Mock(side_effect=ReportReconciliationError('Allocation total mismatch.')))
    with pytest.raises(HTTPException) as error:
        asyncio.run(getattr(reports, 'report_' + kind)('sample-group', 'token'))
    assert error.value.status_code == 409
    assert 'could not be reconciled' in error.value.detail
    assert 'Ask the group owner to review the source records.' in error.value.detail
    assert 'Allocation total mismatch.' in error.value.detail


@pytest.mark.parametrize('simplify', [True, False])
def test_exports_use_the_same_plan_as_the_authoritative_balance_route(monkeypatch, simplify):
    source, fake = install(monkeypatch)
    source.trip['simplify_debts'] = simplify
    monkeypatch.setattr(balance_service, 'db', fake)
    balance = asyncio.run(balance_service._compute_balances('sample-group'))
    wb = load_workbook(io.BytesIO(asyncio.run(payload(asyncio.run(reports.report_xlsx('sample-group', 'token'))))))
    rows = list(wb['Payments'].values)
    expected_names = {a.account_id: a.name for a in build_report_data(source).accounts}
    actual = [(r[0], r[1], r[2]) for r in rows if r[3] == 'Suggested']
    assert actual == [(expected_names[t['from_member_id']], expected_names[t['to_member_id']], t['amount']) for t in balance['transfers']]
    assert wb['Payments']['A2'].value == 'Suggested payer'
    assert wb['Payments']['B2'].value == 'Suggested receiver'
    assert next(r[2] for r in rows if r[0] == 'Outstanding plan total') == sum(t['amount'] for t in balance['transfers'])


def test_json_report_contract_still_uses_existing_aggregation(monkeypatch):
    source, _ = install(monkeypatch)
    monkeypatch.setattr(reports, '_compute_balances', AsyncMock(return_value={'net': {'example': 0}}))
    result = asyncio.run(reports.report('sample-group', {'id': 'owner'}))
    assert set(result) == {'trip', 'total_expense', 'budget', 'by_category', 'by_date', 'balances'}
    assert result['total_expense'] == 251152
    assert result['balances'] == {'net': {'example': 0}}


@pytest.mark.parametrize('kind', ['xlsx', 'pdf', 'json'])
@pytest.mark.parametrize('collection', ['expenses', 'settlements', 'payments'])
def test_reports_reject_unconverted_foreign_amounts_instead_of_mislabelling_totals(monkeypatch, kind, collection):
    source = sample_snapshot()
    getattr(source, collection)[0]['currency'] = 'USD'
    install(monkeypatch, source)
    balance = AsyncMock()
    monkeypatch.setattr(reports, '_compute_balances', balance)
    with pytest.raises(HTTPException) as error:
        if kind == 'json':
            asyncio.run(reports.report('sample-group', {'id': 'owner'}))
        else:
            asyncio.run(getattr(reports, 'report_' + kind)('sample-group', 'token'))
    assert error.value.status_code == 409
    assert 'group currency' in error.value.detail
    balance.assert_not_awaited()


def test_expense_loader_has_no_accounting_row_cap(monkeypatch):
    _, fake = install(monkeypatch)
    asyncio.run(reports._load_report_expenses('sample-group'))
    assert fake.expenses.cursor.lengths == [None]


@pytest.mark.parametrize('kind', ['xlsx', 'pdf'])
def test_http_download_stream_uses_existing_url_token_and_response_type(monkeypatch, kind):
    install(monkeypatch)
    app = FastAPI()
    app.include_router(reports.router, prefix='/api')
    with TestClient(app) as client:
        missing_token = client.get('/api/trips/sample-group/report.' + kind)
        assert missing_token.status_code == 422
        response = client.get('/api/trips/sample-group/report.' + kind, params={'token': 'token'})
    assert response.status_code == 200
    assert response.headers['content-disposition'].endswith('_report.' + kind)
    if kind == 'xlsx':
        assert 'spreadsheet' in response.headers['content-type']
        assert load_workbook(io.BytesIO(response.content))['Summary']['B9'].value == 251152
    else:
        assert response.headers['content-type'] == 'application/pdf'
        assert PdfReader(io.BytesIO(response.content)).pages


@pytest.mark.parametrize("kind", ["xlsx", "pdf"])
def test_versioned_exports_reuse_effective_ledger_without_review_notes(monkeypatch, kind):
    source, fake = install(monkeypatch)
    effective = SimpleNamespace(
        trip={**source.trip, "expense_settlement_schema_version": 2},
        accounting_members=source.trip["members"],
        expenses=list(source.expenses), settlements=list(source.settlements),
        payments=list(source.payments),
        adjustments=(source.migration_adjustment or {}).get("vector", {}),
    )
    monkeypatch.setattr(reports, "_effective_report", AsyncMock(return_value=effective))
    explanation = "Correction merged-review: retained financial review evidence"
    monkeypatch.setattr(reports, "_review_explanations", Mock(return_value=[explanation]))
    response = asyncio.run(getattr(reports, "report_" + kind)("sample-group", "token"))
    content = asyncio.run(payload(response))
    for collection in (fake.expenses, fake.settlements, fake.payments):
        collection.find.assert_not_called()
    if kind == "xlsx":
        workbook = load_workbook(io.BytesIO(content))
        assert workbook.sheetnames == ['Summary', 'Members & Families', 'Transactions', 'Payments']
        assert workbook['Summary']['B9'].value == build_report_data(source).net
        assert explanation not in [cell.value for sheet in workbook for row in sheet for cell in row]
    else:
        text = " ".join(page.extract_text() for page in PdfReader(io.BytesIO(content)).pages)
        assert explanation not in text and 'Financial Review' not in text
        assert '2,51,152' in text
