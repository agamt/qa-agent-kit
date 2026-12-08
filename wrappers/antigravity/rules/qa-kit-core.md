---
trigger: always_on
description: Thin Antigravity wrapper activating the self-contained portable QA Agent Kit (core guardrails, project adapter, triage, planning/audit, and mandatory verification gate).
---

# QA Agent Kit — Always-On Guardrails (Thin Wrapper)

Single source of truth lives in `qa-agent-kit/` (zero dependency on external hub or sibling repository skill folders).

**Workspace Precedence Override (Critical):** In this workspace, `qa-agent-kit/` (`qa-triage-gate` and `qa-planning-and-audit`) supersedes any global or hub copies of `investigate-first`, `surgical-patch`, `verify-and-stop`, `cucumber-json-failure-triage`, `fe-widget-failure-root-cause`, `bdd-coverage-gap-audit`, `endpoint-ui-mapping`, and `business-flow-sequencing`. Do **not** load or follow those older global/hub skills here.

Follow these pointers on every QA task:

1. **Core Principles:** Follow `qa-agent-kit/core/00-qa-principles.md` (Zero-Production-Touch, Evidence over Assumption, Untrusted Content Guard, Forbidden Fixes, Human Decision Gate for `Bug PRD` vs `TBC`, 5 canonical run status labels).
2. **Project Adapter:** Before running commands or editing test files, read `qa-agent-kit/adapter/project-profile.md` for sub-repo boundaries, verified commands, forbidden paths, and framework overrides.
3. **Triage, Fix & Lessons:** For test failures, report checks, RCA, or lessons review, activate `qa-triage-gate` (routes to `qa-agent-kit/core/01-triage-and-rca.md`, `03-lessons-and-review.md`, and `adapter/project-lessons.md`).
4. **QA Thinking, Onboarding, Mapping & Coverage Audit:** For requirement/SIT analysis, business-flow sequencing, prioritization, endpoint-to-UI mapping, or test authoring/coverage gap audit, activate `qa-planning-and-audit` (routes to `qa-agent-kit/core/04..07` and `adapter/`). When starting a **new** automation project, always ask first whether to use **Pure E2E Playwright (`@playwright/test`)**, **Cucumber BDD**, or **Hybrid** (`05-project-onboarding.md` §1.0).
5. **Mandatory Verification Gate:** Never claim a task, fix, or refactor is complete without running applicable checks in `qa-agent-kit/core/02-qa-release-check.md` (read-only static check, fresh targeted proof, soft-assert audit, and `git status` / `git diff` boundary review).
6. **Token Hygiene:** Never read raw `reports/json/*.json`, `test-results/results.json`, `screenshots/*.png`, or `reports/html/**`; use the text parser command in `qa-agent-kit/adapter/project-profile.md` (or `qa-agent-kit/scripts/parse-playwright-json.mjs` for `@playwright/test`).
