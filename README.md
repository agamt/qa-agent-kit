# QA Agent Kit (v0.3.0 — CI-First, Framework-Agnostic)

QA Agent Kit is a portable QA engineering system for AI coding agents. It has zero external npm dependencies, keeps `core/` framework-agnostic, and ships bundled Antigravity wrappers in `wrappers/antigravity/` (with portable `core/` & `scripts/` usable from any agent/CLI).

> Looking for the day-to-day operational guide and ready-to-use prompts in Bahasa Indonesia? Read [HOW-TO-USE.md](./HOW-TO-USE.md).

## Why QA Agent Kit

Unstructured AI prompting breaks down quickly on real test suites. Agents waste tokens reading 70 KB HTML dumps, guess fragile selectors, write shallow assertions that pass on broken apps, or edit production code by mistake.

QA Agent Kit solves those failure modes through four built-in engineering practices:

- **Token-lean `O(1)` browser discovery:** `capture-flow.mjs` replaces click-by-click browser loops with a single local run that emits a compact 3-Layer Knowledge Map (`_map.json`, ~2–6 KB) and local semantic diffs (`_delta.json`, `--diff`).
- **Evidence-first defect rigor:** Agents must pass a 3-check Defect Confirmation Gate (`Confirmed Defect` vs `Pending Confirmation`), prove new assertions with a Can-Fail check, and obey a Zero-Production-Touch guardrail.
- **Independent cross-model review (`/qa-grill`):** A 1-to-1 Scenario Contract pairs `scenarios/<domain>-<feature>.md` with `tests/<layer>/<domain>-<feature>.spec.ts` so a second model audits passing tests read-only for false greens and tautologies.
- **CI-first portability:** Parallel-first execution, 3-Pattern Test Data Isolation, locked execution profiles (`1366x768`, `UTC`, `en-US`), and a thin Framework Adapter keep `core/` unchanged across projects.

---

## How It Works End-to-End

Every QA task moves through a deterministic lifecycle from onboarding to release verification:

```mermaid
flowchart LR
  S1["1. Phase 0 Onboarding (Stack Gate)"] --> S2["2. Live Discovery (_map.json)"]
  S2 --> S3["3. Plan & /qa-grill Mode 1"]
  S3 --> S4["4. Author 1-to-1 Spec & Test"]
  S4 --> S5["5. Triage & RCA (CAT-1..6)"]
  S5 --> S6["6. Release Check Gate"]
  S6 --> S7["7. /qa-grill Mode 2 (Cross-Model)"]
```

1. **Onboard (`core/05`):** Run `qa-snapshot.mjs`, answer the 3-question Stack Gate (`Q1` layers -> `Q2` framework -> `Q3` Playwright track), and seed `adapter/project-profile.md` plus `.env.example`.
2. **Discover (`core/07`):** Run `capture-flow.mjs --discover "<url>"` to capture UI controls, portals (modals/toasts), tables, pagination, API JSON key schemas, and errors in one `_map.json` file.
3. **Plan & Pre-Code Grill (`core/04`, `core/06`, `core/09`):** Sequence flows by dependency tier, score risk (`S1–S4`) and priority (`P0–P3`), write `scenarios/<domain>-<feature>.md`, and run `/qa-grill` Mode 1 before coding.
4. **Author (`core/06`):** Implement isolated, parallel-safe tests matching the scenario spec IDs (`CHK-01`, `AUTH-01`) using verified selectors and anti-shallow assertions.
5. **Triage & Patch (`core/01`):** Parse failures text-only (`parse-playwright-json.mjs`), classify `CAT-1..6`, prove root cause read-only, and patch the narrowest layer within a strict 2-attempt cap.
6. **Verify (`core/02`):** Run read-only static checks, focused proof, Conditional Can-Fail checks, soft-assert audits, and `git diff` boundary reviews before reporting one of 5 canonical statuses.
7. **Audit Across Models (`core/09`):** Open a fresh chat on a different AI model and run `/qa-grill <domain>-<feature>` Mode 2 to catch shallow checks or silent skips before merge.

