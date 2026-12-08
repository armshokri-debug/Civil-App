# Parallel integration package — ChatGPT ownership
Baseline: 9ec1f18b218d4da380e8aa8bfeb620ae220f1913, CI 48037308295 green (42 functional, 16 browser configurations, PostgreSQL fixture acceptance).
DeepSeek owns only server/db and server/backend on dev/civil-backend-deepseek. ChatGPT owns src, scripts, server/core, tests, workflows, and integration documentation on dev/civil-integration-chat. Neither branch may deploy or merge into main. Integrate only reviewed diffs onto foundation; compare exact API contracts and run combined acceptance.

## Implemented candidate
- `src/lib/cloud/repository.js`: explicit PostgREST column mapping, bounded keyset pagination, server-owned access profiles, case creation and revision-aware RPC. No direct writes or demo fallbacks. Stale/ambiguous outcomes are distinct. Contracts match the foundation SQL proposal, not an assumed future DeepSeek interface.
- `src/lib/cloud/workspace.js`: isolated session-scoped coordinator, generation guards, serialized mutations, refresh after acknowledged writes, fail-closed reconciliation after ambiguous writes. No live UI mounting, credentials, or real backend. Existing demo remains intact.
- `scripts/core/backup-bundle.cjs`: encrypted CIVIL-specific manifest with environment/backup identity and two component hashes; verifies all components before publishing recovery output. Reuses pinned Pure Function-derived encryption. Intended for trusted local filesystem/private parent directories and immutable input snapshots. Not a DB dump generator, cloud uploader, online scheduler, or database restore tool. The caller must enforce trusted source and coherent database/Storage snapshot; do not treat successful file validation as a successful database restoration.
- Eight adapter/coordinator tests and three synthetic backup-bundle tests; existing gates retained. CI now runs for PRs targeting the integration foundation too; deployment remains main-only.

## Backend handoff contract
Use existing civil_profiles(id,role,display_name,enabled,password_ready), civil_cases, civil_case_events, civil_case_create and civil_case_action signatures, unless both branches explicitly agree a versioned compatibility layer. Direct messages, team roster, file URLs, account activation and Realtime await the backend contract. Do not mount real users into demo App: it still uses demo IDs, localStorage and demo roster. Next integration requires real Auth and backend contract tests, then UI controller adapters while retaining all existing views/styles.

## Verification scope
Synthetic SDK fixtures exercise mapping and session races, not real HTTP/Auth. The database proposal remains DeepSeek-owned. No production operations, no data movement, no live email. Supabase JavaScript getUser/rpc/select references reviewed; changelog markdown inaccessible. No new SDK version or dependencies.
