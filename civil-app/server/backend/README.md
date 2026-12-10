# CIVIL backend hardening package — contracts, migration and integration

Originally delivered on `dev/civil-backend-deepseek`, this package owns `server/db/**` and `server/backend/**`; it does not change the demo UI, dependencies, email transport, backup implementation or Pure Function. The combined candidate adds an isolated local-Supabase matrix alongside the disposable PostgreSQL 17 fixture. Passing these suites is not hosted or production acceptance.

## 1. Capabilities delivered

1. Foundation review — Part 1 transition graph still matches `src/lib/cases.js` exactly; no case RPC signature changed.
2. Server-owned identity: provisioning trigger, `civil_access` contract with `approvalState`, verified-email activation, single-use invitation binding, administrator approval of experts.
3. Invitation delivery behind a genuinely server-only role (`civil_delivery`; `service_role` member), with durable operation ids, payload binding, expiry, cancellation and immutable outcomes.
4. Administrator lifecycle serialized by advisory lock: no self-modification, no unactivated-account escalation, no last-admin lockout.
5. Append-only messaging with server timestamps and a case-closure guard; direct conversations enforce the existing client-first/expert-reply/admin-read-only contract.
6. Private Storage policies with strict single-segment paths, and Realtime publication membership.
7. Explicit grants everywhere; `anon` holds no table or function privilege; `authenticated` holds no UPDATE/DELETE; all public functions are invoker.
8. Acceptance tests run every authorization claim under `SET ROLE authenticated`/`civil_delivery`, including real concurrent sessions over `dblink`.
9. Rollback that reverses both parts without touching a real project's auth, storage or publication.

## 2. API contracts (PostgREST RPC)

Stable error codes: `42501` not authorized · `22023` invalid input/unknown intent · `23505` duplicate · `55000` wrong state · `40001` stale revision.

| Contract | Signature | Caller | Behaviour |
|---|---|---|---|
| `civil_case_create` | `(kind,category,title,description,address[,date,budget,expert]) → uuid` | authenticated client | Unchanged. Skill-checked expert. |
| `civil_case_action` | `(case,revision,action[,expert,amount,note,rating]) → integer` | participants | Unchanged. Row lock + expected revision; stale → `40001`. |
| `civil_access` | `() → ("id","role","enabled","passwordReady","displayName","approvalState")` | authenticated | **Additive**: `approvalState`. Feeds `session-gate.js` unchanged; it ignores the extra key. |
| `civil_activate` | `([token uuid, name text]) → role text` | authenticated | Requires completed password **and** verified email. Client self-activation allowed; expert/admin roles only through an unexpired pending invitation whose token matches the caller's verified address. Single use. Expired/cancelled token → `55000`; foreign token → `22023`. |
| `civil_admin_profile` | `(user[,role,enabled,name]) → void` | admin | Advisory lock; self-modification refused; unactivated accounts cannot change role or be enabled; last active administrator cannot be demoted/disabled. |
| `civil_admin_users` | `() → ("id","email","role","enabled","passwordReady","displayName","approvalState")` | admin | **New.** Oversight list including `pending_activation`/`awaiting_approval`. |
| `civil_expert_directory` | `() → ("id","displayName","skills")` | authenticated active user | **New.** Enabled+activated experts only; no email. |
| `civil_invite_create` | `(email,role[,name]) → intent uuid` | admin | Roles `client`/`expert`; sweeps expired intents; dedupes pending email and existing accounts (`23505`). |
| `civil_invite_list` | `() → ("id","email","role","name","state","createdAt","expiresAt")` | admin | Never includes the token. |
| `civil_invite_cancel` | `(intent) → void` | admin | Pending → cancelled; expired → `55000`. |
| `civil_invite_resolve` | `(actor uuid, intent uuid) → ("id","actorId","state","email","token","name")` | **`civil_delivery` only** | **Breaking**: two arguments, server-only. The only surface returning the token. |
| `civil_invite_reserve` | `(actor uuid, intent uuid) → operation_id text` | **`civil_delivery` only** | **Breaking**: two arguments, server-only. Same pending intent ⇒ same id; changed payload → `55000`; `accepted`/`unknown` not retryable; `rejected` permits one fresh attempt. |
| `civil_invite_record` | `(actor uuid, operation, outcome) → void` | **`civil_delivery` only** | **Breaking**: three arguments, server-only. `pending→accepted/unknown/rejected`, `unknown→accepted/rejected`; terminal immutable. |

