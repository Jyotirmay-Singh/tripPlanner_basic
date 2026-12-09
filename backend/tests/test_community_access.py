import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from services import community_safety as safety


@pytest.mark.parametrize("profile", [{}, {"community_age_band": "under_13"}, {
    "community_age_band": "13_17", "community_terms_version": "old",
    "guardian_consent": {"status": "revoked"},
}])
def test_open_access_neither_requires_nor_manufactures_review(monkeypatch, profile):
    monkeypatch.setattr(safety, "COMMUNITY_REVIEW_REQUIRED", False)
    database = SimpleNamespace(users=SimpleNamespace(find_one=AsyncMock()))
    user = {"id": "u1", "email": "user@gmail.com", **profile}

    async def exercise():
        state = await safety.community_permissions(database, user)
        assert state["review_required"] is False
        assert state["accepted"] is False
        assert state["age_band"] is None
        assert all(state["permissions"].values())
        for feature in ("account", "chat", "receipts", "contacts"):
            await safety.require_community_access(database, user, feature)
        assert not await safety.contact_sharing_allowed(database, user, "mobile_number")
        opted_in = {**user, "mobile_number_shared": True}
        assert await safety.contact_sharing_allowed(database, opted_in, "mobile_number")
        assert not await safety.contact_sharing_allowed(database, opted_in, "upi_id")
        assert await safety.contact_sharing_allowed(database, {
            **user, "community_age_band": "18_plus", "community_terms_version": safety.TERMS_VERSION,
        }, "upi_id")
        assert user == {"id": "u1", "email": "user@gmail.com", **profile}

    asyncio.run(exercise())
    database.users.find_one.assert_not_awaited()


def test_open_access_preserves_suspension_and_review_can_be_restored(monkeypatch):
    user = {"id": "u1", "email": "user@gmail.com", "ugc_suspended_at": "now",
            "upi_id_shared": True}
    database = SimpleNamespace(users=SimpleNamespace(find_one=AsyncMock(return_value=user)))
    monkeypatch.setattr(safety, "COMMUNITY_REVIEW_REQUIRED", False)

    async def exercise():
        await safety.require_community_access(database, user, "account")
        with pytest.raises(HTTPException) as suspended:
            await safety.require_community_access(database, {"id": user["id"]}, "chat")
        assert suspended.value.detail["code"] == "community_suspended"
        assert not await safety.contact_sharing_allowed(database, user, "upi_id")
        with pytest.raises(HTTPException) as retired:
            safety.require_community_review()
        assert retired.value.status_code == 410
        database.users.find_one.return_value = None
        with pytest.raises(HTTPException) as deleted:
            await safety.require_community_access(database, {"id": "deleted"}, "chat")
        assert deleted.value.status_code == 401

        monkeypatch.setattr(safety, "COMMUNITY_REVIEW_REQUIRED", True)
        database.users.find_one.return_value = user
        safety.require_community_review()
        with pytest.raises(HTTPException) as legacy:
            await safety.require_community_access(database, user, "account")
        assert legacy.value.detail["code"] == "community_terms_required"

    asyncio.run(exercise())
