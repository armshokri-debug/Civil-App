# CIVIL — Foundation / decision record 001
Baseline: 5bede95493f43b61effc2ed67d01781c9409112b. This branch is a refactor of the existing local demonstration, not production authentication.

## Layers
- Model: existing pure domain modules `lib/domain.js` and `lib/roles.js`, catalog and seed data. Keep behavior and persistence keys stable during view extraction.
- Controller: `App.js` owns the current React state, navigation, actions and persistence integration.
- Views: `views/` exposes feature-group view factories receiving the controller and shared UI primitives explicitly. No new routes, buttons, styles or dependencies.
- UI primitives: `ui/primitives.js`. A view-local error boundary retains the navigation shell on render errors.

## Release gate
PR runs build, pinned asset verification, Node tests and all 16 Chromium/WebKit configurations without deploying or writing to the repository. Only a successful main build can deploy. Existing local media assets are content-pinned. Import scripts remain available for intentional offline/manual asset updates followed by an explicit review of the manifest. No source recovery or network media import inside CI.

## Next gates
1. Validate this extraction and inspect responsive screenshot artifacts.
2. Introduce a version-aware storage adapter, migration tests and explicit write-failure handling; preserve existing local data.
3. Consolidate case and messaging domain rules with a compatibility adapter, then separate controllers from view event handlers.
4. Consolidate CSS and responsive media derivatives with visual-regression evidence.
5. Select backend architecture only after environment and requirements validation. No real data, real accounts, payment or AI service is introduced by this branch.

This structure is MVC-inspired and idiomatic to the current React demo; it is not a claim that the domain unification or production architecture is finished.

## Checkpoint B — browser persistence
Versioned, additive top-level schemaVersion preserves the existing keys and data shape. The adapter loads legacy records without writing and upgrades only on a successful mutation. Invalid, newer or unavailable records are not overwritten. Quota errors retain the last committed data; success messages and navigation follow successful writes. A raw-snapshot comparison rejects observed stale writes across tabs, but localStorage is not an atomic multi-tab transaction system; true concurrency and recovery/export remain future gates. Demo/session mode remains local and insecure by design.

## Checkpoint C — canonical domain contracts
A common case transition graph and four-stage compatibility projection remove duplicated state progression. Role permission checks remain required and are independent of showcase simulation. Shared message validation and author normalization preserve old local data and isolate role threads. Existing stored collection shapes remain intact; a single backend message table and transactional authority are future work. See SHARED-PLATFORM-ADR.md for pinned Pure Function reuse candidates and gates.

## Checkpoint D — first shared-core extraction
Portable backup encryption/checksum code is extracted from a pinned Pure Function revision into scripts/core, with synthetic interoperability and failure tests. No UI, domain, database, secret, server, email, or deployment changes. This is a tested-candidate library, not an operational backup system.

## CI environment reliability
Run 47857156344 passed all 29 unit tests, including the four imported crypto tests, but exhausted its 12-minute browser step downloading Ubuntu OS packages before any browser acceptance test started. Use the official Playwright v1.58.2-noble image, matching the existing pinned client version, with preinstalled browser binaries and OS dependencies. Separate client/preflight and browser execution budgets; preserve all 16 browser configurations, the asset gate and deployment conditions. Container pull remains an external dependency; no browser test is skipped.

## Checkpoint E — identity access boundary
The pinned Pure Function recovery and invitation UI gating patterns are adapted into a provider-independent session gate and injected Supabase access adapter. Synthetic tests validate all three roles, server-verified identity, activation, errors and stale asynchronous requests. The demo remains isolated and unchanged; actual authentication is not yet enabled. See SHARED-PLATFORM-ADR.md.

## Checkpoint F — email and invitation core
Portable server-only transport, Persian authentication templates and invitation orchestration reuse the Pure Function patterns without credentials, network calls or application wiring. Durable authorization, reservations, outcome storage, real sender/domain verification and inbox testing remain separate backend acceptance gates.

## Checkpoint G — independent database proposal
A dedicated PostgreSQL CI gate applies the CIVIL-only schema proposal and tests grants, RLS, role-specific transitions, optimistic revisions and case events with synthetic identities. Deployment now requires both existing UI and database jobs. This is a proposal tested against a disposable database, not a live Supabase migration or a completed backend. See server/db/README.md.
