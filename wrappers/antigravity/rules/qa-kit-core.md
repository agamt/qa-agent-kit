---
trigger: always_on
description: Thin Antigravity wrapper activating the self-contained portable QA Agent Kit (core guardrails, project adapter, triage, planning/audit, and mandatory verification gate).
---

# QA Agent Kit — Always-On Guardrails (Thin Wrapper)

Single source of truth lives in `qa-agent-kit/` (zero dependency on external hub or sibling repository skill folders).

**Workspace Precedence Override (Critical):** In this workspace, `qa-agent-kit/` (`qa-triage-gate` and `qa-planning-and-audit`) supersedes any global or hub copies of `investigate-first`, `surgical-patch`, `verify-and-stop`, `cucumber-json-failure-triage`, `fe-widget-failure-root-cause`, `bdd-coverage-gap-audit`, `endpoint-ui-mapping`, and `business-flow-sequencing`. Do **not** load or follow those older global/hub skills here.

Follow these pointers on every QA task:

1. **Core Principles:** Follow `qa-agent-kit/core/00-qa-principles.md` (Zero-Production-Touch, Evidence over Assumption, Untrusted Content Guard, Forbidden Fixes, Defect Confirmation Gate for `Confirmed Defect` vs `Pending Confirmation`, 5 canonical run status labels).
2. **Project Adapter:** Before running commands or editing test files, read `qa-agent-kit/adapter/project-profile.md` for sub-repo boundaries, verified commands, forbidden paths, and framework overrides.
3. **Triage, Fix & Lessons:** For test failures, report checks, RCA, or lessons review, activate `qa-triage-gate` (routes to `qa-agent-kit/core/01-triage-and-rca.md`, `03-lessons-and-review.md`, and `adapter/project-lessons.md`).
4. **QA Thinking, Onboarding, Mapping & Coverage Audit:** For requirement/SIT analysis, business-flow sequencing, prioritization, endpoint-to-UI mapping, or test authoring/coverage gap audit, activate `qa-planning-and-audit` (routes to `qa-agent-kit/core/04..07` and `adapter/`). When starting a new automation project, run the Stack Gate first (layers -> framework -> Playwright runner mode) per `05-project-onboarding.md` §1.0.
5. **Mandatory Verification Gate:** Never claim a task, fix, or refactor is complete without running applicable checks in `qa-agent-kit/core/02-qa-release-check.md` (read-only static check, fresh targeted proof, soft-assert audit, and `git status` / `git diff` boundary review).
6. **Token Hygiene:** Never read raw `reports/results.json`, `reports/json/*.json`, `reports/html/**`, `test-results/**`, or `screenshots/*.png`; use the text parser command in `qa-agent-kit/adapter/project-profile.md` (or `qa-agent-kit/scripts/parse-playwright-json.mjs` for `@playwright/test`).
7. **Batch-First Execution:** On cold start, run `node qa-agent-kit/scripts/qa-snapshot.mjs` once before repeated `ls`/`grep` calls. Batch independent reads/searches in parallel in one turn, combine multi-hunk edits to the same file, and run `node qa-agent-kit/scripts/run-qa-checks.mjs --fail-fast --check-forbidden --check-traceability` during verification.
8. **Orchestrator & Wave Hygiene:** Keep **Plan/Triage** separate from **Execute** (plan concisely first, then execute mechanically with max 2 retries per error). **1 Wave = 1 chat session** (run `session-handoff` + fresh chat before starting a new wave). **Model Hint:** Standalone `Hydrogen` for mechanical selector/1-file fixes; `Orchestrator` for normal feature/wave execution; Standalone `Neon` for deep multi-file RCA or coverage audits.
9. **CI-First Default:** Every new/touched test follows `qa-agent-kit/core/00-qa-principles.md` §6 (1 tier + 1 layer tag, env-only config, atomic/parallel, fixed profile, no fixed sleeps); `@quarantine` / `@serial` require Human Gate; framework syntax comes from the adapter declared in `adapter/project-profile.md`.
10. **1-to-1 Scenario Contract & `/qa-grill`:** Mirror `scenarios/<domain>-<feature>.md` (template: `qa-agent-kit/templates/scenario-spec.md`) 1-to-1 with `tests/<layer>/<domain>-<feature>.<ext>` (or `.feature`) using identical Scenario IDs (`core/06` §0.1; no `wave*` filenames). For pre-code scenario grilling or post-pass cross-model audit, activate `qa-grill` (`core/09-qa-grill.md`, strictly read-only until Human Gate).
