from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from models.expense import ExpenseIn
from routes import expenses
from services.expense_idempotency import intent_fingerprint
from utils import deps


CREATE_PAYLOAD = {
    "amount": 20, "currency": "INR", "category": "Food", "description": "Dinner",
    "date": "09-12-26", "paid_by_member_id": "member", "split_member_ids": ["member"],
}


@pytest.fixture
def expense_api(monkeypatch):
    trip = {
        "id": "trip", "currency": "INR", "owner_id": "author", "admin_ids": [],
        "user_ids": ["author", "reader"],
        "members": [{"id": "member", "kind": "individual", "user_id": "author", "name": "Author"}],
    }
    documents = {}

    async def insert(doc):
        documents[doc["id"]] = deepcopy(doc)

    async def find(query, _projection):
        return deepcopy(documents.get(query["id"]))

    async def update(query, mutation):
        documents[query["id"]].update(deepcopy(mutation["$set"]))
        return SimpleNamespace(modified_count=1)

    def aggregate(_pipeline):
        return SimpleNamespace(to_list=AsyncMock(return_value=deepcopy(list(documents.values()))))

    async def standalone(_transaction, write):
        return await write()

    database = SimpleNamespace(
        trips=SimpleNamespace(find_one=AsyncMock(side_effect=lambda *_: deepcopy(trip))),
        expenses=SimpleNamespace(insert_one=insert, find_one=find, update_one=update, aggregate=aggregate),
    )
    monkeypatch.setattr(expenses, "db", database)
    monkeypatch.setattr(deps, "db", database)
    monkeypatch.setattr(expenses, "run_optional_transaction", standalone)
    monkeypatch.setattr(expenses, "touch_trip_activity_safely", AsyncMock())
    monkeypatch.setattr(expenses, "record_money_normalizations", AsyncMock())
    monkeypatch.setattr(expenses, "record_admin_action", AsyncMock())
    monkeypatch.setattr(expenses, "enqueue_notification_event", AsyncMock())
    viewer = {"id": "author"}
    app = FastAPI()
    app.include_router(expenses.router)
    app.dependency_overrides[deps.get_current_user] = lambda: dict(viewer)
    with TestClient(app) as client:
        yield client, viewer, documents


def test_note_round_trips_with_group_read_and_expense_edit_permissions(expense_api):
    client, viewer, documents = expense_api
    path = "/trips/trip/expenses"
    note = "🧾" * 149
    created = client.post(path, json={**CREATE_PAYLOAD, "note": f"\ufeff  {note}\n"})
    assert created.status_code == 200
    expense = created.json()["expense"]
    detail = f"{path}/{expense['id']}"
    assert documents[expense["id"]]["note"] == note
    assert expense["description"] == "Dinner"
    assert expense["note"] == note

    viewer["id"] = "reader"
    assert client.get(detail).json()["note"] == note
    assert client.get(path, params={"include_metadata": True}).json()["items"][0]["note"] == note
    assert client.patch(detail, json={"note": "No access"}).status_code == 403

    viewer["id"] = "outside"
    assert client.get(detail).status_code == client.get(path).status_code == 403

    viewer["id"] = "author"
    assert client.patch(detail, json={"description": "Dinner for two"}).json()["note"] == note
    assert client.patch(detail, json={"note": "X" * 150}).status_code == 422
    assert client.get(detail).json()["note"] == note
    assert client.patch(detail, json={"note": "\t\n "}).json()["note"] is None
    assert client.patch(detail, json={"note": "Window seat"}).json()["note"] == "Window seat"
    assert client.patch(detail, json={"note": None}).json()["note"] is None


@pytest.mark.parametrize("note", ["X" * 150, 42])
def test_create_rejects_invalid_notes_without_writing(expense_api, note):
    client, _, documents = expense_api
    response = client.post("/trips/trip/expenses", json={**CREATE_PAYLOAD, "note": note})
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"][-1] == "note"
    assert documents == {}


def test_create_and_read_support_absent_and_blank_notes(expense_api):
    client, _, _ = expense_api
    path = "/trips/trip/expenses"
    for extra in ({}, {"note": None}, {"note": "  "}):
        expense = client.post(path, json={**CREATE_PAYLOAD, **extra}).json()["expense"]
        assert "note" not in client.get(f"{path}/{expense['id']}").json()


def test_empty_notes_keep_the_pre_release_retry_fingerprint():
    payload = {
        **CREATE_PAYLOAD,
        "client_mutation_id": "00000000-0000-4000-8000-000000000001",
        "expected_roster": {"currency": "INR", "members": [{"id": "member", "kind": "individual"}]},
    }
    legacy_fingerprint = "919533726972f71434a66e23e6867f661544511a7ae96797efaedb9a71043c4e"
    for extra in ({}, {"note": None}, {"note": "  "}):
        assert intent_fingerprint(ExpenseIn(**payload, **extra)) == legacy_fingerprint
