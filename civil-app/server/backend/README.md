# CIVIL backend work package — API contracts, migration and integration

Branch: `dev/civil-backend-deepseek`, checkpoint `9ec1f18b218d4da380e8aa8bfeb620ae220f1913`.
Scope of this package: `civil-app/server/db/**` and `civil-app/server/backend/**` only. No frontend, workflow, dependency, email-transport, backup or Pure Function change. All SQL is tested against the disposable PostgreSQL 17 fixture; nothing is applied to any live project.

## 1. Capabilities delivered

1. Foundation review — Part 1 (`proposals/foundation.sql` first half) was re-validated line by line; its transition graph matches `src/lib/cases.js` exactly (assign/accept/decline/quote/approve/revise/start/report/submit/confirm/rework/cancel/review/message). No contract change was required.
2. Completed schema — case-thread messages, direct conversations, identity provisioning/activation, admin profile control, durable invitation reservations, guarded Realtime publication and private Storage policies, all additive in the second half of `proposals/foundation.sql`.
3. Server-authoritative permissions — no direct table mutation for any role; every lifecycle write goes through row-locked, revision-checked RPCs; authorization derives only from `auth.uid()` plus server-owned `civil_profiles`.
4. Authentication surface — Supabase Auth owns sign-in, signup, invite links, password set and recovery; the database enforces what Auth cannot: server-owned profiles, activation state, role elevation only via invitation token, enabled verification for specialists.
5. Acceptance tests — `db/tests/acceptance.sql` covers isolation, escalation prevention, lifecycle, stale-revision rejection and recovery, message isolation, invitation deduplication and reservation durability under concurrent sessions.

## 2. API contracts (PostgREST RPC + tables)

Error codes (stable contract): `42501` not authorized · `22023` invalid input · `23505` duplicate · `55000` wrong state · `40001` stale revision. All RPCs are `security definer` with `search_path=''`, exposed via `public.*` invoker wrappers only; `civil_private` must stay outside PostgREST exposed schemas.

