# CIVIL production and Qeshm pilot readiness

Baseline for this work: `a2bdf2bd3455fa577a197b5b5dadd636dee64f19`. This package prepares a reviewed deployment and acceptance path; it does not authorize or perform a hosted change. The demo and operational cloud portal are distinct products. Until every release gate below is evidenced for one exact candidate, status stays **HOLD**.

## Deployment architecture

```text
Browser
  └─ HTTPS static host: compiled cloud artifact (`dist-cloud`)
       ├─ public Supabase URL + publishable key only
       ├─ Auth/PostgREST/Realtime ─ dedicated CIVIL Supabase project
       ├─ private Storage ─ same project; RLS-scoped case/avatar paths
       └─ POST /api/civil/invitations/send ─ trusted TLS reverse proxy
            └─ loopback Node 22 invitation service
                 ├─ Supabase Auth identity verification
                 ├─ service-role RPC for one durable delivery claim
                 └─ mail provider transport
```

- Build `npm run build -- --mode cloud --base=./` as an artifact only. The existing GitHub Pages workflow publishes the demo `dist/` on `main`; it is not the cloud portal deployment path. Never publish `dist-cloud` or enable cloud mode through the demo deployment by accident.
- Host the cloud artifact on an owner-approved HTTPS origin. Configure exact Auth Site URL and redirect allow-list; no wildcard or user-controlled redirect. Supply only the project URL and publishable key to the browser.
- Run the invitation process separately on a trusted Node 22 host, bound to loopback. Terminate TLS at an approved reverse proxy; forward only the exact POST path and preserve `Origin` and `Authorization`. Enforce per-IP limits, body/header timeouts and the 512-byte cap at the proxy. Do not trust arbitrary forwarded-IP headers. The in-process cap (16 active; burst 12; refill 60/minute) and database quotas are additional controls, not a distributed proxy limit.
- Store the Supabase service key and mail key only in the server's protected secret store. Never place them in `VITE_*`, a browser bundle, a command argument, a log, or this repository. Keep invite sending disabled until every gate passes. Provider acceptance is not inbox delivery; ambiguous delivery remains an administrator-reconciliation case, never an automatic retry.
- Run the invitation process under `scripts/core/supervisor.cjs` supervision (bounded restart budget, backoff, loopback health polling, latch on budget exhaustion) and watch `scripts/core/monitor.cjs` facts (backup freshness, isolated-restore verification, service health); a latch or failed check is an operator alert, not a silent retry.
- Use a separate CIVIL project and independent keys. Pure Function infrastructure, credentials, accounts and records are explicitly excluded. No shared Auth or database.

## Database security and migration

The versioned baseline is `db/migrations/20261209103217_civil_foundation.sql`. Its statement body is checked against the isolated proposal by `tests/migration-sync.test.js`. The local Supabase acceptance runners apply this versioned migration; the PostgreSQL fixture continues to test the proposal. This is a fresh-project baseline, not a live-project upgrade.

Before any hosted apply, use the detailed procedure in [`db/migrations/README.md`](db/migrations/README.md): approve and independently identify the target, run the read-only fresh-target preflight, review the migration diff and dry run, inspect database advisors, and obtain explicit owner approval. A preflight failure is a stop condition. It rejects pre-existing Auth users, Storage contents, CIVIL objects, or unrelated public application relations. There is no automated Auth-profile backfill.

The SQL uses deny-by-default grants, RLS, invoker public RPCs, narrow empty-search-path definer helpers, server-owned roles, append-only messages, and a private invitation schema. Keep `civil_private` out of PostgREST's exposed schemas. Verify Auth confirmation/redirect settings, private bucket limits, Realtime membership and actual hosted cross-account denials after a permitted apply. The service role belongs only in the trusted server process. The migration does not create the first administrator; the authorized first-admin bootstrap procedure must be reviewed and tested before release.

Do not run `db/proposals/rollback.sql` against hosted data. It destroys CIVIL case history. Use reviewed forward migrations; recovery is a separate isolated restore and owner-approved cutover, never an in-place destructive rollback.

## Backup, recovery and operations

Implemented, tested components in `scripts/core/` (all exercised by CI and `npm test`):

