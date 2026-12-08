# Shared platform reuse decision — ADR 002
## Upstream references
- Pure Function main tree bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81.
- Pure Function release/2026-12 tree 8cc803936bd6612ca891c0e76c256921625584c0 (candidate, not approved for direct reuse).
- Keep both repositories independent; do not make CIVIL depend on mutable Pure Function main, runtime, database, mail sender, secrets, or user records.

## Reuse gates (inspect exact files and tests before importing)
| Capability | Pure Function reference | CIVIL integration |
|---|---|---|
| Session / identity | src/cloud/Session.tsx, AuthScreen.tsx, recoveryGate.ts, inviteGate.ts | extract provider/session contracts and recovery guards; use CIVIL namespaced keys and existing Persian login UI |
| Email | supabase/functions/_shared/email-core.ts, send-invite/handler.ts | extract configurable sender, failure classification, cooldown/idempotency and tests; separate brand/domain/provider config |
| Backup | scripts/backup/backup-lib.cjs, backup.test.mjs, isolated-restore-rehearsal.cjs, docs/BACKUP_AND_RECOVERY.md | reuse generic crypto/checksum/archive logic with independent credentials, targets, retention, restore drills; rework schema and Storage inventory |
| Database authorization | supabase/migrations/20261025060500_pf2_core_schema.sql; supabase/qa/migrations/20261122_rls_missing_public_policies.sql | reuse deny-by-default patterns and negative tests; write construction ownership and transition policies, not coach-specific SQL |
| Tenant control plane | platform/sql/control-plane.sql, tenant-plane.sql, platform/test/acceptance.cjs (release candidate) | evaluate generic registry and audit concepts; do not import fitness entitlements or unvalidated commercial code |
| Credential boundary | docs/CREDENTIAL_ARCHITECTURE_2026-12.md (draft) | prohibit production secrets in pull-request jobs; isolated synthetic acceptance; environment restrictions |

## Dependency sequence
1. Freeze CIVIL domain contracts and demo persistence; preserve UI.
2. Select/pin reviewed Pure Function modules, examine dependencies and test provenance. Establish shared-core interface and version ownership; do not turn the entire fitness app into a library.
3. Extract generic units and regression tests in a separate branch/package; no live dependency on Pure Function and no modifications to its production.
4. Configure a fresh CIVIL-only sandbox (Auth, DB, Storage, email and backup targets), apply CIVIL-specific schema, test cross-user isolation and restore.
5. Connect through a data adapter to existing CIVIL controllers; compare against current demo workflows.
6. Only after isolated acceptance and owner-approved infrastructure, plan production onboarding.

## Explicit exclusions
No credential reads, production connections, customer records, cross-app identity federation, backups containing Pure Function user data, email sends, infrastructure changes, or deployment in this phase. The upstream migration directory is incomplete for fresh installation according to platform/README.md. Email delivery and commercial branch claims require independent verification. Reuse does not imply that these modules are already installed or proven in CIVIL.

## First extracted unit — backup crypto
Source: Pure Function main `bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81`, `scripts/backup/backup-lib.cjs` (source blob `fbf3f41db378f99ec618218db2633bd1ea320eaa`). Extracted the SHA-256 function and PFBK1 constants; retained AES-256-GCM/scrypt compatibility while hardening private temporary output and no-overwrite publication. Node built-ins only; backend-side module, not imported by the browser. Four synthetic tests cover wire-format compatibility, round-trip, corruption, wrong key and existing-file protection. No backup schedule, database connection, real backup, retention deletion or cloud provider configuration is introduced. Dedicated CIVIL keys and a CIVIL-specific authenticated manifest are required before operational backup/restore. Do not mix archives across apps merely because they share a wire format.

## Checkpoint E — reusable authentication gate
Source: Pure Function main bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81, `src/cloud/recoveryGate.ts` (2e4cadeb2884b14fdd2ea9f6db20284e99ea99ed), `src/cloud/inviteGate.ts` (c72e792297a0dbfd7249de981bcd5db2c0e85bb8), `src/cloud/Session.tsx` (1bc499d12eb4cc293f2d7387e43b6d6ac510aa45). Adapted recovery/invitation UI blockers, server-profile role checks and request-generation invalidation. CIVIL keys are independent; no PII, tokens or passwords in markers. Unlike upstream, access resolution verifies identity through an injected Supabase SDK auth.getUser() adapter, then requires a matching server-owned profile, enabled status and explicit password readiness for every role. The access loader is an intentionally unimplemented backend contract, not a local fallback. Server-side RLS and activation checks are mandatory, and the UI gate is not a security boundary. Current demo portal remains unchanged. No real signup, sign-in, link verification, password update, email, provider connection or database migration is enabled here. The next integration requires a fresh CIVIL-only sandbox with secure profile/activation policies, full lifecycle tests, and an auth UI adapter. SDK reference: https://supabase.com/docs/reference/javascript/auth-getuser (changelog markdown endpoint unavailable during review).

## Checkpoint F — transactional email primitives
Adapted from Pure Function main bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81, email-core.ts (ce6be090e9741101d0024a02434bb6e7d3918338), send-invite/handler.ts (e0c0ae0afc8b49e6750e30bc6d664ce36371e787), and docs/EMAIL_RELIABILITY_2026-11-29.md. CIVIL mail requires an explicit enabled flag, independent configured sender/key, injected transport and operation idempotency key. No default provider credentials, no network in tests, no browser import. Persian RTL templates escape text and construct invite/verify/reset URLs from a server-configured HTTPS app URL. Invitation orchestration requires server authorization, durable atomic attempt reservation and outcome recording; these adapters are not implemented until a CIVIL backend exists. Provider acceptance is not delivery; ambiguous responses preserve account/token state and must not trigger automatic deletion. No live mail, verified domain, provider activation, auth-user creation or endpoint. Six synthetic tests cover these contracts. The transport is a Resend-compatible candidate, not an infrastructure/provider commitment for Iran.

## Checkpoint G — database foundation
Reused Pure Function authorization patterns, not its schema or production data. See server/db/README.md for the independent CIVIL SQL proposal and synthetic acceptance boundary.
