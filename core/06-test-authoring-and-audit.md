# 06 — Test Authoring, Coverage Gap Audit & Anti-Shallow Patterns (Portable Core)

Framework-agnostic methodology for auditing existing test suites for blind spots, authoring high-signal regression scenarios, and enforcing anti-shallow assertions. Pair with `../adapter/project-profile.md` for project-specific wrappers and style overrides. Always scan `../adapter/project-lessons.md` (especially `Missed-Case` and runtime pitfalls) before designing new test cases. When consulting `../adapter/project-testing-patterns.md`, **read its Quick Index first**, locate the exact heading text, and open only the matching pattern section rather than loading the entire file.

## 0. Plan vs Execute, Wave Boundary & Pre-Code Atomic Contract

- **Plan vs Execute Split:** Keep **Plan/Audit** (gap list, Pre-Code Contract, concrete per-file task list) separate from **Execute** (patch in safe order -> verify **1 isolated spec/scenario** first before running any folder/tier gate).
- **1 Wave = 1 Chat Session:** After completing and verifying a wave via `02-qa-release-check.md`, run `session-handoff` and start a fresh chat before starting the next wave.

Before authoring new `P0/P1` (`S1/S2`) scenarios or major refactors (`Senior Rigor Track` only — skip for 1-line locator/data tweaks or `P2–P3` / `Fast Track` work), write a concise **4-line Pre-Code Contract**:
1. **Break Target ("Name the Break"):** Concrete production defect that would make this test fail.
2. **Seed / Isolation Plan:** Exact synthetic seed/fixture source and cleanup/reset guarantee.
3. **Strict Locator Source:** Verified app source or `capture-flow.mjs --discover` selector (no `.first()`/`.nth()` unless ordered list).
4. **Expected Final State & Outside Judge:** Observable UI + API/reload persistence proof, plus the non-model signal that proves the test is valid (e.g., executed can-fail mutation proof, backend unit test / DTO contract match).

## 1. 5-Layer Coverage Gap Audit Matrix

Audit any feature, module, or test suite systematically across five layers:

1. **Layer 1 — Unit Test & DTO / Schema SSOT:**
   - Cross-check backend unit tests, API contracts/OpenAPI specs, and DTO/validation schemas against E2E scenarios.
   - Verify coverage of: CRUD happy paths, Duplicate Guards on **both Create and Update**, whitespace/case normalization, In-Use / FK Delete Guards, numeric/string/date boundaries, workflow state-transition guards, API contract boundaries (status code semantics, pagination/sort bounds, idempotency), and RBAC/security abuse cases (IDOR, injection payloads, upload spoofing, tagged so live SSO runs stay clean).
2. **Layer 2 — Static Endpoint, Transaction Lineage & Two-Way Cross-Screen Reflection:**
   - Using `endpoint-ui-map/` (per `05-project-onboarding.md`), verify every direct/shared screen endpoint (including exports, nested detail tabs, cancel/void/return actions) is exercised.
   - Verify **two-way reflection** across `_by-table.md` Readers: both Create/Update reflection AND Delete/Deactivate reversion on downstream dropdowns, widgets, or reports.
   - For transactional flows, trace and validate the full **Transaction Impact & Data Lineage** (`04-core-qa-thinking.md` §1.1): upstream rules -> primary state/ledger mutation -> every downstream consumer (balances/quotas/counters, history, BO reports/exports, notifications) -> accurate reversal on cancel/reject/void/refund/return.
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
   - **Operational / Report Screens (5-Layer Report Baseline):**
     1. *Full Column Headers & Controls:* Verify heading, filter controls, and **all** configured column headers (scrolling horizontally when tables/grids are virtualized).
     2. *Pagination, Filtering & Reset:* Verify initial seeded rows, pagination (Page 2 state retention on refresh), filter by each criterion + Reset (`Snapshot-and-Compare`), and non-matching empty state.
     3. *Row-Level SSOT Mapping & Cross-Column Business Rules:* Query target records by unique key and assert exact identity, derived calculations/formulas, status fields, and **cross-column mutual exclusivity** (asserting both populated target columns AND empty/placeholder opposite columns across distinct record sources/types, plus parent-to-child field inheritance where applicable).
     4. *Detail Modal / Drawer Content Parity & Operational Actions:* Verify that detail-view key-value rows match the selected table row (not just modal visibility), alongside operational write actions (nested detail tabs, confirm/restock, return, cancel, reprocess date validation).
     5. *Exported CSV/Excel Content & Filter Parity:* Parse the downloaded export file, verify all backend export headers and filtered row alignment against active UI filters, while accounting for legitimate UI-vs-export format differences (e.g., UI placeholder `"-"` vs export `""`, and local/brand timezone vs UTC).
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
10. **Report Data Integrity (5-Layer Report Pattern):** Never stop at checking row presence (`ID` exists), detail modal visibility, or exported filename. Always verify: (a) every column header including horizontally virtualized columns, (b) row-level field values and derived calculations against SSOT (seed/API/checkout input), (c) cross-column mutual exclusivity (both expected populated fields and expected empty/placeholder opposite fields), (d) detail modal/drawer key-value parity with the selected row, and (e) parsed exported CSV/Excel headers and filtered row content.

