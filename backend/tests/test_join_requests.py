import asyncio
from copy import deepcopy
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.testclient import TestClient

from models.join import JoinClaimRequest, JoinRejectRequest, JoinRequest
from routes import join_requests as join_request_routes
from routes import trips as trip_routes
from services import join_requests
from utils.common import now_utc


def run(awaitable):
    return asyncio.run(awaitable)


@pytest.fixture(autouse=True)
def isolate_mobile_claim_collaborator(monkeypatch):
    """Legacy workflow tests mock join_requests.db; keep the new claims service at that boundary."""
    monkeypatch.setattr(
        join_requests,
        "reserve_linked_mobile",
        AsyncMock(return_value=SimpleNamespace(before=None, after=None, changed=False)),
    )
    monkeypatch.setattr(join_requests, "rollback_claim", AsyncMock())


def roster_trip():
    return {
        "id": "trip-1",
        "name": "Coast trip",
        "code": "ABC123",
        "owner_id": "owner-1",
        "admin_ids": ["owner-1", "admin-1"],
        "user_ids": ["owner-1", "admin-1"],
        "members": [
            {
                "id": "individual-1", "kind": "individual", "name": "Asha",
                "email": None, "user_id": None,
            },
            {
                "id": "individual-2", "kind": "individual", "name": "Dev",
                "email": "saved@gmail.com", "user_id": None,
            },
            {
                "id": "family-1", "kind": "family", "name": "Sharma family",
                "family_members": ["Priya", "Rohan"],
                "family_member_ids": ["slot-1", "slot-2"],
                "family_member_emails": [None, "rohan@gmail.com"],
                "family_member_user_ids": [None, None],
                "email": None, "user_id": None,
            },
        ],
    }


def request_document(**overrides):
    timestamp = now_utc()
    document = {
        "id": "request-1",
        "trip_id": "trip-1",
        "trip_name": "Coast trip",
        "trip_code": "ABC123",
        "requester_user_id": "requester-1",
        "requester_name": "New Dev",
        "requester_email": "newdev@gmail.com",
        "target_kind": "individual",
        "member_id": "individual-2",
        "family_member_id": None,
        "family_id": None,
        "family_name": None,
        "target_name": "Dev",
        "target_email_before": "saved@gmail.com",
        "email_relation": "different",
        "status": "pending",
        "active": True,
        "created_at": timestamp,
        "updated_at": timestamp,
        "decided_at": None,
        "decided_by_user_id": None,
        "rejection_reason": None,
    }
    document.update(overrides)
    return document


def test_existing_people_lists_individuals_and_family_members_without_emails(monkeypatch):
    monkeypatch.setattr(
        join_requests, "member_has_financial_history", AsyncMock(return_value=False),
    )
    monkeypatch.setattr(
        join_requests, "family_member_has_financial_history", AsyncMock(return_value=False),
    )

    people = run(join_requests.existing_people(roster_trip(), "newdev@gmail.com"))

    assert [(row["kind"], row["name"]) for row in people] == [
        ("individual", "Asha"),
        ("individual", "Dev"),
        ("family_member", "Priya"),
        ("family_member", "Rohan"),
    ]
    assert all(row["resolution"] == "approval_required" for row in people)
    assert all("email" not in row for row in people)
    priya = next(row for row in people if row["name"] == "Priya")
    assert priya["member_id"] == "family-1"
    assert priya["family_member_id"] == "slot-1"
    assert priya["family_name"] == "Sharma family"


def test_exact_gmail_match_is_direct_and_preserves_history_signal(monkeypatch):
    trip = roster_trip()
    trip["members"][1]["email"] = "NEWDEV@GMAIL.COM"
    monkeypatch.setattr(
        join_requests, "member_has_financial_history", AsyncMock(return_value=True),
    )
    monkeypatch.setattr(
        join_requests, "family_member_has_financial_history", AsyncMock(return_value=False),
    )

    people = run(join_requests.existing_people(trip, "newdev@gmail.com"))

    assert people[0]["member_id"] == "individual-2"
    assert people[0]["resolution"] == "direct"
    assert people[0]["has_financial_history"] is True
    assert people[0]["can_replace"] is False
    assert "email" not in people[0]


