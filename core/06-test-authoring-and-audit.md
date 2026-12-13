# 06 — Test Authoring, Coverage Gap Audit & Anti-Shallow Patterns (Portable Core)

Framework-agnostic methodology for auditing existing test suites for blind spots, authoring high-signal regression scenarios, and enforcing anti-shallow assertions. Pair with `../adapter/project-profile.md` for project-specific wrappers and style overrides. Always scan `../adapter/project-lessons.md` (especially `Missed-Case` and runtime pitfalls) before designing new test cases. When consulting `../adapter/project-testing-patterns.md`, **read its Quick Index first**, locate the exact heading text, and open only the matching pattern section rather than loading the entire file.

## 0. Plan vs Execute, Wave Boundary & Pre-Code Atomic Contract

- **Plan vs Execute Split:** Keep **Plan/Audit** (gap list, Pre-Code Contract, concrete per-file task list) separate from **Execute** (patch in safe order -> verify **1 isolated spec/scenario** first before running any folder/tier gate).
- **1 Wave = 1 Chat Session:** After completing and verifying a wave via `02-qa-release-check.md`, run `session-handoff` and start a fresh chat before starting the next wave.

Before authoring new `P0/P1` (`S1/S2`) scenarios or major refactors (`Senior Rigor Track` only — skip for 1-line locator/data tweaks or `P2–P3` / `Fast Track` work), write a concise **4-line Pre-Code Contract**:
1. **Break Target ("Name the Break"):** Concrete production defect that would make this test fail.
2. **Isolation Pattern:** Shared-Seed Read | Unique Create | Self-Provisioned Mutate (§4) + teardown guarantee.
3. **Strict Locator Source:** Verified app source or `capture-flow.mjs --discover` selector (no positional index unless list order is under test).
4. **Expected Final State & Outside Judge:** Observable UI + API/reload persistence proof, plus the non-model signal that proves the test is valid (e.g., executed can-fail mutation proof, backend unit test / DTO contract match).

### 0.1 1-to-1 Scenario Contract & Naming Convention

- **No Batch Filenames:** Never name scenario files after execution waves (e.g., `wave2-scenario-spec.md`). Keep `Wave 1–4` strictly as backlog/roadmap labels.
- **1-to-1 File Mirroring:**
  - **Scenario spec:** `scenarios/<domain>-<feature>.md` (seeded from `../templates/scenario-spec.md`, e.g., `scenarios/checkout-cart.md`, `scenarios/auth-login.md`).
  - **Test code:** `tests/<layer>/<domain>-<feature>.spec.ts` (e.g., `tests/ui/checkout-cart.spec.ts`, `tests/api/catalog-filter.spec.ts`; on BDD tracks, mirror `<domain>-<feature>.feature` with the same base name).
- **Identical Scenario IDs:** Use one domain prefix (`CHK-01`, `AUTH-01`) identically in both the scenario spec and test titles (`test('CHK-01: ...')`) so humans and `/qa-grill` (`09-qa-grill.md`) can inspect the exact 2-file pair without scanning the whole repository.
- **1 File, 2 Layers:** Top layer = 1 high-level plain-language Mermaid diagram (8–12 nodes max) for non-developers; bottom layer = token-lean text blocks per ID (`Tags`, `Data & Isolation`, `Steps`, `Expected (Must Verify)`).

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
   - Every scenario is atomic per §4: zero reliance on prior scenarios' state; shared seeds are read-only; self-provisioned data is deleted in an always-run teardown hook.
5. **Layer 5 — Test Gap vs Defect Confirmation Gate (`Confirmed Defect`):**
   - Apply `00-qa-principles.md` §3 (Not local-only + Production file:line proven + Business rule confirmed -> `Confirmed Defect`; rule uncertain -> `Pending Confirmation`; otherwise fix in test/harness layer).
   - Never label an unverified audit finding as `Confirmed Defect`; label it `Defect Candidate` until all 3 checks pass.

---

## 2. Canonical Coverage Checklist Order (Atomic Scenarios)

Use this order for authoring and readability; every item must still pass when executed standalone or in parallel. Edit/Delete items self-provision their target entity (§4). Chained stateful execution requires `@serial` opt-in (`00-qa-principles.md` §6 C3).