### 3.1 Portable Runtime, DOM & API Hygiene (Promoted Universal Pitfalls)

Apply these defensive patterns across any web project to eliminate recurring flake and selector collisions:

1. **Idempotent Checkboxes, Placeholder Rows & Virtualized Grids:** Use `.check()` / `if (!(await cb.isChecked())) await cb.check()` instead of raw `.click()` (which toggles OFF on repeat calls); exclude empty-state placeholder rows (`"No records to display"`) when counting table rows; never assume off-screen columns are mounted in virtualized grids (scroll horizontally or verify row action readiness).
2. **Async List Count, Skeleton Reuse & Animated Counters:** `locator.count()` does not auto-wait — wait for the list container or first row to settle before counting. When skeleton loaders reuse the real content class while empty, assert `toHaveText(/\S/)` before reading; for animated counters/progress bars, poll via `expect.poll` or exact `toHaveText` until settled.
3. **Overlay Guards, Center-Scroll & Responsive Nav:** Register `page.addLocatorHandler(...)` for lazy-loaded cookie/consent banners (never `waitForTimeout` or `{ force: true }`); scroll interactive targets to viewport center (`block: 'center'`) to clear sticky headers/footers (and scroll the visible upload wrapper for hidden `<input type="file">`); handle both desktop top-bar and burger-drawer navigation dynamically.
4. **Native Dialogs, Post-Submit Redirects & Modal Scoping:** Start `page.waitForEvent('dialog')` **before** clicking and assert the dialog message text to catch silent error alerts. For immediate post-submit redirects (`window.location.href`), intercept the response (`page.route` + `route.fetch()` + `route.fulfill()`) and await `waitForURL` before navigating again. Always scope locators inside the active modal wrapper and avoid loose union selectors (`a, b`) that can match background elements.
5. **Fresh Page-Object Lifecycle & HTTP `200` Envelope Trap:** Construct Page Objects per scenario from the active `page` (never cache instances in module-level variables across scenarios). Never treat HTTP `200` alone as business success on envelope APIs (`{ isSuccess: false }`) — always assert the success flag/payload (and accept `[200, 201]` on `POST` unless a specific status is required).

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

## 5. Token-Lean Adversarial Self-Review (`Senior Rigor Track` Only — Skip Small / `P2–P3` Changes)

After drafting new `P0/P1` (`S1/S2`) test cases or scripts and **before** running `02-qa-release-check.md`, perform **1 single diff-only Adversarial Review pass** in the same session (no parallel subagents; leave syntax/type/dry-run checks to 0-token local scripts in `02`):

1. **Coverage / Edge-Case Gap:** Check the draft against `../adapter/project-lessons.md` (`Missed-Case` entries) and domain anti-goals (`04` §1) — what realistic boundary, state transition, or permission edge case is still uncovered?
2. **Anti-Flake & Selector Hygiene:** Confirm zero blind waits, zero `{ force: true }`, strict unique locators, and safe seed isolation.
3. **Anti-Shallow Assertion Gate (Outside Judge):** Do not rely on model reasoning alone to claim *"this test will catch a break."* For any new or tightened assertion, prove it via an executed **Conditional Can-Fail (Sabotage) Check** (`02-qa-release-check.md` §1.5) and record the 1-line proof (`red on line X -> restored -> green`).

**Hard Cap:** Maximum **2 fix rounds** to resolve adversarial findings; if still blocked or ambiguous, stop and escalate (`Needs Human`).

## 6. Audit & Authoring Output Format

1. **Categorize Findings:** `Missing Scenario`, `Weak Assertion / False Positive`, `Seed / Mock Gap`, `State Pollution Risk`, or `Bug PRD Candidate`.
2. **Sort by Risk Severity:** Order findings from `S1` (Critical) to `S4` (Low) using `04-core-qa-thinking.md` §4 (Impact, Likelihood, Blast Radius).
3. **Concrete Repro Spec (For Proposed Test Cases / Missed Cases):** For every new scenario or missed-case proposal, state strictly: **AC / Contract Ref** (when working from PRD/OpenAPI/DTO), **Precondition**, **Synthetic Test Data** (no PII), **Deterministic Steps**, **Expected Result**, and (for `Senior Rigor Track`) **Evidence Mapping** (`Test Target -> RED/Can-Fail -> GREEN`).
4. **Patch in Safe Order (When Authorized):**
   - Test harness seeds/mocks + fast contract tests first;
   - Verified selectors + Page Objects / fixtures second;
   - Spec files (`*.spec.ts`) or `.feature` + step definitions third;
   - Complete `02-qa-release-check.md` before reporting done.

---
*Consolidated from `bdd-coverage-gap-audit`, `business-flow-sequencing` (intra-feature order), generic anti-shallow testing patterns, `IDEAS-senior-qa-rigor.md` (`100x-engineer-skill` adaptation — Pre-Code Atomic Contract & Adversarial Self-Check), and `Self-Improving-Missed-Cases-Loop` (Missed-Case pre-read, concrete repro spec, token-lean Adversarial Review).*