def test_create_request_keeps_old_email_in_admin_audit_but_hides_it_from_requester(monkeypatch):
    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[None, None]),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(join_requests=collection))
    monkeypatch.setattr(join_requests, "existing_people", AsyncMock(return_value=[]))
    trip = roster_trip()
    user = {"id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com"}

    document, created = run(join_requests.create_request(
        trip, user, "individual-2", None,
    ))

    assert created is True
    assert document["target_email_before"] == "saved@gmail.com"
    assert document["email_relation"] == "different"
    public = join_requests.request_payload(document)
    assert "target_email" not in public
    assert "requester" not in public
    admin = join_requests.request_payload(document, admin=True)
    assert admin["target_email"] == "saved@gmail.com"
    assert admin["requester"]["email"] == "newdev@gmail.com"


def test_one_active_request_is_idempotent_for_same_target_and_blocks_a_different_target(monkeypatch):
    current = request_document()
    collection = SimpleNamespace(find_one=AsyncMock(return_value=current))
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(join_requests=collection))
    monkeypatch.setattr(join_requests, "existing_people", AsyncMock(return_value=[]))
    trip = roster_trip()
    user = {"id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com"}

    assert run(join_requests.create_request(trip, user, "individual-2", None)) == (current, False)
    with pytest.raises(HTTPException) as error:
        run(join_requests.create_request(trip, user, "individual-1", None))
    assert error.value.status_code == 409
    assert error.value.detail["code"] == "active_join_request"


def test_rejected_same_target_has_a_24_hour_cooldown(monkeypatch):
    rejected = request_document(
        status="rejected", active=False, decided_at=now_utc() - timedelta(hours=1),
    )
    collection = SimpleNamespace(find_one=AsyncMock(side_effect=[None, rejected]))
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(join_requests=collection))
    monkeypatch.setattr(join_requests, "existing_people", AsyncMock(return_value=[]))
    trip = roster_trip()
    user = {"id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com"}

    with pytest.raises(HTTPException) as error:
        run(join_requests.create_request(trip, user, "individual-2", None))

    assert error.value.status_code == 429
    assert error.value.detail["code"] == "join_request_cooldown"
    assert error.value.detail["retry_after"]


def test_approval_replaces_email_and_finalizes_request(monkeypatch):
    document = request_document()
    trip = roster_trip()
    fresh_trip = roster_trip()
    fresh_trip["user_ids"].append("requester-1")
    fresh_trip["members"][1].update({
        "email": "newdev@gmail.com", "user_id": "requester-1",
    })
    final = request_document(
        status="approved", active=False, decided_at=now_utc(),
    )
    request_collection = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=document),
        find_one=AsyncMock(side_effect=[document, final]),
        update_one=AsyncMock(),
        update_many=AsyncMock(),
    )
    trip_collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[trip, fresh_trip]),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(
        join_requests=request_collection,
        trips=trip_collection,
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com",
        })),
    ))

    approved, returned_trip = run(join_requests.approve_request("request-1", "admin-1"))

    assert approved["status"] == "approved"
    assert returned_trip == fresh_trip
    query, update = trip_collection.update_one.await_args.args
    assert query["members"]["$elemMatch"]["email"] == "saved@gmail.com"
    assert update["$set"]["members.$.email"] == "newdev@gmail.com"
    assert update["$max"]["last_activity_at"].endswith("+00:00")
    assert document["target_email_before"] == "saved@gmail.com"
    request_collection.update_one.assert_awaited()
    request_collection.update_many.assert_awaited_once()


