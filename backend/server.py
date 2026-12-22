import os
from contextlib import asynccontextmanager

import config  # noqa: F401  (loads .env and initializes logging/resend before anything else)
from fastapi import FastAPI, APIRouter, Depends
from starlette.middleware.cors import CORSMiddleware

from config import logger, SUPER_ADMIN_EMAIL
from database import client, db
from utils.common import gen_id, now_utc
from utils.date_rules import legacy_to_iso
from utils.display_names import SERVICE_DISPLAY_NAME
from utils.members import demote_family_entity_email
from utils.email_rules import is_allowed_email
from utils.security import hash_secret
from utils.emailer import sender_mode_summary
from routes import auth, trips, join_requests, invites, members, expenses, balances, reports, meta, receipts, spend, payments, payment_attempts, payment_proofs, chat, push, exchange_rates, admin, departure
from services.push_notifications import start_push_dispatcher, stop_push_dispatcher
from services.exchange_rates import start_exchange_rate_client, stop_exchange_rate_client
from services.invites import retire_legacy_invites
from services.payment_attempts import start_payment_attempt_sweeper, stop_payment_attempt_sweeper
from services.trip_activity import backfill_trip_activity
from services.mobile_claims import reconcile_mobile_claims
from services.expense_idempotency import verify_expense_transactions
from services.payment_idempotency import verify_payment_transactions
from services.coverage_journal import ensure_coverage_indexes
from services.settlement_intents import ensure_indexes as ensure_settlement_intent_indexes
from routes import expense_settlement
from routes import community
from utils.deps import require_community_account


# ---------- Startup / Shutdown ----------
# Lifespan handler (the modern replacement for the deprecated @app.on_event hooks):
# everything before `yield` runs on startup, everything after runs on shutdown.
async def _remove_retired_pin_data() -> None:
    """Idempotently remove the retired credential and its legacy raw reset-token store."""
    await db.users.update_many({"pin_hash": {"$exists": True}}, {"$unset": {"pin_hash": ""}})
    await db.drop_collection("password_reset_tokens")