| Contract | Signature | Caller | Behaviour / errors |
|---|---|---|---|
| `civil_case_create` | `(kind,category,title,description,address[,date,budget,expert]) → uuid` | authenticated client | Verified client, enabled+activated. Expert must have the category skill. Existing contract, unchanged. |
| `civil_case_action` | `(case,revision,action[,expert,amount,note,rating]) → integer` (new revision) | participants per matrix | Row lock + expected `revision`; stale → `40001`. Actions match `src/lib/cases.js`. Existing contract, unchanged. |
| `civil_access` | `() → table("id","role","enabled","passwordReady","displayName")` | authenticated | Exactly the caller's own server-owned profile; feeds `src/lib/auth/session-gate.js` `loadAccess` verbatim (camelCase columns, no adapter mapping needed). |
| `civil_activate` | `([token uuid, name text]) → role text` | authenticated | Requires non-empty `auth.users.encrypted_password`; pending profile only; consumes an admin invitation (token required when one is pending); clients auto-enable, experts stay disabled pending admin verification. |
| `civil_admin_profile` | `(user[,role,enabled,name]) → void` | admin | Self-modification and last-admin demotion/disable forbidden (`55000`). |
| `civil_invite_create` | `(email,role[,name]) → intent uuid` | admin | Roles `client`/`expert` only; dedupes against pending invitations and existing accounts (`23505`). |
| `civil_invite_resolve` | `(intent) → ("id","actorId","state","email","token","name")` | admin | `resolveAuthorizedIntent` adapter for `server/core/invite-delivery.js`; the only surface that exposes the token. |
| `civil_invite_reserve` | `(intent) → operation_id text` | admin | Durable: same pending intent ⇒ same operation id (matches `^[A-Za-z0-9_-]{1,120}$`, compatible with the delivery core's `civil.invite.<op>` Idempotency-Key). Concurrent reservations serialized by intent row lock. `accepted` outcomes are never re-sent; `unknown` must be resolved first; `rejected` permits one fresh attempt. |
| `civil_invite_record` | `(operation_id, outcome) → void` | admin | `pending→accepted/unknown/rejected`, `unknown→accepted/rejected`; terminal states immutable (`55000`). |
| `civil_invite_list` | `() → ("id","email","role","name","state","createdAt")` | admin | Never includes the token. |
| `civil_invite_cancel` | `(intent) → void` | admin | Pending → cancelled. |

Tables readable by `authenticated` (RLS, no UPDATE/DELETE grants): `civil_case_messages` (participant select; insert `sender_id=auth.uid()` + `can_post_case`, blocked on `done`/`cancelled`), `civil_direct_messages` (participant select + admin; insert self-authored participant messages), plus the Part 1 tables.

## 3. Storage and Realtime contracts

- Bucket `civil-media`, private, ≤5 MB, `image/jpeg|png|webp` only, paths `case/<case-uuid>/<file>` and `avatar/<profile-uuid>/<file>`. Select: case participants/admin or own avatar. Insert: same, but case uploads additionally require an active case status. No user UPDATE/DELETE (service role for maintenance).
- Realtime: three tables added to `supabase_realtime` when the publication exists. Payload authorization requires RLS-aware subscription (the Supabase JS client with an authenticated session; WALRUS-style filtered replication). The guarded section is idempotent for re-application.

## 4. Migration instructions (fresh CIVIL-only project)

1. Create a fresh Supabase project; never reuse Pure Function or any production project.
2. Disable public sign-up unless self-registration is wanted (provisioning then creates a pending `client`; activation still requires an admin-approved path for experts).
3. Apply `db/tests/auth-fixture.sql` **never** — it is the disposable fixture only. For a real project apply `proposals/foundation.sql` as one migration (its guarded sections self-activate: Storage bucket + policies, Realtime publication). Generate a CLI migration from it (`supabase db diff`) if a migration file is required for review.
4. Run the Supabase database advisors (RLS, function search path, performance) and confirm: `civil_private` not in exposed schemas; anon has no table or RPC privileges; Storage policies visible in dashboard.
5. Configure SMTP/Resend sender and verified domain outside this package (ChatGPT owns transport wiring via `server/core/email-core.js`).

## 5. Rollback

`proposals/rollback.sql` reverses both parts in dependency order (trigger → RPCs → message tables → invitation tables → guarded Realtime/Storage → Part 1 lifecycle → private schema → test fixture roles). Run only on a disposable target, or on a real project after an approved retention decision; case history in `civil_case_events` is destroyed by the Part 1 rollback.

## 6. Test evidence and how to reproduce

CI (workflow `pages.yml`, job `database`): `auth-fixture.sql` → `foundation.sql` → `acceptance.sql` against `postgres:17`, `ON_ERROR_STOP=1`. The concurrency and reservation-durability sections use `dblink` over `host=127.0.0.1 dbname=civil_fixture user=postgres password=civil-ci-fixture-only` (the service container's own credentials); they fail loudly, never skip, if the extension or connection is unavailable. Locally: `docker run -e POSTGRES_PASSWORD=civil-ci-fixture-only -e POSTGRES_DB=civil_fixture postgres:17` then pipe the three files in the same order. See the consolidated report for the actual run link and result.

## 7. Wiring requirements for the supervising architect (ChatGPT)

1. Frontend access loader: call RPC `civil_access` and pass the row directly to `createSupabaseAccessGate({client, loadAccess})`; no field mapping needed.
2. Activation flow: the invite link (`server/core/auth-email.js`, kind `invite`) must carry the token into the app; the UI calls `civil_activate(token, displayName)` after Supabase Auth password completion. Recovery links (kind `reset`) require no database call; `password_ready` is untouched by recovery.
3. Invitation delivery orchestration: bind `invite-delivery.js` adapters — `resolveAuthorizedIntent` → RPC `civil_invite_resolve`, `reserveAttempt` → RPC `civil_invite_reserve`, `sendMail` → `email-core.js sendEmailWith`, `recordOutcome` → RPC `civil_invite_record`. The orchestration must run in a server context with an admin/service identity; no browser may call `civil_invite_resolve`.
4. Message rendering: read `civil_case_messages` and `civil_direct_messages` via PostgREST with the authenticated session; subscribe via the Realtime channel for the three published tables. The demo inbox in `src/lib/*` remains untouched and separate.
5. File ownership boundary respected: I did not modify `pages.yml`. If the `database` job needs extra files (it does not — Part 2 lives inside the already-listed `foundation.sql` and `acceptance.sql`), document it there.

## 8. Proposed (not implemented) breaking changes

- `civil_case_action('message')` writes to the audit event log; the dedicated `civil_case_messages` table is now the messaging surface. Proposed later deprecation of the `'message'` action after frontend migration. No signature change proposed elsewhere.
- None of the existing RPC signatures changed.

## 9. Security findings from this package

- Verified: no anon grant on any table or RPC; no authenticated UPDATE/DELETE on business tables; no token/email exposure outside the admin resolve RPC; role elevation requires invitation token possession; stale writes and duplicate reviews rejected; disabled/deactivated profiles lose all visibility immediately.
- Accepted risks for the next gate: rate limiting (invitation creation, activation attempts) must come from the API/edge layer, not this schema; Storage MIME/size limits are enforced at bucket level and must be verified at runtime; Realtime payload filtering must be verified with real subscriptions; email enumeration is not possible through these RPCs (all admin-only).
- Not yet proven (explicitly out of scope here): real JWT/HTTP behavior of PostgREST, service-role orchestration, backups/restore drill, adviser run on a real project, delivery through a real mail provider.