def test_approval_links_a_family_member_and_guards_the_saved_email(monkeypatch):
    document = request_document(
        target_kind="family_member",
        member_id="family-1",
        family_member_id="slot-1",
        family_id="family-1",
        family_name="Sharma family",
        target_name="Priya",
        target_email_before=None,
        email_relation="missing",
    )
    trip = roster_trip()
    fresh_trip = roster_trip()
    fresh_trip["user_ids"].append("requester-1")
    fresh_trip["members"][2]["family_member_emails"][0] = "newdev@gmail.com"
    fresh_trip["members"][2]["family_member_user_ids"][0] = "requester-1"
    final = {**document, "status": "approved", "active": False, "decided_at": now_utc()}
    request_collection = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=document),
        find_one=AsyncMock(side_effect=[document, final]),
        update_one=AsyncMock(),
        update_many=AsyncMock(),
    )
    trip_collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[trip, fresh_trip]),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(
        join_requests=request_collection,
        trips=trip_collection,
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com",
        })),
    ))

    approved, returned_trip = run(join_requests.approve_request("request-1", "admin-1"))

    assert approved["status"] == "approved"
    assert returned_trip == fresh_trip
    query, update = trip_collection.update_one.await_args.args
    target_query = query["members"]["$elemMatch"]
    assert target_query["family_member_ids.0"] == "slot-1"
    assert target_query["family_member_emails.0"] is None
    assert update["$set"]["members.$.family_member_user_ids.0"] == "requester-1"
    assert update["$set"]["members.$.family_member_emails.0"] == "newdev@gmail.com"
    assert update["$max"]["last_activity_at"].endswith("+00:00")


def test_mobile_conflict_returns_request_to_pending_for_retry(monkeypatch):
    document = request_document()
    trip = roster_trip()
    request_collection = SimpleNamespace(
        find_one=AsyncMock(return_value=document),
        find_one_and_update=AsyncMock(return_value=document),
        update_one=AsyncMock(),
    )
    trip_collection = SimpleNamespace(
        find_one=AsyncMock(return_value=trip),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(
        join_requests=request_collection,
        trips=trip_collection,
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com",
            "mobile_number": "+919876543210",
        })),
    ))
    detail = {
        "code": "trip_mobile_conflict",
        "message": "This mobile number is already used by Asha in Coast trip.",
        "trip_id": "trip-1",
        "trip_name": "Coast trip",
        "member_name": "Asha",
        "retryable": False,
    }
    monkeypatch.setattr(
        join_requests,
        "reserve_linked_mobile",
        AsyncMock(side_effect=HTTPException(409, detail=detail)),
    )

    with pytest.raises(HTTPException) as error:
        run(join_requests.approve_request("request-1", "admin-1"))

    assert error.value.detail == detail
    trip_collection.update_one.assert_not_awaited()
    retry_update = request_collection.update_one.await_args.args[1]
    assert retry_update["$set"]["status"] == "pending"
    assert retry_update["$set"]["active"] is True
    assert retry_update["$unset"] == {"decided_by_user_id": ""}


def test_approval_retry_finalizes_a_roster_link_left_in_approving_state(monkeypatch):
    approving = request_document(status="approving")
    approved = request_document(status="approved", active=False, decided_at=now_utc())
    linked_trip = roster_trip()
    linked_trip["user_ids"].append("requester-1")
    linked_trip["members"][1].update({
        "email": "newdev@gmail.com", "user_id": "requester-1",
    })
    request_collection = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=None),
        find_one=AsyncMock(side_effect=[approving, approving, approved]),
        update_one=AsyncMock(),
        update_many=AsyncMock(),
    )
    trip_collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[linked_trip, linked_trip]),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(
        join_requests=request_collection,
        trips=trip_collection,
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com",
        })),
    ))

    result, _ = run(join_requests.approve_request("request-1", "admin-1"))

    assert result["status"] == "approved"
    trip_collection.update_one.assert_not_awaited()
    final_update = request_collection.update_one.await_args_list[-1].args[1]
    assert final_update["$set"]["status"] == "approved"


