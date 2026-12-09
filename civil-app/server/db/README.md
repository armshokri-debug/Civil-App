# CIVIL independent database foundation

`proposals/foundation.sql` is the isolated PostgreSQL acceptance source; the equivalent versioned fresh-target artifact is `migrations/20261209103217_civil_foundation.sql`. Neither has been applied to a hosted project. No Pure Function tables, data or credentials. The proposal is applied to a disposable PostgreSQL 17 CI service with a synthetic `auth.uid()` fixture (`tests/auth-fixture.sql`); no Supabase project or real user data is touched.

## Scope

Part 1 (contract unchanged): `civil_profiles`, `civil_expert_skills`, `civil_cases`, `civil_case_members`, append-only `civil_case_events`; grants + RLS; `civil_private.can_read_case`, `create_case`, `case_action` behind `public.civil_case_create` / `public.civil_case_action` invoker wrappers.

Part 2 (hardening package):

- **Runtime boundary.** Every `public` function is `SECURITY INVOKER`. All privilege-bearing logic lives in `civil_private` as `SECURITY DEFINER` with `search_path=''`. Invitation token reads, attempt reservation and outcome recording are granted to the NOLOGIN role `civil_delivery` only (on Supabase, `service_role` is a member); `anon` and `authenticated` hold no `EXECUTE` on them and cannot `SET ROLE civil_delivery`. No service credential is stored or exposed by the schema.
- **Identity.** A trigger on `auth.users` provisions a pending `client` profile. Metadata may only supply a display name; role-like metadata is ignored and an empty/whitespace name falls back to the email local part. `public.civil_access()` is invoker and returns exactly the caller's own profile in the session-gate contract, plus an additive `approvalState` (`pending_activation`, `awaiting_approval`, `disabled`, `active`).
- **Activation.** `civil_activate` requires a non-empty password hash **and** `auth.users.email_confirmed_at` (verified provider email). A pending invitation is matched by the caller's verified address under `FOR UPDATE`; the UUID invitation token must match, must not be expired, and is consumed in the same transaction (single use). A token that belongs to the address but is expired or cancelled fails with `55000`; a token for another address fails with `22023`. The application UUID token is never compared with a Supabase OTP/confirmation hash. Clients self-activate enabled; experts activate disabled and wait for an administrator.
- **Invitations.** Private `civil_invitations` (14-day expiry, unique pending email) and `civil_invite_attempts` (one pending operation id per intent, `payload_hash` bound to the exact id/email/role/name/token/expiry). Reservation is durable: the same pending intent returns the same operation id; a changed payload is refused; `accepted` is never re-sent; `unknown` must be resolved once; only `rejected` permits a fresh attempt. Terminal outcomes are immutable. Delivery is at-least-once with a stable Idempotency-Key, never claimed as exactly-once.
- **Administrator lifecycle.** `civil_admin_profile` takes a global advisory lock before re-checking the actor, refuses self-modification, refuses role changes/enablement of unactivated accounts, and never demotes or disables the last active administrator. Serialized under concurrent demotions.
- **Messaging.** Case threads are append-only (`SELECT`/`INSERT` only) with a `BEFORE INSERT` guard that forces `created_at=now()`, requires `sender_id=auth.uid()`, and takes `FOR SHARE` on the case so a concurrent close (`FOR UPDATE`) cannot be overtaken. Direct conversations follow the existing demo contract: the client starts, the expert may only reply after the client wrote, both profiles must be active, and the administrator is read-only. RLS and the guard enforce the same rules.
- **Storage.** Private `civil-media` bucket (5 MB, image MIME only). Paths must be a single segment under `case/<case-uuid>/` or `avatar/<profile-uuid>/`; a strict pattern rejects traversal and extra segments. No user UPDATE/DELETE.
- **Realtime.** `civil_cases`, `civil_case_messages`, `civil_direct_messages` join `supabase_realtime` when the publication exists.

## Acceptance

