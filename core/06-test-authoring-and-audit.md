# 06 — Test Authoring, Coverage Gap Audit & Anti-Shallow Patterns (Portable Core)

Framework-agnostic methodology for coverage gap audits, high-signal regression authoring, and anti-shallow assertions. Pair with `../adapter/project-profile.md` and scan `../adapter/project-lessons.md` (`Missed-Case` & runtime pitfalls) before designing tests. When reading `../adapter/project-testing-patterns.md`, read its **Quick Index** first and open only the matching section.

## 0. Plan vs Execute, Wave Boundary & Pre-Code Atomic Contract

- **Plan vs Execute Split:** Keep **Plan/Audit** (gap list, Pre-Code Contract, concrete per-file tasks) separate from **Execute** (patch in safe order -> verify **1 isolated spec/scenario** before any folder/tier gate).
- **1 Wave = 1 Chat Session (Context Handoff):** After `scenarios/<domain>-<feature>.md` is approved (and optional `/qa-grill` Mode 1), start test implementation in a **fresh session** (`M1` Worker) loading only the target spec contract, `_map.json`, and its direct POM/fixture. After `02-qa-release-check.md` passes, run `session-handoff` and start a fresh chat for the next wave.

For `Senior Rigor Track` (`P0/P1`, `S1/S2`, new core scenarios, major refactors — skip for `Fast Track` 1-line tweaks or `P2–P3`), write a **4-line Pre-Code Contract** first:
1. **Break Target ("Name the Break"):** Concrete production defect that would make this test fail.
2. **Isolation Pattern:** Shared-Seed Read | Unique Create | Self-Provisioned Mutate (§4) + teardown guarantee.
3. **Strict Locator Source:** Verified app source or `capture-flow.mjs --discover` selector (no positional index unless order is under test).
4. **Expected Final State & Outside Judge:** Observable UI + API/reload persistence proof, plus non-model validation signal (can-fail proof, backend unit test, or DTO match).

### 0.1 1-to-1 Scenario Contract & Naming Convention

- **No Batch Filenames:** Never name scenario files after waves (`wave2-scenario-spec.md`). Keep `Wave 1–4` strictly as backlog labels.
- **1-to-1 Mirroring:** `scenarios/<domain>-<feature>.md` (from `../templates/scenario-spec.md` with mandatory `Requirement / Contract Ref`) <-> `tests/<layer>/<domain>-<feature>.<ext>` (or `src/features/<layer>/<domain>-<feature>.feature`).
- **Identical Scenario IDs:** Use the exact same ID (`CHK-01`, `AUTH-01`) in both spec and test titles so `run-qa-checks.mjs --check-traceability` and `/qa-grill` (`09`) verify parity deterministically.
- **1 File, 2 Layers:** Top = 1 plain-language Mermaid diagram (8–12 nodes max); bottom = text blocks per ID (`Tags`, `Data & Isolation`, `Steps`, `Expected`).
- **Spec-Before-Code Gate (Non-Negotiable):** Draft `scenarios/<domain>-<feature>.md` (with separate `Priority` & `Risk Severity`, `Testability / Discovery`, and `Discovery Evidence`) and offer `/qa-grill <domain>-<feature>` (Mode 1) **before** creating or editing any `tests/<layer>/<domain>-<feature>.*` or `.feature` file.

## 1. 5-Layer Coverage Gap Audit Matrix

Audit any feature or suite systematically across five layers:

1. **Layer 1 — Unit Test & DTO / Schema SSOT:**
   - Cross-check backend unit tests, OpenAPI specs, and DTO/validation schemas against E2E scenarios.
   - Verify all SIT & black-box dimensions defined in `04-core-qa-thinking.md` §1 (EP/BVA, Decision Table, State Transitions, Duplicate Create+Update, FK/In-Use Delete, RBAC, API contract semantics, security/abuse baseline) are covered at the lowest capable layer.
2. **Layer 2 — Static Endpoint, Transaction Lineage & Two-Way Reflection:**
   - Using `endpoint-ui-map/` (`05` §2), verify every direct/shared endpoint (exports, nested tabs, cancel/void/return) is exercised.
   - Verify **two-way reflection** across `_by-table.md` Readers (Create/Update reflection + Delete/Deactivate reversion) and full **Transaction Impact & Data Lineage** (`04-core-qa-thinking.md` §1.1).
