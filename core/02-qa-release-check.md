# 02 — QA Release Check / Verification Gate (Portable Core)

Deterministic final-state verification gate required before claiming any QA fix, refactor, or authoring task is complete. Never infer success from agent actions, prior runs, or exit code `0` alone.

Consult `../adapter/project-profile.md` for exact repo commands, runner syntax, and forbidden paths.

## 1. Verification Sequence (Stop at First Failure)

Run only checks for touched layers in this order (batch read-only static checks with `../scripts/run-qa-checks.mjs --fail-fast` where safe; restart local server once after harness fixes):

1. **Static, Forbidden-Pattern & Traceability Check (Read-Only):** Run adapter `static_command` plus `node qa-agent-kit/scripts/run-qa-checks.mjs --fail-fast --check-forbidden --check-traceability` when tests/specs/scenarios changed. **Never** run mutating auto-fixers (`--fix`, `--write`).
2. **Harness / Contract Specs (If Harness Changed):** Run fast unit/contract tests for changed seeds/mocks, then restart the local in-memory server (`../adapter/project-profile.md`).
3. **Seed Freshness (Stateful Local Servers):** Restart the in-memory server before final proof if earlier runs mutated needed seeds.
4. **Discovery / Binding Dry-Run (If Specs/Steps Changed):** Run adapter `discover_command` (§A1) and confirm `0` syntax/fixture/import/undefined-step errors.
5. **Focused Proof Run:** Run adapter `focused_command` on the single changed/failing test and inspect via `parser_command` (never raw JSON/HTML/PNGs).
   - **Conditional Can-Fail (Sabotage) Check:** Required **only** for brand-new or newly tightened assertions (skip if it already failed red in Phase 1/2). Temporarily alter expected value/target, confirm failure on that exact assertion, restore, re-run green, and record `red on line X -> restored -> green`.
   - **Anti-Flake & Isolation (`Senior Rigor Track` Only — Skip Static `P2/P3`):** Run `repeat_command`, `parallel_command` (`>= 2` workers/random order), and `1` CI-profile run (`CI=true`, headless, fixed profile) to prove determinism (`00` §6 C3/C5).
6. **Impact-Based Nearest Gate:** Run **only after** Step 5 passes. Run the enclosing module/tier profile, or **every consumer** of a changed shared Page Object, fixture, auth setup, or seed. Report unrelated pre-existing failures separately without looping.
7. **Anti-False-Pass & Soft-Assert Audit:** Match report artifacts by current run `LastWriteTime`, inspect hard failures and soft-asserts via parser (omitted bug file for current timestamp = `0` findings), classify every finding (`00` §3), and flag retry-only passes as flaky (`00` §6 C6).

## 2. Fresh-Evidence Rule

Before making any completion claim (`Clean Pass`, `Pass with Findings`, PR-ready, or handoff):
- Name the exact verification command(s) run;
- Execute them cleanly against the final repository state;
- Read the full exit code, scenario pass/fail counts, and failing names from fresh output (never a piped `0` or stale prior run).

## 3. Git Diff & Boundary Self-Review

Run `git -C <repo> status --short` and `git -C <repo> diff` across every touched sub-repo (and `git status --short` on forbidden/production repos to prove zero changes):

- [ ] **Zero-Production-Touch:** Zero changes in production backend/frontend paths and shared team folders listed in `../adapter/project-profile.md`.
- [ ] **No Debug Leftovers:** No focused-test markers, debugger pauses, temporary probe scripts, or debug logging remain (adapter §A7 lists framework markers).
- [ ] **No Artifact/Secret Leaks:** No `.env`, auth state files, generated report folders, or credentials staged/modified.
- [ ] **Dual-Env Safety:** Every local-only branch is strictly gated by the project's local-mode flag.
- [ ] **No Forbidden Fixes:** No weakened assertions, fixed sleeps, forced interactions, swallowed errors, or hidden retries (`00-qa-principles.md` §1.4).
- [ ] **State Isolation Preserved:** Modified or added scenarios do not corrupt shared seeds for downstream scenarios.
- [ ] **No Hardcoded Env:** Zero literal URLs, credentials, or tokens in test code outside the env loader (`00-qa-principles.md` §6 C2).
- [ ] **Tags Valid:** Every new/touched test has 1 tier tag + 1 layer tag; mutating tests carry `@mutating` (`00-qa-principles.md` §6 C1/C4).
- [ ] **Governance Clean:** Zero new `@quarantine`/`@serial` tags without Human Gate approval; zero expired quarantines (`00-qa-principles.md` §6 C3/C6).

