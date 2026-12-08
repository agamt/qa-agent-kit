# 06 — Test Authoring, Coverage Gap Audit & Anti-Shallow Patterns (Portable Core)

Framework-agnostic methodology for auditing existing test suites for blind spots, authoring high-signal regression scenarios, and enforcing anti-shallow assertions. Pair with `../adapter/project-profile.md` for project-specific wrappers and style overrides. When consulting `../adapter/project-testing-patterns.md`, **read its Quick Index first**, locate the exact heading text, and open only the matching pattern section rather than loading the entire file.

## 1. 5-Layer Coverage Gap Audit Matrix

Audit any feature, module, or test suite systematically across five layers:

1. **Layer 1 — Unit Test & DTO / Schema SSOT:**
   - Cross-check backend unit tests and DTO/validation schemas against E2E scenarios.
   - Verify coverage of: CRUD happy paths, Duplicate Guards on **both Create and Update**, whitespace/case normalization, In-Use / FK Delete Guards, numeric/string/date boundaries, workflow state-transition guards, and RBAC/multi-persona isolation (tagged so live SSO runs stay clean).
2. **Layer 2 — Static Endpoint & Two-Way Cross-Screen Reflection:**
   - Using `endpoint-ui-map/` (per `05-project-onboarding.md`), verify every direct/shared screen endpoint (including exports, nested detail tabs, cancel/return actions) is exercised.
   - Verify **two-way reflection** across `_by-table.md` Readers: both Create/Update reflection AND Delete/Deactivate reversion on downstream dropdowns, widgets, or reports.
3. **Layer 3 — UI Component & Interaction Completeness:**
   - **Standard CRUD / Config Screens (12-Point Baseline):**
     1. Heading, action button availability, and exact per-column headers.
     2. Pagination navigation (`rows per page` change -> Next -> Prev; requires sufficient seed cardinality).
     3. Search across **every** configured filterable column.
     4. Clear search restores full initial dataset (`Snapshot-and-Compare`).
     5. Non-existent keyword search shows empty state.
     6. Toolbar Refresh retains current page/pagination state (e.g. Page 2 stays on Page 2).
     7. Create modal Cancel/Close leaves row count unchanged.
     8. Create empty/invalid field guard (native HTML5 validation or server error).
     9. Create happy path + Duplicate guard (exact error body).
     10. Edit modal Cancel, happy path (including boolean toggles & audit timestamp mutation), and Duplicate-on-Update guard.
     11. Delete Cancel confirmation, In-Use guard (if applicable), and Confirm Delete + post-delete search audit (`rowCount === 0`).
     12. Cross-screen reflection + invisible state recovery/cleanup.
   - **Operational / Report Screens (6-Point Baseline):** Heading/filters/headers, initial seeded rows & pagination, filter by each criterion + Reset (`Snapshot-and-Compare`), non-matching empty state, Export (CSV/Excel API success + download trigger), and operational write actions (expandable detail tabs, confirm/restock, return, cancel, reprocess date validation).
   - **End-User / Frontend Journeys:** Human menu navigation (avoid skipping menus via deep URLs unless testing query-param entries), consent/banner guards, scroll-before-interaction, form validation, conditional banners, and cross-screen reflection into user profile/history/admin reports.
4. **Layer 4 — Assertion Quality & State-Isolation Hygiene:**
   - Zero-assertion steps are defects; every verification step must execute real assertions/logging.
   - Audit soft-assert/bug reports (green exit code with soft-asserts is never `Clean Pass`).
   - Order non-destructive scenarios (cancel dialogs, read checks) **before** destructive mutations so seeds are not exhausted prematurely.
   - Restore mutated SSOT seeds at the end of each feature (with screenshots disabled during cleanup so reports stay clean).
5. **Layer 5 — Test Gap vs Genuine Product Bug (`Bug PRD`) Gate:**
   - Apply `00-qa-principles.md` §3 (Not local-only + Production file:line proven + Business rule confirmed -> `Bug PRD`; rule uncertain -> `TBC`; otherwise fix in test/harness layer).
   - Never label an unverified audit finding as `Bug PRD`; label it `Bug PRD Candidate` until all 3 checks pass.

---

## 2. Canonical Intra-Feature Scenario Order

Structure scenarios inside every feature/spec file as a coherent user journey:

1. **Page Display, Columns & Pagination** (read-only SSOT check)
2. **Search, Filter & Refresh** (read-only table controls)
3. **Create** (Cancel -> Negative Validation/Duplicate -> Positive Happy Path)
4. **Cross-Screen Reflection** (downstream child dropdown / frontend visibility)
5. **Edit / Update** (Cancel -> Negative Duplicate/Validation -> Positive Update)
6. **Delete / Destructive Action** (Cancel Confirmation -> Negative In-Use Guard -> Confirm Action)
7. **Cross-Screen Removal Reflection** (verify removed/deactivated downstream)
8. **Invisible Cleanup / Recovery** (restore SSOT seed state with visual capture disabled)