3. **Layer 3 — Shift-Left Test Pyramid (`@api` Contract vs `@ui` Lean Wiring):**
   - **Push Matrices to `@api`:** Cover `04` §1 boundary/decision/RBAC/contract grids in fast `@api` specs without launching a browser.
   - **Keep `@ui` Lean (CRUD & Config Wiring):** (1) Read-only heading, column headers & buttons; (2) Worker-scoped search/filter + Clear restore + Page-2 refresh retention; (3) Create Cancel -> 1 validation wiring check -> Happy path + downstream reflection; (4) Edit Cancel -> Happy path (toggles + audit mutation) -> Delete Cancel + Confirm + post-delete search (`rowCount === 0`) + removal reflection.
   - **Operational / Report Screens (5-Layer Report Baseline):**
     1. *Full Column Headers & Controls:* Verify heading, filters, and **all** column headers (scrolling horizontally on virtualized grids).
     2. *Pagination, Filtering & Reset:* Verify seeded rows, Page-2 refresh retention, filter + Reset (`Snapshot-and-Compare`), and empty state.
     3. *Row-Level SSOT & Cross-Column Mutual Exclusivity:* Query by unique key; assert exact identity, derived formulas, status, parent-child inheritance, and **cross-column mutual exclusivity** (populated target columns AND empty/placeholder opposite columns).
     4. *Detail Modal/Drawer Parity & Ops Actions:* Assert detail key-value rows match the selected table row (not visibility alone), plus nested tabs and operational actions (confirm/restock, return, cancel, reprocess).
     5. *Exported CSV/Excel Parity:* Parse downloaded file; verify backend headers and filtered row alignment while accounting for legitimate UI-vs-export formats (`"-"` vs `""`, brand timezone vs UTC).
   - **End-User / Transactional Journeys (6-Point Baseline):** (1) *Terminal Completion* (menu entry, consent/scroll guards, full wizard to final confirmation/order ID — never stop at step 1); (2) *State Lifecycle* (add, qty/field update, remove to empty-state recovery); (3) *BVA & Math Parity* (`min-1, min, max, max+1` qty/amount + independent subtotal/tax/discount/total calculation); (4) *Alternate Branches* (secondary payment/shipping/tab options); (5) *Guard Flags* (out-of-stock, disabled CTA, duplicate/invalid coupon rejection, auth gate); (6) *Cross-Screen Reflection* (order history, detail/invoice parity, stock/balance delta).
   - **Signal-to-Scenario Exhaustion (`_map.json` SSOT):** Map every `_map.json` `net[].res` guard/state field and `ui.interactive` branch/flag to a Scenario ID or log it in `Explicit Untested Risks (Dissent)`.
     - *Micro-Example:* `_map.json` shows `net[].res: ["in_stock:bool", "discount:num"]` + `ui.interactive` payment dropdown -> **`[DO]`** cover `CHK-02` (`in_stock=false` disabled CTA), `CHK-03` (discount math), `CHK-04` (alternate payment) or log in `Dissent`; **`[DON'T]`** write only `CHK-01` happy path and ignore discovered flags.
4. **Layer 4 — Assertion Quality & State-Isolation Hygiene:**
   - Zero-assertion steps are defects; audit soft-asserts (exit `0` with findings is never `Clean Pass`); enforce §4 atomic isolation.
5. **Layer 5 — Test Gap vs Defect Confirmation Gate:**
   - Apply `00-qa-principles.md` §3. Label unverified findings `Defect Candidate` until all 3 checks pass (`Confirmed Defect`).

## 2. Canonical Coverage Checklist Order (Atomic Scenarios)

Author in this order for readability, while keeping every scenario standalone and parallel-safe (`@serial` requires Human Gate per `00` §6 C3):
1. Page Display, Columns & Pagination (read-only) -> 2. Search, Filter & Refresh -> 3. Create (Cancel -> Negative -> Happy Path) -> 4. Cross-Screen Reflection -> 5. Edit/Update (Cancel -> Negative -> Positive) -> 6. Delete (Cancel -> In-Use Guard -> Confirm) -> 7. Cross-Screen Removal Reflection -> 8. Per-Test Teardown.

## 3. Portable Anti-Shallow Assertion Catalog

1. **Search & Clear (Scoped Snapshot-and-Compare):** Scope queries to read-only seed filter or `TEST_RUN_ID` prefix before snapshotting; assert deep equality after Clear (`length > 0`), never unfiltered global row counts.
2. **Refresh -> Page-2 Retention:** On read-only seed data, go to Page 2, snapshot rows, Refresh, and assert page indicator + row equality.
3. **HTML5 Required Validation:** Evaluate `!el.validity.valid` and non-empty `el.validationMessage` directly (fail fast).
4. **Dialog Verification:** Error dialogs -> assert specific error body; destructive confirms -> assert title/body, icon, and `Confirm`/`Cancel` buttons.
5. **Full-Stack Mutation Audit:** Assert `POST`/`PUT`/`PATCH` status, success flag, returned ID/payload, and `updatedAt` delta (or pre/post snapshot delta for async flows).
6. **Post-Deletion Search Audit:** Search deleted entity after confirmation and assert `rowCount === 0`.
7. **Per-Column Headers & Readable Logs:** Assert each column header individually; log human-readable pagination strings.
8. **Real Binary Fixtures:** Use real fixture files with explicit MIME types for uploads.
9. **Verified Selectors Only:** Read frontend source first; for live DOM/API checks, run `../scripts/capture-flow.mjs --discover` (`_map.json`) or `dumpMap`/`probe` per `07-script-first-browser-runner.md` (clean `err`, max 1x retry).
10. **Report Data Integrity:** Apply the full **5-Layer Report Baseline** in `§1` Layer 3 (virtualized headers, row SSOT + mutual exclusivity, detail parity, parsed CSV/Excel export).

