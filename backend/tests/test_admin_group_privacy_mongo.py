"""Exercise private group operations against a disposable loopback replica set."""

import asyncio
import io
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image
import pytest

from config import SUPER_ADMIN_EMAIL
from models.join import JoinPreviewRequest
from services import admin_trip_removal, receipts
from tests.test_community_safety_mongo import bearer, isolated


def make_image():
    output = io.BytesIO()
    Image.new("RGB", (20, 20), "white").save(output, "PNG")
    return output.getvalue()


async def seed_group(db):
    await db.trips.update_one({"id": "group"}, {"$set": {
        "code": "AB2CD3", "creator_id": "bob", "version": 1, "currency": "INR",
        "created_at": "2026-11-01T10:00:00+00:00", "last_activity_at": "2026-11-03T10:00:00+00:00",
    }})
    await db.expenses.insert_one({
        "id": "expense", "trip_id": "group", "amount": 20, "currency": "INR",
        "paid_by_member_id": "alice", "split_member_ids": ["bob"], "split_mode": "PER_CAPITA",
        "receipt_base64": "data:image/png;base64,fixture", "note": "private note",
    })
    await db.payments.insert_one({
        "id": "payment", "trip_id": "group", "amount": 20, "currency": "INR", "recorded_by": "alice",
        "from_member_id": "bob", "to_member_id": "alice", "created_at": "2026-11-03T10:00:00+00:00",
    })
    await db.chat_counters.insert_one({"trip_id": "group", "cleared_through_sequence": 4})
    await db.chat_messages.insert_many([
        {"trip_id": "group", "sequence": seq, "text": "private chat", "deleted_at": None}
        for seq in range(1, 105)
    ])
    await db.chat_messages.insert_one({"trip_id": "group", "sequence": 105, "deleted_at": "2026-11-04"})
    await db.payment_proofs.create_index([("trip_id", 1), ("kind", 1), ("source_id", 1)], unique=True)


def test_group_summary_and_code_reveal_preserve_private_access(monkeypatch):
    async def exercise():
        async with isolated(monkeypatch) as (db, http, _):
            await seed_group(db)
            staff = bearer("operator")
            result = await http.get("/api/admin/trips", headers=staff)
            assert result.status_code == 200
            item = result.json()["items"][0]
            assert item == {
                "id": "group", "name": "Synthetic Goa trip", "creator_name": "Bob", "status": "active",
                "created_at": "2026-11-01T10:00:00+00:00", "last_activity_at": "2026-11-03T10:00:00+00:00",
                "member_count": 3, "expense_count": 1, "receipt_count": 1, "payment_proof_count": 0,
                "chat_bucket": "100–999",
            }
            assert (await http.get("/api/admin/trips?query=AB2CD3", headers=staff)).json()["items"] == []
            assert (await http.get("/api/admin/trips?query=Bob", headers=staff)).json()["total"] == 1
            assert (await http.get("/api/admin/trips", headers=bearer("alice"))).status_code == 403
            for suffix in ("", "/expenses", "/payments", "/balances", "/chat/messages"):
                assert (await http.get("/api/trips/group" + suffix, headers=staff)).status_code == 403
            code = await http.post("/api/admin/trips/group/joining-code", headers=staff)
            assert code.status_code == 200 and code.headers["Cache-Control"] == "no-store"
            credential = JoinPreviewRequest(code=code.json()["code"]).model_dump(exclude_none=True)
            for route in ("/api/trips/join", "/api/trips/join/preview"):
                assert (await http.post(route, json=credential, headers=staff)).status_code == 403
            audit = await db.admin_audit_logs.find_one({"action": "trip.joining_code_revealed"})
            assert audit["trip_id"] == "group" and code.json()["code"] not in str(audit)
            assert not await db.notification_outbox.count_documents({"trip_id": "group"})
            current = await db.trips.find_one({"id": "group"})
            assert current["user_ids"] == ["alice", "bob", "teen"]
            assert (await http.get("/api/trips/group", headers=bearer("alice"))).status_code == 200

            # A group owner can assign the exact account through normal membership controls.
            assigned = await http.post("/api/trips/group/members", headers=bearer("alice"), json={
                "name": "Assigned traveller", "kind": "individual", "email": SUPER_ADMIN_EMAIL,
            })
            assert assigned.status_code == 200, assigned.text
            preview = await http.post("/api/trips/join/preview", json=credential, headers=staff)
            assert preview.status_code == 200
            assert preview.json()["match"]["member_name"] == "Assigned traveller"
            assert preview.json()["families"] == []
            assert len(preview.json()["existing_people"]) == 1
            assert not preview.json()["match"]["can_replace"]
            assert (await http.post("/api/trips/join", json={
                **credential, "mode": "individual", "action": "join_new",
            }, headers=staff)).status_code == 403
            joined = await http.post("/api/trips/join", json={
                **credential, "action": "claim", "member_id": preview.json()["match"]["member_id"],
            }, headers=staff)
            assert joined.status_code == 200
            assert "operator" in joined.json()["user_ids"]
            assert "operator" not in joined.json()["admin_ids"]

    asyncio.run(exercise())