- `backup-storage.cjs` packs real Storage object files — relative bucket paths, sizes, SHA-256 digests and bytes — into one component file and restores them into an isolated destination, rejecting traversal, absolute, duplicate and non-contiguous paths and refusing symlinked entries. The CI rehearsal (`ci-restore-rehearsal.cjs`) packs a real object directory, restores it in isolation and compares every path byte for byte against the source.
- `backup-bundle.cjs`/`backup-crypto.cjs` bind the database dump and Storage pack into one encrypted, authenticated, identity-bound bundle without overwrite.
- `backup-job.cjs` is the one-command recovery-point cycle: restricted `pg_dump` (validated database/host/user/port; passwords only via the operator's environment, never argv), real Storage pack, encrypted bundle, an isolated restore drill whose pass writes `restore-verified.json`, then retention.
- `backup-rotate.cjs` enforces retention: an older recovery point is removable only once a newer one has a passing isolated-restore record; incomplete bundles are never removed; the newest is never removed; unrelated files are never touched.
- `supervisor.cjs` supervises the invitation service with a bounded restart budget, exponential backoff, optional loopback health polling and a latched state that requires operator escalation.
- `monitor.cjs` evaluates backup presence, RPO freshness, isolated-restore verification and service health, and fails loudly when no health source is configured.

Remaining before pilot, and still gating release: running the cycle on the approved operator host with the hosted project's actual Storage bucket export, owner-approved RPO/RTO and retention values, encryption-key generation/custody/rotation, access audit, off-host storage of bundles and keys, alerting delivery, and a rehearsed restore of the hosted bucket. Keep keys separate from ciphertext and application secrets. Do not delete an older recovery point until a newer backup has passed an isolated restore.

Recovery drill acceptance: restore the encrypted database and every Storage object into an isolated target; compare expected object paths, byte lengths and hashes; verify database constraints, functions, grants, RLS, Storage ownership and Realtime; prove foreign-user denial; exercise login, case lifecycle and messaging with synthetic users; confirm the source was unchanged; then record duration against the approved RTO. A successful decrypt alone is not a successful restore. No actual hosted backup or restore has been performed.

## Qeshm pilot acceptance

Run first with synthetic accounts in the isolated stack. When a dedicated hosted target and test mailbox are approved, repeat using explicitly consented pilot accounts and a narrowly defined pilot cohort. Record the exact commit, environment identity, build digest, test date, browser/device, sanitized result and approver. Redact addresses, tokens, private URLs and message content.

| Area | Required pass evidence |
|---|---|
| Access and privacy | Separate client, two clients, eligible expert, ineligible/disabled expert and admin. Verified-email activation and recovery; no role from client metadata; foreign case, message and media reads/writes denied. |
| Qeshm request | Client creates one Qeshm project and one service request; saved address/category/description are correct after reload; no silent demo/local-storage fallback on API failure. |
| Assignment and lifecycle | Admin assigns only an enabled expert with the matching skill; expert accepts and quotes; client approves; expert starts, reports and submits; client requests rework; expert resubmits; client confirms and reviews. Check server status, contiguous revisions and audit events after every step. |
| Messaging and files | Client starts a direct conversation; assigned expert replies; admin is read-only; unrelated client is denied. Upload, read and restore a private case image; reject foreign paths, traversal, unsupported MIME and oversize files; closed-case write is denied. |
| Auth and invitations | On the approved test mailbox, receive and verify confirmation, recovery and invitation flows; ensure token/hash handling and old-password rejection. Exercise duplicate claim, quota, provider rejection and ambiguous outcome without auto-resend. No real recipients before explicit approval. |
| Mobile and field conditions | Test supported iOS Safari and Android browsers, RTL Persian copy, image loading, keyboard/input flow, low-bandwidth behavior, session expiry and a dropped network during reads/writes. A failed or ambiguous write must not be presented as confirmed. |
| Operations | Verify TLS, exact-origin policy, proxy and process limits, redacted logs, monitoring/alerts, support/incident owner, backup/restore evidence, account disablement and a documented stop-pilot procedure. |

Pilot scope must explicitly state which services, users, service hours and support channel are included, whether any money changes hands, data retention, consent, and the person authorized to stop the pilot. Payments, real contractor verification, email deliverability, legal/privacy review and field support are not established by the existing demo or CI. Keep payment and unsupported services out of scope until separately implemented and accepted.

## Release decision

Release only when every hosted gate in `OPERATIONS-ACCEPTANCE.md` is **PASS** for the same candidate and target, backups restore actual Storage objects within owner-approved RPO/RTO, all Qeshm scenarios pass, and the owner signs an explicit go decision. Any missing evidence, unexpected existing data, failed negative test, unresolved email result, or drift between tested and deployed SHA means **HOLD**. This branch, its tests and its draft review do not themselves authorize production, real email, merge or deployment.