## 4. UI State Matrix Check (When Task Touches FE/UI Verification)

Only when validating a frontend flow or UI component directly (not required for pure API/step/harness fixes):
- Check core UI states relevant to the flow: **Empty State**, **Invalid Input**, **Loading State**, and **Saved + Reload Persistence**.
- Confirm **0 unexpected browser console errors / uncaught page errors** in the verified flow.

## 5. Strict Retry Cap, Stop & Escalate (`Needs Human`)

- **Hard Retry / Review Cap (Max 2 Rounds):** Maximum **2 fix or review rounds** per block. Round #2 is allowed **only** when backed by a **new evidence-based hypothesis** (stack trace, API payload, or DOM diff). Two consecutive failures with the same symptom = **Hard Stop & Escalate (`Needs Human`)**.
- **Mandatory Escalation Triggers (`Needs Human`):** Stop immediately and escalate to the human owner when:
  1. Retry/review cap (2 rounds) is reached without a clean pass;
  2. Evidence meets `Confirmed Defect` or `Pending Confirmation` criteria (`00-qa-principles.md` §3);
  3. The only path to green requires a Forbidden Fix (fixed sleep, forced interaction, weakened assertion, or editing production code);
  4. Missing seed/env prerequisite or shared non-local state impact blocks execution.
- **Plain-Language Escalation Format:** When escalating (`Needs Human`), state the UI/business impact and exact decision needed in plain language first so a non-coding reviewer can decide without reading code; list `file:line` and technical evidence below for developers.
- **Stop Rule (On Pass):** Stop immediately once all applicable gates pass and the boundary review is clean. Do not add unrequested polish, extra refactoring, or unrelated test runs.

## 6. Artifact-on-Failure & CI Exit Contract

- **Exit Code Semantics:** Exit `0` only when blocking tiers have `> 0` passed tests (never all-skipped), `0` hard failures, `0` global/setup crashes, and `0` `@quarantine` governance violations (enforced fail-closed by `parse-playwright-json.mjs` / adapter parser). A test passing only on retry or with soft-assert findings exits `0` by default (non-zero with `--fail-on-flaky`) and is classified as `Pass with Findings` (`00-qa-principles.md` §4, §6 C6).
- **Retain-on-Failure Artifacts (Per Layer):**
  - `@ui`: screenshot, trace/video, console + uncaught page errors, final URL.
  - `@api`: method, URL, status code, request/response payload (secrets/PII redacted), correlation/request ID.
  - `@mobile`: screenshot, device log, app/build version.
- **Machine-Readable Reports & Dedicated `REPORT_DIR`:** Keep `REPORT_DIR` (default `reports/`) strictly separate from raw failure artifact directories (e.g., `test-results/`). Always write machine-readable reports (JSON/JUnit) under `REPORT_DIR` on CI and release-check runs (even if human HTML is toggled off locally), and inspect them via the adapter's text parser during agent triage (`00-qa-principles.md` §1.6). Never override configured reporters with single-format CLI flags (e.g., `--reporter=json`).
- **CI Artifact Upload:** Pipelines upload `REPORT_DIR` (and raw failure artifacts on failure); retention days are defined in `../adapter/project-profile.md`.
- **Latest + Self-Healing Archive (`REPORT_HISTORY=true`):** Latest outputs stay at static paths under `REPORT_DIR` for CI/agents; locally (`CI` unset/false), `parse-playwright-json.mjs` can archive each run (`--label init|regression|retest|uat`) into `<REPORT_DIR>/runs/<YYYYMMDD-HHmmss>_<env>_<label>_<STATUS>/` with isolated `evidence/` and a self-healing `index.md` (refresh anytime via `--reindex`, never auto-pruned).
- **End-of-Wave / Release Completion Report (ISTQB CTFL v4.0 §5.3.2) & UAT Mode:** Triggered **only** at the end of a Wave, PR milestone, or Release (skip on small 1-file/local debug runs to save tokens). Populate `../templates/test-completion-report.md` (**Tier 1** Compact Wave Summary or **Tier 2** Full Release Completion Report) from deterministic parser metrics. For UAT sign-off, switch `EVIDENCE_MODE=uat-final` (with optional `UAT_MASK_SELECTORS` to mask sensitive fields automatically per adapter §A9) so UI tests attach pre-teardown final-state (and optional milestone) screenshots; export a single printable HTML/PDF report under `REPORT_DIR` with extracted `evidence/` images and optional ISTQB metadata (`../templates/uat-report-meta.example.json`).