def test_payment_proof_and_resumable_delete_with_open_case_and_stale_review(monkeypatch):
    monkeypatch.setattr(receipts, "_bucket_instance", None)

    async def exercise():
        async with isolated(monkeypatch) as (db, http, _):
            await seed_group(db)
            staff, owner, payer = bearer("operator"), bearer("alice"), bearer("bob")
            proof_path = "/api/trips/group/payment-proofs/payment/payment"
            image = {"file": ("fixture.png", make_image(), "image/png")}
            assert (await http.put(proof_path, headers=payer, files=image)).status_code == 403
            posted = await http.put(proof_path, headers=owner, files=image)
            assert posted.status_code == 200, posted.text
            assert (await http.put(proof_path, headers=owner, files=image)).json() == posted.json()
            assert await db.payment_proofs.count_documents({"trip_id": "group"}) == 1
            assert await db.payments.count_documents({"trip_id": "group"}) == 1
            proof = posted.json()["id"]
            binary = await http.get(proof_path + "/image", headers=payer)
            assert binary.status_code == 200 and binary.headers["Cache-Control"] == "no-store"
            assert (await http.get(proof_path + "/image", headers=staff)).status_code == 403
            summary = (await http.get("/api/admin/trips", headers=staff)).json()["items"][0]
            assert summary["payment_proof_count"] == 1
            confirm_path = "/api/admin/trips/group/deletion"
            preview_path = confirm_path + "/preview"
            ready = (await http.post(preview_path, headers=staff)).json()
            assert ready["status"] == "ready"
            report = await http.post("/api/trips/group/safety/reports", headers=payer, json={
                "client_report_id": str(uuid4()), "target_type": "payment_proof", "target_id": proof,
                "reason": "privacy",
            })
            assert report.status_code == 200, report.text
            case = report.json()["id"]
            assert (await http.post(preview_path, headers=owner)).status_code == 403
            assert (await http.post(preview_path, headers=staff)).json()["status"] == "blocked"
            blocked = await http.post(confirm_path, headers=staff, json={
                "review_id": ready["review_id"], "group_name": ready["group_name"], "reason": "Test cleanup",
            })
            assert blocked.status_code == 409 and "open safety reports" in blocked.json()["detail"]
            scoped = await http.get(f"/api/admin/safety/reports/{case}/payment-proof", headers=staff)
            assert scoped.content == binary.content
            resolved = await http.post(f"/api/admin/safety/reports/{case}/resolve", headers=staff,
                                       json={"action": "dismiss", "note": "Synthetic test case resolved"})
            assert resolved.status_code == 200
            preview = (await http.post(preview_path, headers=staff)).json()
            assert preview["status"] == "ready"
            confirm = {key: preview[key] for key in ("review_id", "group_name")}
            confirm["reason"] = "Synthetic settled group cleanup"
            await db.trips.update_one({"id": "group"}, {"$set": {"name": "Renamed group"}})
            assert (await http.post(confirm_path, headers=staff, json=confirm)).status_code == 409
            preview = (await http.post(preview_path, headers=staff)).json()
            confirm.update(review_id=preview["review_id"], group_name=preview["group_name"])

            real_purge = admin_trip_removal.delete_receipts_for_trip

            async def unavailable_storage(_):
                raise HTTPException(503, "Synthetic file store interruption")

            monkeypatch.setattr(admin_trip_removal, "delete_receipts_for_trip", unavailable_storage)
            assert (await http.post(confirm_path, headers=staff, json=confirm)).status_code == 503
            assert (await http.get("/api/trips/group", headers=owner)).status_code == 404
            assert (await http.post(preview_path, headers=staff)).json()["status"] == "deleting"
            monkeypatch.setattr(admin_trip_removal, "delete_receipts_for_trip", real_purge)
            completed = await asyncio.gather(*[
                http.post(confirm_path + "/retry", headers=staff) for _ in range(2)
            ])
            assert [response.json() for response in completed] == [{"status": "deleted"}] * 2
            assert (await http.post(confirm_path, headers=staff, json=confirm)).json() == {"status": "deleted"}
            assert await db.trips.count_documents({"id": "group"}) == 0
            for collection in ("expenses", "payments", "payment_proofs", "chat_messages", "chat_counters"):
                assert await db[collection].count_documents({"trip_id": "group"}) == 0
            assert await db["receipts.files"].count_documents({"metadata.trip_id": "group"}) == 0
            assert (await db.community_reports.find_one({"id": case}))["status"] == "resolved"
            assert await db.admin_audit_logs.count_documents({"action": "trip.deleted", "trip_id": "group"}) == 1
            assert not await db.notification_outbox.count_documents({"trip_id": "group"})

    asyncio.run(exercise())