1. **Page Display, Columns & Pagination** (read-only SSOT check)
2. **Search, Filter & Refresh** (read-only table controls)
3. **Create** (Cancel -> Negative Validation/Duplicate -> Positive Happy Path)
4. **Cross-Screen Reflection** (downstream child dropdown / frontend visibility)
5. **Edit / Update** (Cancel -> Negative Duplicate/Validation -> Positive Update)
6. **Delete / Destructive Action** (Cancel Confirmation -> Negative In-Use Guard -> Confirm Action)
7. **Cross-Screen Removal Reflection** (verify removed/deactivated downstream)
8. **Per-Test Teardown** (each mutating scenario deletes its own namespaced records in an always-run hook).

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
9. **Verified Selectors Only (Script-First Live DOM Check):** Never guess selectors. Read frontend source code first; when live DOM/API verification is needed, run `../scripts/capture-flow.mjs --discover` (`_map.json` 3-Layer Knowledge Map) or `dumpMap` (`_delta.json`) / `probe` per `07-script-first-browser-runner.md` (confirming clean `err.console` + `err.net` and max 1x mechanism-correcting retry).
10. **Report Data Integrity (5-Layer Report Pattern):** Never stop at checking row presence (`ID` exists), detail modal visibility, or exported filename. Always verify: (a) every column header including horizontally virtualized columns, (b) row-level field values and derived calculations against SSOT (seed/API/checkout input), (c) cross-column mutual exclusivity (both expected populated fields and expected empty/placeholder opposite fields), (d) detail modal/drawer key-value parity with the selected row, and (e) parsed exported CSV/Excel headers and filtered row content.

### 3.1 Universal Determinism Idioms (Syntax per Framework Adapter)

Apply these framework-agnostic defensive rules across any UI/API project to prevent recurring flake:

1. **Idempotent Controls, Placeholders & Virtualized Grids:** Set state idempotently (checked/selected, never blind toggle); exclude empty-state placeholder rows from row counts; never assume off-screen virtualized columns are mounted.
2. **Async List Settlement, Skeletons & Animated Counters:** Wait for list containers or first rows to settle before counting; wait for skeleton loaders and animated counters to reach final non-empty text before asserting.
3. **Lazy Overlays, Center-Scroll & Responsive Nav:** Register automatic overlay/consent handlers (never sleep or force-click); scroll targets to viewport center to clear sticky chrome; support both desktop and collapsed drawer navigation.
4. **Pre-Action Listeners & Scoped Locators:** Register dialog, network response, or redirect listeners **before** triggering the action; scope locators inside active modals/containers and avoid loose union selectors.
5. **Fresh Object Lifecycle & Envelope APIs:** Instantiate Page/Session Objects fresh per test (never cache across tests). On envelope APIs, assert the business success flag/payload, not HTTP `200` alone.

*Concrete framework syntax for items 1–5: `../templates/adapters/<framework>.md` §A11.*

---

## 4. Test Data Isolation Contract (3 Patterns — Parallel-Safe)

| Operation Under Test | Pattern | Rule |
|---|---|---|
| Read / list / search / report | **Shared Seed (Read-Only)** | Assert against known baseline seed records. Never mutate shared seeds. |
| Create | **Unique Dynamic Data** | Namespace keys/names as `<prefix>-<TEST_RUN_ID>-<worker>-<rand>`. Locate by unique key (never row index). Delete in teardown. |
| Edit / Delete / state transition | **Self-Provisioned** | Create the entity in setup (API preferred), mutate via the layer under test, and delete in an always-run teardown hook. |

- Prefer API setup over UI setup for speed and determinism. Use direct DB setup only when `TARGET_ENV=local`.
- On non-local envs lacking a cleanup API, tag the test `@mutating` and run only where `ALLOW_MUTATION=true`.
- Log teardown failures without masking the primary test failure; guarantee uniqueness across parallel workers.
- Runner-track setup/teardown hooks, fixtures, and file organization: `../templates/adapters/<framework>.md` §A6.

## 5. Token-Lean Adversarial Self-Review (`Senior Rigor Track` Only — Skip Small / `P2–P3` Changes)

After drafting new `P0/P1` (`S1/S2`) test cases or scripts and **before** running `02-qa-release-check.md`, perform **1 single diff-only Adversarial Review pass** in the same session (no parallel subagents; leave syntax/type/dry-run checks to 0-token local scripts in `02`):