### 3.1 Universal Determinism Idioms (Syntax per Framework Adapter `§A11`)

1. **Idempotent Controls, Placeholders & Virtualized Grids:** Set state idempotently (never blind toggle); exclude empty-state placeholder rows from counts; scroll horizontally for virtualized columns.
2. **Async Settlement, Skeletons & Counters:** Wait for list/first row settlement before counting; wait for skeletons and animated counters to reach final non-empty text.
3. **Lazy Overlays, Center-Scroll & Responsive Nav:** Register overlay/consent handlers (no sleeps/force-click); scroll targets to viewport center; support desktop and drawer nav.
4. **Pre-Action Listeners & Scoped Locators:** Attach dialog/network/redirect listeners **before** triggering actions; scope locators inside active modals/containers.
5. **Fresh Object Lifecycle & Envelope APIs:** Instantiate Page/Session Objects fresh per test; assert business success flag/payload, not HTTP `200` alone.

## 4. Test Data Isolation Contract (3 Patterns — Parallel-Safe)

| Operation Under Test | Pattern | Rule |
|---|---|---|
| Read / list / search / report | **Shared Seed (Read-Only)** | Assert against known baseline seeds. Never mutate shared seeds. |
| Create | **Unique Dynamic Data** | Namespace `<prefix>-<TEST_RUN_ID>-<worker>-<rand>`. Locate by unique key; delete in teardown. |
| Edit / Delete / state transition | **Self-Provisioned** | Create in setup (API preferred), mutate via layer under test, delete in always-run teardown. |

- Prefer API setup; direct DB setup only when `TARGET_ENV=local`.
- **Per-Worker Account Isolation:** Provision per-worker accounts/auth states for parallel tests mutating user-scoped state (cart, wallet, quota, single-session tokens).
- **Crash-Resilient TTL Janitor:** On `ALLOW_MUTATION=true`, run pre/post sweep deleting stale test-prefixed records older than TTL.
- Tag `@mutating` if non-local env lacks cleanup API; log teardown errors without masking primary failure.

## 5. Pre-Code & Post-Draft Rigor Gate (Unified)

- **Mandatory on ALL Tracks (incl. `P2–P3`):** Zero tautologies (mock-to-self, non-null on hardcoded setup, `>= 0` length, zero-assertion steps) and zero mock-vs-DTO drift.
- **`Senior Rigor Track` (`P0/P1` / `S1/S2`) — 1-Pass Diff-Only Self-Review:** Before `02-qa-release-check.md` (via `run-qa-checks.mjs`, no parallel subagents):
  1. **Edge-Case & Lesson Check:** Cross-check `../adapter/project-lessons.md` (`Missed-Case`) and `04` §1.
  2. **Isolation & Anti-Flake:** Verify `00` §6 C3–C5 + §4 isolation (worker-scoped data/auth, no sleeps/force).
  3. **Outside Judge (Can-Fail Proof):** Run `02` §1.5 sabotage check on new/tightened assertions (`red on line X -> restored -> green`).
  4. **Pre-Mortem & Dissent:** Record 1–2 deferred production gaps as **Explicit Untested Risk (Dissent)** (`<= 2` fix rounds before `Needs Human`).

## 6. Audit & Authoring Output Format

1. **Categorize Findings:** `Missing Scenario`, `Weak Assertion / False Positive`, `Seed / Mock Gap`, `State Pollution Risk`, or `Defect Candidate`.
2. **Sort by Risk Severity:** `S1` to `S4` (`04` §4).
3. **Concrete Repro Spec:** State **AC / Contract Ref**, **Precondition**, **Synthetic Test Data** (no PII), **Deterministic Steps**, **Evidence-Backed 4-Layer Expected Result** (citing SSOT `AC/PRD`/`DTO`/`seed`/`file:line`: *(a) UI State*, *(b) API Contract*, *(c) Persistence & Mutation Delta*, *(d) Invariant*), and (`Senior Rigor Track`) **Evidence Mapping** (`Target -> RED -> GREEN`).
   - **Independent Calculation Oracle (`Senior Rigor Track` — Financial/Balance/Report Math):** Hierarchy of Truth: `1. PRD/AC/Domain Math > 2. Independent Recalculation from Raw Seed/Source (or Pre/Post Delta) > 3. Implementation Code (schema only)`. Tag undocumented math **`TBC`** with 1 open question.
4. **Patch in Safe Order:** `scenarios/<domain>-<feature>.md` (+ offer `/qa-grill` Mode 1) -> Harness seeds/mocks + `@api` contract tests -> Verified selectors + Page Objects/fixtures -> Specs/features+steps -> `02-qa-release-check.md`.
