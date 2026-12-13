# 01 — Failure Triage, RCA & Surgical Patch (Portable Core)

End-to-end procedure for diagnosing failing tests, proving the root cause with minimal tokens, and applying a narrow, reversible patch. Always apply `00-qa-principles.md` and read `../adapter/project-profile.md` + `../adapter/project-lessons.md` first.

## 0. Execution Mode

Select from the user's request and state the mode in one line:
- **Analyze only** (*default* when unsure, or on "analisa", "cek report", "kenapa gagal", "jangan ubah"): Run Phases 1–2 and stop. Edit no files.
- **Analyze then confirm** ("tampilkan rencana", "minta approval"): Run Phases 1–2, present the patch plan (files, layer, expected proof), and wait for approval.
- **Analyze and fix** (explicit "fix", "perbaiki", "benerin"): Run Phases 1–3, then execute `02-qa-release-check.md`.

---

## Phase 1: Preflight & Token-Lean Triage

1. **Verify Report Freshness:** Pick the latest report by `LastWriteTime` (never alphabetical sort), match failure and soft-assert reports to the same timestamp, and reproduce first if cited files changed after the report.
2. **Extract Diagnostics Text-Only:** Run the parser in `../adapter/project-profile.md` (never read raw JSON/HTML/PNGs). Check both hard failures and soft-asserts (exit `0` with soft-asserts is not `Clean Pass`). Group known tracked defects separately from new regressions.
3. **Environment Preflight:** Verify local servers and auth per `../adapter/project-profile.md`. On `CAT-4` (connection refused, `401`/`403`, `/login` redirect), restart agent-owned test servers if permitted, else report `Blocked`.
4. **Detect Cascading State Pollution:** Group failures by shared entity/table/endpoint; fix Failure #1 first if it aborted before cleanup.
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

**No edits to tracked files in this phase.** Delete any temporary read-only probe scripts immediately after use.

1. **Separate Symptom from Hypothesis:** Quote exact error lines, `Expected` vs `Actual`, and API evidence (`METHOD /path -> status`).
2. **Targeted Source Read Only:** Open only `±30` lines around the failing stack/step location.
3. **Reproduce When Uncertain:** If stale, `CAT-6`, or suspected flaky, run the single scenario once; if it passes, run up to 3x to confirm flakiness (never mask with retries).
4. **Escalate Evidence Across Layers (`FE -> API -> Mock/Webhook -> DB -> Report`):**
   - **Compare Fired vs Expected API:** Wrong API = layout shift or locator collision; no API = disabled control, client validation, or JS error.
   - **Read App Source Before Changing Selectors:** Confirm classes, render guards, and success UX read-only first; for stubborn `CAT-3B` live DOM diagnosis, use `07-script-first-browser-runner.md` (`_map.json` -> `probe`/`dumpHtml`, max 1x retry).
   - **Inspect Missing Response Bodies:** Run 1 focused read-only `GET` probe (or network listener) to prove/falsify a mock/ORM/DB parity gap instead of reading 5–10+ files speculatively.
   - **Isolate Local ORM / Harness Bugs:** When a local `500` contradicts clean production code, reproduce minimally at the mock/ORM unit-test layer first.
5. **Rank & Falsify Hypotheses:** Rank by evidence strength and cheapest check; stop once **one mechanism explains all evidence**. If 3 hypotheses fail, stop and report what was ruled out and what evidence is missing.
6. **Defect Confirmation Gate:** Execute `00-qa-principles.md` §3 (`Confirmed Defect` vs `Pending Confirmation`) when production code is implicated.

*Checkpoint:* **Analyze only** stops here. **Analyze then confirm** awaits approval. For **Plan-then-Execute** (`Analyze and fix`, e.g., `M2` Plan -> `M1` Execute), output a compact **Plan/Triage Summary** (proven cause, target file/layer, isolated test command) for Phase 3 + `02-qa-release-check.md`.

---

## Phase 3: Surgical Patch

1. **Patch the Narrowest Owning Layer:**
   - Locator drift / collision / navigation target: Page Object.
   - Timing signal / dialog / redirect / stale expectation / step or test wiring: Test/spec file, fixture, or BDD feature/step file.
   - Local-only auth or URL parity: Support/adapter layer strictly gated by local-mode flag.
   - Missing mock / seed / raw-SQL / webhook parity: Test harness (e.g., `libs/test/` or project equivalent).
   - `Confirmed Defect`: Zero code edits; keep assertion strict, log in project defect tracker (for deferred `S2–S4` bugs in CI, apply strict expected-fail marker per `00-qa-principles.md` §3 via Human Gate).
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
