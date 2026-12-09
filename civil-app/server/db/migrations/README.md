# CIVIL database migration baseline

`20261209103217_civil_foundation.sql` is the first versioned, fresh-target migration. Its SQL statements are kept equivalent to `../proposals/foundation.sql`; `../../../tests/migration-sync.test.js` fails if the two drift. The disposable PostgreSQL job continues to exercise the proposal, while both isolated Supabase suites apply this migration file directly.

## Apply gate

This file is not permission to change a hosted project. The only intended target is a dedicated, owner-approved CIVIL Supabase project with no existing Auth users, Storage buckets or objects, CIVIL schema, or unrelated public application relations.

1. Pin and review the exact candidate commit and migration diff.
2. Independently confirm the project identity, owner, region, and approved maintenance window. Never infer ownership from a URL or credentials.
3. Use a protected DBA session and run `../preflight/fresh-target.sql` first. It is read-only. Any failure is a hard stop; do not retry against a different or shared project.
4. Review the migration through the normal version-control and Supabase migration history process, check the dry run and database advisors, then apply only after explicit owner approval. Do not paste connection strings, service keys, or passwords into Git, CI logs, shell arguments, or chat.
5. Verify RLS, grants, exposed schemas, Auth settings, Storage limits, Realtime membership, and the first-administrator bootstrap procedure before enabling application access. The first-admin procedure is not implemented by this migration and remains a release blocker.

The migration provisions the database schema only. It does not configure Auth redirects/templates, create an administrator, backfill users, deploy the application or invitation service, configure provider secrets, or establish backups. Existing Auth users are deliberately rejected by the preflight; no automatic profile backfill is provided.

## Rollback and recovery

`../proposals/rollback.sql` is destructive to CIVIL case data and is fixture-safe only when its `fixture_marker` is present. Never use it as a hosted rollback. For a hosted failure, stop writes, preserve evidence, repair forward through a reviewed migration, or restore into a separate isolated target and cut over only with owner approval. Prove the recovery path before pilot data exists.
