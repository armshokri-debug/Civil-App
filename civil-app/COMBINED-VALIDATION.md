# Combined validation candidate — NOT approved for deployment

Common foundation: 9ec1f18b218d4da380e8aa8bfeb620ae220f1913
ChatGPT checkpoint: 138d7a3f1a0a8e2a582eff55a2b53480c13ec2e7 (CI 48046302633: 63 functional tests, 16 browser configurations, encrypted PostgreSQL restore).
GLM-5.3 checkpoint: c01ace2f331acf7e77d86a958735957a8b27db47 (CI 48049795207: disposable PostgreSQL expanded acceptance and browser build passed).
The backend worker's historical branch name remains dev/civil-backend-deepseek. Exact backend blobs copied without edits into a separate test-only branch. No shared file overlap. No changes to either worker branch, foundation or main.

## HOLD
Passing synthetic tests does not establish a safe production Auth/API boundary. Prior review comment 7514799848 remains open: invitation expiry/token handling, verified email and activation context, server-only invitation operations, actual participant role checks and client-first direct messages, concurrent role revocation/terminal state, public definer exposure, real Supabase Auth/Storage/Realtime/HTTP testing. Concurrency fixture now executes and passes but remote connection uses postgres credentials; this is not least-privilege HTTP acceptance. Do not mount live users, send email, merge or deploy this candidate.

## Purpose
Validate that both packages coexist, all current tests pass, and the authenticated encrypted backup restore inventories the expanded schema rather than only the original six datasets. Further changes are integrated only from reviewed worker checkpoints. No production data or keys are used.

## Combined restore failure investigation
CI 48050908238 passed expanded PostgreSQL acceptance, then failed the restore rehearsal with only a generic diagnostic. The original implementation compared raw ACL serialization, including incidental ordering and explicit/default representation. Normalize effective privilege entries (grantor, grantee, privilege, grant option) and compare owner IDs, preserving all other inventory checks. Report exact failing phase and mismatched inventory categories without exposing row contents. Also verify source schema unchanged. This corrects a known comparator weakness; the exact cause of the prior failure remains unconfirmed until the new run provides evidence. No backend code or acceptance gates removed.

## Restore normalization regression — observed failure
Exact CI run 48051422805 on d5a17ca0: backend acceptance and UI build passed, but source-inventory failed with PostgreSQL `ACL arrays must be one-dimensional`. The comparator passed a zero-dimensional empty ACL array to aclexplode. Normalize empty arrays to NULL before expansion for table, column and function ACLs. Preserve explicit empty ACLs as zero privileges, and missing table/function ACLs as their PostgreSQL defaults. Add a live PostgreSQL preflight covering missing/empty/default ACLs. No test or privilege comparison removed. The original combined-run failure is not conclusively resolved until the complete restore gate passes.
