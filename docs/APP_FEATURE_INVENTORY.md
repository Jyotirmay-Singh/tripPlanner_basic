# App Feature Inventory

## Group deletion, role visibility, and notifications

- The application Admin tab lists all groups with their status, creator when recorded, dates,
  expense and member totals, receipt and payment proof counts, and a range for chat volume. The
  regular Groups tab lists only groups the signed-in account belongs to. Joining code reveals
  are private and audited. Private group data follows group permissions, and moderation reviews
  can inspect an image attached to a specific safety report.
- Application admins can delete settled and unsettled groups after entering a reason and typing
  the exact group name. Open safety reports block removal. Deletion uses a MongoDB replica set
  and can resume interrupted cleanup of group records and private images.
- Settle Up shows a posted UPI transfer once in Payments after its linked entry loads. Pending
  confirmations and reviews remain in UPI payment activity. A recorded payment or reported transfer
  can carry one private proof image. Settle Up shows **View payment proof** when an authorized user
  can access the image and **Attach proof** for eligible uploads. Admin Groups shows the proof count.
  [Settle Up](../frontend/app/trip/%5Bid%5D/settle-up.tsx)
  [Payment proof API](../backend/routes/payment_proofs.py)

- Owners can delete a group with no payable whole-unit transfers once pending financial work is
  resolved. Blocked group deletion and reviewed archiving explain which work must be resolved.
  Group manager badges appear in member-management views. Shared messages use neutral service
  and review attribution. The client also uses neutral text for older server errors and legacy
  service chat labels. Existing permission checks and audit records support authorized operations.
- Shared in-app notifications offer **Show more** and **Show less** when their three-line preview
  overflows. Long notifications stay visible for reading and can be dismissed at any time.
  This describes the current source.
- Android group join alerts use one line with the action and group name. Owners and admins receive
  new requests, decisions made by another admin, and successful direct joins. Requesters receive
  their own approval or decline. Pending-request taps focus the corresponding row in **Members**.
  Admin audiences and device registrations are checked again before each delivery attempt.
  Physical Android and hosted push verification remain open.

## Community access update

The default API policy lets signed-in users use groups without age declaration, guardian approval,
or Terms acceptance. The updated clients show review screens only when the server requires them.
The API still checks group membership and moderation restrictions. A previously hidden mobile number
or UPI ID stays private until the account holder saves that value again.

The backend flag `COMMUNITY_REVIEW_REQUIRED` defaults to `false`. Set it to `true` to restore the
previous review for rollback. Existing public APKs, including Build 30, get the updated online join
behavior when the new API is deployed. QA build 27 and candidate 29 need a signed client update to
remove their built-in review screens and offline checks.

## Combined main integration — 20 November 2026

Both release branches are merged into main. Community safety, policies and mandatory terms
review are now deployed on backend/web at `e746f5a`; native candidate 29 uses reviewed source
`e8d8e8f`. It preserves the deletion/gallery fixes and moves the chat safety shortcut inside
the existing bottom-clearance container. Regression checks pass (1,325 frontend and 1,684
isolated backend tests); final native/provider acceptance remains open. The hosted WebSocket
close-response gate still fails, so APK 29 is not publicly released and the stable link
remains build 28. [The integration report](releases/android-1.0.0-build-29.md) is the current
evidence and recovery record. Earlier deployment/test observations below retain their dates.

## Current public Android APK — 20 November 2026

**Splitora 1.0.0 build 28**, `com.tripsplitter.app`, is now the public direct-install APK.
[Release evidence](releases/android-2026-11-20.md) records source `e049db1`, reviewed main
`ab97b5a`, approved gallery-only backports, signing/permission/alignment checks and verified
anonymous download. This current-flow APK excludes the newer Community safety provider and
mandatory review flow below. The HTTPS API stays at `ef2b25047745`; no backend rollout
or new device/provider acceptance occurred. The readiness section below describes the
separate preserved launch preview, not features newly deployed by build 28.

## Google Play launch readiness — updated 20 November 2026

Implemented in reviewed source `a350d52`, based on main `ab97b5a`; existing documentation/download
commit `4ec0a02`. Production deployment of this readiness source and Play Console work remain
pending. On 20 November the production API was at `ef2b25047745` without Community safety paths,
and web was at `ab97b5a`. The owner requested documentation only, no new QA work or app tests,
and reconfirmed no Play account and an ages-13+ audience. See
[PLAY_STORE_LAUNCH.md](PLAY_STORE_LAUNCH.md) for evidence and
[the submission pack](PLAY_STORE_SUBMISSION_PACK.md) for publication drafts/owner actions.

- Privacy and Terms are available while signed out and signed in. The standalone browser page at /account-deletion accepts requests by email.
  Authentication screens and Profile link to policies and support at teamsplitora@gmail.com.
  A support-email deletion request works outside the installed app; fulfilment is a manual owner process.
- New and existing accounts review versioned terms and a neutral age-group choice. Under-13 accounts
  retain support/deletion access. Teen group access requires guardian consent plus administrator
  verification review. Guardians control chat, receipts and optional mobile/UPI sharing and can withdraw
  account consent. Support age corrections require an administrator's verification reference and
  invalidate previous terms/guardian approval.
- Chat and receipt/user reporting, content removal, posting suspension, and restoration are
  implemented. Application super-admins can open the web queue at `/moderation` after signing in.
  Report retries are idempotent and interrupted moderation actions can resume. Legacy member blocks are
  inactive across chat history, unread counts, live events and pending pushes. Older clients receive
  empty block lists, and the block/unblock endpoints return HTTP 410. Receipt moderation hides a
  specific revision without changing the ledger.
  Moderator receipt inspection returns the reported revision or an explicit unavailable result after
  replacement/deletion; legacy inline images are fingerprint-checked. Moderator requests reset on
  account changes. Restored sessions await their own safety result before terms routing.
  Transient safety transport failures preserve a same-account verified policy while authentication
  enforces its offline deadline; explicit server denials clear eligibility. Sign-in and profile
  replacements include the current age/terms/permission summary needed by the Android cached identity.
- Revoked contact sharing hides stored mobile/UPI profile fields from fresh group/payment reads and
  new UPI handoffs. Previously recorded payment evidence retains its reconciliation purpose.
- Android receipt selection opens the system gallery picker directly from Add/Edit Transaction.
  Camera, microphone and broad media-read permissions are blocked. The iOS camera description
  is removed. External-storage write permission is also blocked. Receipt saving uses a user-selected
  folder on Android 7–12 and MediaStore on Android 13+. Gallery selection,
  cancellation, permission denial and form preservation have focused regression coverage.
- Listing copy, current-brand icon/feature graphic and six synthetic mobile-web screenshot drafts
  are prepared in [play-store-assets](play-store-assets/README.md), with dimensions and source/checksum
  provenance. Final Android captures and publisher approval remain release gates.

The final gallery-only QA APK 27 was built from `a350d52`, signed as `com.tripsplitter.app.qa`
and installed on an Android 15/API-35 x86_64 emulator on 14 November. Its direct picker,
cancellation/crop/upload/view/gallery save, password/adult-review, account isolation,
report/block/unblock/moderation and offline single-write/cold-start results are recorded in
the handoff. Its binary manifest and inferred report exclude all eight prohibited permissions;
54 ARM64/x86_64 libraries passed ELF/ZIP 16 KB alignment checks. The anonymous download/checksum
was revalidated on 20 November. These results do not establish physical ARM64 runtime,
other Android-version, provider or Play-installed acceptance. Earlier pre-correction native
evidence remains historical; no new application journeys were performed.

These controls are implementation evidence. Indian child-data/guardian verification procedures,
retention decisions, support/moderation staffing and final publisher identity require owner acceptance
before launch. They are not a claim of statutory compliance or production operational readiness.

## Complete expense payment integration — 7 October 2026

**Implemented in the primary frontend and locally verified through real client/API/database journeys;
native acceptance and production rollout remain pending.** Expense sheets, protected Settle Up,
and Financial Review share reviewed quote, durable intent, sending/reporting, receipt, consent,
and dispute controls. Review context freezes expense/date/person/share labels and authorized detail
shows references, notes, party evidence and attributed actions. Ordinary payer reports stay distinct
from receiver/admin receipt approval. Confirmed partial coverage leaves the residual payable.

Native recovery stores verified SecureStore chunks; browser session storage survives tab reload.
Exact request/UUID checkpoints are account/trip scoped and separate from read caches/outboxes.
Recovery reads known durable work before explicit retries and never automatically submits or launches.
Expired/admin-withdrawn UPI work suppresses another sending route until the payer resolves whether
it was sent; independently eligible shares remain available. Changed recipients retain original evidence.

Pure offsets have person-scoped reasoned decline, withdrawal, individual consent and reasoned admin
approval, no cash/UPI controls, no reservations, and no unreported-payment expiry. A declined proposal
requires new review. Simplified cash remains credit until receipts and allocation consent complete.
One scoped financial-change signal refreshes expense summaries, sheets, balances, recommendations,
history and review queues, with related reads checked against a final coverage snapshot. Version-2
notification payloads separate action identity from navigation source and retain older tap compatibility.
Allocation outcomes reach covered family people as well as actual parties. Successful UPI starts
refresh after native handoff completion so their own refresh cannot interrupt a slow launch.

