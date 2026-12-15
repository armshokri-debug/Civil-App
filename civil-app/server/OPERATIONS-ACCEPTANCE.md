# CIVIL — isolated acceptance and hosted release gate

Status: **ISOLATED ACCEPTANCE PASS / HOSTED RELEASE HOLD**.

## Verified source checkpoint

- Parent candidate: `a2bdf2bd3455fa577a197b5b5dadd636dee64f19` on `dev/civil-combined-validation`.
- [CI run 48248595395](https://github.com/armshokri-debug/Civil-App/actions/runs/48248595395): build passed with 89 Node tests and 16 Chromium/WebKit viewport configurations; PostgreSQL acceptance, encrypted isolated restore and fixture rollback passed; isolated local Supabase baseline and hardening matrices passed. The deployment job was skipped.
- This evidence is for that exact parent candidate, not the new versioned-migration/operations package until its own checks pass. It establishes no hosted readiness, production email delivery, uptime, backup retention or recovery of real Storage objects.
- Isolated evidence for this production package: draft PR #5 checks on `dev/civil-production-deepseek` (full Node test suite including the new operational components, the real-object Storage pack/restore rehearsal with retention-verification record and monitoring facts, disposable-PostgreSQL acceptance and rollback, and both isolated local Supabase suites) pass with the deployment job skipped; see the pull request for exact run links.
- Draft PR #4 is the parent validation candidate. This record is not deployment approval.

## Hosted pilot gates — all remain HOLD

| Gate | Required evidence | State |
|---|---|---|
| Target identity | Owner-approved dedicated CIVIL project and region, verified ownership, exact HTTPS app origin; no shared Pure Function resource | HOLD |
| Migration | Reviewed versioned migration, successful read-only fresh-target preflight, dry run and database-advisor review on the approved target | HOLD |
| First administrator | Reviewed, tested, audited server-only bootstrap; no browser/service-key shortcut | Isolated PASS / Hosted execution HOLD — one-shot DBA-only bootstrap implemented and fixture-proven (single-use marker, verified-email and no-active-admin preconditions, browser-identity privilege denial); hosted run needs the owner-approved candidate and target |
| Auth and email | Confirmation/recovery configuration, authorized test mailbox, verified sender/domain, inbox acceptance, safe token handling and redacted logs | HOLD |
| API and abuse | Trusted TLS proxy, per-IP controls, bounded timeouts/body, service/process limits, database quota and incident monitoring tested together | HOLD |
| Data security | Hosted RLS, private Storage limits and Realtime isolation; positive and cross-account negative checks | HOLD |
| Backup and recovery | Scheduled encrypted CIVIL backup including actual Storage object bytes, approved retention/key custody, isolated restore and owner-approved RPO/RTO | Component-level PASS (isolated) / Hosted schedule HOLD — direct authenticated bucket export and isolated restoration with database/Storage consistency, digest-bound verification records, failed-recovery blocking, one-command drills, supervision, monitoring with alert delivery, deployment units and the one-shot first-admin bootstrap are implemented and CI-proven (`scripts/core/backup-*`, `storage-export.cjs`, `restore-drill.cjs`, `supervisor.cjs`, `supervise.cjs`, `monitor.cjs`, `alerts.cjs`, `target-identity.cjs`, `first-admin.cjs`, `server/db/bootstrap/`, `server/deploy/`); hosted bucket operation, hosted schedule, key custody and off-host storage remain operator work |
| Qeshm pilot | Synthetic role journeys, field-device/network acceptance, support and stop-pilot procedure; signed owner go/no-go | HOLD |

The repository has a versioned baseline at `db/migrations/20261209103217_civil_foundation.sql` and a read-only guard at `db/preflight/fresh-target.sql`. The migration is for a fresh dedicated target only; there is no Auth-user backfill. The first-admin bootstrap is implemented and fixture-tested; its hosted execution remains unapproved. CI's Storage rehearsal uses real fixture object files with bucket-style paths, not an export of a hosted bucket. See [`PRODUCTION-READINESS.md`](PRODUCTION-READINESS.md) for the deployment architecture, migration procedure, recovery limits and Qeshm acceptance matrix.

## Target preflight and owner handoff

Run the read-only guard only after the exact project/host identity is independently approved, using protected DBA connection configuration. It rejects existing CIVIL objects, Auth users, Storage data and unrelated public application relations. It does not prove project ownership, inspect every private schema, configure Auth/API exposure, or establish hosted backups. Any preflight failure is a hard stop; do not bypass it or retry on another target.

Required owner decisions before hosted work: dedicated CIVIL target and region; exact cloud application URL; authorized hosting/operator for the static artifact and invitation service; first-admin bootstrap approver; approved sender/domain and test mailbox; actual Storage backup/restore operator; acceptable RPO/RTO and retention; support/incident contact; pilot cohort and explicit release approver. Do not send passwords, private keys or service credentials in chat, GitHub, or source control.

No production account, real email, hosted migration, merge or deployment is authorized by this checkpoint.

## Supervisor review checkpoint

[CI 48303344551](https://github.com/armshokri-debug/Civil-App/actions/runs/48303344551) and [isolated Supabase CI 48303344606](https://github.com/armshokri-debug/Civil-App/actions/runs/48303344606) both passed for `1c92ad66d41611e3728363d650faf4eae79be9a5` (127 Node tests, zero failures; deploy skipped). The subsequent independent-cluster drill guard, cleanup and incomplete-newest retention fix require their own passing checks. No hosted recovery is authorized by this record.

### Storage provider compatibility review
The preceding isolated acceptance passed at `cffcbac6a6bd15f320b15a7ece76672374fcec27` (127 tests, all four CI jobs, deploy skipped). The subsequent Storage adapter revision walks paginated folder entries (`id` and `metadata` null for folders), rejects malformed/duplicate entries and listing drift, and restores only into an empty bucket without upsert, checking uploaded bytes and final inventory. Fixtures model nested provider listing. This does not establish an atomic database/object snapshot or provider-hosted restore acceptance; both remain HOLD. Use only an independently approved disposable restore target.

## Final isolated release candidate boundary

The predecessor `fbd392b0adaf22e01f17e5c6090f0f1da56207d4` passed [CI](https://github.com/armshokri-debug/Civil-App/actions/runs/48525587799) (127 tests, zero failures) and [real isolated Supabase](https://github.com/armshokri-debug/Civil-App/actions/runs/48525587761), including actual nested Storage export and private disposable bucket restore. The final package adds direct-project database targeting, explicit TLS and sanitized libpq environment, transactional invocation of first-admin SQL (not just function installation), serialized backup publication/retention, supervisor stale-probe rejection, and proxy/service hardening. Its own CI is required. Hosted gates remain HOLD: source identity/region, provider permissions and TLS, quiesced consistent DB/Storage recovery and full isolated hosted restore, mail, domain, operator, backup custody/RPO/RTO, field pilot and owner go/no-go. A green check is not hosted deployment permission.

## Consolidated release review (no deployment)

The production candidate `1f14098c49e8724e602c4af7b959c299ce0690bb` passed all four non-deployment jobs ([build/database](https://github.com/armshokri-debug/Civil-App/actions/runs/48527586209), [isolated Supabase](https://github.com/armshokri-debug/Civil-App/actions/runs/48527586075)), with 129 Node tests passing. The release-review branch combines that exact source history and the already-approved two-file SFP quality recipe from main `9d7a24390a2fe42a26b7378053fae9eb5706750c`. It retains the recipe unchanged, invokes it as the canonical Node test/demo-build gate, removes redundant diagnostic reruns already covered by npm test, and requires both actual isolated Supabase suites on the new release-review PR. Independent SFP consumer quality, cloud build, responsive browser, PostgreSQL, bootstrap, encrypted restore and rollback gates remain. No private SFP material has been copied. The combined candidate requires fresh CI; no main merge, Pages deployment, hosted project or real data change is authorized. Hosted release remains HOLD.

## Pilot qualification — first-administrator and reuse-first release cycle

The accepted CIVIL main is 722cc2e6bae99408a188ff36f12b8473b8d114e0. SFP's approved public quality gate remains unchanged; its newer private hosting/recovery lifecycle is a reference for release integrity and backup evidence, not authorization to copy private code or replace working CIVIL components. Use the new read-only `db/preflight/hosted-pilot-readiness.sql` on the independently approved empty CIVIL target. The first-admin bootstrap now requires a verified password account, activates password readiness atomically and shares the lifecycle/activation locks. Real isolated Auth must exercise the exact bootstrap rather than a direct profile UPDATE. The new checks do not certify hosted Auth configuration or activate a real account.

Delivery remains separated in Civil-App-Pilot. Next gates: verified signup policy, exact URL and API exposure, owner-approved email sender and mailbox, real hosted test accounts/role journeys, operator host and off-host encrypted recovery custody, rollback and explicit activation. GitHub Pages cannot host the Node invite service; leave invitation delivery disabled. Do not apply the fixture rollback on the hosted database. No hosted schema or account changes, main merge or pilot publication from this PR.