---

## Concrete Output Example (`capture-flow.mjs`)

Instead of feeding raw HTML, 20 KB ARIA trees, or full API payloads to an LLM, `capture-flow.mjs` extracts only testable signals into `_map.json` (and `_delta.json` when comparing states):

```json
{
  "v": 1,
  "meta": { "url": "https://app.example.com/reports/sales", "scope": "main+portals", "vp": "1366x768" },
  "ui": {
    "interactive": [
      { "role": "textbox", "name": "From Date", "type": "date", "loc": "getByLabel('From Date')", "flags": ["required"] },
      { "role": "button", "name": "Apply Filter", "loc": "getByRole('button', { name: 'Apply Filter' })" },
      { "role": "button", "name": "View", "loc": "getByRole('button', { name: 'View' })", "dup": 25 }
    ],
    "data": {
      "tables": [
        {
          "loc": "table",
          "cols": ["Order ID", "Date", "Total", "Actions"],
          "rows": 25,
          "sample": ["ORD-1024", "2026-12-01", "$142.50", "[btn:View, btn:Refund]"],
          "pager": "1-25 of 240"
        }
      ]
    },
    "feedback": [{ "kind": "alert", "in": "portal", "loc": "[role='alert']", "text": "Date range max 90 days" }]
  },
  "net": [
    { "m": "GET", "path": "/api/v1/reports/sales", "q": ["from", "to", "page"], "st": 200, "res": ["items[].id:str", "total:num"] }
  ]
}
```

When comparing two captures locally (`node qa-agent-kit/scripts/capture-flow.mjs --diff base.json curr.json`), the script separates expected **data drift** (row counts, totals) from **structure drift** (removed columns, missing buttons, API schema changes, new errors) without spending LLM tokens on comparison.

---

## Architecture Overview

The kit separates generic QA playbooks from project-specific settings so you copy `core/`, `scripts/`, `templates/`, and `wrappers/` unchanged into any repository.

```mermaid
flowchart LR
  T["templates/ (Starters & Adapters)"] --> A["adapter/ (Layer 2: Local Overlay)"]
  C["core/ (Layer 1: 9 Portable Playbooks)"] --> R["AI Agent QA Run"]
  S["scripts/ (Zero-Dep CLI Helpers)"] --> R
  A --> R
  W["wrappers/antigravity/ (SSOT)"] --> Y["sync-wrappers.mjs"]
  Y --> G[".agents/ (Workspace Wrappers)"]
  G --> R
```

### Layer 1: `core/` (Project-Agnostic, 9 Modules)

Copy `core/` unchanged into any new project:

- `00-qa-principles.md` — Defines core guardrails, Untrusted Content Guard, IDE-agnostic Model Capability Tiers (`M0–M3`), Defect Confirmation Gate (`Confirmed Defect` vs `Pending Confirmation`, plus `S2–S4` `test.fail()` CI lifecycle), 5 status labels, and CI-First rules (§6).
- `01-triage-and-rca.md` — Runs token-lean failure triage (`CAT-1..6`), evidence-ranked RCA, narrowest-layer fixes, and safe reverts for dirty files.
- `02-qa-release-check.md` — Enforces the release verification gate: static/forbidden/traceability checks, fresh proof, conditional can-fail checks, impact-based nearest gate, soft-assert audit, `git diff` review, and fail-closed CI exit rules (§6).
- `03-lessons-and-review.md` — Maintains the rolling lessons log and periodic promotion/pruning workflow.
- `04-core-qa-thinking.md` — Guides requirement and edge-case analysis (EP, BVA, Decision Table, State Transition), 5-Tier dependency sequencing, `P0–P3` prioritization (Waves 1–4), `S1–S4` risk severity, worker-scoped deltas, and CI tier layering (§6).
- `05-project-onboarding.md` — Runs read-only Phase 0 discovery (Stack Gate `Q1–Q3`), defines the Framework Adapter Contract (§3), and maps API endpoints to UI screens.
- `06-test-authoring-and-audit.md` — Runs 5-Layer coverage audits, Shift-Left `@api` vs `@ui` baseline, portable determinism rules, 3-Pattern Test Data Isolation (§4), and unified Pre-Code & Post-Draft Rigor Gate (§5).
- `07-script-first-browser-runner.md` — Defines 3-Layer Knowledge Map (`_map.json`) discovery, 4 Universal Building Blocks, semantic local diffing (`_delta.json` / `--diff`), Level 1–3 Escalation Ladder, `flow.json` DSL, `probe`, PII redaction, inline auth, and 1x retry rules.
- `09-qa-grill.md` — Runs strictly read-only `/qa-grill` per `<domain>-<feature>`: Mode 1 Pre-Code Scenario Grill and Mode 2 Post-Pass Cross-Model Audit in plain human language.

