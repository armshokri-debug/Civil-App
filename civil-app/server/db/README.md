# CIVIL independent database foundation

SQL proposal for a fresh, disposable PostgreSQL/Supabase target only. Not a production migration. No Pure Function tables, data or credentials. The proposal is applied to the disposable PostgreSQL 17 CI service with a synthetic `auth.uid()` fixture (`tests/auth-fixture.sql`); no Supabase project or real user data is ever touched.

## Scope

Part 1 (pre-existing foundation, unchanged contract): `civil_profiles`, `civil_expert_skills`, `civil_cases`, `civil_case_members`, append-only `civil_case_events`; grants + RLS; `civil_private.can_read_case`, `create_case`, `case_action` behind `public.civil_case_create` / `public.civil_case_action` invoker wrappers.

Part 2 (this work package, additive only):

- `civil_case_messages` and `civil_direct_messages` — append-only thread messages with RLS (`can_post_case`, participant/self checks). Separate from the audit event log.
- Identity: `civil_private.civil_handle_new_user` trigger provisions a `client` profile (`enabled=false`, `password_ready=false`) for every `auth.users` row; `public.civil_access()` returns exactly the caller's own profile in the session-gate contract (`id, role, enabled, passwordReady, displayName`); `public.civil_activate(token, name)` requires a completed Supabase Auth signup (non-empty `encrypted_password`), elevates the role only by consuming an admin invitation whose token the caller holds, and is single-use; `public.civil_admin_profile` manages roles/activation with self-lockout and last-admin guards.
- Invitations: private `civil_invitations` (unique open email) and `civil_invite_attempts` (unique open operation id per intent). Admin RPCs `civil_invite_create/resolve/reserve/record/list/cancel`. Tokens and emails are never exposed through any public table; the token is only readable via the admin-only resolve adapter used by `server/core/invite-delivery.js`. Reservation is durable: the same pending intent returns the same operation id (one Idempotency-Key); a resolved (`accepted`) delivery is never re-sent; an ambiguous (`unknown`) delivery must be resolved first; only `rejected` permits a fresh attempt.
- Realtime: `civil_cases`, `civil_case_messages`, `civil_direct_messages` are added to the `supabase_realtime` publication when it exists.
- Storage: guarded `civil-media` private bucket (5 MB, image MIME only) with select/insert policies on `case/<case-uuid>/…` and `avatar/<profile-uuid>/…` paths, driven by the same RLS helpers.

## Acceptance

`tests/acceptance.sql` (run after `auth-fixture.sql` then `foundation.sql` in that order) validates anonymous grant denial, self-profile visibility, disabled/pending access, cross-account isolation, skill-checked assignment, the complete lifecycle with rework, stale-revision rejection, duplicate-review rejection, audit event counts, provisioning, activation (with and without password/token), invitation deduplication and outcome immutability, message isolation for case threads and direct conversations, concurrent stale-write rejection and recovery, and reservation durability under concurrent sessions (two backend processes via `dblink`, an extension available in the disposable image). This is still not a real JWT/HTTP, Storage-runtime, Realtime-delivery or rate-limit test. Do not apply to a live database with real data.

Rollback: `proposals/rollback.sql` reverses both parts in dependency order.

Before real Supabase integration: fresh CIVIL-only project, generate a migration via the CLI from this tested proposal, run database advisors, exercise real Auth/Data API/Storage/Realtime, review default grants and exposed schemas, then rehearse restore. See `server/backend/README.md` for API contracts and integration requirements.

References: Pure Function pinned main bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81 (deny-by-default RLS and negative-test patterns; email/invitation reliability contracts), Supabase RLS and Securing your API docs.