async def _ensure_super_admin() -> None:
    """Seed or promote the fixed operator account without replacing its credentials."""
    admin_email = SUPER_ADMIN_EMAIL
    if not is_allowed_email(admin_email):
        raise RuntimeError("SUPER_ADMIN_EMAIL must be a @gmail.com address")
    existing = await db.users.find_one({"email": admin_email})
    if not existing:
        admin_password = os.environ.get("ADMIN_PASSWORD", "")
        if not admin_password:
            raise RuntimeError(
                "ADMIN_PASSWORD is required when the application super-admin account is missing"
            )
        await db.users.insert_one({
            "id": gen_id(),
            "email": admin_email,
            "name": SERVICE_DISPLAY_NAME,
            "password_hash": hash_secret(admin_password),
            "role": "super_admin",
            "created_at": now_utc().isoformat(),
            "email_verified": False,
            "email_security_migration": 1,
            "session_version": 0,
            "credentials_set": True,
        })
        logger.info("Seeded application super-admin user")
        return
    if existing.get("role") != "super_admin":
        await db.users.update_one(
            {"id": existing["id"]},
            {"$set": {"role": "super_admin"}},
        )
        logger.info("Promoted existing application super-admin user")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await ensure_coverage_indexes(db)
    await db.users.create_index("email", unique=True)
    await db.trips.create_index("code", unique=True)
    await db.trip_mobile_claims.create_index(
        [("trip_id", 1), ("mobile_number", 1)],
        unique=True,
        name="unique_mobile_per_trip",
    )
    await db.trip_mobile_claims.create_index(
        [("trip_id", 1), ("user_id", 1)],
        unique=True,
        name="unique_user_mobile_claim_per_trip",
    )
    await db.trips.create_index([
        ("last_activity_at", -1), ("created_at", -1), ("id", -1),
    ])
    await db.join_requests.create_index("id", unique=True)
    await db.join_requests.create_index(
        [("trip_id", 1), ("requester_user_id", 1)],
        unique=True,
        partialFilterExpression={"active": True},
    )
    await db.join_requests.create_index([("trip_id", 1), ("status", 1), ("created_at", -1)])
    await db.join_requests.create_index([
        ("trip_id", 1), ("member_id", 1), ("family_member_id", 1), ("status", 1),
    ])
    await db.trip_invites.create_index("token_hash", unique=True)
    await db.trip_invites.create_index([("trip_id", 1), ("created_at", -1)])
    await retire_legacy_invites()
    # Retired invite metadata remains internal for its existing 90-day audit window. Stable trip
    # links are signed capabilities and do not create collection rows.
    await db.trip_invites.create_index("audit_expires_at", expireAfterSeconds=0)
    await db.expenses.create_index([("trip_id", 1), ("created_at", -1)])
    await db.expense_mutation_receipts.create_index(
        [("actor_user_id", 1), ("operation", 1), ("client_mutation_id", 1)],
        unique=True,
        name="unique_expense_mutation",
    )
    await db.payment_mutation_receipts.create_index(
        [("actor_user_id", 1), ("operation", 1), ("client_mutation_id", 1)],
        unique=True,
        name="unique_payment_mutation",
    )
    await db.exchange_rates.create_index([
        ("provider", 1), ("source_currency", 1), ("target_currency", 1), ("effective_date", 1)
    ], unique=True)
    await db.exchange_rate_aliases.create_index([
        ("provider", 1), ("source_currency", 1), ("target_currency", 1), ("requested_key", 1)
    ], unique=True)
    await db.exchange_rate_quotes.create_index("id", unique=True)
    await db.exchange_rate_quotes.create_index("expires_at", expireAfterSeconds=0)
    # Phase 10: settlement history list (newest-first) per trip.
    await db.settlements.create_index([("trip_id", 1), ("created_at", -1)])
    # Phase 20: recorded (partial) payments list (newest-first) per trip.
    await db.payments.create_index([("trip_id", 1), ("created_at", -1)])
    await db.payments.create_index(
        "payment_attempt_id",
        unique=True,
        partialFilterExpression={"payment_attempt_id": {"$type": "string"}},
    )
    # Step 5 UPI handoff audit. Terminal attempts retain their snapshots; only unresolved rows carry
    # active_key, which makes the debtor-to-creditor direction unique without deleting history.
    await db.payment_attempts.create_index("id", unique=True)
    await db.payment_attempts.create_index(
        [("trip_id", 1), ("review_payment_root_id", 1)],
        unique=True,
        partialFilterExpression={"review_payment_root_id": {"$type": "string"}},
    )
    # Report and legacy-client releases do not activate the newer settlement workflow. Preserve
    # its legacy UPI uniqueness index while that rollout is disabled; enabling it still requires
    # the separately reviewed compatibility upgrade, never an automatic startup replacement.
    await ensure_settlement_intent_indexes(db, allow_legacy_quote_index=not config.EXPENSE_SETTLEMENT_ENABLED)
    await db.payment_attempts.create_index(
        "active_key",
        unique=True,
        partialFilterExpression={"active_key": {"$type": "string"}},
    )
    await db.payment_attempts.create_index([("trip_id", 1), ("initiated_at", -1)])
    await db.payment_attempts.create_index([("status", 1), ("expires_at", 1)])
    # Android push registrations and durable outbox. A token may exist in old inactive rows, but
    # exactly one active installation can own it at a time.
    await db.push_devices.create_index("installation_id", unique=True)
    await db.push_devices.create_index(
        "token", unique=True, partialFilterExpression={"active": True},
    )
    await db.push_devices.create_index([("user_id", 1), ("active", 1)])
    await db.notification_outbox.create_index("event_key", unique=True)
    await db.notification_outbox.create_index([("status", 1), ("next_attempt_at", 1)])
    # Retain a month of delivery diagnostics without letting the free Mongo tier grow forever.
    # Mongo's TTL monitor ignores active rows where completed_at is null.
    await db.notification_outbox.create_index("completed_at", expireAfterSeconds=30 * 24 * 60 * 60)
    # Per-trip chat history, idempotent client retries, stable sequence pagination, and read state.
    await db.chat_messages.create_index([("trip_id", 1), ("sequence", -1)], unique=True)
    await db.chat_messages.create_index(
        [("trip_id", 1), ("sender_user_id", 1), ("client_message_id", 1)], unique=True
    )
    await db.chat_reads.create_index([("trip_id", 1), ("user_id", 1)], unique=True)
    await db.chat_counters.create_index("trip_id", unique=True)
    await db.community_blocks.create_index([("user_id", 1), ("blocked_user_id", 1)], unique=True)
    await db.community_blocks.create_index("blocked_user_id")
    await db.community_hidden_receipts.create_index(
        [("trip_id", 1), ("expense_id", 1), ("revision", 1)], unique=True,
    )
    await db.community_reports.create_index("id", unique=True)
    await db.community_reports.create_index(
        [("reporter_user_id", 1), ("client_report_id", 1)], unique=True,
        partialFilterExpression={"reporter_user_id": {"$type": "string"}},
    )
    await db.community_reports.create_index([("status", 1), ("created_at", 1)])
    await db.community_reports.create_index("resolved_at", expireAfterSeconds=90 * 24 * 60 * 60)
    await db.users.create_index("guardian_consent.token_hash", unique=True,
                                partialFilterExpression={"guardian_consent.token_hash": {"$type": "string"}})
    # Step 22: index GridFS receipt lookup/cleanup by the owning expense.
    await db["receipts.files"].create_index("metadata.expense_id")
    await db["receipts.files"].create_index("metadata.trip_id")
    await db["receipts.files"].create_index(
        "uploadDate", name="pending_proof_upload_date",
        partialFilterExpression={"metadata.pending_payment_proof": True},
    )
    # Phase 9: hashed/typed email tokens (verify-email + reset-password). Unique by hash;
    # TTL index purges expired rows (expireAfterSeconds=0 => delete once expires_at passes).
    await db.auth_tokens.create_index("token_hash", unique=True)
    await db.auth_tokens.create_index("expires_at", expireAfterSeconds=0)
    await db.auth_tokens.create_index([("user_id", 1), ("type", 1), ("created_at", -1)])
    await db.auth_rate_limits.create_index("expires_at", expireAfterSeconds=0)
    await db.admin_audit_logs.create_index("id", unique=True)
    await db.admin_audit_logs.create_index([("created_at", -1), ("id", -1)])
    await db.admin_audit_logs.create_index([("trip_id", 1), ("created_at", -1)])
    await db.admin_group_delete_reviews.create_index("id", unique=True)
    await db.admin_group_delete_reviews.create_index("expires_at", expireAfterSeconds=0)
    await db.admin_group_delete_reviews.create_index("trip_id")
    await db.community_reports.create_index([("trip_id", 1), ("status", 1)])
    await db.payment_proofs.create_index([("trip_id", 1), ("kind", 1), ("source_id", 1)], unique=True)
    await db.payment_proofs.create_index("id", unique=True)
    await db.payment_proofs.create_index("file_id")
    await db.money_normalization_audits.create_index("id", unique=True)
    await db.money_normalization_audits.create_index([("trip_id", 1), ("created_at", -1)])
    await db.money_migration_audits.create_index("id", unique=True)
    await db.money_migration_audits.create_index("migration_key", unique=True)
    await db.money_migration_adjustments.create_index("trip_id", unique=True)
    from services.email_security_migration import migrate_email_security
    await migrate_email_security(db)
    await db.users.update_many({"credentials_set": {"$exists": False}}, {"$set": {"credentials_set": True}})
    await db.users.update_many({"mobile_number": {"$exists": False}}, {"$set": {"mobile_number": None}})
    await db.users.update_many({"mobile_country_code": {"$exists": False}}, {"$set": {"mobile_country_code": None}})
    await db.users.update_many({"mobile_verified_at": {"$exists": False}}, {"$set": {"mobile_verified_at": None}})
    # Password-only auth migration. Removing obsolete hashes and raw PIN-reset tokens is
    # idempotent and ensures the retired credential cannot be used or recovered after cutover.
    await _remove_retired_pin_data()
    protected_filter = {"expense_settlement_activation_version": {"$in": [None, 0]},
                        "financial_write_guard_version": {"$in": [None, 0]}}
    # backfill admin_ids for legacy trips (root admin = owner)
    await db.trips.update_many(
        {**protected_filter, "$or": [{"admin_ids": {"$exists": False}}, {"admin_ids": None}, {"admin_ids": []}]},
        [{"$set": {"admin_ids": ["$owner_id"]}}],
    )
    # Phase 20 concurrency guard: every trip carries a `version` int that the optimistic
    # payment-write guard filters on ({"version": current} + $inc). Backfill legacy trips so the
    # guard can match them. Idempotent — only touches rows missing the field.
    await db.trips.update_many({**protected_filter, "version": {"$exists": False}}, {"$set": {"version": 0}})
    # Phase 10: legacy settlements (from the old offset-always /settle) carry no `status`.
    # Stamp them paid (paid_at = created_at) so they keep offsetting and render in history.
    # Idempotent — only touches rows missing the field.
    legacy_trip_ids = [row["id"] for row in await db.trips.find(protected_filter, {"id": 1}).to_list(None)]
    await db.settlements.update_many(
        {"trip_id": {"$in": legacy_trip_ids}, "status": {"$exists": False}},
        [{"$set": {"status": "paid", "paid_at": "$created_at"}}],
    )
    # Reconstruct the recoverable activity baseline after legacy settlements have been classified.
    # The backfill is idempotent and uses monotonic/conditional writes, so it cannot replace a newer
    # live mutation that races application startup.
    await backfill_trip_activity(db)
    # backfill start_date/end_date for legacy single-date trips: parse the old DD-MM-YY
    # travel_date into YYYY-MM-DD and set both endpoints to it (idempotent — only un-migrated
    # trips). Done in Python since DD-MM-YY parsing is awkward in an aggregation pipeline.
    async for t in db.trips.find({"start_date": {"$exists": False}}, {"id": 1, "travel_date": 1}):
        iso_date = legacy_to_iso(t.get("travel_date"))
        if iso_date:
            await db.trips.update_one(
                {"id": t["id"]},
                {"$set": {"start_date": iso_date, "end_date": iso_date}},
            )
    # Every expense now records the currency it was entered in. Legacy rows predate that field and
    # were always interpreted as their trip's single currency, so stamp that code explicitly. The
    # migration is idempotent and preserves any already-recorded expense currency.
    protected_filter = {"expense_settlement_activation_version": {"$in": [None, 0]},
                        "financial_write_guard_version": {"$in": [None, 0]}}
    async for t in db.trips.find(protected_filter, {"id": 1, "currency": 1}):
        await db.expenses.update_many(
            {
                "trip_id": t["id"],
                "$or": [{"currency": {"$exists": False}}, {"currency": None}],
            },
            {"$set": {"currency": t.get("currency") or "INR"}},
        )
    # Intra-family per-member ids: backfill stable ids parallel to each family's family_members so
    # per-expense member participation survives roster edits. Idempotent — a trip is rewritten only
    # when a family member is missing ids or the parallel array length drifted.
    async for t in db.trips.find({**protected_filter, "members.kind": "family"}, {"id": 1, "members": 1}):
        members_list = t.get("members", [])
        changed = False
        for m in members_list:
            if m.get("kind") != "family":
                continue
            names = m.get("family_members", []) or []
            ids = m.get("family_member_ids") or []
            if len(ids) != len(names):
                m["family_member_ids"] = [
                    ids[i] if i < len(ids) and ids[i] else gen_id() for i in range(len(names))
                ]
                changed = True
        if changed:
            await db.trips.update_one({"id": t["id"]}, {"$set": {"members": members_list}})

    # Phase 26: an email now identifies a PERSON, never a family. Migrate any family still carrying an
    # ENTITY-level email or linked account down onto a member slot (first slot whose email + account
    # are both free), preserving the linked account's trip access. Idempotent — demote_family_entity_email
    # returns None once a family is clean, so each family is rewritten at most once.
    async for t in db.trips.find({**protected_filter, "members.kind": "family"}, {"id": 1, "members": 1}):
        members_list = t.get("members", [])
        changed = False
        for i, m in enumerate(members_list):
            if m.get("kind") != "family":
                continue
            demoted = demote_family_entity_email(m)
            if demoted is not None:
                members_list[i] = demoted
                changed = True
            elif m.get("email") or m.get("user_id"):
                logger.warning(
                    "Phase 26 migration: family '%s' in trip %s carries a leftover entity "
                    "email/account but has no free member slot; left unchanged.",
                    m.get("name"), t["id"],
                )
        if changed:
            await db.trips.update_one({"id": t["id"]}, {"$set": {"members": members_list}})

    # Existing password/Google fields are left untouched when this promotes an account.
    await _ensure_super_admin()

    # Rebuild the claim projection after all legacy family/account migrations have completed.
    # The pass is idempotent and is also the crash-recovery path for standalone MongoDB writes.
    await reconcile_mobile_claims()
    await verify_expense_transactions()
    await verify_payment_transactions()

    # one-time, secret-free summary of how outbound email behaves in this process
    logger.info(sender_mode_summary())

    await start_exchange_rate_client()
    await start_push_dispatcher()
    await start_payment_attempt_sweeper()
    try:
        yield
    finally:
        await stop_payment_attempt_sweeper()
        await stop_push_dispatcher()
        await stop_exchange_rate_client()
        client.close()


app = FastAPI(title="Splitora", lifespan=lifespan)
api = APIRouter(prefix="/api")

for module in (auth, departure, meta, admin, community, invites, reports, receipts, payment_proofs, chat):
    api.include_router(module.router)
for module in (trips, join_requests, members, expenses, balances, spend, payments,
               payment_attempts, push, exchange_rates, expense_settlement):
    api.include_router(module.router, dependencies=[Depends(require_community_account)])


app.include_router(api)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Expense-List-Complete"],
)