def test_concurrent_approval_of_same_request_recognizes_the_same_winner(monkeypatch):
    document = request_document()
    approved = request_document(status="approved", active=False, decided_at=now_utc())
    before = roster_trip()
    won = roster_trip()
    won["user_ids"].append("requester-1")
    won["members"][1].update({
        "email": "newdev@gmail.com", "user_id": "requester-1",
    })
    request_collection = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=document),
        find_one=AsyncMock(return_value=approved),
        update_one=AsyncMock(),
        update_many=AsyncMock(),
    )
    trip_collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[before, won, won]),
        # Another approval worker linked this same requester just before this write.
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=0)),
    )
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(
        join_requests=request_collection,
        trips=trip_collection,
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com",
        })),
    ))

    result, returned_trip = run(join_requests.approve_request("request-1", "admin-1"))

    assert result["status"] == "approved"
    assert returned_trip == won
    final_update = request_collection.update_one.await_args_list[-1].args[1]
    assert final_update["$set"]["status"] == "approved"


def test_approval_does_not_overwrite_a_newer_admin_email_change(monkeypatch):
    document = request_document()
    changed = roster_trip()
    changed["members"][1]["email"] = "corrected@gmail.com"
    request_collection = SimpleNamespace(
        find_one=AsyncMock(return_value=document),
        find_one_and_update=AsyncMock(return_value=document),
        update_one=AsyncMock(),
    )
    trip_collection = SimpleNamespace(
        find_one=AsyncMock(return_value=changed),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(join_requests, "db", SimpleNamespace(
        join_requests=request_collection,
        trips=trip_collection,
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com",
        })),
    ))

    with pytest.raises(HTTPException) as error:
        run(join_requests.approve_request("request-1", "admin-1"))

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "join_request_obsolete"
    trip_collection.update_one.assert_not_awaited()
    obsolete_update = request_collection.update_one.await_args.args[1]
    assert obsolete_update["$set"]["status"] == "obsolete"


def test_blank_family_person_requires_structured_approval(monkeypatch):
    trip = roster_trip()
    body = JoinRequest(
        code="ABC123", mode="family", family_id="family-1", family_member_id="slot-1",
    )

    with pytest.raises(HTTPException) as error:
        run(trip_routes._apply_mode(
            trip,
            trip["members"],
            {"id": "requester-1", "name": "Priya"},
            "newdev@gmail.com",
            body,
        ))

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "approval_required"


def test_plain_member_cannot_approve_request(monkeypatch):
    guard = AsyncMock(side_effect=HTTPException(403, "Trip admin access required"))
    approve = AsyncMock()
    monkeypatch.setattr(join_request_routes, "_trip_admin_or_403", guard)
    monkeypatch.setattr(join_request_routes, "approve_request", approve)

    with pytest.raises(HTTPException) as error:
        run(join_request_routes.approve_join_request(
            "trip-1", "request-1", BackgroundTasks(), user={"id": "plain-user"},
        ))

    assert error.value.status_code == 403
    approve.assert_not_awaited()


def test_request_enqueues_admin_only_event(monkeypatch):
    trip = roster_trip()
    document = request_document()
    enqueue = AsyncMock()
    monkeypatch.setattr(join_request_routes, "db", SimpleNamespace(
        trips=SimpleNamespace(find_one=AsyncMock(return_value=trip)),
    ))
    monkeypatch.setattr(join_request_routes, "create_request", AsyncMock(side_effect=[(document, True), (document, False)]))
    monkeypatch.setattr(join_request_routes, "enqueue_notification_event", enqueue)
    monkeypatch.setattr(
        join_request_routes, "resolve_join_credential", AsyncMock(return_value=(trip, None)),
    )
    monkeypatch.setattr(join_request_routes, "record_invite_use", AsyncMock())

    result = run(join_request_routes.request_existing_person(
        JoinClaimRequest(code="ABC123", member_id="individual-2"),
        BackgroundTasks(),
        user={"id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com"},
    ))

    assert result["status"] == "pending"
    assert enqueue.await_count == 1
    assert enqueue.await_args.kwargs["event_type"] == "join.request.created"
    assert enqueue.await_args.kwargs["source_id"] == document["id"]
    assert "recipient_user_ids_override" not in enqueue.await_args.kwargs
    duplicate = run(join_request_routes.request_existing_person(
        JoinClaimRequest(code="ABC123", member_id="individual-2"), BackgroundTasks(),
        user={"id": "requester-1", "name": "New Dev", "email": "newdev@gmail.com"},
    ))
    assert duplicate == result
    assert enqueue.await_count == 1


