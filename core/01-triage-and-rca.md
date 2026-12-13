# 01 — Failure Triage, RCA & Surgical Patch (Portable Core)

End-to-end procedure for diagnosing failing tests, proving the root cause with minimal tokens, and applying a narrow, reversible patch. Always apply `00-qa-principles.md` and read `../adapter/project-profile.md` + `../adapter/project-lessons.md` first.

## 0. Execution Mode

Select from the user's request and state the mode in one line:
- **Analyze only** (*default* when unsure, or on "analisa", "cek report", "kenapa gagal", "jangan ubah"): Run Phases 1–2 and stop. Edit no files.
- **Analyze then confirm** ("tampilkan rencana", "minta approval"): Run Phases 1–2, present the patch plan (files, layer, expected proof), and wait for approval.
- **Analyze and fix** (explicit "fix", "perbaiki", "benerin"): Run Phases 1–3, then execute `02-qa-release-check.md`.

---

## Phase 1: Preflight & Token-Lean Triage

1. **Verify Report Freshness:**
   - Select the latest report by modification time (`LastWriteTime`), never by alphabetical filename sort alone.
   - Match failure reports and soft-assert/bug reports to the exact same run timestamp/source JSON.
   - Compare report timestamp against the latest git commit/modification of cited files. If code changed after the report, treat the report as a lead and reproduce before diagnosing.
2. **Extract Diagnostics Text-Only:**
   - Run the project's parser command defined in `../adapter/project-profile.md`. Never read raw large JSON reports, HTML bundles, or `.png` screenshots.
   - Check both hard failures and soft-assert/bug findings (exit code `0` with soft-asserts is not a clean pass).
   - Cross-check extracted hard failures and soft-assert findings against the project's known-defect tracker (defined in `../adapter/project-profile.md`) and any user-excluded known bugs; group known/tracked defects separately from new findings so high-priority new regressions stay visible.
3. **Environment Preflight:**
   - Verify required local servers and auth state per `../adapter/project-profile.md`.
   - If the failure is `CAT-4` (connection refused, `401`/`403`, unexpected `/login` redirect): restart agent-owned local test servers if permitted, or report `Blocked` with exact user action required.
4. **Detect Cascading State Pollution:**
   - Group failures by shared entity, table, or endpoint.
   - If Failure #1 aborted before its cleanup/revert step, diagnose and fix Failure #1 first — downstream failures on the same entity frequently clear automatically.
5. **Classify Using the Unified 6-Category Failure Taxonomy (`CAT-1` to `CAT-6`):**

| Code | Category | Typical Symptoms | Owning Layer |
|---|---|---|---|
| `CAT-1` | Backend API / Harness / Seed / Mock Parity | HTTP `400`/`404`/`409`/`500`, `isSuccess: false`, ORM/raw-SQL mock error, missing webhook/side-effect, stale or missing seed | Test harness (e.g., `libs/test/`, mocks, seeds) or local-gated adapter |
| `CAT-2` | Assertion / Expectation Mismatch | Validation diff (`Expected` vs `Actual`), soft-assert failure, pagination displacement, or genuine product defect | Test step/feature (if stale expectation) or `Confirmed Defect` / `Pending Confirmation` (if app defect) |
| `CAT-3A` | Strict-Mode / Locator Collision | `strict mode violation: resolved to N elements`, click hit unintended sibling/overlay | Page Object / locator scoping |
| `CAT-3B` | Locator Timeout / Element Not Rendered | `TimeoutError`, disabled action button, virtualized column, empty placeholder row, unexpected redirect instead of modal | Page Object, wait signal, or upstream `CAT-1` empty data |
| `CAT-4` | Connectivity / Auth / Environment | `ERR_CONNECTION_REFUSED`, expired session, unexpected `/login`, missing local server | Environment / server restart / auth refresh (not test logic) |
| `CAT-5` | Undefined Step, Fixture, or Test Discovery Wiring | Undefined/ambiguous BDD step, missing fixture/import, or test unregistered in runner config | Step definitions, test fixtures, or runner config (per framework adapter) |
| `CAT-6` | Unclassified / Multi-Layer (Placeholder) | Parser could not auto-classify, or symptom spans UI + API without clear owner | Must be resolved in Phase 2 into `CAT-1`..`CAT-5` or `Confirmed Defect` / `Pending Confirmation` |

Note: A CI test that passed only on retry is a flaky finding — reproduce using the adapter's `repeat_command` / `parallel_command` before classifying (`00-qa-principles.md` §6 C6).

6. **Quick Lessons Lookup:**
   - Scan `../adapter/project-lessons.md` for the affected module or symptom before opening deep source code.

---

## Phase 2: Root-Cause Investigation (Read-Only)

**No edits to tracked files in this phase.** Temporary read-only probe scripts are allowed and must be deleted immediately after use.