`tests/acceptance.sql` runs after `auth-fixture.sql` then `foundation.sql`. Every authorization check runs under `SET ROLE authenticated` (or `civil_delivery`), never the `postgres` superuser. Coverage: anonymous/`authenticated` grant denial (tables, functions, private schema, schema CREATE), own-profile RLS, disabled/pending access, cross-account isolation, skill-checked assignment, full lifecycle with rework, stale-revision rejection, audit counts, duplicate review, provisioning and name fallback, metadata-role rejection, verified-email activation, wrong/foreign/reused/expired/cancelled tokens, invitation deduplication, server-only delivery privileges, payload binding, outcome immutability, direct-message role rules and forged senders, server timestamps, case-message/close ordering, storage path ownership/traversal/anon denial, and authenticated-role concurrency (stale write, reservation durability, admin demotion race) over `dblink`.

`tests/auth-fixture.sql` also creates minimal `auth`, `storage` and `supabase_realtime` objects and a `fixture_marker`. This is **policy-expression evaluation, not the Storage or Realtime runtime**, and it is not real Auth or PostgREST.

`tests/rollback-check.sql` asserts the rollback leaves no CIVIL or fixture object and removes the delivery role.

`tests/supabase-hardening.mjs` is the real-stack complement (local disposable Supabase only): actual Auth JWT, PostgREST, service-role delivery boundary, Storage policy runtime, invitation/activation and rollback with Auth preservation.

## Continuous acceptance and evidence boundary

The current CI applies the proposal to a disposable PostgreSQL 17 fixture, runs authorization/lifecycle/concurrency acceptance, proves the one-shot first-administrator bootstrap (`bootstrap/first-admin.sql` + `tests/bootstrap-check.sql`: single-use marker, verified-email precondition, no-active-administrator precondition, browser-identity privilege denial), rehearses encrypted `pg_dump` plus a real Storage object pack (bucket-style paths, per-object digests) restored in isolation with full inventory comparison and database/Storage owner consistency, and executes the fixture-only rollback assertions. The separate local Supabase workflow uses pinned CLI 3.2.0, a fresh unlinked stack and local-only endpoints; its baseline and hardening suites apply the versioned migration in `migrations/20261209103217_civil_foundation.sql` and exercise actual local Auth/JWT, PostgREST, Storage and Realtime behavior. The migration body is checked against `proposals/foundation.sql` by `tests/migration-sync.test.js`.

At parent checkpoint `a2bdf2bd3455fa577a197b5b5dadd636dee64f19`, CI run 48248595395 passed the disposable PostgreSQL/restore/rollback and both local Supabase suites. Deployment was skipped. That run predates the versioned-migration refactor in this branch; the current branch needs its own checks before the migration is considered validated.

These are isolated synthetic results only. They do not verify any hosted target, actual mail provider delivery, hosted backup schedule/key custody, or export/restore of hosted Storage object bytes (the rehearsal packs and restores local fixture object files only). Do not describe them as production acceptance.

## Rollback

`proposals/rollback.sql` reverses both parts in dependency order. Auth, storage and the Realtime publication are fixture-owned only: the teardown is guarded by `fixture_marker`, so a real project keeps `auth.users`, the storage schema and the publication. Bucket deletion fails loudly if media objects remain; empty the bucket deliberately first. `civil_case_events` history is destroyed by the Part 1 rollback.

## Migration notes

- `migrations/20261209103217_civil_foundation.sql` is the versioned fresh-target baseline. Isolated Supabase acceptance applies it directly; a Node test keeps its statements equivalent to `proposals/foundation.sql`.
- Run `preflight/fresh-target.sql` first on an independently approved target. Any existing Auth users, Storage data, CIVIL objects or unrelated public app relations stop migration. There is no automatic profile backfill.
- Disable Auth auto-confirm: activation requires `email_confirmed_at`. Keep `civil_private` outside PostgREST exposed schemas; only the trusted server identity may perform invitation delivery.
- The first administrator is created after the migration by the DBA only, with `db/bootstrap/first-admin.sql` (one-shot, verified-email precondition, no active administrator, marker-bound; see `tests/bootstrap-check.sql`). It is never part of the migration and never granted to browser identities.
- Hosted application remains unapproved and unexecuted. See [`migrations/README.md`](migrations/README.md) for the apply/rollback gate and [`../PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md) for outstanding release evidence.

References: Pure Function pinned main bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81 (deny-by-default RLS and negative-test patterns; email/invitation reliability contracts), Supabase RLS and Securing your API docs.
