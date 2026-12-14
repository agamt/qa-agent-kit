# QA Agent Kit (v0.3.0)

**Would you ship if every test was skipped?**

A release report says **Ready to Ship**. The only scheduled test was skipped. No test failed, but this run provides no evidence that the feature worked.

QA Agent Kit marks this run as **Fail** and flags the conflicting recommendation for human review. The next question is why the test never ran.

[See the automated test behind this example](scripts/__tests__/tas-scripts.test.mjs#L941)

The kit helps QA teams plan tests, investigate failures, and review release evidence with an AI assistant. Its Node.js tools read test reports from Playwright and Cucumber, while `core/` stays framework-agnostic and `wrappers/antigravity/` provides thin workspace wrappers.

**What the tools check**

- A scenario document has no matching test file. The traceability check (`run-qa-checks.mjs`) reports the gap.
- Regression tests passed, but every `@smoke` test was skipped. By default, the [parser](scripts/parse-playwright-json.mjs#L400) marks the run as `Fail` when the smoke tier is present and none of its tests passed. If one passes, another skipped smoke test alone does not trigger this rule.
- A release recommendation says **Ready to Ship** while the test run failed or skipped everything. The HTML report (`render-uat-html.mjs`) highlights `CONFLICT` and `Human Review Required`.

**Where judgment matters**

A reviewer checks whether the test covers the business outcome and investigates failures in the product, the test or its setup. The assistant leaves production code untouched during triage. Before recording a `Confirmed Defect`, it must rule out local setup and mock issues, identify the responsible production code and confirm the business rule.

[Read the QA principles in English](core/00-qa-principles.md) · [Open the practical guide in Indonesian](HOW-TO-USE.md)

---

## Quick start

Use Git and Node.js. The kit's `.gitignore` only applies inside `qa-agent-kit/`. Add any missing patterns to the project's own `.gitignore` before setup. Keep `.env.example` free of secrets and available to the team.

```gitignore
.env
.auth/
evals/
reports/
test-results/
capture-output/
```

1. Place `core/`, `scripts/`, `templates/`, `wrappers/`, and `.gitignore` inside a `qa-agent-kit/` folder at your project root so the commands below match your layout (skip `pilot/` and any internal `.git` folder):
   ```text
   your-project/
   ├── qa-agent-kit/
   │   ├── core/
   │   ├── scripts/
   │   ├── templates/
   │   ├── wrappers/
   │   └── .gitignore
   └── tests/
   ```
2. On Antigravity, run from `your-project/` to sync wrappers and verify parity:
   ```powershell
   node qa-agent-kit/scripts/sync-wrappers.mjs
   node qa-agent-kit/scripts/sync-wrappers.mjs --check
   ```
3. Ask the assistant to follow [Phase 0](core/05-project-onboarding.md). For a new suite, choose what to test and which framework to use. If you choose Playwright, select the test runner, Cucumber or both. The assistant prepares the profile and lessons in `qa-agent-kit/adapter/` and the environment files in the test directory.
4. Before entering credentials, check the actual environment file. Replace `.env` with `tests/.env` in both commands if needed.

   ```sh
   git ls-files -- .env
   git check-ignore -v -- .env
   ```

   The first command should print nothing. The second should show a matching ignore rule. If Git tracks the file or the rule is missing or negated, resolve that before adding credentials.
5. Run `node qa-agent-kit/scripts/qa-snapshot.mjs` and look for `Adapter profile: present`. This confirms the file exists. Review its commands and project boundaries before running tests.

## From a scenario to a release decision

1. **Explore.** Read the requirements. For a live page, install Playwright in the project and run `node qa-agent-kit/scripts/ui-scout.mjs --discover "<url>"`.
2. **Plan.** Record expected outcomes in `scenarios/<domain>-<feature>.md`. Separate test priority (`P0–P3`) from impact (`S1–S4`). Review the scenarios with `/qa-grill` Mode 1 before coding.
3. **Write and run tests.** Reuse scenario IDs in the tests. Give each test independent data and check the business outcome.
4. **Investigate failures.** Read the report summary, identify the cause and fix only the affected test layer when authorized. Stop after two failed attempts with the same symptom.
5. **Verify.** Follow the [release checks](core/02-qa-release-check.md). After tests pass, open a fresh chat with a different model and run `/qa-grill <domain>-<feature>` in Mode 2 to look for tests that could pass despite a defect.

## Concrete Output Example (`ui-scout.mjs`)

With Playwright installed, `ui-scout.mjs` captures page controls, API calls and errors in `_map.json`. The example below shows an Apply button and a successful request to `/api/reports`.

To compare saved captures, run `node qa-agent-kit/scripts/ui-scout.mjs --diff base.json curr.json`. The comparison separates data changes (such as row counts) from structural changes (such as missing buttons). Check the requirements before deciding whether a change is a regression.

```json
{
  "schemaVersion": 2,
  "meta": {"complete": true, "truncated": false, "reasons": []},
  "ui": {
    "interactive": [{"role":"button","name":"Apply","loc":"#apply","locStatus":"usable","disabled":false}],
    "data": {"tables":[],"lists":[]}, "feedback":[], "modals":[]
  },
  "net": [{"method":"GET","path":"/api/reports","st":200,"step":1}],
  "err": []
}
```

---

## Architecture Overview

The kit separates generic QA playbooks from project-specific settings so you copy `core/`, `scripts/`, `templates/`, and `wrappers/` unchanged into any repository.

```mermaid
flowchart LR
  T["templates/ (Starters & Adapters)"] --> A["adapter/ (Layer 2: Local Overlay)"]
  C["core/ (Layer 1: 9 Portable Playbooks)"] --> R["AI Agent QA Run"]
  S["scripts/ (Local tools)"] --> R
  A --> R
  W["wrappers/antigravity/ (SSOT)"] --> Y["sync-wrappers.mjs"]
  Y --> G[".agents/ (Workspace Wrappers)"]
  G --> R
```

### Layer 1: `core/` (Project-Agnostic, 9 Modules)

Copy `core/` unchanged into any new project:

- [00 · QA principles](core/00-qa-principles.md) defines when to confirm a defect, how to report results and when to ask for human review.
- [01 · Failure analysis](core/01-triage-and-rca.md) distinguishes product defects from problems in tests or the environment.
- [02 · Release checks](core/02-qa-release-check.md) lists the evidence needed before reporting a result.
- [03 · Lessons](core/03-lessons-and-review.md) explains which findings to keep for future runs.
- [04 · Test planning](core/04-core-qa-thinking.md) covers boundary values, decisions, state changes and risk.
- [05 · Project setup](core/05-project-onboarding.md) maps framework-specific commands to the shared workflow.
- [06 · Test design](core/06-test-authoring-and-audit.md) covers independent test data, meaningful checks and gaps in coverage.
- [07 · Browser exploration](core/07-script-first-browser-runner.md) explains how to capture and compare pages and protect sensitive data.
- [09 · Independent review](core/09-qa-grill.md) guides read-only reviews of scenarios before coding and tests after they pass.

### Scripts and prerequisites

Reporting and project checks run with Node.js. Browser capture and the full `node --test` suite also need Playwright and Chromium. If Playwright is installed in another project, set `PW_ROOT` to that project's root for the current session.

- `scripts/ui-scout.mjs` — Runs Playwright discovery (`--discover` -> `_map.json`), batch flows (`--flow` -> `dumpMap` / `_delta.json`), local map diffing (`--diff`), `probe`, Level 3 `--export-state`, and PII redaction in isolated `<out>/<runId>/` folders.
- `scripts/parse-playwright-json.mjs` — Fail-closed Dual-Track parser (Playwright JSON & Cucumber JSON) emitting compact Markdown (exits `1` on `Fail`, `0` tests, global errors, or expired/invalid `@quarantine`, plus `--fail-on-flaky` and soft-assert detection).
- `scripts/render-uat-html.mjs` — Optional printable UAT HTML/PDF exporter (`--html`, `--meta`) extracting masked screenshots into `reports/evidence/`.
- `scripts/qa-snapshot.mjs` — Prints a compact polyglot workspace snapshot (branch, manifests/scripts, test counts, adapter status) in one turn.
- `scripts/run-qa-checks.mjs` — Batches static checks, `--check-forbidden` (sleeps, `force: true`, `.only`, untracked skips, empty `catch`), and `--check-traceability` (Scenario ID parity) in one command.
- `scripts/sync-wrappers.mjs` — Syncs `wrappers/antigravity/` to `.agents/` (CRLF-normalized) and checks SHA-256 parity with `--check`.
- `scripts/__tests__/tas-scripts.test.mjs` — Zero-dependency `node:test` self-test suite verifying TAS scripts (`node --test`).

### Templates & Framework Adapters: `templates/`

- `templates/adapters/playwright.md` — Provides syntax-only Playwright rules (`A1–A12`) for Track A (`@playwright/test`) and Track B (Cucumber BDD).
- `templates/project-profile.playwright-test.md` — Starter `adapter/project-profile.md` for pure `@playwright/test` suites.
- `templates/project-profile.cucumber-bdd.md` — Starter `adapter/project-profile.md` for Playwright + Cucumber BDD suites.
- `templates/project-lessons.md` — Empty starter for Layer 2 parity gaps and rolling lessons.
- `templates/scenario-spec.md` — 2-layer starter for `scenarios/<domain>-<feature>.md` (8–12 node Mermaid overview + structured text contract per Scenario ID).
- `templates/test-completion-report.md` — Two-tier test completion report template (Compact Wave Summary + Full Release Completion Report, Zero-PII, UAT HTML/PDF workflow).
- `templates/uat-report-meta.example.json` — Starter JSON metadata for `--meta` (Executive Summary, Scope, Unresolved Defects `Confirmed`/`Pending`, Residual Risks `S1–S4`, `Can-Fail` proof, and UAT Sign-Off).
- `templates/optional-skills/clear-docs-and-code-explainer.md` — Optional non-CI documentation & code explainer playbook.
- `templates/endpoint-map.config.example.json` — Optional NestJS + React SPA starter config for static endpoint-to-UI mapping.
- `templates/.env.example` — Starter environment file (`BASE_URL`, `AUTH_MODE=api`, `REPORT_DIR=reports`, `EVIDENCE_MODE=on-failure`, `UAT_MASK_SELECTORS`, `BROWSER`, `HEADLESS`).

### Layer 2: `adapter/` (Project-Specific Overlay — Committed as Team & CI SSOT)

Keep `adapter/project-*.md` (Zero-PII/Zero-Secret) tracked in Git as the team & CI SSOT (only `adapter/*.local.md` is gitignored):

- `project-profile.md` — Stores repo boundaries, verified commands, server controls, and framework overrides.
- `project-lessons.md` — Tracks local-vs-dev parity gaps, runtime/DOM pitfalls, and rolling lessons.
- `project-domain-map.md` — Maps the project's dependency order, value chains, priority waves, and optional `endpoint-ui-map/` links.
- `project-testing-patterns.md` — Holds concrete UI rules and anti-shallow patterns with a heading-only Quick Index at the top.

### Thin Tool Wrappers: `wrappers/antigravity/` (SSOT -> `.agents/`)

- `wrappers/antigravity/rules/qa-kit-core.md` — Always-on guardrail, workspace precedence override, and router.
- `wrappers/antigravity/skills/qa-triage-gate/SKILL.md` — On-demand wrapper for `core/01..03`.
- `wrappers/antigravity/skills/qa-planning-and-audit/SKILL.md` — On-demand wrapper for `core/04..07`.
- `wrappers/antigravity/skills/clear-docs-and-code-explainer/SKILL.md` — On-demand wrapper for `templates/optional-skills/clear-docs-and-code-explainer.md`.
- `wrappers/antigravity/skills/qa-grill/SKILL.md` — On-demand read-only wrapper for `core/09` (`/qa-grill` Mode 1 & Mode 2).

### Experimental · Test Patterns Gate 0

The [offline pilot](pilot/test-patterns-g0/README.md) generates test candidates from two local fixtures and checks declared scenario assertions against those candidates. Skip `pilot/` when copying the kit into a target project — it is standalone and not part of the standard workflow. Cross-model consistency is still untested.

---

## Per-run report history

For read-only analysis, use `--no-history` and omit output options such as `--html`.

Set `REPORT_HISTORY=true` in `.env` (auto-disabled when `CI=true` unless `--history` is passed) to archive each local run into `reports/runs/<YYYYMMDD-HHmmss>_<env>_<label>_<STATUS>/` with self-contained `summary.md`, `meta.json`, and isolated `uat-report.html` + `./evidence/`:

```powershell
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label init
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label regression
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label retest-BUG-12
node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --label uat --html reports/uat-report.html --meta uat-meta.json
node qa-agent-kit/scripts/parse-playwright-json.mjs --reindex
```

If you manually delete old run folders under `reports/runs/`, run `--reindex` to rebuild `reports/runs/index.md` from disk with zero broken links.

## Upgrading from v0.2 (Breaking Defaults)

- **Parallel-first execution:** Write atomic, parallel-safe tests by default. Stateful chains require `@serial`, Human Gate approval, and a documented reason in `adapter/project-profile.md`.
- **Fixed execution profile:** Lock `VIEWPORT=1366x768`, `TIMEZONE=UTC`, and `LOCALE=en-US` across local and CI runs instead of `viewport: null` or `--start-maximized`.
- **Universal environment keys:** Use framework-agnostic core keys (`TARGET_ENV`, `BASE_URL`, `API_URL`, `AUTH_MODE`, `ALLOW_MUTATION`, `TEST_RUN_ID`, `TIMEZONE`, `LOCALE`, `RETRIES`, `REPORT_*`) plus adapter keys.
- **Canonical tag taxonomy:** Tag every test with 1 tier (`@smoke` | `@critical` | `@regression`) and 1 layer (`@api` | `@ui` | `@mobile`), plus optional `@mutating`, `@serial`, or `@quarantine`.
- **Framework decoupling:** Playwright and Cucumber syntax now lives in `templates/adapters/playwright.md`. The previous version stays preserved on `origin/v0.2`.

---

## Attribution & Consolidated Concepts Registry

This table credits the source skills and concepts consolidated into `qa-agent-kit` and shows where each now lives.

| Source Skill / Concept | Scope | Destination in `qa-agent-kit` |
|---|---|---|
| `investigate-first` | Evidence-ranked RCA | `core/01-triage-and-rca.md` (Phase 2) |
| `surgical-patch` | Narrowest-layer bug fixing | `core/01-triage-and-rca.md` (Phase 3) |
| `verify-and-stop` | Fresh-evidence verification gate | `core/02-qa-release-check.md` |
| `fix-failing-test` | End-to-end failure orchestration | `core/01-triage-and-rca.md`, `core/02-qa-release-check.md`, `templates/` |
| `e2e-integration-patterns` | Dual-env parity & anti-shallow design | `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `templates/` |
| `cucumber-json-failure-triage` | Zero-screenshot JSON triage & `CAT-1..6` | `core/01-triage-and-rca.md` & `templates/` |
| `fe-widget-failure-root-cause` | Cross-layer UI/API/ORM evidence escalation | `core/01-triage-and-rca.md` |
| `fe-widget-runtime-pitfalls` | Runtime/DOM pitfall catalog structure | `templates/project-lessons.md` (Section 2) |
| `local-in-memory-parity` | Local vs dev parity troubleshooting | `templates/project-lessons.md` (Section 1) |
| `endpoint-ui-mapping` | Static 3-level API-to-UI mapping | `core/05-project-onboarding.md` |
| `business-flow-sequencing` | 5-Tier topological dependency & Wave `P0–P3` model | `core/04-core-qa-thinking.md` |
| `bdd-coverage-gap-audit` | `Confirmed Defect` 3-check gate, 5-Layer audit, Risk Severity | `core/00-qa-principles.md` (§3), `core/04-core-qa-thinking.md` (§4), `core/06-test-authoring-and-audit.md` |
| Anti-shallow testing patterns | Whole-state & state-retention assertion patterns | `core/06-test-authoring-and-audit.md` |
| Script-first browser runner & 3-Layer Knowledge Map | `O(1)` discovery (`_map.json` 4 Universal Blocks + portals), semantic `--diff` / `_delta.json`, Level 1–3 Escalation Ladder, `flow.json` DSL, 1x retry | `core/07-script-first-browser-runner.md` & `scripts/ui-scout.mjs` |
| `IDEAS-senior-qa-rigor.md` (`100x-engineer-skill` adaptation) | Tiered rigor (`Fast` vs `Senior Rigor`), Pre-Code Atomic Contract, Retry Cap = 2, Stop & Escalate (`Needs Human`), Can-Fail/Anti-Flake proof | `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/06-test-authoring-and-audit.md`, `templates/project-profile.*.md` |
| `Self-Improving-Missed-Cases-Loop` | `Missed-Case` rolling-log category, anti-PII hygiene, `project-lessons.md` pre-read in planning, concrete repro spec, token-lean 1-pass Adversarial Review, risk-based model hints | `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/03-lessons-and-review.md`, `core/06-test-authoring-and-audit.md`, `templates/project-lessons.md`, `wrappers/antigravity/skills/qa-planning-and-audit/SKILL.md` |
| `grill-me` (Matt Pocock adaptation) | Zero-dependency `/qa-grill` (Mode 1 Pre-Code Scenario Grill, Mode 2 Post-Pass Cross-Model Audit, read-only Human Gate) & 1-to-1 Scenario Contract | `core/06-test-authoring-and-audit.md` (§0.1), `core/09-qa-grill.md`, `templates/scenario-spec.md`, `wrappers/antigravity/skills/qa-grill/SKILL.md` |

- External inspirations: *Antigravity Agentic Engineering SOP* (Phase 0–8) and *Stanford AI Index Report 2026* Ch. 2 §2.6 (noting that agents still fail roughly one in three attempts on structured benchmarks and that WebArena and τ-bench grade final states rather than action traces).

---

## Notation & Glossary

- **`§` (Section sign):** Shorthand for "Section" when cross-referencing a document (e.g., `§3` = Section 3, `§6` = Section 6).
- **`M0–M3` (Model Capability Tiers):** IDE- and vendor-agnostic capability & effort hints (`M0` 0-token local scripts, `M1` Fast/Economy Worker `Low–Medium effort`, `M2` Standard/Balanced Planner `Medium effort`, `M3` Deep/Frontier Auditor/Complex Planner `High effort`; **Planner (`M2/M3`) -> Fresh Session -> Worker (`M1`)**; advisory only — defined in `core/00-qa-principles.md` §2).
- **`P0–P3` (Priority):** Automation priority tiers (`P0` Critical, `P1` High, `P2` Medium, `P3` Low), mapped to execution Waves 1–4 in `core/04-core-qa-thinking.md` §3.
- **`S1–S4` (Severity):** Risk and defect severity levels (`S1` Critical/Blocker, `S2` High, `S3` Medium, `S4` Low), kept separate from priority in `core/04-core-qa-thinking.md` §4.
- **`Q1–Q3` (Stack Gate Questions):** Ordered Phase 0 onboarding questions — `Q1` target layers (UI/API/Mobile), `Q2` framework, `Q3` Playwright track (`core/05-project-onboarding.md` §1).
- **`C1–C7` (CI-First Contract Rules):** Numbered CI-First execution rules in `core/00-qa-principles.md` §6.
- **`CAT-1..6` (Failure Categories):** Triage classification buckets for test failures in `core/01-triage-and-rca.md` §2.
- **`A1–A12` (Adapter Rules):** Numbered framework-specific syntax rules in `templates/adapters/playwright.md`.
- **`SSOT` / `RCA`:** *Single Source of Truth* (canonical file synced downstream) / *Root Cause Analysis* (evidence-based failure investigation).
- **`PO` / `PII` / `DSL` / `ORM`:** *Product Owner* / *Personally Identifiable Information* / *Domain-Specific Language* / *Object-Relational Mapping*.