Tables readable by `authenticated` (RLS, no UPDATE/DELETE grants): the Part 1 tables, `civil_case_messages` (participant select; insert `sender_id=auth.uid()` and an open case), `civil_direct_messages` (participant select/admin read; client-first insert rules). `civil_invitations`/`civil_invite_attempts` live in `civil_private` and are unreadable by browser roles.

## 3. Storage and Realtime contracts

- Bucket `civil-media`: private, ≤5 MB, `image/jpeg|png|webp`. Paths `case/<uuid>/<file>` and `avatar/<uuid>/<file>`, single segment only. Select: case participants/admin or own avatar. Insert: same, case uploads require an open case, avatars require an active profile. No user UPDATE/DELETE.
- Realtime: three tables added to `supabase_realtime` when it exists. Payload filtering relies on RLS-aware replication; verified only on a real stack.

## 4. Integration wiring for the supervising architect

Adapters keep their existing signatures; the closure binds the verified server actor and uses the **service key**:

- `resolveAuthorizedIntent: (actorId,intentId) => rpc('civil_invite_resolve',{p_actor:actorId,p_intent:intentId})`
- `reserveAttempt: (actorId,intentId) => rpc('civil_invite_reserve',{p_actor:actorId,p_intent:intentId}).then(id=>({ok:true,operationId:id}))`
- `recordOutcome: (operationId,outcome) => rpc('civil_invite_record',{p_actor:actorId,p_operation:operationId,p_outcome:outcome})`
- `sendMail`: unchanged `email-core.js`; `Idempotency-Key = 'civil.invite.'+operationId`.
- Access loader: pass the `civil_access` row directly to `createSupabaseAccessGate({client,loadAccess})`; `approvalState` may drive a Persian waiting screen.
- Activation UI: after Supabase password completion, call `civil_activate(token, displayName)` with the `invite` token carried from the email link. Recovery links never call the database; `password_ready` is untouched.
- Invitation orchestration must run in a server context holding the service key. A browser administrator JWT is refused by privilege and must never be given the service key.

## 5. Breaking changes (documented, implemented only inside this scope)

1. `civil_invite_resolve/reserve/record` are no longer browser-callable and take `p_actor`.
2. `civil_access` returns an extra `approvalState` column (backwards compatible for existing readers).
3. Activation now requires verified email; an unconfirmed signup cannot activate.
4. Invitation state gains `expired`; pending intents expire after 14 days.

## 6. Migration and rollback

Apply `db/migrations/20261209103217_civil_foundation.sql` only to an owner-approved, fresh CIVIL-only target after the read-only preflight. Disable Auth auto-confirm and review database advisors. The migration deliberately does not backfill existing `auth.users` rows or provision the first administrator. `db/proposals/rollback.sql` is destructive to CIVIL case history and must not be used as a hosted rollback; see `db/migrations/README.md`.

## 7. Test evidence

- `db/tests/acceptance.sql`: disposable PostgreSQL 17 authorization, lifecycle, invitation, messaging, policy-expression and authenticated-concurrency acceptance.
- `db/tests/rollback-check.sql`: disposable fixture rollback assertions.
- `db/tests/supabase-hardening.mjs` and `tests/supabase-baseline.mjs`: local-only Auth/JWT/PostgREST/Storage/Realtime acceptance. Both now apply the versioned migration on a fresh local stack.
- Parent candidate `a2bdf2bd3455fa577a197b5b5dadd636dee64f19` passed its isolated matrices and database/build checks in CI run 48248595395; deployment was skipped. That run predates the migration refactor in this branch, which needs its own CI evidence.

## 8. Security findings and remaining blockers

The exact isolated suites demonstrate server-owned identity, verified-email activation, private invitation tokens, explicit grants/RLS, append-only messages, protected Storage paths, authenticated concurrency and local rollback behavior. These findings are bounded to the tested disposable/local stacks.

Hosted blockers: no approved dedicated target or region; no tested first-admin bootstrap; no hosted migration/advisor review; no real recipient-mailbox acceptance or verified sender; reverse-proxy per-IP limits and monitoring not tested; no actual Storage object export/restore, production backup key custody, schedule, retention or owner-approved RPO/RTO. Do not describe local acceptance as production evidence. See `server/PRODUCTION-READINESS.md` and `server/OPERATIONS-ACCEPTANCE.md`.