Evidence: **18 actual primary-component → HTTP → full FastAPI → disposable replica-set scenarios**
cover launch/return and failure seams, restart/lost-response recovery, partial receipt, cash/bank/reporter
evidence, permissions, direct/simplified/offset approval, disputes, concurrent reservations, dependent
bundles, families/refunds/zero shares, unavailable/stale approvers, recipient changes, aged/late reports,
refresh convergence and offline account isolation. Backend checks inspect exact cash, journal,
15 allocation-completion notifications and unique outbox events. Broad regressions passed **1,218
frontend tests** and **304 backend tests / 1 standalone-only skip**; final focused frontend checks passed
**67 tests**, TypeScript and affected lint. Exact commands, gate timing and native seams are in the
[execution handoff](expense-settlement-plan.md#complete-payment-journey-execution-handoff--7-october-2026).
No real transfer, provider delivery, native Android/API24/API36 acceptance, migration, activation,
deployment or publication was performed.

## Expense-tab settlement interface — 7 October 2026

**Implemented and locally verified; native/device acceptance and production activation remain pending.**
Expense cards retain their signed amounts, fonts/theme, receipt, split disclosure, edit/delete,
search and ordering. A compact expense-specific settled-share footer opens one shared settlement
sheet. Confirmed coverage drives counts; group net zero, pending reports and offset proposals do not.
The sheet supports all eligible family shares by default, deselection, exact partial amounts,
actual payer/beneficiary attribution, reversed refunds, explicit family recipient selection, direct
gross payment and optional group/offset review. It separates received money, applied coverage,
reservations, inferred history and unresolved review, and retains **Your share settled**.

Reviewed writes share durable mutation recovery with Financial review; lost responses block another
submission until the identical UUID/body is resolved. Reviews use live authority, intent version,
plan hash and snapshot-bound details. Account/trip changes abort reads. Cache schema 6 adds a separate
sanitized coverage table to Android's encrypted snapshot store; quotes, UPI details, private report
references and actionable authority are excluded. Web/iOS use session memory only. Disabled or
incomplete authoritative reads invalidate prior financial values instead of inventing zero.

Evidence: **17 Jest suites / 172 tests passed**, TypeScript, affected-file ESLint, and whitespace
checks; **81 backend tests passed / 1 standalone-only test skipped** against task-owned loopback
fixtures. Browser checks covered both themes, the 640px cap, 320px wrapping, simulated 180% text,
keyboard selection, Escape/focus restoration and saved-history action blocking. Screenshots and
limits are in [the evidence record](evidence/expense-settlement-ui-20261007/README.md) and the
[implementation handoff](expense-settlement-plan.md#expense-tab-ui-implementation-handoff--7-october-2026).
This earlier UI gate ran renderer/client and backend tests separately. The subsequent payment
integration above joins actual client components to the real API/database; native TalkBack and
external UPI remain pending. No activation or release occurred.

## Expense coverage, payment reports, and receipt review — 6 October 2026

**Protocol 2 safeguards and financial-review UI implemented locally; production rollout and activation pending.** The expense
coverage engine preserves authoritative wallet/person shares, separates funding/direct/group/offset/
historically inferred coverage, reconciles both payments and legacy settlements, and leaves uncertain
history as guarded credit. Deterministic allocation plans and an internal transactional journal do
not post cash again. A snapshot-based batched `GET /api/trips/{id}/expense-settlement` read returns
progress, explanations, pending work, freshness, and unavailable amounts without per-card queries.
Reviewed quote/intent, payment-leg, receipt, person-consent, admin-resolution, and allocation-reversal
APIs now post exact cash and eligible coverage in one snapshot transaction. Direct expense payments
use gross outstanding shares even at zero net debt; group starts retain recommendation validation.
Confirmed cash stays as credit when an allocation is stale or awaits receipts/consent. Shared share
reservations coordinate direct/group attempts and linked family payers. Legacy financial/roster writes
require reviewed contracts in protected groups; new expense creates freeze revisions
with their permanent retry receipts. Reported/disputed attempts retain evidence without a timeout.
`EXPENSE_SETTLEMENT_ENABLED` defaults false; `/meta/config` advertises protocol 2 and readiness only
when the flag and verified transaction capability permit starts. Every trip also needs activation
and financial-write-guard markers. Unactivated groups remain disabled; activated history stays readable
with new starts disabled.

Evidence: coverage/allocation/history/family/refund/offset tests, fixed-query-count API tests through
1,101 expenses, real isolated replica-set journal concurrency/retry/rollback/reversal checks, and
actual API startup with unchanged balances and XLSX/PDF exports, authenticated report/review flows,
simultaneous receiver/admin approval, direct/group and family races, dependent bundles, revocation,
rollback at financial/journal/status/audit/receipt/outbox boundaries, and standalone failure. The
implementation handoff and final test totals are in [expense-settlement-plan.md](expense-settlement-plan.md).
Audited corrections now supersede expense revisions, tombstone deletions, compensate recorded cash,
reverse whole conserving bundles, and reopen obligations without silently reallocating retained money.
Versioned receipts and historical identities preserve evidence while current permissions govern actions.
Reviewed family edits preserve earlier allocations by default; bulk removals and departures check gross
obligations, credit and pending review even at zero net. Recipient revisions stop obsolete sending.
Protected Settle Up writes and older URLs share adapters; old payloads fail before financial effects.
Offline drafts remain queued for explicit online review. Balances, expense progress and XLSX/PDF use
the effective ledger. Financial review includes previews, approval/reversal, late evidence, credit/offset
mapping and historical diagnostics, using existing sheets and accessible controls.

Explicit-target historical dry-run/staging tooling and additive prerequisite checks are implemented.
The maintained [writer inventory](financial-writer-inventory.md) covers routes, helpers, startup and
scripts. Production history/index inspection, migration, activation and deployment remain separately
authorized work. Native UPI/device and manual assistive-technology acceptance remain unverified.

## Android offline activation update — 4 October 2026

**Implemented in source; updated APK/device verification pending.** Ordinary Android builds now
enable the existing encrypted durable expense/refund and manual-payment outbox by default, and
development/preview/production profiles explicitly enable it. Build 18 has capture disabled; it
requires an APK update to acquire this behavior. Previously opened groups and verified protocol-v1
support are required. Same-currency entries stage as Pending sync, survive reopening, and sync on
reconnect/foreground without another save. Confirmed totals remain unchanged until acceptance;
foreign currency and business conflicts retain explicit review. Existing receipt attachment after
sync, account boundaries, permission checks, stable IDs, and replay protection are reused.

The live production API advertises protocols `1/1` and multi-currency `true` as of this change.
Build/activation, cached-form, and default-worker reconnect regressions were added; final command
results are in ignored `.release-tmp/offline-activation-20261004/RESULTS.md`. Native storage-fault,
direct SQLCipher inspection, signed upgrade, and UI/TalkBack checks remain open. Earlier dated
activation-off entries in this inventory are historical snapshots.

This is a code-first inventory of the repository as it existed on 2026-09-15. Plans, roadmap checkboxes, specs, user guides, and Claude instructions were treated as supporting evidence only. A feature is described as current only when a corresponding code path was found.

Status meanings used below:

- **Implemented and verified**: implementation was found and a relevant automated test or direct static verification passed during this audit.
- **Implemented but unverified**: implementation was found, but its live or external integration was not exercised during this audit.
- **Partially implemented**: only part of the advertised behavior is active, or a material path is intentionally unavailable.
- **Configured but inactive**: configuration exists, but runtime activation/deployment was not demonstrated.
- **Planned/specification only**: described in repository documentation but not found in the current code.
- **Deprecated or disabled**: retained for compatibility or deliberately hidden from the current UI.

## Snapshot

- **Date:** 2026-09-15 (Asia/Calcutta).
- **Git branch:** `main`.
- **Commit before this feature work:** `76f73d95f3d03f3cacac6d4a9a459f6d4ba7a20d`.
- **Repository state at feature start:** pre-existing local edits, deleted assets, and untracked user
  files were deliberately preserved outside the whole-unit feature's changes.
- **Verification run:** 907 self-contained backend tests passed; test files requiring the live HTTP
  service/MongoDB and the test that fetches real Google certificates were excluded. Python source
  compilation, TypeScript `--noEmit`, direct ESLint, and the Expo web export passed. The full
  frontend Jest run passed with 98/98 suites and 830/830 tests. Generated XLSX/PDF fixtures were
  also inspected for integer formats, complete values, allocations, migration adjustments, and
  page bounds. Live HTTP/MongoDB transaction flows could not run because no local MongoDB server or
  Docker daemon was available.

## Application Summary

Splitora is a collaborative trip-expense application for mobile and web. It serves groups whose costs may be attributed to standalone people or family units. Authenticated users create or join trips, chat under their trip-specific person identity, record positive expenses and negative refunds in the trip currency or a converted foreign currency, split each transaction per person, per family, or by exact per-person amounts, inspect balances, record partial payments, attach receipt images, and export reports.

The code is substantially ahead of the older MVP documents. Current code includes per-person family identity linking, three-tier trip RBAC, GridFS receipts, partial payments, exact splits, and PDF reports. Older claims in [memory/ARCHITECTURE.md](../memory/ARCHITECTURE.md#L251) and [memory/PRD.md](../memory/PRD.md#L28) that receipts are inline and PDF/RBAC are future work are no longer accurate.

## Technology and Architecture

### Languages, frameworks, and packages

| Area | Current structure | Evidence |
|---|---|---|
| Frontend | TypeScript, React 19, React Native 0.81, Expo SDK 54, Expo Router 6, React Navigation, Jest, ESLint | [frontend/package.json](../frontend/package.json#L1) |
| Backend | Python 3.11 container, FastAPI, Pydantic 2, Motor/PyMongo, Uvicorn locally and Gunicorn/Uvicorn in production | [backend/requirements.txt](../backend/requirements.txt#L1), [backend/Dockerfile](../backend/Dockerfile#L4), [backend/Dockerfile.prod](../backend/Dockerfile.prod#L19) |
| Shared fixtures | JSON vectors keep frontend and backend exact-split rounding aligned | [shared/exact-split-vectors.json](../shared/exact-split-vectors.json#L1) |
| Root package | The root Node package only declares `headroom-ai`; the application package is under `frontend/` | [package.json](../package.json#L1) |

### Main applications and boundaries

- `backend/server.py` is the FastAPI assembly point. It registers auth, trips, members, expenses,
  exchange rates, balances, reports, metadata, receipts, spend, payments, payment attempts, and chat
  routers under `/api` ([backend/server.py](../backend/server.py)).
- `backend/models/`, `routes/`, `services/`, and `utils/` separate request schemas, HTTP handling, pure business/report logic, and cross-cutting helpers.
- `frontend/app/` uses file-based routes. The tab navigator reserves a bottom footer for Home, Groups, and Reports, with Admin visible to the application super-admin. Profile opens from the header avatar and shares the tab footer. [Tab layout](<../frontend/app/(tabs)/_layout.tsx#L32>)
- The Profile footer links to Privacy, Terms, and Support. During account review, **Profile → Community safety** opens guardian and review settings.
- `frontend/src/` contains the API client, auth/theme contexts, permissions mirror, split/payment helpers, receipt viewer, charts, and shared UI system.

### Database and storage

MongoDB is accessed through Motor ([backend/database.py](../backend/database.py#L1)). Documents use application UUID strings in `id` fields rather than exposing Mongo `_id` values.

| Storage | Purpose |
|---|---|
| `users` | Account identity, hashed password, global role label, verification and credential flags, optional canonical E.164 mobile profile, and optional UPI ID |
| `trips` | Trip metadata, share code, access arrays, embedded member/family roster, and monotonic `last_activity_at` recency |
| `trip_mobile_claims` | Active per-trip projections of linked users' mobile numbers, uniquely guarded by both trip/number and trip/user |
| `expenses` | Canonical signed trip-currency transactions plus original-currency/rate audit metadata, payer, participants, split data, and receipt reference |
| `expense_mutation_receipts` | Permanent accepted expense-create outcomes for safe UUID replay after ledger-row deletion |
| `exchange_rates` | Durable provider/pair/effective-date Decimal128 reference rates and revision history |
| `exchange_rate_aliases` | Requested-date and latest-rate cache aliases, including bounded latest freshness/staleness windows |
| `exchange_rate_quotes` | Short-lived, user-bound conversion previews used for explicit write approval |
| `settlements` | Legacy completed settlements and the older pending-to-paid lifecycle |
| `payments` | Current partial-payment log over suggested debtor/creditor pairs, including sanitized recipient-confirmed UPI rows |
| `payment_mutation_receipts` | Permanent accepted manual-payment-create outcomes for safe UUID replay after ledger-row deletion |
| `payment_attempts` | Restricted UPI/cash/bank report evidence, legacy-compatible statuses, unreported-start expiry, retained sent-money blockers, and linked ledger payment ID |
| `settlement_quotes`, `settlement_intents`, `settlement_intent_actions` | Reviewed immutable allocation/party contracts, shared reservations, separate receipt/allocation states, and permanent attributed actions |
| `expense_share_revisions`, `expense_coverage_events` | Frozen expense/person obligations and append-only conserving allocation/reversal journal |
| `chat_messages` | Per-trip text history, sent-time attribution, edits, and deletion tombstones |
| `chat_reads` | Per-trip/per-user last-read sequence for cross-device unread counts |
| `chat_counters` | Stable per-trip message sequencing and owner clear-history boundary |
| `auth_tokens` | Hashed, typed, expiring email-verification/password-reset tokens |
| GridFS `receipts.files` / `receipts.chunks` | Receipt images, indexed by owning expense metadata |

Indexes, compatibility migrations, admin seeding, member-id backfills, family-email demotion, mobile-profile null backfills, mobile-claim reconciliation, and an idempotent trip-activity repair run during application lifespan startup ([backend/server.py](../backend/server.py#L22)). Activity repair takes the latest recoverable trip creation, expense creation, payment creation, or effective paid-settlement time; pending settlements are excluded. Mobile reconciliation repairs standalone-database interruptions and removes stale claims after roster changes. Startup is therefore not read-only against the database.

### Authentication and authorization

- Sign-in shows a connection message for non-JSON responses, including HTML pages with a successful
  HTTP status. Credential and validation messages come from structured API errors.
  [API client](../frontend/src/api.ts) · [Regression tests](../frontend/src/__tests__/api.test.ts)
- JWT bearer authentication uses HS256 and resolves the current user from the `Authorization` header ([backend/utils/deps.py](../backend/utils/deps.py#L10)). Tokens are stored in frontend AsyncStorage ([frontend/src/api.ts](../frontend/src/api.ts#L6)).
- Registration and all identity-email inputs are Gmail-only; local passwords are at least nine characters ([backend/routes/auth.py](../backend/routes/auth.py#L61)).
- Google ID-token login is implemented but requires platform client IDs on the client and accepted audiences on the backend ([frontend/src/GoogleSignInButton.tsx](../frontend/src/GoogleSignInButton.tsx#L15), [backend/routes/auth.py](../backend/routes/auth.py#L184)).
- Optional mobile profiles are validated internationally, normalized to E.164, and limited to mobile or ambiguous fixed-line/mobile classifications. A number may be reused globally, but never by two linked people in the same trip.
- Trip authorization is independent of the user's global `role` field. Trip owner/admin/member is derived from `owner_id`, `admin_ids`, and `user_ids` ([backend/utils/permissions.py](../backend/utils/permissions.py#L21)).

### External services

- **MongoDB/Atlas:** required for all live backend behavior.
- **Google OAuth:** conditionally rendered per platform; external sign-in was not exercised.
- **EmailJS:** backend-only verification/reset transport with two Gmail-connected templates. The owner authorized interim delivery on 4 November despite the unresolved browser-origin private-key bypass. Inbox journeys were recorded that day; production's email flag was true on 20 November. There is no logged-link fallback; preserve the decision and limits in [EMAIL_SETUP.md](EMAIL_SETUP.md).
- **Frankfurter v2:** keyless historical reference-rate provider, contacted only by the FastAPI
  backend. Deterministic tests mock it; no automatic provider failover is configured.
- **Expo/EAS:** native builds and credentials are configured.
- **Render:** backend blueprint and health check are configured ([render.yaml](../render.yaml#L5)).
- **Vercel:** static Expo web export and SPA rewrite are configured ([frontend/vercel.json](../frontend/vercel.json#L1)).

No external deployment, OAuth exchange, email delivery, hosted database, or live Frankfurter request
was contacted during this audit.

### Deployment and build structure

- Local full stack: MongoDB 7 plus FastAPI through Docker Compose; the Expo client remains host-run ([docker-compose.yml](../docker-compose.yml#L1)).
- Local backend container: Python 3.11 plus Uvicorn on port 8000 ([backend/Dockerfile](../backend/Dockerfile#L4)).
- Production backend: one Gunicorn/Uvicorn worker bound to the platform port ([backend/Dockerfile.prod](../backend/Dockerfile.prod#L16)).
- Web frontend: `npx expo export -p web` to `dist`, hosted as an SPA ([frontend/vercel.json](../frontend/vercel.json#L3)).
- Native frontend: EAS profiles exist at both repository root and `frontend/`; these copies currently disagree on package/project identity and should not be treated as interchangeable.

## Current Features

| Feature | Status | User-facing behavior | Entry point/UI/API | Code evidence | Tests/verification | Limitations |
|---|---|---|---|---|---|---|
| Stable Android invite link | Implemented behind the runtime flag; code rotation verified locally | Every group has one private link. Owners and admins can reset it from the header invite sheet. Reset replaces the URL and six-character group code together. The old URL expires and the old code stops opening that group. Installed apps and browsers use the token-aware join flow. Existing members keep their access | `/invite/[token]`, group header code pill, singleton link/reset APIs, token-aware join APIs | [backend/services/invites.py](../backend/services/invites.py), [frontend/app/invite/[token].tsx](../frontend/app/invite/[token].tsx), [frontend/src/InviteLinkSheet.tsx](../frontend/src/InviteLinkSheet.tsx) | Invite and join-request unit tests cover legacy URLs, reset validation, code collisions and competing resets. Frontend tests cover the header and share message, with TypeScript checking | The runtime flag can disable link retrieval and resolution. The current code still works for manual joining. Codes are unique among active groups. Another group may receive a retired code. |
| Gmail registration, password login, JWT session | Implemented and locally verified | Users register with name, Gmail, and password. The Email info button explains the Gmail requirement on registration. Both forms show Gmail errors on submit. Subsequent login can use the remembered email plus password. | `(auth)/register`, `(auth)/login`; `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | [backend/routes/auth.py](../backend/routes/auth.py), [frontend/src/AuthContext.tsx](../frontend/src/AuthContext.tsx) | Focused backend and frontend authentication tests plus TypeScript pass; live API tests were not run | Requires MongoDB and correctly configured JWT secret; Gmail-only is a product restriction |
| Optional international mobile onboarding and trip contacts | Implemented and locally verified | Registration and explicit login offer mobile setup when no number is saved; “Not now” skips only the current session, while restored sessions stay uninterrupted. Profile supports add/change/cancel/confirmed removal. Authorized trip detail shows current numbers only for linked people; tapping one offers Call and Copy | `/set-mobile`, Profile, trip Members tab; `PATCH /auth/me/mobile`, authenticated `GET /trips/{id}` | [backend/utils/mobile_numbers.py](../backend/utils/mobile_numbers.py), [backend/services/mobile_claims.py](../backend/services/mobile_claims.py), [frontend/app/set-mobile.tsx](../frontend/app/set-mobile.tsx), [frontend/src/MobileNumberInput.tsx](../frontend/src/MobileNumberInput.tsx) | International normalization/type checks, conflict/rollback/enrichment tests, auth/navigation/Profile/member-contact Jest tests, TypeScript, and frontend lint pass | No OTP is sent and no verification badge is shown. Public invites, trip lists, audits, PDF/XLSX reports, and other exports never include mobile numbers; live Mongo concurrency still needs integration verification |
| Optional UPI onboarding and Profile details | Implemented and locally verified | New password accounts can save or skip a UPI ID; first-time Google accounts see the same optional step after password creation. Existing sign-ins/restored sessions are not prompted. Profile displays the saved ID or “UPI ID not set” and supports add, edit, cancel, and confirmed removal | `/set-upi`, Profile; `PATCH /auth/me` | [frontend/app/set-upi.tsx](../frontend/app/set-upi.tsx), [frontend/app/(tabs)/profile.tsx](<../frontend/app/(tabs)/profile.tsx>), [frontend/src/AuthContext.tsx](../frontend/src/AuthContext.tsx), [backend/routes/auth.py](../backend/routes/auth.py) | Focused onboarding/auth/invite/Profile Jest tests, TypeScript, frontend source lint, and backend UPI profile tests pass | UPI syntax is not proof of ownership; ownership and bank settlement are never inferred from syntax |
| Google sign-in and first-time password setup | Implemented but externally unverified | Android uses Credential Manager with the Web OAuth audience; web/iOS retain AuthSession; new OAuth users must create a local password before entering protected screens | `GoogleSignInButton.android`, `GoogleSignInButton`, `/set-credentials`; `POST /auth/google`, `POST /auth/set-credentials` | [frontend/src/GoogleSignInButton.android.tsx](../frontend/src/GoogleSignInButton.android.tsx), [frontend/src/GoogleSignInButton.tsx](../frontend/src/GoogleSignInButton.tsx), [backend/routes/auth.py](../backend/routes/auth.py) | Focused Google routing/setup tests and TypeScript pass; external OAuth still requires package/SHA and production audience verification | Hidden in Expo Go or when the required client ID is absent; backend must accept the Web audience used by Android |
| Email verification and password reset | Implemented; owner-authorized interim production delivery active | Verification and single-use reset links; Forgot password appears when backend email delivery is enabled | `/verify-email`, `(auth)/forgot-password`, `/reset-password`; verification/reset APIs | [backend/routes/auth.py](../backend/routes/auth.py), [frontend/src/UnverifiedBanner.tsx](../frontend/src/UnverifiedBanner.tsx#L1) | Historical automated checks and owner-confirmed verification/reset inbox journeys on 4 November; email capability true on 20 November | Private-key bypass remains unresolved and accepted for interim rollout; plain-text MIME and fresh-login evidence remain open. See the authoritative EmailJS decision; no new mail sent here |
| Signed-in password change | Implemented but live-unverified | Profile links to the existing password-change screen | `/change-password`; `POST /auth/change-password` | [backend/routes/auth.py](../backend/routes/auth.py) | TypeScript and related backend tests pass; live account mutation was not exercised | Requires the current password |
| Session persistence, logout, and route guard | Implemented and locally verified | Android migrates its existing token to SecureStore and can restore a previously verified identity during a transient outage until token expiry; web and iOS retain the existing online session path. Logout resets navigation and warns when pending Android actions exist. Setup precedence remains required Google password, optional mobile, optional UPI, then invitation/dashboard | Root layout, Profile, Login | [frontend/app/_layout.tsx](../frontend/app/_layout.tsx), [frontend/src/AuthContext.tsx](../frontend/src/AuthContext.tsx), [frontend/src/tokenStorage.android.ts](../frontend/src/tokenStorage.android.ts) | Auth, token migration, restart, 401, expiry, logout, onboarding, and invite-handoff Jest tests plus TypeScript and web export passed | Native Android process-restart verification remains pending; there is no refresh-token flow |
| Android encrypted local store foundation | Implemented locally; native runtime unverified | Account-scoped SQLCipher/SecureStore store with transactional schema v5. Confirmed copies and reconciled outbox rows expire after 30 days; unresolved actions and their trip copies are retained. Missing keys and failed migrations fail closed. Android Auto Backup is disabled | Android native adapter | [frontend/src/offlineStore.android.ts](../frontend/src/offlineStore.android.ts), [frontend/src/offlineSchema.ts](../frontend/src/offlineSchema.ts), [frontend/src/offlineRetention.ts](../frontend/src/offlineRetention.ts) | Session 8 Jest includes real SQLite retention/migration checks on Node 24; TypeScript, lint, and resolved Expo config passed | Native SQLCipher, merged manifest, key restoration, and storage-full behavior remain device gates; offline writes are off |
| Android saved trip and confirmed financial views | Implemented locally; native runtime unverified | Previously opened trips, roster, expenses, server balances, spend, and manual-payment history reopen from a complete saved snapshot. The offline notice and Trips queue show no last-sync time. Partial refreshes retain the previous complete view; missing copies are unavailable rather than zero. Pending actions do not alter confirmed totals | Dashboard, Trips, Add picker, trip detail, Add Expense, Settle Up | [frontend/src/offlineReads.ts](../frontend/src/offlineReads.ts), [frontend/src/OfflineReadStatus.tsx](../frontend/src/OfflineReadStatus.tsx) | Session 8 full Jest passed 115 suites/956 tests; TypeScript, lint, and 42-route online web export passed | Force-stop/airplane-mode native test is pending; web and iOS remain online-only |
| Android offline expense and manual-payment outbox | Enabled in ordinary Android source/build profiles; final Play acceptance pending | Same-currency expenses/refunds and manual records use stable mutation UUIDs, pending/review states, ordered foreground retry and server-confirmed reconciliation. Unresolved items do not enter confirmed totals or retention cleanup; UPI stays online | Pending expense/payment screens and Trips queue | [frontend/src/syncWorker.ts](../frontend/src/syncWorker.ts), [frontend/src/offlineActivation.ts](../frontend/src/offlineActivation.ts), [OFFLINE_ANDROID_QA_RUNBOOK.md](OFFLINE_ANDROID_QA_RUNBOOK.md) | Historical Session 8: 321 backend checks, both live transaction cases, 115 frontend suites/956 tests. Build 27 adds API-35 standalone offline start and exactly-once expense recovery; production advertised create protocols 1/1 on 20 November | Older default-off observations are historical. Physical/version/upgrade and remaining failure-matrix evidence stay open; do not change flags or discard the recorded unresolved QA row in this documentation milestone |
| Account deletion and privacy cleanup | In-app deletion and public Support request page | Profile opens a confirmation dialog. Users type `delete`, review blockers or acknowledge any unsettled balances, and can delete eligible accounts. The public page directs registered users to Support for ownership verification and deletion. A later registration with the same Gmail starts a new account. | Profile → Delete Account, /account-deletion, GET /auth/me/deletion-impact, DELETE /auth/me | [Profile dialog](../frontend/src/ProfileDeleteAccount.tsx), [browser request page](../frontend/public/account-deletion.html), [deletion routes](../backend/routes/departure.py) | Focused tests cover Profile confirmation, eligibility feedback, unsettled balances, backend deletion, and session reset | Destructive writes require MongoDB transactions. Production concurrency and complete data cleanup remain integration QA gates. The fixed super-admin is protected from deletion. |
| Trip create/list/view/edit/delete and share code | Implemented and locally verified | Users create trips with date range, budget, immutable official currency, and individual/family self-identity; share a six-character code; admins edit non-currency settings; owner deletes. Trip lists are scoped to the signed-in user and deterministically ordered by qualifying participant activity, then creation time and ID | `/create-trip`, Trips/Home, `/trip/[id]`; trip CRUD APIs | [frontend/app/create-trip.tsx](../frontend/app/create-trip.tsx), [backend/routes/trips.py](../backend/routes/trips.py), [backend/services/trip_activity.py](../backend/services/trip_activity.py) | Activity initialization, monotonic touch, financial backfill, deterministic scoped ordering, and existing date/identity/currency-lock route tests pass; live CRUD was not run | Different reporting currencies require separate trips; historical roster/descriptive activity predating `last_activity_at` cannot be reconstructed |
| Roster-first join, existing-person claims, and admin approval | Implemented and locally verified | The code preview lists unlinked standalone individuals and family members before new-profile choices. Exact Gmail matches claim immediately; blank/different-email selections wait without trip access for owner/admin approval. Every direct/approved link reserves the account's mobile claim first, so a duplicate number in that trip returns a named conflict without changing membership. Approval preserves member IDs and financial history | `/join-trip`, trip Members tab; join, claim, and approve APIs | [frontend/app/join-trip.tsx](../frontend/app/join-trip.tsx), [frontend/src/JoinRequestsPanel.tsx](../frontend/src/JoinRequestsPanel.tsx), [backend/services/join_requests.py](../backend/services/join_requests.py), [backend/routes/trips.py](../backend/routes/trips.py), [backend/services/mobile_claims.py](../backend/services/mobile_claims.py) | Request lifecycle/race/history tests, explicit mobile-conflict recovery, join screen/panel tests, and focused claim tests pass; live API/MongoDB tests were not run | A user can have one active request per trip; rejected same-target retries wait 24 hours; history-bearing identities cannot be detached; legacy action-less join API behavior remains |
| Member/family administration and contact identity | Implemented and locally verified | Admins add/edit/remove people and families; family sub-members have stable IDs, optional Gmail contacts, server-managed linked accounts, and linked-user mobile contact lines beneath each person. Removing a linked person releases their claim | Trip Members tab and add/edit/manage-member screens; member APIs | [backend/models/member.py](../backend/models/member.py#L6), [backend/routes/members.py](../backend/routes/members.py#L41), [frontend/app/trip/[id]/index.tsx](<../frontend/app/trip/[id]/index.tsx>) | Existing member/email coverage plus mobile enrichment, aligned family rendering, Call/Copy, failure-feedback, and claim-release tests pass | A family entity itself cannot own an email/account; manual/unclaimed people have no mobile contact; removal is blocked while balances remain |
| Self-service trip departure and family dissolution | Implemented and locally verified | The Members tab shows the linked identity, exact settlement state, ownership outcome, and Leave action. Standalone departure requires exact zero; family departure requires an exact-zero family entity and every family row settled. A sole linked family user can keep non-app people or explicitly dissolve the family; a sole person must dissolve. History is frozen and retained while trip-scoped account/UPI references and chat identity are scrubbed | Trip Members tab; `GET /trips/{id}/membership/leave-impact`, `DELETE /trips/{id}/membership` | [backend/services/departure.py](../backend/services/departure.py), [frontend/src/MembershipCard.tsx](../frontend/src/MembershipCard.tsx), [backend/services/settlement_engine.py](../backend/services/settlement_engine.py) | Focused exact-position, family-choice, ownership, UPI blocker, historical EXACT split, component, and navigation tests pass | Active UPI attempts block departure. Family dissolution is unavailable while another linked app user remains. Required MongoDB transactions fail closed when unavailable |
| Per-trip realtime text chat | Implemented and verified locally | A fifth trip tab provides MongoDB-backed text history, trip-person sender labels, exact cross-device unread counts, optimistic retry, sender edit/delete tombstones, reconnect catch-up, owner-only clearing, and Android push that shows the snapshotted sender and trip but never chat text | Trip Chat tab; chat REST APIs and authenticated WebSocket | [frontend/src/TripChat.tsx](../frontend/src/TripChat.tsx#L1), [frontend/src/useTripChat.ts](../frontend/src/useTripChat.ts#L1), [backend/routes/chat.py](../backend/routes/chat.py#L1), [backend/services/push_notifications.py](../backend/services/push_notifications.py) | Backend chat tests plus frontend helper, component, tab, push payload/routing, TypeScript, lint, and full Jest verification passed | Lock-screen copy may expose the sender and trip name; live HTTP/MongoDB/WebSocket/push round-trip remains device-QA gated; realtime fan-out is intentionally process-local while production uses one worker; text-only with no presence/media |
| Keyboard layout and chat scrolling | Implemented in source. Device verification pending | On Android and iOS, Chat applies the keyboard inset to the list and composer together, keeps the latest messages visible while typing at the bottom, and lets users scroll through history with the keyboard open. Typed confirmation dialogs and editable inline screens use keyboard-aware layouts. Shared sheets adjust their available space when the keyboard opens. | Trip Chat, typed confirmations, editable screens and sheets | [TripChat](../frontend/src/TripChat.tsx), [KeyboardController](../frontend/src/KeyboardController.tsx), [ConfirmModal](../frontend/src/ConfirmModal.tsx), [Screen](../frontend/src/ui/Screen.tsx), [Sheet](../frontend/src/ui/Sheet.tsx) | [Chat tests](../frontend/src/__tests__/TripChat.test.tsx) and [keyboard component tests](../frontend/src/__tests__/keyboard-experience.test.tsx) cover layout, drag dismissal settings, and scroll behavior | Verify keyboard layout and scrolling on Android and iOS devices. |
| Owner/admin/member RBAC and ownership transfer | Implemented and verified | Members view and add their own data; admins manage members/settings and any expense; only owner manages admins, transfers ownership, or deletes the trip | Manage Member, trip action controls; admin/ownership APIs | [backend/utils/permissions.py](../backend/utils/permissions.py#L39), [frontend/src/permissions.ts](../frontend/src/permissions.ts#L41), [backend/routes/trips.py](../backend/routes/trips.py#L539) | Frontend permission suite passed ([permissions.test.ts](../frontend/src/__tests__/permissions.test.ts#L13)); backend guard paths were statically rechecked | Backend live RBAC tests were not run; global user `role="admin"` does not grant access to unrelated trips |
| Expense/refund CRUD, categories, date/time, and ordering | Implemented and locally verified | Any trip member can add a signed whole-unit transaction; creator/admin can edit/delete; negative nonzero amounts represent money returned; old-client decimals are normalized half-up and audited; lists sort newest first by parsed date/time. Android activity push shows the creator plus quoted description/category and trip, but no amount, split, or receipt | Add/Edit Transaction and Expenses tab; expense CRUD APIs | [backend/models/expense.py](../backend/models/expense.py), [backend/routes/expenses.py](../backend/routes/expenses.py), [frontend/src/expenseSort.ts](../frontend/src/expenseSort.ts) | Conversion-aware route, ordering, payload, whole-unit policy, rich-notification, TypeScript, and focused UI tests passed | Lock-screen copy may expose the creator, expense description/category, and trip name; live MongoDB CRUD was not run |
| Optional expense notes | Implemented and locally verified | Group-visible in-app notes accept up to 149 characters after trimming. Expense edit permissions govern changes and clearing. Android pending and saved views retain the note. Reports and push use their existing content. | Add/Edit Transaction, Expenses tab, and Pending Expense | [frontend/src/ExpenseNoteField.tsx](../frontend/src/ExpenseNoteField.tsx), [backend/models/expense.py](../backend/models/expense.py) | [Note API tests](../backend/tests/test_expense_notes.py), [Add Transaction UI tests](../frontend/src/__tests__/screens/add-expense-screen.test.tsx) | Backend support ships before updated clients. Physical Android and live MongoDB verification are pending. |
| Multi-currency expense conversion | Implemented and locally verified; rollout disabled by default | A transaction may be entered in any supported currency and converted to the immutable trip currency with the expense-date Frankfurter v2 rate or an explicit manual/card rate/final amount. Connected Android users approve the quote in Add Transaction and save directly. Offline foreign drafts require approval after reconnecting. Source and converted money are whole units; exchange-rate ratios retain decimal precision. Original-amount labels use explicit ISO currency codes across Expenses, category, member, and spending-period details (for example `originally LKR 1,000`). Weekend fallback shows the effective date; approval locks amount/rate/source/version; unrelated edits and settlement recomputation do not revalue immutable history | Add/Edit Transaction conversion panel; `GET /exchange-rates/quote`; expense create/edit/reconvert APIs | [backend/services/exchange_rates.py](../backend/services/exchange_rates.py), [backend/services/expense_conversion.py](../backend/services/expense_conversion.py), [frontend/src/ui/ExchangeRatePanel.tsx](../frontend/src/ui/ExchangeRatePanel.tsx) | Mocked provider/cache/error/service/route tests, quote hook/panel/payload tests, report tests, TypeScript, and compile checks passed | `MULTI_CURRENCY_EXPENSES_ENABLED` defaults false; live provider/Mongo concurrency was not exercised; stored canonical whole-unit amounts remain the sole settlement input |
| Budget warning and force-save | Implemented and locally verified | Creating or amount-reconverting an expense over budget returns a confirmation response and can be force-saved; refunds reduce net spend; only canonical trip-currency amounts enter the check | Add/Edit Transaction; expense create/edit/reconvert APIs | [backend/routes/expenses.py](../backend/routes/expenses.py) | Conversion route and budget-oriented legacy coverage passed | Live MongoDB aggregation was not exercised |
| Per-capita split | Implemented and verified | A whole-unit cost is divided proportionally among participating humans, including selected family sub-members and weight snapshots. Remainders go to the eligible payer first, then visible roster order | Add/Edit split selector; balances and reports | [backend/services/calculator.py](../backend/services/calculator.py#L119), [backend/services/expense_shares.py](../backend/services/expense_shares.py#L78) | Payer-included/excluded, family participation, refunds, expense-share, report, and frontend preview tests passed | Family size/participation semantics are complex; live API persistence was not exercised |
| Per-family split | Implemented and verified | Each selected root entity receives a whole-unit proportional allocation regardless of family size, with payer-first then visible-roster remainder handling | Add/Edit split selector; balances and reports | [backend/services/calculator.py](../backend/services/calculator.py#L134) | Per-family, remainder, and report tests passed ([test_per_family.py](../backend/tests/test_per_family.py#L6)) | Intra-family display breakdown is separate from the entity ledger; family sub-allocations use participating roster order |
| Exact per-person split | Implemented and verified | Updated clients assign whole allocation magnitudes that sum exactly to the whole total. The server accepts legacy decimal submissions, jointly rounds them, and reconciles remainder units payer-first then in visible roster order without negative allocations; refunds preserve the canonical sign | Add/Edit Exact editor; expense APIs | [backend/services/custom_split.py](../backend/services/custom_split.py), [backend/routes/expenses.py](../backend/routes/expenses.py), [frontend/src/ExactSplitEditor.tsx](../frontend/src/ExactSplitEditor.tsx) | Backend exact/conversion/share/report tests and frontend exact/payload/preview tests passed | Live create/edit MongoDB round-trip was not exercised |
| Family participation and historical reallocation | Implemented and verified | A family expense may include only selected sub-members; changing family size can reweight history or freeze old weights | Edit Member confirmation; member update/reallocation service | [backend/routes/members.py](../backend/routes/members.py#L166), [backend/services/reallocation.py](../backend/services/reallocation.py#L1) | Reallocation/family participation tests remain part of the backend unit coverage | Mongo transaction/fallback behavior was not exercised against a live server |
| Whole-unit balance ledger, conserving settlement projection, and family breakdown | Implemented and locally verified | Active expenses, allocations, payments, settlements, and migration adjustments build a zero-sum integer vector for every supported currency. Precise and rounded balances agree; bounded small groups get a proven minimum-transfer route and larger/search-limited groups get a deterministic bounded greedy route | Balances and Settle Up; `GET /trips/{id}/balances` | [backend/utils/balances.py](../backend/utils/balances.py#L1), [backend/services/settlement_engine.py](../backend/services/settlement_engine.py), [frontend/src/settlementProjection.ts](../frontend/src/settlementProjection.ts) | Unit/property-style/adversarial projection, migration, lifecycle, report, frontend, TypeScript, and performance coverage passed | Exact route limit is 12 non-zero entities/100,000 states; live Mongo aggregation and migration apply/revert were not exercised |
| Owner-controlled debt simplification | Implemented and locally verified | Create group and the pencil Edit trip screen share a compact Simplify group debts control below Official currency. New groups default on, and creation saves an explicitly disabled choice for individual and family creators. Existing groups retain owner-only editing. Direct mode offsets pair debts using authoritative allocations, preserves family wallets and zero-net cycles, and replays completed payments in their recorded mode so cleared amounts remain cleared. App, XLSX, and PDF share the selected repayment plan | Create group, Edit trip, Settle Up, balances and trip create/update APIs | [backend/services/direct_debts.py](../backend/services/direct_debts.py), [frontend/src/DebtSimplificationSetting.tsx](../frontend/src/DebtSimplificationSetting.tsx), [frontend/app/create-trip.tsx](../frontend/app/create-trip.tsx), [backend/utils/balances.py](../backend/utils/balances.py) | Focused replay, creation defaults/persistence/validation, authorization, mode stamping, stale payment, removal/departure, report parity, create/edit toggle and cache tests; TypeScript and lint | Deploy the compatible backend before releasing the client toggle. Missing historical payment modes mean simplified. Mode changes increment the trip revision; pending/UPI records revalidate current recommendations. Live production rollout remains pending |
| Legacy settlement lifecycle | Deprecated or disabled | APIs can still create completed settlements or pending records and mark pending records paid. New and old-client decimal submissions are stored as whole units under `whole_unit_v1`; unchanged historical evidence remains readable | `POST /settle`; settlement list/create/patch APIs | [backend/models/settlement.py](../backend/models/settlement.py#L6), [backend/routes/balances.py](../backend/routes/balances.py#L24) | Focused settlement policy/route tests passed; live APIs not run | Current settle-up UI uses `payments`, not these endpoints; retained for compatibility |
| Partial payments | Implemented and verified | Receiver, any linked person in a receiving family wallet, or trip admin records/edits/deletes a whole-unit payment up to the current recommendation. Old-client decimals are normalized and audited; note-only edits preserve immutable historical evidence. Live recommendations are separated from chronological history and may reroute after recomputation. Manual balance-changing payment/paid-settlement writes share the trip revision when Mongo transactions are available. Android activity push uses duplicate-safe payer/receiver labels, grouped symbols for all 26 currencies, and `partly paid` versus `settled` based only on that pair's pre-payment payable | `/trip/[id]/settle-up`; payment CRUD APIs | [backend/routes/payments.py](../backend/routes/payments.py), [backend/routes/balances.py](../backend/routes/balances.py), [frontend/app/trip/[id]/settle-up.tsx](../frontend/app/trip/[id]/settle-up.tsx) | Backend write-policy/routes/concurrency, rich-notification currency/boundary/privacy coverage, and frontend payment/modal/permission tests passed | Lock-screen copy may expose payer, receiver, amount, and trip name; payment notes remain excluded. Standalone MongoDB retains the historical non-transaction fallback for manual writes |
| Recipient-confirmed UPI settlement tracking | Implemented | The payer sees a short message when the receiver hasn't shared a UPI ID. The payer reports a UPI transfer and the linked receiver or a group admin approves once. The original amount and approval stay in history. Splitora applies a verified full or partial amount, reuses an identified payment, or records approval with no balance change. Older guarded reports are approvable, and intent-linked reports keep separate receipt and allocation outcomes. | Settle Up and payment attempt APIs | [Backend](../backend/routes/payment_attempts.py), [Settle Up](../frontend/app/trip/%5Bid%5D/settle-up.tsx) | HTTP and screen tests cover approval, changed balances, replay, and permissions | Financial review handles ledger corrections. Existing clients retain the older review API contract |
| Receipt acquisition, GridFS upload/view/remove, scoped saving | Gallery-only source; QA APK 27 API-35 acceptance recorded | Direct system gallery attachment; upload/view/replace/remove; Save to folder on Android 7–12, Save to gallery on Android 13+ | Add/Edit Transaction and receipt viewer | [frontend/src/api.ts](../frontend/src/api.ts), [frontend/src/ReceiptViewer.tsx](../frontend/src/ReceiptViewer.tsx), [backend/routes/receipts.py](../backend/routes/receipts.py) | Historical focused selection/cancellation/denial/form tests plus build-27 picker/crop/upload/view/gallery save and eight-permission binary audit | Physical ARM64, remaining Android versions and fresh Play artifact acceptance stay open; no new QA scheduled |
| Dashboard, trip list, personal balances, spend ranking, and drill-downs | Implemented and locally verified | Home shows one net position in the most-used official group currency, falling back to INR for an empty group list. Mixed-currency accounts can open **View more currencies** for their remaining native-currency balances and group breakdowns. Home also shows the total group count and the first two activity-ordered groups. Groups preserves the complete server order. Trip Summary shows category/entity charts and category drill-down reconciles net, gross spending, and refunds | Home/Trips, Trip Summary, and Category detail using `GET /trips`, `/balances`, `/expenses`, and `/spend-summary` | [Home](<../frontend/app/(tabs)/dashboard.tsx#L1>), [Home currency totals](../frontend/src/dashboardBalances.ts), [Groups](<../frontend/app/(tabs)/trips.tsx#L1>), [Category](<../frontend/app/trip/[id]/category/[name].tsx#L1>) | Home currency aggregation, detail navigation, live/cache/empty-state, responsive and activity-order tests, plus category aggregation, category render, authenticated balance, and spend-ranking tests | Home totals use confirmed personal balances in each group's official currency. Signed-APK physical-device verification remains pending. Payer rankings count positive fronted amounts and show refunds separately |
| JSON report summary | Implemented but unverified | Returns trip, signed total, budget, category/date totals, and balances | `GET /trips/{id}/report` | [backend/routes/reports.py](../backend/routes/reports.py#L61) | Static review only | Date rows are sorted by stored `DD-MM-YY` strings, which is not chronologically reliable across years |
| XLSX report | Implemented locally; native Excel acceptance pending | Four compact unfrozen tabs, vertical spending measures, prominent native cached person/category net-share pivot with bold totals, participants-only allocation table without Account ID/Person ID columns, separate payment history and suggestions, trip-currency headings, Indian grouping and semantic colours; no charts, adjustment columns or report notes | Reports tab; unchanged XLSX download URL | [Report export design](REPORT_EXPORTS.md), [backend/services/report_xlsx.py](../backend/services/report_xlsx.py) | Shared-model, cached OOXML, person/category arithmetic, authenticated HTTP and isolated local MongoDB correction checks; all tabs rendered for review | Native Excel opening, filters, refresh and drill-through remain unverified on this machine; this layout has not been deployed |
| PDF report | Implemented and locally verified | Shared reconciled model, vertical spending measures, A4 landscape, embedded Noto Sans, trip-currency headings, category matrix bands with bold totals, family cost shares and final positions, structured expense groups and complete eligible settlement history; no charts, adjustment columns or report notes | Reports tab; unchanged PDF download URL | [Report export design](REPORT_EXPORTS.md), [backend/services/report_pdf.py](../backend/services/report_pdf.py) | Financial parity, fonts, pagination, source identity, authenticated HTTP and isolated local MongoDB correction checks; representative PDF pages rendered for review | This layout has not been deployed |
| Theme, shared UI system, profile avatar, and responsive web/mobile navigation | Implemented and verified | Persisted light/dark mode, shared components, four-tab navigation, profile avatar header, modal-specific headers, and web theming | Root/tab layouts, Profile, shared `ui/` | [frontend/src/ThemeContext.tsx](../frontend/src/ThemeContext.tsx#L20), [frontend/app/_layout.tsx](../frontend/app/_layout.tsx#L41) | TypeScript and ESLint passed; broad frontend helper/render tests passed | No visual/device QA was performed in this audit |
| Health/config/categories metadata | Implemented; public observations dated 20 November | Public metadata includes email/chat/multi-currency flags, create protocols and whole-unit money policy | `GET /health`, `/meta/categories`, `/meta/config` | [backend/routes/meta.py](../backend/routes/meta.py) | Historical route/client checks; health/config HTTP 200 on 20 November at `ef2b25047745` with create protocols 1/1 | Health is DB-free and does not establish provider or final Play acceptance |
| Local/hosted deployment wiring | Production services active; readiness rollout pending | Existing Compose, Render, Vercel and EAS configuration; canonical release entry is frontend dynamic Expo config | Deployment/config files | [docker-compose.yml](../docker-compose.yml), [render.yaml](../render.yaml), [frontend/vercel.json](../frontend/vercel.json), [frontend/eas.json](../frontend/eas.json) | 20 November: production API `ef2b25047745`, web main `ab97b5a`; EAS QA 27 and download revalidated | Readiness safety/policy source is not yet deployed; root Expo/EAS config is obsolete for releases; no deployment performed in this milestone |

The expense-create API accepts an optional UUID mutation ID with explicit split/roster preconditions. Transaction-verified MongoDB stores a permanent mutation receipt and replays the original accepted response without repeated audits/notifications; changed intent or roster returns 409. `/meta/config` advertises `expense_create_protocol_version: 1` after its transaction probe succeeds. Ordinary Android source/build profiles now enable the queue. Foreign drafts retain original currency and require explicit approval of a server quote after reconnect. The 27 September real-Mongo checks and older revision `231e71aa34d9` protocol-absent observation remain historical. On 20 November production `ef2b25047745` advertised expense/payment protocols 1/1. Build-27 API-35 expense recovery is recorded above; this does not complete final Play/physical/version acceptance.

Manual payment creation accepts an optional UUID mutation ID plus the selected pair's expected payable/currency. Transaction-verified retries return the durable receipt without posting another payment, even after deletion; stale recommendations or changed intent return 409. The real-Mongo test passed on 27 September. Ordinary Android capture is now enabled in source/profiles, and production advertised payment protocol 1 on 20 November. Remaining native/payment failure and Play acceptance are still open; no new test or activation is performed by this documentation milestone.

## User Roles and Permissions

Trip roles are per trip. The seeded account's global `users.role = "admin"` is not consulted by the trip permission matrix and does not bypass trip membership.

| Capability | Unauthenticated/non-member | Member | Admin | Owner |
|---|---:|---:|---:|---:|
| View trip, expenses, balances, reports, receipts, payments | No | Yes | Yes | Yes |
| Read/send trip chat | No | Yes | Yes | Yes |
| Edit/delete own chat messages | No | Yes | Yes | Yes |
| Clear all chat history | No | No | No | Yes |
| Add an expense | No | Yes | Yes | Yes |
| Edit/delete own expense | No | Yes | Yes | Yes |
| Edit/delete any expense | No | No | Yes | Yes |
| Upload/remove an expense receipt | No | Creator only | Yes | Yes |
| Edit trip settings | No | No | Yes | Yes |
| Change debt simplification | No | No | No | Yes |
| Add/edit/remove members and families | No | No | Yes | Yes |
| Promote/demote admins | No | No | No | Yes |
| Transfer ownership | No | No | No | Yes |
| Delete trip | No | No | No | Yes |
| Leave own settled membership | No | Yes | Yes | Yes, after automatic transfer |
| Record/edit/delete a partial payment | No | Receiver only | Yes | Yes |
| Start/report/cancel a UPI attempt | No | Linked initiating payer only | No override | No override |
| Confirm/dispute/close a UPI attempt | No | Linked creditor only | Yes | Yes |
| Mark an old pending settlement paid | No | Creditor/lender only | Yes | Yes |

Backend guards are authoritative ([backend/utils/deps.py](../backend/utils/deps.py#L20)); the frontend predicates only hide controls for better UX ([frontend/src/permissions.ts](../frontend/src/permissions.ts#L1)). Self-service departure additionally rechecks exact settlement, family rows, active UPI attempts, identity uniqueness, and ownership inside one required transaction. Owner departure transfers deterministically; no-successor trips must be deleted separately first.

## Developer Commands and Workflows

Commands below are documented or defined by the repository. They were not run merely because they were documented.

| Command/workflow | Purpose and important parameters | Safety/state impact |
|---|---|---|
| `cd backend; python -m venv .venv; pip install -r requirements.txt` | Create backend environment and install pinned runtime dependencies | Changes local files/environment; network/package install |
| `cd backend; uvicorn server:app --reload` | Run API on the local development port | Changes database state at startup through indexes, backfills, migrations, and admin seed |
| `cd backend; pytest` | Run full backend suite | Many tests use a live URL and create/mutate test data; requires running API/MongoDB ([backend/tests/conftest.py](../backend/tests/conftest.py#L1)) |
| `cd backend; pytest tests/test_calculator.py` | Run a pure backend unit file without a server | Read-only apart from normal test caches/bytecode unless disabled |
| `cd frontend; yarn install` | Install Expo/React dependencies | Changes `node_modules` and may update package-manager metadata |
| `yarn start`, `yarn web` | Start Expo dev server for device QR or web | Starts local processes/caches; no intended source mutation |
| `yarn android`, `yarn ios` | Run native projects using `expo run:*` | Can generate native projects/build outputs and use device tooling |
| `yarn test` | Run Jest suite | Intended read-only; cache may be written unless disabled |
| `yarn lint` | Run Expo ESLint | Read-only unless invoked with a fix flag; in this shell the wrapper could not find `yarnpkg`, so ESLint was invoked directly |
| `npx tsc --noEmit` | Strict TypeScript verification | Read-only; not a package script but used as a verification gate in roadmap docs |
| `yarn reset-project` | Expo starter reset script | **Destructive/high risk:** interactively moves or deletes `app`, `components`, `hooks`, `constants`, and `scripts`, then creates a blank app ([frontend/scripts/reset-project.js](../frontend/scripts/reset-project.js#L1)) |
| `docker compose up -d --build` | Build/start MongoDB and backend | Creates containers/images and mutates the named database volume |
| `docker compose down` | Stop local stack while keeping data | Changes runtime state; named volume retained |
| `docker compose down -v` | Stop stack and delete database volume | **Destructive:** erases local Compose database data ([docker-compose.yml](../docker-compose.yml#L4)) |
| `eas build --platform android --profile preview` | Build an installable Android preview | Changes external EAS build state; may consume credentials/quota ([docs/ANDROID_APK.md](ANDROID_APK.md#L24)) |
| `eas credentials` | Inspect/manage native signing credentials | External state may change depending on subsequent choices |
| Vercel `npx expo export -p web` build | Produce static web output in `dist` | Writes build output; hosting deployment changes external state |
| Claude `/create_spec <step> <feature>` | Checks clean status, switches/pulls `main`, creates a feature branch, researches code, and writes a spec | **State-changing:** Git checkout/pull/branch and file creation; not safe/read-only ([.claude/commands/create_spec.md](../.claude/commands/create_spec.md#L1)) |

The root `package.json` defines no application scripts. The canonical frontend commands are in [frontend/package.json](../frontend/package.json#L5), while backend commands are documented in [README.md](../README.md#L38) and [CLAUDE.md](../CLAUDE.md#L55).

## Available Claude Skills

Only one repository-local Claude skill exists:

| Skill | Intended purpose and use | Dependencies/notes |
|---|---|---|
| `context` | Load full project context before any non-trivial task/new session, optionally focusing on an argument; produce a short architecture/tech-debt briefing before work | Reads root `CLAUDE.md`, `memory/ARCHITECTURE.md`, `memory/PRD.md`, and all other memory files. It explicitly forbids echoing secrets ([.claude/skills/context/SKILL.md](../.claude/skills/context/SKILL.md#L1)). `memory/test_credentials.md` exists, but credential values were deliberately not copied into this inventory. |

`.claude/settings.local.json` also supplies a local Claude endpoint override. It is configuration, not a skill, and its URL is intentionally omitted here.

## Plans and Specifications

### Plan files

| Plan | Intended work | Current code status |
|---|---|---|
| [plan_01_modularizeBackend.md](../.claude/plan/plan_01_modularizeBackend.md#L1) | Split monolithic backend into config/database/models/routes/utils | Implemented and verified by current structure and the passing backend unit subset |
| [plan_02_RBAC_infrastructure.md](../.claude/plan/plan_02_RBAC_infrastructure.md#L1) | Add `admin_ids`, owner seed/backfill, admin guards and endpoints | Implemented; later owner-only controls supersede the plan's original “any admin manages admins” behavior |
| [03-unique-family-individual-mapping.md](../.claude/plan/03-unique-family-individual-mapping.md#L1) | Name/email uniqueness, Gmail-only inputs, Google sign-in, test migration | Mostly implemented; entity-level family email assumptions were later retired in favor of per-person sub-member emails/accounts |
| [04-split-mode.md](../.claude/plan/04-split-mode.md#L1) | Persist strict per-capita/per-family enum | Implemented and later expanded with `EXACT` |
| [05-isolate-math.md](../.claude/plan/05-isolate-math.md#L1) | Extract pure settlement calculator and tests | Implemented and verified |
| [phase-22-exact-amount-split-prompt.md](../.claude/plan/phase-22-exact-amount-split-prompt.md#L1) | Full person-level exact split through ledger, reports, UI, and tests | Implemented and verified at pure/unit level; live API round-trip not run in this audit |

### Specification files

Every spec's own Definition of Done checkboxes is still unchecked. Those checkboxes are historical template state, not evidence that the requirement is absent. The root roadmap and, more importantly, current code often show the work landed.

| Spec | Requirement summary | Status against current code |
|---|---|---|
| [02-rbac-infrastructure.md](../.claude/specs/02-rbac-infrastructure.md#L1) | Trip `admin_ids`, owner seed/backfill, admin APIs | Implemented; later tightened so only owner manages admins |
| [03-unique-family-individual-mapping.md](../.claude/specs/03-unique-family-individual-mapping.md#L1) | Unique roster names/emails and join collision handling | Implemented, then identity model superseded family entity emails with per-person emails |
| [04-split-mode.md](../.claude/specs/04-split-mode.md#L1) | Persist `PER_CAPITA`/`PER_FAMILY` | Implemented and expanded with `EXACT` |
| [05-isolate-math.md](../.claude/specs/05-isolate-math.md#L1) | Historical pure greedy settlement calculator | Superseded by the conserving scaled-integer engine; compatibility entry point retained |
| [06-per-capita-math-edge-cases.md](../.claude/specs/06-per-capita-math-edge-cases.md#L1) | Human-count split and edge cases | Implemented and verified |
| [07-per-family-math.md](../.claude/specs/07-per-family-math.md#L1) | Flat root-entity split | Implemented and verified |
| [08-size-mutation-calculations.md](../.claude/specs/08-size-mutation-calculations.md#L1) | Historical reallocation/freeze on family size change | Implemented and verified at service level |
| [09-synchronizing-excel-report.md](../.claude/specs/09-synchronizing-excel-report.md#L1) | Split-aware XLSX validation tabs | Implemented, then superseded by the current five-tab professional report |
| [10-expense-modification-protection.md](../.claude/specs/10-expense-modification-protection.md#L1) | Creator-or-admin expense mutation | Implemented |
| [11-member-administration.md](../.claude/specs/11-member-administration.md#L1) | Admin-only member mutations | Implemented |
| [12-new-joiner-choices.md](../.claude/specs/12-new-joiner-choices.md#L1) | Contextual preview and join modes | Implemented and later expanded to per-person family slots |
| [13-interactive-join-wizard.md](../.claude/specs/13-interactive-join-wizard.md#L1) | Multi-step join UI | Implemented |
| [14-admin-controls-member-tab.md](../.claude/specs/14-admin-controls-member-tab.md#L1) | Role badges and admin member controls | Implemented; admin-role toggles are now owner-only and can target linked sub-members |
| [15-family-recalculation-prompt.md](../.claude/specs/15-family-recalculation-prompt.md#L1) | Retroactive versus future-only confirmation | Implemented |
| [16-split-mode-selector.md](../.claude/specs/16-split-mode-selector.md#L1) | Add/Edit per-person/per-family selector and preview | Implemented and expanded with Exact |
| [17-rbac-driven-component.md](../.claude/specs/17-rbac-driven-component.md#L1) and [companion plan](../.claude/specs/17-rbac-driven-component.plan.md#L1) | Hide unauthorized expense controls and add Jest | Implemented and verified |
| [18-layout-ui-standardization.md](../.claude/specs/18-layout-ui-standardization.md#L1) | Shared design tokens and trip-composition labels | Implemented and verified by helper/tests/type-check |
| [19-logout-clean-ui-logic.md](../.claude/specs/19-logout-clean-ui-logic.md#L1) | Shared global logout with modal exclusions | Implemented, then header logout icon was replaced by profile avatar while logout remained on Profile |
| [20-gallery-pipeline.md](../.claude/specs/20-gallery-pipeline.md#L1) | Historical receipt acquisition and gallery saving | Current acquisition is gallery-only. GridFS supersedes the specification's inline-base64 storage assumption |
| [21-working-logout-button.md](../.claude/specs/21-working-logout-button.md#L1) | Cross-platform themed logout and navigation reset | Implemented and verified |
| [22-attaching-bills-image.md](../.claude/specs/22-attaching-bills-image.md#L1) | Dedicated multipart/GridFS receipt pipeline | Implemented; live multipart/GridFS not verified in this audit |
| [23-owner-admin-member-control-differences.md](../.claude/specs/23-owner-admin-member-control-differences.md#L1) | Canonical role matrix and ownership transfer | Implemented; frontend predicates verified, live API tests not run |

### Already implemented requirements

- Roadmap Phases 1-27 are broadly represented in current code, including later family-person identity phases even though those phases have no separate `.claude/specs/` files.
- The split engine, report builders, member participation/reallocation, payment roll-up, frontend permission mirror, logout navigation, and most UI helpers have passing unit coverage from this audit.
- PDF UI code requested by unchecked Roadmap Step 74 is present at [frontend/src/api.ts](../frontend/src/api.ts#L95) and [frontend/app/(tabs)/reports.tsx](<../frontend/app/(tabs)/reports.tsx#L25>).

### Partially implemented requirements

- Roadmap Step 70 remains unchecked because its stated live-API/commit verification gate was not completed. This audit passed the backend pure subset, TypeScript, and lint; full Jest had one timeout that passed in isolation.
- Roadmap Step 74 remains unchecked. Its frontend code is implemented, but this audit did not prove the live PDF endpoint/download/render path.
- Email password recovery is discoverable from login whenever the backend email feature is enabled.
- Budget enforcement is complete on create but absent on edit.

### Requirements not found in current code

The older PRD still lists foreign-exchange conversion and push notifications as future work, but
both now have implementation and focused coverage. General offline synchronization remains
**Planned/specification only**.

### Requirements whose status cannot be determined

- Whether Render, Vercel, Atlas, EmailJS, Google OAuth, or EAS configurations are currently deployed and healthy.
- Whether the full live HTTP/MongoDB suite is green at this commit.
- Whether roadmap “committed” claims match repository history, because the Git executable was unavailable and commit history was not inspected.

## Known Gaps and Risks

- **Live integration is unverified.** Chat API/WebSocket tests require a running service and MongoDB; the configured endpoint timed out and Docker Desktop was unavailable during this feature verification.
- **Realtime fan-out is single-process.** The production image currently runs one worker, matching the in-process chat connection manager. Multiple workers/instances require shared pub/sub before rollout.
- **Older clients require an update.** PIN request fields and recovery endpoints were removed immediately; old installed builds cannot authenticate against this backend.
- **Query-string JWTs.** XLSX, PDF, and receipt image URLs carry the access token in the query string, which can leak into browser history, logs, referrers, or screenshots ([frontend/src/api.ts](../frontend/src/api.ts#L91)).
- **Permissive CORS.** The backend allows every origin, method, and header ([backend/server.py](../backend/server.py#L143)). This should be reviewed before broader production use.
- **Startup has fallback seed credentials.** Default admin credentials are embedded as fallbacks when environment values are absent ([backend/server.py](../backend/server.py#L110)); production must always override them. Values are intentionally not repeated here.
- **Configuration duplication/conflict.** Root and `frontend/` Expo/EAS files use different app package/project identities. The root copies were already modified relative to the Git index. Establish one canonical working directory/config set before building.
- **Dependency-pin conflict.** Root [requirements.txt](../requirements.txt#L29) and [backend/requirements.txt](../backend/requirements.txt#L20) pin different Motor/PyMongo versions and describe different Python compatibility expectations.
- **Documentation drift.** `memory/ARCHITECTURE.md` still says receipts are inline and `memory/PRD.md` calls PDF and RBAC future; both conflict with code. Several `.claude/specs` describe historical intermediate behavior. Root `CLAUDE.md` is newer but still has unchecked Steps 70/74.
- **Backend URL documentation conflict.** [README.md](../README.md#L86) describes a localhost default, while the API client reads `EXPO_PUBLIC_BACKEND_URL` without a fallback ([frontend/src/api.ts](../frontend/src/api.ts#L6)). A missing variable produces an invalid base URL.
- **Two settlement systems coexist.** `db.settlements` remains functional for compatibility while the current UI uses `db.payments`. Future changes must preserve both ledger overlays or migrate deliberately.
- **Mixed date representations.** Trips use ISO date ranges; expenses retain `DD-MM-YY` plus optional `HH:MM`. Frontend sorting parses these correctly, but JSON report date ordering is still string-based.
- **Complete category reads (2026-10-03).** Expense-list and payer-summary reads are unbounded;
  the list response explicitly marks completeness. Older cached arrays remain readable with totals
  withheld until a complete refresh. All-at-once memory/transfer cost remains a scalability limit;
  see [category implementation evidence](category-expansion-plan.md).
- **Multi-currency rollout is guarded.** The implementation is deployed inert unless
  `MULTI_CURRENCY_EXPENSES_ENABLED=true`; enable it only after a compatible client is available.
- **Live FX integration is unverified.** Ordinary tests mock Frankfurter and MongoDB. A narrowly
  scoped live provider smoke test is intentionally excluded from deterministic CI, and cache-index
  concurrency still needs staging verification.
- **Whole-unit money is application-wide.** Active budgets, expenses, converted monetary results,
  allocations, balances, settlements, payments, and UPI amounts use one-major-unit increments for
  every supported currency. Exchange-rate ratios and immutable historical FX/terminal UPI evidence
  retain their original decimal precision in audit data. Existing trips require the guarded,
  transaction-backed `migrate_whole_unit_money.py` command before they carry the policy marker.
- **Destructive starter command remains exposed.** `yarn reset-project` can remove the current application source and should not be part of routine onboarding.
- **Tooling availability differs from docs.** This shell had Git and npm/npx, but neither `rtk` nor `yarnpkg` was on PATH. Raw commands/direct executables were used where documented fallbacks permitted them.

## Evidence Reviewed

Important evidence included:

- Root guidance and product docs: `CLAUDE.md`, `README.md`, `USER_GUIDE.md`, `memory/ARCHITECTURE.md`, and `memory/PRD.md`.
- All repository-local Claude artifacts: `.claude/commands/create_spec.md`, `.claude/skills/context/SKILL.md`, all six files under `.claude/plan/`, all files under `.claude/specs/`, and `.claude/settings.local.json` (without reproducing its URL).
- Backend assembly/config/schema: `backend/server.py`, `config.py`, `database.py`, all models, all route modules, split/payment/report/receipt services, and authorization/date/member utilities.
- Backend tests: the existing auth, RBAC, join, member, expense, receipt, split, payment, balance, and report suites plus focused chat helper/route/realtime coverage.
- Frontend routes: every file under `frontend/app/`, with focused reading of root/tab layouts, auth screens, trip detail, create/join, add/edit expense/member, settle-up, and reports.
- Frontend shared code/tests: `api.ts`, auth/theme contexts, permission/split/payment/date/receipt/navigation helpers, shared UI components, and every Jest test file. The full Jest suite, isolated flaky file, TypeScript, and ESLint were executed.
- Storage/deployment/build files: both requirements files, both Expo/EAS config locations, Dockerfiles, Compose, Render, Vercel, package files, pytest/Jest/TypeScript/ESLint config, and shared exact-split vectors.
- Documentation under `docs/` for Android/EAS, email setup, launch wiring, and Play internal testing.

Generated dependency, environment, cache, log, build-output, and credential contents were excluded. In particular, `.env` values and `memory/test_credentials.md` values were not copied or exposed.

## Keeping This Document Updated

After a feature change:

1. Update the snapshot date, branch/commit, worktree state, and verification results.
2. Trace the behavior end to end: UI entry point, API/guard, model/storage, service logic, and relevant tests.
3. Change status only when code and verification justify it. Never promote a roadmap/spec claim by itself.
4. Add or update relative file links with line anchors, and call out external/runtime dependencies that were not exercised.
5. Reconcile affected `.claude` plans/specs and `CLAUDE.md` checklist items, explicitly noting historical or superseded requirements.
6. Re-run the smallest relevant unit suites plus TypeScript/lint; run live API/database and device/web checks when the feature depends on them.
7. Review Known Gaps for resolved or newly introduced risks, without copying secrets or private configuration values.

## Fixed category expansion — local implementation update, 2026-10-03

This update supplements the historical audit above. It records local source and verification, not deployment or release status.

| Feature | Status | Behavior/evidence | Limits |
|---|---|---|---|
| Fixed 30-name catalog | Implemented and locally verified | Canonical `shared/category-catalog.json`; deterministic packaged backend/frontend/q outputs and read-only generation check. `/meta/categories` stays an ordered string array. Original seven names/Food default and expense-create v1/string identity retained. All 30 create/update paths tested in isolated local HTTP tests | No category management/IDs/multiple selection |
| Category chooser | Implemented and locally verified | Add/Edit use compact row, grouped Lucide tiles, local aliases, full-name search results, >=48dp controls, checked/checkmark/border states and wrapping list fallback. Web focus containment/Escape/return inspected | Actual native scaled rendering, TalkBack and keyboard/Back remain device gates; unit tests cover the layout decision and Back handler |
| Gross/refund/net chart | Implemented and locally verified | Positive-gross slices/legend only; stable theme accents. Two used spending categories produce two entries, fully refunded gross retained, refund-only categories in breakdown. Separate gross/refunds/net; pending/settlement inputs excluded | Whole-trip scope retained; no new accounting or FX rules |
| Complete read/cache handling | Implemented and locally verified | Removed 1000/5000 caps; response marker and CORS exposure; version-2 expense JSON envelope in existing read kind. Legacy arrays preserved/unverified; failed refresh keeps complete cache. 1001/5001 local fixtures include oldest category/refund | Complete arrays increase transfer/memory; no pagination redesign or SQL migration |
| Full labels and QA parity | Implemented and locally verified | Trip/pending/category/member/period labels wrap; unknown strings retain neutral fallback. Selective q consumer/catalog mirror preserves QA identity and unrelated differences | Native title/device rendering needs device review |
| Exports and money invariants | Locally verified without accounting redesign | All 30 text labels present in generated PDF/XLSX; eight PDF pages inspected, XLSX width/wrap/row height checked and affected ranges rendered/inspected. Local isolated tests include splits, FX, shares, reports, balances and replay | Native Excel unverified; bundled XLSX rendering passed; existing narrow PDF columns split long words without obscuring values |

See [the complete handoff and verification record](category-expansion-plan.md) for design tables, contracts, wireframes, measurements, test results and device gates. No release build, publication, deployment, PR or external delivery was performed.


### Fixed-category completion evidence — 3 October 2026

The final bounded pass has direct account/trip-scoped request and retained-data regressions, including reversed/overlapping responses and failed-switch retry. Actual CategoryPicker/ExchangeRatePanel integration preserves populated ordinary/EXACT/family/foreign Add/Edit fields and quote counts. Real DonutChart and shared Sheet/CurrencyPicker/UpiPaymentSheet regressions pass; immutable legacy/new-name draft replay and two-group HTTP lists/reports/access are verified. The normal chooser boundary uses the existing textMuted token and clears rendered3:1 contrast in both themes.

Final focused runs passed **140 frontend tests**, **139 QA tests**, both type/lint checks and **20 isolated backend tests**. Retained1057/1033/391 broad logs and the additional30 category-only FX cases are historical evidence, not a new final-source broad run. Authenticated disposable browser sign-in, trip/category navigation, chooser cancellation/selection and account switching passed through normal UI; no browser form save or token injection was used.

Actual native Android font scaling, TalkBack, Back/focus/motion, restart/offline/SQLCipher/account switching and native Excel rendering remain open. Existing QA identity/configuration and pending/display/queue differences are preserved. Future deployment must follow backend-first acceptance and compatible rollback readers, preserving all stored/queued names, legacy arrays and version-2 caches. No rollout was performed.

See [category-expansion-progress.md](category-expansion-progress.md) for the final requirement/evidence matrix, per-file inventory, formal React review, commands and acceptance gates.


## Email authentication security update — 2026-11-03

Authentication email now uses backend-only EmailJS templates, 15-minute email-bound hashed tokens, transactional single-use consumption, durable cooldowns and rate limits, explicit link confirmation, fragment token handling, and password-reset session revocation across API, download and chat paths. Legacy verification flags without confirmation evidence become pending while preserving access. The focused backend suite passed 99 tests, including isolated real-Mongo concurrency/rollback checks; frontend recovery/navigation/privacy tests passed 23 tests. TypeScript, lint and the web export passed. Provider authorization probes failed the original rollout gate: Origin-bearing requests without a private key were accepted by both templates. Sending was held on 3 November. The owner superseded that hold on 4 November with an interim authorization; inbox verification/reset journeys and session revocation were then recorded in [EMAIL_SETUP.md](EMAIL_SETUP.md). The provider limitation remains unresolved; this dated history is not a new test or delivery claim.
