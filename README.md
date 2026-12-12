# QA Agent Kit (v0.3.0 — CI-First, Framework-Agnostic)

QA Agent Kit is a portable Markdown playbook for end-to-end QA work with AI coding tools. It runs on Antigravity, Kiro, Cursor, Claude Code, and OpenCode without external hub skills or sibling repo dependencies.

## Architecture Overview

The kit splits generic QA rules from project-specific settings so you can copy `core/` unchanged into any repository.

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

- `00-qa-principles.md` — Defines core guardrails, Untrusted Content Guard, model routing, Defect Confirmation Gate (`Confirmed Defect` vs `Pending Confirmation`), 5 status labels, and CI-First rules (§6).
- `01-triage-and-rca.md` — Runs token-lean failure triage (`CAT-1..6`), evidence-ranked RCA, narrowest-layer fixes, and safe reverts for dirty files.
- `02-qa-release-check.md` — Enforces the release verification gate: static checks, fresh proof, conditional can-fail checks, soft-assert audit, `git diff` review, and CI exit rules (§6).
- `03-lessons-and-review.md` — Maintains the rolling lessons log, periodic promotion/pruning workflow, and gitignored `evals/` seed guidance.
- `04-core-qa-thinking.md` — Guides requirement and edge-case analysis, 5-Tier dependency sequencing, `P0–P3` prioritization (Waves 1–4), `S1–S4` risk severity, and CI tier layering (§6).
- `05-project-onboarding.md` — Runs read-only Phase 0 discovery (Stack Gate `Q1–Q3`), defines the Framework Adapter Contract (§3), and maps API endpoints to UI screens.
- `06-test-authoring-and-audit.md` — Runs 5-Layer coverage audits, atomic coverage ordering, portable determinism rules, and 3-Pattern Test Data Isolation (§4).
- `07-script-first-browser-runner.md` — Defines script-first browser discovery, `flow.json` DSL, `probe` checks, `waitForResponse`, PII redaction, inline auth, and 1x retry rules.
- `08-clear-docs-and-code-explainer.md` — Formats clear technical docs (60% ASD-STE100 + 40% Humanizer + Mermaid) and diagram-first code explanations for non-developers.

### Portable Scripts: `scripts/` (Zero External Dependencies)

- `scripts/capture-flow.mjs` — Runs Playwright discovery (`--discover`) and flow scripts (`--flow`) with isolated `<out>/<runId>/` outputs, `probe`, diffs, network/console logs, and PII masking.
- `scripts/parse-playwright-json.mjs` — Parses `@playwright/test --reporter=json` into compact text, capturing retries, flaky runs, and all `expect.soft` errors.
- `scripts/qa-snapshot.mjs` — Prints a compact workspace snapshot (branch, directories, test counts, npm scripts, adapter status) in one turn.
- `scripts/run-qa-checks.mjs` — Batches static checks or dry-runs in one command, collapsing passing checks and folding long failures.
- `scripts/sync-wrappers.mjs` — Syncs `wrappers/antigravity/` to `.agents/` and checks SHA-256 parity with `--check`.

### Templates & Framework Adapters: `templates/`

- `templates/adapters/playwright.md` — Provides syntax-only Playwright rules (`A1–A11`) for Track A (`@playwright/test`) and Track B (Cucumber BDD).
- `templates/project-profile.playwright-test.md` — Starter `adapter/project-profile.md` for pure `@playwright/test` suites.
- `templates/project-profile.cucumber-bdd.md` — Starter `adapter/project-profile.md` for Playwright + Cucumber BDD suites.
- `templates/project-lessons.md` — Empty starter for Layer 2 parity gaps and rolling lessons.
- `templates/.env.example` — Starter environment file (`BASE_URL`, `BROWSER`, `HEADLESS`, `TEST_USERNAME`, `TEST_PASSWORD`).

### Layer 2: `adapter/` (Project-Specific Overlay, Gitignored by Default)

Keep these exact `project-*.md` filenames locally per workspace so wrapper paths never change:

- `project-profile.md` — Stores repo boundaries, verified commands, server controls, and framework overrides.
- `project-lessons.md` — Tracks local-vs-dev parity gaps, runtime/DOM pitfalls, and rolling lessons.
- `project-domain-map.md` — Maps the project's dependency order, value chains, priority waves, and optional `endpoint-ui-map/` links.
- `project-testing-patterns.md` — Holds concrete UI rules and anti-shallow patterns with a heading-only Quick Index at the top.