1. **Separate Symptom from Hypothesis:** Quote exact error lines, `Expected` vs `Actual` values, and API evidence (`METHOD /path -> status`).
2. **Targeted Source Read Only:** Open only `±30` lines around the failing stack/step location in steps, page objects, and support helpers.
3. **Reproduce When Uncertain:** If the report is stale, labeled `CAT-6`, or suspected flaky, run the single focused scenario once. If it passes on rerun, run up to 3 times to confirm timing/state-order flakiness (never mask with retries).
4. **Escalate Evidence Across Layers (`FE -> API -> Mock/Webhook -> DB -> Report`):**
   - **Compare Fired vs Expected API:** If a neighbor's API fired instead of the expected one, suspect async layout shift or locator collision. If no API fired, suspect disabled control, client-side validation, or JS error.
   - **Read App Source Before Changing Selectors:** Inspect frontend/widget source read-only to confirm exact classes, IDs, render guards, and success UX (alert vs modal vs redirect) before editing any locator. For live DOM diagnosis on stubborn `CAT-3B` failures, use `07-script-first-browser-runner.md` (`_map.json` Level 1 -> `probe` / scoped `dumpHtml` Level 2 — max 1x mechanism-correcting retry).
   - **Inspect Missing Response Bodies:** When reports log status without body, run a read-only `GET` probe (prefer `GET` so in-memory seeds are not mutated) or capture `request().postData()` + response via the framework network/response listener (per adapter).
   - **Hypothesis-First Single-Probe RCA:** When suspecting a mock/API/ORM/DB parity gap (e.g., Prismock, `$queryRaw`, webhook), run **1** focused diagnostic `GET` probe or unit-test assertion printing the exact affected row/response body to prove or falsify the hypothesis immediately, instead of reading 5–10+ source files speculatively.
   - **Isolate Local ORM / Harness Bugs:** When a local `500` contradicts clean production service code, reproduce minimally at the mock/ORM unit-test layer before editing harness code.
5. **Rank & Falsify Hypotheses:** Rank hypotheses by evidence strength and cheapest falsification check. Stop as soon as **one mechanism explains all observed evidence**. If 3 hypotheses are falsified without a proven cause, stop and report what was ruled out and what evidence is missing.
6. **Apply the Defect Confirmation Gate:** If evidence points to production code, execute Section 3 of `00-qa-principles.md` (`Confirmed Defect` vs `Pending Confirmation`).

*Checkpoint:* **Analyze only** stops here. **Analyze then confirm** presents the fix plan and waits for approval. For **Orchestrator** handoff (`Analyze and fix`), end Phase 2 with a compact **Plan/Triage Summary** (proven cause, target file/layer, exact isolated test command) so Phase 3 + `02-qa-release-check.md` can be executed mechanically by a lightweight Executor.

---

## Phase 3: Surgical Patch

1. **Patch the Narrowest Owning Layer:**
   - Locator drift / collision / navigation target: Page Object.
   - Timing signal / dialog / redirect / stale expectation / step or test wiring: Test/spec file, fixture, or BDD feature/step file.
   - Local-only auth or URL parity: Support/adapter layer strictly gated by local-mode flag.
   - Missing mock / seed / raw-SQL / webhook parity: Test harness (e.g., `libs/test/` or project equivalent).
   - `Confirmed Defect`: Zero code edits; keep assertion strict and log in project defect tracker.
2. **Red Before Green (Matched to Layer):**
   - Test harness fix: add or extend a fast unit/contract test that fails before the fix.
   - Test-layer fix: the fresh failing run (or `[SOFT-ASSERT FAIL]` row) from Phase 1/2 is the red proof.
3. **Reuse & Preserve:** Reuse existing project helpers and seams. Omit speculative flags, abstractions, renames, or unrelated cleanup outside the fix.
4. **Maintain or Raise Assertion Strength:** When fixing a stale expectation, derive the new value independently from seeds or API contracts.
5. **Bounded Fix Budget & Safe Revert:** Maximum **2 fix attempts** on the same hypothesis. Before making the first edit to any file that already has uncommitted user changes (`git status` shows `M`), copy the file to a temporary scratch/backup path. If an attempt must be abandoned, restore from that pre-edit backup copy (never run destructive `git restore` / `git checkout --` on dirty files), then return to Phase 2.

Proceed directly to `02-qa-release-check.md` once the patch is in place.

---

## Compact Output Format

1. **Status:** Canonical status label from `00-qa-principles.md` §4 (or `Analyze only: no changes made`).
2. **Failure Summary:** Test/scenario name(s), `test/spec:line`, failing step/hook location, observed symptom.
3. **Root Cause & Evidence:** Proven mechanism, `CAT-1..6`, owning layer, key evidence (plus ruled-out hypotheses if relevant).
4. **Changes Made:** Files modified per repo (1 line each: what changed and why that layer).
5. **Verification Results:** Exact commands, exit codes, scenario counts, and timestamp-matched failure/bug report audit.
6. **Remaining Risks / Lesson Candidate:** Any `Confirmed Defect` / `Pending Confirmation`, server restarts performed, unverified items, and (optional) 1 proposed entry for `../adapter/project-lessons.md`.

---
*Consolidated from `investigate-first`, `surgical-patch`, `fix-failing-test`, `cucumber-json-failure-triage` (skill & steering — adding missing `CAT-6` definition), and `fe-widget-failure-root-cause`.*