1. **Coverage / Edge-Case Gap:** Check the draft against `../adapter/project-lessons.md` (`Missed-Case` entries) and domain anti-goals (`04` §1) — what realistic boundary, state transition, or permission edge case is still uncovered?
2. **Anti-Flake & Isolation Hygiene:** Compliant with `00-qa-principles.md` §6 C3–C5 (no fixed sleeps/force, strict unique locators, §4 isolation).
3. **Anti-Shallow Assertion Gate (Outside Judge):** Do not rely on model reasoning alone to claim *"this test will catch a break."* For any new or tightened assertion, prove it via an executed **Conditional Can-Fail (Sabotage) Check** (`02-qa-release-check.md` §1.5) and record the 1-line proof (`red on line X -> restored -> green`).
4. **Tautology & Mock-Shape Check:** Flag tautological assertions that can never fail (comparing a mock's return value to itself, `toBeDefined()` on hardcoded setup data, or `.length >= 0`) and confirm mocked API/harness payloads still match the real DTO/schema shape (no mock drift).
5. **Pre-Mortem & Explicit Dissent:** Ask *"If this feature breaks in production tomorrow, which 1–2 realistic scenarios would still slip past this suite?"* Record any high-risk gap intentionally left untested (e.g., env/time constraint) as an **Explicit Untested Risk (Dissent)** so it is never silently dropped.

**Hard Cap:** Maximum **2 fix rounds** to resolve adversarial findings; if still blocked or ambiguous, stop and escalate (`Needs Human`).

## 6. Audit & Authoring Output Format

1. **Categorize Findings:** `Missing Scenario`, `Weak Assertion / False Positive`, `Seed / Mock Gap`, `State Pollution Risk`, or `Defect Candidate`.
2. **Sort by Risk Severity:** Order findings from `S1` (Critical) to `S4` (Low) using `04-core-qa-thinking.md` §4 (Impact, Likelihood, Blast Radius).
3. **Concrete Repro Spec (For Proposed Test Cases / Missed Cases):** For every new scenario or missed-case proposal, state strictly: **AC / Contract Ref** (when working from PRD/OpenAPI/DTO), **Precondition**, **Synthetic Test Data** (no PII), **Deterministic Steps**, **Expected Result**, and (for `Senior Rigor Track`) **Evidence Mapping** (`Test Target -> RED/Can-Fail -> GREEN`).
   - **Evidence-Backed 4-Layer Expected Result:** Never write generic or assumed expectations. Cite the SSOT (`AC/PRD`, `schema/DTO`, `raw seed`, or `file:line`) and specify applicable layers: **(a) UI State** (exact text/status/error), **(b) API Contract** (exact HTTP status + payload/flag), **(c) Persistence & Mutation Delta** (reload persistence + downstream/cross-surface reconciliation), and **(d) Invariant** (what must *not* change on failure or double-submit).
   - **Independent Calculation Oracle (`Senior Rigor Track` — Calculation, Financial, Balance/Quota, Chart & Report Scenarios Only):** Never treat backend calculation/aggregation code as the truth oracle for business math (prevents false-green bugs). Enforce the **Hierarchy of Truth**: `1. PRD/AC/Domain Math > 2. Independent Recalculation from Raw Seed/Source List (or Pre/Post Delta Reconciliation on dynamic staging) > 3. Implementation Code/DTO (structural contract only)`. If a calculation rule is undocumented or suspect, **still author the scenario** using the independent expectation and tag it **`TBC`** with one concrete open question so no rework is needed.
   - **Pre-Mortem & Dissent (`Senior Rigor Track` `P0/P1`):** Append a 1-line **Pre-Mortem & Untested Risk (Dissent)** note to the plan/audit before execution.
4. **Patch in Safe Order (When Authorized):**
   - Test harness seeds/mocks + fast contract tests first;
   - Verified selectors + Page Objects / fixtures second;
   - Test/spec files (or BDD feature + step files) third;
   - Complete `02-qa-release-check.md` before reporting done.

---
*Consolidated from `bdd-coverage-gap-audit`, `business-flow-sequencing` (intra-feature order), generic anti-shallow testing patterns, `IDEAS-senior-qa-rigor.md` (`100x-engineer-skill` adaptation — Pre-Code Atomic Contract & Adversarial Self-Check), and `Self-Improving-Missed-Cases-Loop` (Missed-Case pre-read, concrete repro spec, token-lean Adversarial Review).*