### Thin Tool Wrappers: `wrappers/antigravity/` (SSOT -> `.agents/`)

- `wrappers/antigravity/rules/qa-kit-core.md` — Always-on guardrail, workspace precedence override, and router.
- `wrappers/antigravity/skills/qa-triage-gate/SKILL.md` — On-demand wrapper for `core/01..03`.
- `wrappers/antigravity/skills/qa-planning-and-audit/SKILL.md` — On-demand wrapper for `core/04..07`.
- `wrappers/antigravity/skills/clear-docs-and-code-explainer/SKILL.md` — On-demand wrapper for `core/08`.

## Reusing in a New Project

1. Copy or clone `core/`, `scripts/`, `templates/`, `wrappers/`, and `.gitignore` into your target workspace.
2. Run Phase 0 discovery (`core/05-project-onboarding.md`) and answer the Stack Gate in order (`Q1` layers -> `Q2` framework -> `Q3` Playwright track).
3. Seed `adapter/project-profile.md` and `adapter/project-lessons.md` from `templates/`. Add `project-domain-map.md` and `project-testing-patterns.md` as your suite grows.
4. On Antigravity, run `node qa-agent-kit/scripts/sync-wrappers.mjs` to install `.agents/` wrappers, and verify parity anytime with `--check`.

Keep `adapter/`, `evals/`, `.auth/`, and `capture-output/` gitignored (already configured in `qa-agent-kit/.gitignore`). Static endpoint mapping (`map-endpoints.mjs`) remains an optional per-project script.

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
| Script-first browser runner concept | `O(1)` 2-tier discovery, `flow.json` DSL, 1x retry | `core/07-script-first-browser-runner.md` & `scripts/capture-flow.mjs` |
| `IDEAS-senior-qa-rigor.md` (`100x-engineer-skill` adaptation) | Tiered rigor (`Fast` vs `Senior Rigor`), Pre-Code Atomic Contract, Retry Cap = 2, Stop & Escalate (`Needs Human`), Can-Fail/Anti-Flake proof | `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/06-test-authoring-and-audit.md`, `templates/project-profile.*.md` |
| `Self-Improving-Missed-Cases-Loop` | `Missed-Case` rolling-log category, anti-PII hygiene, `project-lessons.md` pre-read in planning, concrete repro spec, token-lean 1-pass Adversarial Review, risk-based model hints | `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/03-lessons-and-review.md`, `core/06-test-authoring-and-audit.md`, `templates/project-lessons.md`, `wrappers/antigravity/skills/qa-planning-and-audit/SKILL.md` |

- External inspirations: *Antigravity Agentic Engineering SOP* (Phase 0–8) and *Stanford AI Index Report 2026* Ch. 2 §2.6 (noting that agents still fail roughly one in three attempts on structured benchmarks and that WebArena and τ-bench grade final states rather than action traces).

---

## Notation & Glossary

- **`§` (Section sign):** Shorthand for "Section" when cross-referencing a document (e.g., `§3` = Section 3, `§6` = Section 6).
- **`P0–P3` (Priority):** Automation priority tiers (`P0` Critical, `P1` High, `P2` Medium, `P3` Low), mapped to execution Waves 1–4 in `core/04-core-qa-thinking.md` §3.
- **`S1–S4` (Severity):** Risk and defect severity levels (`S1` Critical/Blocker, `S2` High, `S3` Medium, `S4` Low), kept separate from priority in `core/04-core-qa-thinking.md` §4.
- **`Q1–Q3` (Stack Gate Questions):** Ordered Phase 0 onboarding questions — `Q1` target layers (UI/API/Mobile), `Q2` framework, `Q3` Playwright track (`core/05-project-onboarding.md` §1).
- **`C1–C7` (CI-First Contract Rules):** Numbered CI-First execution rules in `core/00-qa-principles.md` §6.
- **`CAT-1..6` (Failure Categories):** Triage classification buckets for test failures in `core/01-triage-and-rca.md` §2.
- **`A1–A11` (Adapter Rules):** Numbered framework-specific syntax rules in `templates/adapters/playwright.md`.
- **`SSOT` / `RCA`:** *Single Source of Truth* (canonical file synced downstream) / *Root Cause Analysis* (evidence-based failure investigation).
- **`PO` / `PII` / `DSL` / `ORM`:** *Product Owner* / *Personally Identifiable Information* / *Domain-Specific Language* / *Object-Relational Mapping*.