---

## 3. Portable Anti-Shallow Assertion Catalog

Never rely on surface-level checks that still pass when core behavior breaks:

1. **Search & Clear -> Snapshot-and-Compare:** Capture the full initial list/array before searching; after clearing search, assert deep equality (`toEqual(initial)` and `length > 0`), never a single substring check.
2. **Refresh -> Page-2 State Retention:** Switch to Page 2, snapshot Page 2 rows, click Refresh, and assert both pagination indicator (still Page 2) and row equality.
3. **HTML5 Required Validation:** Evaluate `!el.validity.valid` and non-empty `el.validationMessage` directly (fail fast before waiting on API timeouts).
4. **Dialog Verification (Specific Body & Multi-Element Confirm):**
   - Error dialogs: assert the specific error message body, not just a generic modal title.
   - Destructive confirmation dialogs: assert title/body text, icon, and action buttons (`Confirm` / `Cancel`).
5. **Full-Stack Mutation Audit:** Capture `POST`/`PUT`/`PATCH` responses and verify HTTP status, success flag, returned entity ID/payload, and audit timestamp mutation (`updatedAt` changed from pre-edit snapshot). For async payment/order flows, compare pre-action vs post-action snapshots to prove real state transitions.
6. **Post-Deletion Search Audit:** After deleting an entity and dismissing confirmation, explicitly search for that entity and assert `rowCount === 0`.
7. **Per-Column Header & Human-Readable Logs:** Assert each table header column individually rather than loose container `toContainText`; log concrete human-readable pagination strings instead of raw regexes.
8. **Real Binary Fixtures:** Use real fixture files with explicit MIME types for file upload tests.
9. **Verified Selectors Only (Script-First Live DOM Check):** Never guess selectors. Read frontend source code first; when live DOM verification is needed, run `../scripts/capture-flow.mjs --discover` or `probe`/`dumpHtml` per `07-script-first-browser-runner.md` (with `_network.json` + `_console.json` checks and max 1x mechanism-correcting retry).

---

## 4. Runner Track Patterns (Dual-Track: Pure `@playwright/test` vs Cucumber BDD)

Apply the exact same 5-Layer audit, intra-feature ordering, and anti-shallow principles regardless of runner:

- **Track A — Pure E2E Playwright (`@playwright/test` + POM & Fixtures):**
  - Organize tests as `tests/<tier-module>/<feature>.spec.ts` with Page Objects (`pages/`) and typed `test.extend` custom fixtures (`fixtures/` — e.g. authenticated `storageState`, automatic `0 console errors` / `pageerror` listener, API helper).
  - Use web-first auto-retrying assertions (`expect(locator).toBeVisible()`, `expect.poll`) and structure multi-phase flows with `test.step('...', async () => { ... })` so reports stay readable without a Gherkin layer.
  - Use tags (`@smoke`, `@p0`, `@p1`, `@local`) via `{ tag: ['@smoke'] }` for selective `--grep` runs, and express cross-tier order via `playwright.config.ts` `projects` + `dependencies`.
  - Use `expect.soft(...)` only when intentional multi-check auditing is required — and always fail or audit soft-assert errors explicitly (never hide real failures).
- **Track B — Playwright + Cucumber BDD (`.feature` + Step Definitions):**
  - Organize as numbered topological `features/<tier>/<NN-feature>.feature`, reusable `steps/*.steps.ts`, and `pages/*Page.ts`.
  - Use explicit ordered `paths` per profile in runner config and verify 0 undefined/ambiguous bindings via dry-run / step-map check.
  - Respect project-specific assertion/logging wrappers declared in `../adapter/project-profile.md` (e.g. custom validation log wrappers).

## 5. Audit & Authoring Output Format

1. **Categorize Findings:** `Missing Scenario`, `Weak Assertion / False Positive`, `Seed / Mock Gap`, `State Pollution Risk`, or `Bug PRD Candidate`.
2. **Sort by Risk Severity:** Order findings from `S1` (Critical) to `S4` (Low) using `04-core-qa-thinking.md` §4 (Impact, Likelihood, Blast Radius).
3. **Patch in Safe Order (When Authorized):**
   - Test harness seeds/mocks + fast contract tests first;
   - Verified selectors + Page Objects / fixtures second;
   - Spec files (`*.spec.ts`) or `.feature` + step definitions third;
   - Complete `02-qa-release-check.md` before reporting done.

---
*Consolidated from `bdd-coverage-gap-audit`, `business-flow-sequencing` (intra-feature order), and generic anti-shallow principles from project anti-shallow testing patterns.*