@pytest.mark.parametrize("schema_version", [1, 99], ids=["unsettled", "unavailable-projection"])
def test_app_admin_can_delete_an_unsettled_group_without_joining(monkeypatch, schema_version):
    monkeypatch.setattr(receipts, "_bucket_instance", None)

    async def exercise():
        async with isolated(monkeypatch) as (db, http, _):
            await seed_group(db)
            staff, owner = bearer("operator"), bearer("alice")
            own_group = await db.trips.find_one({"id": "group"}, {"_id": 0})
            own_group.update({
                "id": "operator-group", "name": "Operator group", "code": "OP2QR4",
                "creator_id": "operator", "owner_id": "operator", "admin_ids": ["operator"],
                "user_ids": ["operator"], "members": [{"id": "operator", "name": "Operator", "user_id": "operator"}],
            })
            await db.trips.insert_one(own_group)
            await db.payments.update_one({"id": "payment"}, {"$set": {"amount": 5}})
            await db.payment_attempts.insert_one({
                "id": "pending-payment", "trip_id": "group", "status": "awaiting_confirmation",
                "from_member_id": "bob", "to_member_id": "alice",
            })
            await db.financial_corrections.insert_one({
                "id": "pending-correction", "trip_id": "group", "status": "awaiting_approval",
            })

            assert [group["id"] for group in (await http.get("/api/trips", headers=staff)).json()] == ["operator-group"]
            admin_groups = (await http.get("/api/admin/trips", headers=staff)).json()["items"]
            assert {group["id"] for group in admin_groups} == {"operator-group", "group"}
            assert (await http.delete("/api/trips/group", headers=owner)).status_code == 409
            assert (await http.get("/api/trips/group", headers=staff)).status_code == 403
            await db.trips.update_one({"id": "group"}, {"$set": {"expense_settlement_schema_version": schema_version}})

            path = "/api/admin/trips/group/deletion"
            review = (await http.post(path + "/preview", headers=staff)).json()
            assert review["status"] == "ready"
            confirm = {"review_id": review["review_id"], "group_name": review["group_name"],
                       "reason": "Remove an unused group"}
            assert (await http.post(path, headers=owner, json=confirm)).status_code == 403
            await db.expenses.update_one({"id": "expense"}, {"$set": {"amount": 25}})
            assert (await http.post(path, headers=staff, json=confirm)).status_code == 409
            review = (await http.post(path + "/preview", headers=staff)).json()
            confirm["review_id"] = review["review_id"]
            await db.trips.update_one({"id": "group"}, {"$inc": {"chat_write_version": 1}})
            result = await http.post(path, headers=staff, json=confirm)
            assert result.status_code == 200, result.text
            assert result.json() == {"status": "deleted"}
            for collection in ("expenses", "payments", "payment_attempts", "financial_corrections"):
                assert await db[collection].count_documents({"trip_id": "group"}) == 0
            admin_groups = (await http.get("/api/admin/trips", headers=staff)).json()["items"]
            assert [group["id"] for group in admin_groups] == ["operator-group"]

    asyncio.run(exercise())


@pytest.mark.parametrize("reporter_fields", [
    {"sender_reported_by": "bob"},
    {"reported_by": "bob", "settlement_intent_id": "reviewed-intent", "method": "bank"},
])
def test_report_proof_is_counted_once_after_confirmation(monkeypatch, reporter_fields):
    monkeypatch.setattr(receipts, "_bucket_instance", None)

    async def exercise():
        async with isolated(monkeypatch) as (db, http, _):
            await seed_group(db)
            owner, payer, staff = bearer("alice"), bearer("bob"), bearer("operator")
            await db.payment_attempts.insert_one({
                "id": "report", "trip_id": "group", "status": "awaiting_confirmation",
                "from_member_id": "bob", "to_member_id": "alice", "initiating_payer_user_id": "bob",
                **reporter_fields,
            })
            path = "/api/trips/group/payment-proofs/attempt/report"
            invalid = {"file": ("fixture.png", b"not an image", "image/png")}
            assert (await http.put(path, headers=payer, files=invalid)).status_code == 400
            image = {"file": ("fixture.png", make_image(), "image/png")}
            assert (await http.put(path, headers=owner, files=image)).status_code == 403
            proof = await http.put(path, headers=payer, files=image)
            assert proof.status_code == 200
            await db.payments.update_one({"id": "payment"}, {"$set": {"payment_attempt_id": "report"}})
            await db.payment_attempts.update_one({"id": "report"}, {"$set": {
                "status": "settled_recipient_confirmed", "linked_payment_id": "payment",
            }})
            confirmed = "/api/trips/group/payment-proofs/payment/payment"
            assert (await http.get(confirmed, headers=owner)).json() == proof.json()
            summary = (await http.get("/api/admin/trips", headers=staff)).json()["items"][0]
            assert summary["payment_proof_count"] == 1

    asyncio.run(exercise())
