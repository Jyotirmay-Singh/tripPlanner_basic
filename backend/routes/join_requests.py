from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from database import db
from models.join import JoinClaimRequest, JoinRejectRequest
from services.join_requests import (
    approve_request,
    cancel_request,
    create_request,
    get_request_for_user,
    list_requests,
    reject_request,
    request_payload,
)
from services.push_notifications import enqueue_notification_event
from services.invites import record_invite_use, require_join_access, resolve_join_credential
from utils.deps import _trip_admin_or_403, get_current_user
from services.admin_audit import record_admin_action
from utils.permissions import is_super_admin


router = APIRouter()


async def _request_for_trip_or_404(trip_id: str, request_id: str) -> dict:
    document = await db.join_requests.find_one(
        {"id": request_id, "trip_id": trip_id}, {"_id": 0},
    )
    if not document:
        raise HTTPException(404, "Join request not found")
    return document


@router.post("/trips/join-requests")
async def request_existing_person(
    body: JoinClaimRequest,
    background_tasks: BackgroundTasks,
    user=Depends(get_current_user),
):
    trip, invite = await resolve_join_credential(body.code, body.invite_token)
    require_join_access(trip, user)
    document, created = await create_request(
        trip, user, body.member_id, body.family_member_id,
        invite_id=invite.get("id") if invite else None,
    )
    await record_invite_use(invite)
    if created:
        await enqueue_notification_event(
            event_type="join.request.created",
            source_id=document["id"],
            trip_id=trip["id"],
            actor_user_id=user["id"],
            background_tasks=background_tasks,
        )
    return request_payload(document)


@router.get("/trips/join-requests/{request_id}")
async def get_own_join_request(request_id: str, user=Depends(get_current_user)):
    return request_payload(await get_request_for_user(request_id, user["id"]), include_code=not is_super_admin(user))


@router.delete("/trips/join-requests/{request_id}")
async def cancel_own_join_request(request_id: str, user=Depends(get_current_user)):
    return request_payload(await cancel_request(request_id, user["id"]), include_code=not is_super_admin(user))


@router.get("/trips/{trip_id}/join-requests")
async def admin_join_requests(
    trip_id: str,
    status: Optional[Literal["pending", "approved", "rejected", "cancelled", "obsolete"]] = "pending",
    user=Depends(get_current_user),
):
    await _trip_admin_or_403(trip_id, user)
    return [request_payload(row, admin=True) for row in await list_requests(trip_id, status)]


async def _notify_decision(document: dict, event_type: str, background_tasks: BackgroundTasks) -> None:
    event = {
        "source_id": document["id"],
        "trip_id": document["trip_id"],
        "actor_user_id": document["decided_by_user_id"],
        "background_tasks": background_tasks,
    }
    await enqueue_notification_event(
        event_type=event_type, recipient_user_ids_override=[document["requester_user_id"]], **event,
    )
    await enqueue_notification_event(event_type=f"{event_type}_for_admins", **event)


@router.post("/trips/{trip_id}/join-requests/{request_id}/approve")
async def approve_join_request(
    trip_id: str,
    request_id: str,
    background_tasks: BackgroundTasks,
    user=Depends(get_current_user),
):
    trip = await _trip_admin_or_403(trip_id, user)
    original = await _request_for_trip_or_404(trip_id, request_id)
    document, _trip = await approve_request(request_id, user["id"])
    if original["status"] != "approved":
        await _notify_decision(document, "join.request.approved", background_tasks)
    await record_admin_action(
        user, "join_request.approved", trip=trip, resource_type="join_request",
        resource_id=request_id, changed_fields=("status", "reviewed_by", "reviewed_at"),
    )
    return request_payload(document, admin=True)


@router.post("/trips/{trip_id}/join-requests/{request_id}/reject")
async def reject_join_request(
    trip_id: str,
    request_id: str,
    body: JoinRejectRequest,
    background_tasks: BackgroundTasks,
    user=Depends(get_current_user),
):
    trip = await _trip_admin_or_403(trip_id, user)
    await _request_for_trip_or_404(trip_id, request_id)
    document = await reject_request(request_id, user["id"], body.reason)
    await _notify_decision(document, "join.request.rejected", background_tasks)
    await record_admin_action(
        user, "join_request.rejected", trip=trip, resource_type="join_request",
        resource_id=request_id, changed_fields=("status", "reason", "reviewed_by", "reviewed_at"),
    )
    return request_payload(document, admin=True)
