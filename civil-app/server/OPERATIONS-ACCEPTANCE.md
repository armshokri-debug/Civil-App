# CIVIL — isolated acceptance checkpoint and hosted release gate

Status: **ISOLATED ACCEPTANCE PASS / HOSTED RELEASE HOLD**.
Verified code: `267433c208e7559bf24d6ef2cb355ff2ed34ea84`.
Evidence recorded 2026-12-09. PR #4 remains draft; this record is not deployment approval.

## Evidence

- [Isolated Supabase baseline and hardening](https://github.com/armshokri-debug/Civil-App/actions/runs/48240956600): both jobs succeeded. Exact confirmation/recovery template bytes served; SMTP capture; real local Auth and JWT; verified-email activation; password replacement and old-password denial; PostgREST project lifecycle and revision rejection; independent-browser case and direct messaging; Realtime cross-account isolation; private image/Storage constraints; role approval, disable/re-enable and invitation lifecycle; single-use activation; server-only invitation operations and concurrent claim/quota; rollback preserving Auth and reapplication.
- [Civil App CI and Pages](https://github.com/armshokri-debug/Civil-App/actions/runs/48240956617): database and build succeeded; deploy skipped. PostgreSQL grants/RLS, authenticated concurrency and encrypted isolated restore of 13 table datasets (schema, constraints, indexes, RLS, grants, triggers, functions, publication membership and synthetic file bytes); rollback passed.
- The previous local template route/HTTP preflight blocker is closed for this exact code. Do not repeat it unless code or dependency versions change or a regression occurs.
- These are disposable-stack results. They establish neither hosted readiness nor production email delivery, uptime or backup retention.

## Next milestone: hosted pilot acceptance (fail closed)

Use only a dedicated CIVIL target, never Pure Function resources. Prefer a fresh empty target; if any existing Auth users are discovered, stop and require an explicitly reviewed profile-backfill plan instead of silently proceeding.

| Gate | Required evidence | State |
|---|---|---|
| Target identity | approved isolated host/project, exact HTTPS app origin and ownership; no shared PF credentials/resources | HOLD |
| Migration | reproducible reviewed schema migration from pinned code, empty-target preflight, no private schema exposed; database advisor results reviewed | HOLD |
| Auth | confirmed-email requirement; trusted Site URL and explicit redirects; first admin provisioned through authorized server-only procedure; no client-held service credential | HOLD |
| Transport | dedicated authorized test mailbox; real confirmation, recovery and invitation delivery; verified sender, trusted link origin, token handling, no sensitive logs | HOLD |
| API and abuse | server-only invite boundary, bounded request/rate limits, authorization, failure recovery; validate direct API and browser with synthetic accounts | HOLD |
| Data | private Storage, RLS, Realtime isolation on hosted target, cross-user denial and closed-case behavior | HOLD |
| Recovery and operations | encrypted independent backup, retention, isolated restore including actual object bytes, monitored failure and capacity, TLS and rollback plan | HOLD |
| Pilot release | end-to-end client/expert/admin sign-off, smoke test and explicit owner release approval | HOLD |

Collect redacted evidence against the exact candidate and record it before changing the release state. Do not log tokens, service credentials, private addresses or email bodies. No production account, email, migration, merge or deployment is authorized by this checkpoint.

Next action: prepare a dedicated target preflight and a single owner handoff for missing infrastructure/provider authorization. Execute non-mutating checks first; no hosted changes without approval.

## Fresh-target guard and owner handoff

Run `server/db/preflight/fresh-target.sql` through a trusted DBA session **only after** the exact project/host identity is independently approved as CIVIL. Use protected connection configuration, not secrets in command arguments or chat. The script runs in a read-only transaction; it rejects absent provider objects/roles, existing CIVIL schema/roles, Auth users, Storage data or non-extension public relations. It never migrates, creates users, or authorizes release. It cannot prove ownership, absence of unrelated private schemas, exposed API configuration, provider credentials or hosted backups. The disposable baseline and hardening suites exercise both the clean and already-provisioned paths.

**Owner handoff:** approve/provide a dedicated CIVIL Supabase target (hosted project ref or independently managed instance identity), exact HTTPS application URL, authorized sender/domain and designated test mailbox, and the intended host/operator for the invitation service and recovery storage. No passwords, private keys or service credentials in chat or GitHub. If a target does not exist, obtain explicit approval for its creation and any costs before provisioning. Keep invitations disabled until all transport and abuse-control gates have passed.