### Portable Scripts: `scripts/` (Zero External Dependencies)

- `scripts/capture-flow.mjs` — Runs Playwright discovery (`--discover` -> `_map.json`), batch flows (`--flow` -> `dumpMap` / `_delta.json`), local map diffing (`--diff`), `probe`, Level 3 `--export-state`, and PII redaction in isolated `<out>/<runId>/` folders.
- `scripts/parse-playwright-json.mjs` — Fail-closed Dual-Track parser (Playwright JSON & Cucumber JSON) emitting compact Markdown (exits `1` on `Fail`, `0` tests, global errors, or expired/invalid `@quarantine`, plus `--fail-on-flaky` and soft-assert detection).
- `scripts/render-uat-html.mjs` — Optional printable ISTQB/UAT HTML/PDF exporter (`--html`, `--meta`) extracting masked screenshots into `reports/evidence/`.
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
- `templates/test-completion-report.md` — 2-Tier ISTQB CTFL v4.0 §5.3.2 / ISO 29119-3 completion report template (Compact Wave Summary + Full Release Completion Report, Zero-PII, UAT HTML/PDF workflow).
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

---

## Quick Start (Reusing in a New Project)

1. Copy or clone `core/`, `scripts/`, `templates/`, `wrappers/`, and `.gitignore` into your target workspace.
2. On Antigravity, sync wrappers and verify parity:
   ```powershell
   node qa-agent-kit/scripts/sync-wrappers.mjs
   node qa-agent-kit/scripts/sync-wrappers.mjs --check
   ```
3. Ask your AI agent to run Phase 0 onboarding (`core/05-project-onboarding.md`) and answer the Stack Gate (`Q1` layers -> `Q2` framework -> `Q3` Playwright track). The agent seeds `adapter/project-profile.md`, `adapter/project-lessons.md`, and `.env.example`.
4. Verify orientation with `node qa-agent-kit/scripts/qa-snapshot.mjs`, then explore live screens anytime with `node qa-agent-kit/scripts/capture-flow.mjs --discover "<url>"`.

Keep `.env`, `.auth/`, `evals/`, `reports/`, `test-results/`, and `capture-output/` gitignored (already configured in `qa-agent-kit/.gitignore`). For detailed daily workflows, model routing tips, and copy-paste prompts, see [HOW-TO-USE.md](./HOW-TO-USE.md).

### Per-Run Report History (`Latest + Self-Healing Archive`)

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
| Script-first browser runner & 3-Layer Knowledge Map | `O(1)` discovery (`_map.json` 4 Universal Blocks + portals), semantic `--diff` / `_delta.json`, Level 1–3 Escalation Ladder, `flow.json` DSL, 1x retry | `core/07-script-first-browser-runner.md` & `scripts/capture-flow.mjs` |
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
