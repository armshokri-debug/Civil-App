# CIVIL independent database foundation

SQL proposal for a fresh, disposable PostgreSQL/Supabase target only. Not a production migration. No Pure Function tables, data or credentials. The proposal is applied to the disposable PostgreSQL 17 CI service with a synthetic `auth.uid()` fixture (`tests/auth-fixture.sql`); no Supabase project or real user data is ever touched.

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

## Required CI steps (owned by the supervising architect)

The current `database` job applies three files. This package adds two optional steps, deliberately **not** edited here because `.github/workflows/**` is owned by ChatGPT:

1. After `acceptance.sql`:
   `docker exec -i "$DB_CONTAINER" psql -X -U postgres -d civil_fixture -v ON_ERROR_STOP=1 < civil-app/server/db/proposals/rollback.sql`
   then the same for `civil-app/server/db/tests/rollback-check.sql`.
2. In the isolated Supabase job (pinned CLI 3.2.0, local-only), run `node server/db/tests/supabase-hardening.mjs` after `npm ci`, with `CIVIL_LOCAL_ONLY=1` and `CIVIL_LOCAL_STATUS` set, and `postgresql-client` installed. It must run inside `civil-app/` so the locked SDK resolves.

Until those steps run, rollback execution and the real-stack behaviours are **not verified** and must not be reported as passing.

## Rollback

`proposals/rollback.sql` reverses both parts in dependency order. Auth, storage and the Realtime publication are fixture-owned only: the teardown is guarded by `fixture_marker`, so a real project keeps `auth.users`, the storage schema and the publication. Bucket deletion fails loudly if media objects remain; empty the bucket deliberately first. `civil_case_events` history is destroyed by the Part 1 rollback.

## Migration notes

- Apply to a fresh CIVIL-only project, then regenerate a CLI migration and run the database advisors.
- Disable Auth auto-confirm: activation requires `email_confirmed_at`.
- The provisioning trigger does not backfill existing `auth.users` rows. Backfill `civil_profiles` explicitly before enforcing access on an existing project.
- `civil_private` must stay outside PostgREST exposed schemas; `service_role` is the only server identity with delivery access.

References: Pure Function pinned main bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81 (deny-by-default RLS and negative-test patterns; email/invitation reliability contracts), Supabase RLS and Securing your API docs.