@pytest.mark.parametrize("approved", [True, False])
def test_decision_enqueues_separate_requester_and_admin_events(monkeypatch, approved):
    status = "approved" if approved else "rejected"
    document = request_document(status=status, active=False, decided_at=now_utc(), decided_by_user_id="admin-1")
    enqueue = AsyncMock()
    monkeypatch.setattr(join_request_routes, "_trip_admin_or_403", AsyncMock())
    monkeypatch.setattr(
        join_request_routes, "_request_for_trip_or_404", AsyncMock(return_value=request_document()),
    )
    monkeypatch.setattr(
        join_request_routes, "approve_request", AsyncMock(return_value=(document, roster_trip())),
    )
    monkeypatch.setattr(join_request_routes, "reject_request", AsyncMock(return_value=document))
    monkeypatch.setattr(join_request_routes, "enqueue_notification_event", enqueue)
    monkeypatch.setattr(join_request_routes, "record_admin_action", AsyncMock())
    if approved:
        result = run(join_request_routes.approve_join_request(
            "trip-1", "request-1", BackgroundTasks(), user={"id": "other-admin"},
        ))
    else:
        result = run(join_request_routes.reject_join_request(
            "trip-1", "request-1", JoinRejectRequest(reason="Private reason"),
            BackgroundTasks(), user={"id": "admin-1"},
        ))

    assert result["status"] == status
    requester, admins = [call.kwargs for call in enqueue.await_args_list]
    assert requester["event_type"] == f"join.request.{status}"
    assert requester["recipient_user_ids_override"] == ["requester-1"]
    assert admins["event_type"] == f"join.request.{status}_for_admins"
    assert "recipient_user_ids_override" not in admins
    assert requester["actor_user_id"] == admins["actor_user_id"] == "admin-1"
    assert requester["source_id"] == admins["source_id"] == "request-1"


def test_already_approved_request_does_not_requeue_alerts(monkeypatch):
    trip = roster_trip()
    document = request_document(status="approved", active=False, decided_at=now_utc(), decided_by_user_id="admin-1")
    enqueue = AsyncMock()
    monkeypatch.setattr(join_request_routes, "_trip_admin_or_403", AsyncMock(return_value=trip))
    monkeypatch.setattr(join_request_routes, "_request_for_trip_or_404", AsyncMock(return_value=document))
    monkeypatch.setattr(join_request_routes, "approve_request", AsyncMock(return_value=(document, trip)))
    monkeypatch.setattr(join_request_routes, "record_admin_action", AsyncMock())
    monkeypatch.setattr(join_request_routes, "enqueue_notification_event", enqueue)

    result = run(join_request_routes.approve_join_request(
        "trip-1", "request-1", BackgroundTasks(), user={"id": "other-admin"},
    ))

    assert result["status"] == "approved"
    enqueue.assert_not_awaited()


def test_join_http_routes_do_not_notify_for_preview_or_invalid_code(monkeypatch):
    trip = roster_trip()
    user = {"id": "requester-1", "name": "Dev", "email": "newdev@gmail.com"}
    enqueue = AsyncMock()
    resolve = AsyncMock(side_effect=[(trip, None), HTTPException(404, "Group not found")])
    monkeypatch.setattr(trip_routes, "resolve_join_credential", resolve)
    monkeypatch.setattr(trip_routes, "active_join_request", AsyncMock(return_value=None))
    monkeypatch.setattr(trip_routes, "enqueue_notification_event", enqueue)
    app = FastAPI()
    app.include_router(trip_routes.router)
    app.dependency_overrides[trip_routes.get_current_user] = lambda: user

    with TestClient(app) as client:
        assert client.post("/trips/join/preview", json={"code": "ABC123"}).status_code == 200
        assert client.post("/trips/join", json={"code": "BAD123"}).status_code == 404

    enqueue.assert_not_awaited()


def test_cancelled_request_does_not_notify(monkeypatch):
    document = request_document(status="cancelled", active=False)
    enqueue = AsyncMock()
    monkeypatch.setattr(join_request_routes, "cancel_request", AsyncMock(return_value=document))
    monkeypatch.setattr(join_request_routes, "enqueue_notification_event", enqueue)

    result = run(join_request_routes.cancel_own_join_request("request-1", user={"id": "requester-1"}))

    assert result["status"] == "cancelled"
    enqueue.assert_not_awaited()


@pytest.mark.parametrize(("credentials", "join_fields", "email"), [
    ({"code": "ABC123"}, {}, "newdev@gmail.com"),
    ({"code": "ABC123"}, {"mode": "individual"}, "newdev@gmail.com"),
    ({"code": "ABC123"}, {}, "saved@gmail.com"),
    ({"invite_token": "invite"}, {"action": "join_new", "mode": "new_family",
     "family_name": "Family", "family_members": ["Dev"]}, "newdev@gmail.com"),
    ({"code": "ABC123"}, {"action": "claim", "member_id": "individual-2"}, "saved@gmail.com"),
    ({"invite_token": "invite"}, {"action": "claim", "member_id": "family-1",
     "family_member_id": "slot-2"}, "rohan@gmail.com"),
    ({"code": "ABC123"}, {"mode": "family", "family_id": "family-1",
     "family_member_id": "slot-2"}, "rohan@gmail.com"),
])
def test_direct_join_alert_comes_from_one_guarded_membership_write(monkeypatch, credentials, join_fields, email):
    trip = roster_trip()
    user = {"id": "requester-1", "name": "Dev", "email": email}
    body = JoinRequest(**credentials, **join_fields)
    invite = {"id": "invite"} if "invite_token" in credentials else None

    async def resolve(code, invite_token):
        assert (code, invite_token) == (body.code, body.invite_token)
        return deepcopy(trip), invite

    async def add_member(query, update):
        await asyncio.sleep(0)  # Let both requests read the same initial membership.
        assert query["user_ids"] == {"$ne": user["id"]}
        if user["id"] in trip["user_ids"]:
            return SimpleNamespace(modified_count=0)
        trip["user_ids"].append(update["$addToSet"]["user_ids"])
        if "$push" in update:
            trip["members"].append(update["$push"]["members"])
        if body.action == "claim":
            member = next(row for row in trip["members"] if row["id"] == body.member_id)
            if body.family_member_id:
                slot = member["family_member_ids"].index(body.family_member_id)
                member["family_member_user_ids"][slot] = user["id"]
            else:
                member["user_id"] = user["id"]
        return SimpleNamespace(modified_count=1)

    async def latest(*_args):
        return deepcopy(trip)

    enqueue = AsyncMock()
    monkeypatch.setattr(trip_routes, "db", SimpleNamespace(
        trips=SimpleNamespace(update_one=AsyncMock(side_effect=add_member), find_one=AsyncMock(side_effect=latest)),
    ))
    monkeypatch.setattr(trip_routes, "resolve_join_credential", resolve)
    for name in ("cancel_pending_after_join", "record_invite_use", "sync_mobile_claim",
                 "reserve_linked_mobile", "assert_unique_email_in_trip", "_resolve_clean_stub_for_join_new"):
        monkeypatch.setattr(trip_routes, name, AsyncMock())
    monkeypatch.setattr(trip_routes, "enqueue_notification_event", enqueue)

    async def join_and_retry():
        results = await asyncio.gather(trip_routes.join_trip(body, user), trip_routes.join_trip(body, user))
        assert all(user["id"] in result["user_ids"] for result in results)
        await trip_routes.join_trip(body, user)

    run(join_and_retry())

    enqueue.assert_awaited_once()
    first = enqueue.await_args.kwargs
    assert first["event_type"] == "join.member.joined"
    assert first["actor_user_id"] == user["id"]
    assert first["trip_id"] == trip["id"]

    trip.update(roster_trip())  # Simulate leaving and joining again.
    run(trip_routes.join_trip(body, user))
    assert enqueue.await_count == 2
    assert enqueue.await_args.kwargs["source_id"] != first["source_id"]
