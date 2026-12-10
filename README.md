# QA Agent Kit (v0.2.1 — Self-Contained)

Portable, self-contained, tool-agnostic operating system for End-to-End Agentic QA work. Works across AI coding tools (Antigravity, Kiro, Cursor, Claude Code, OpenCode) using standard Markdown, with zero dependency on external hub skills or sibling repository skill folders.

## Architecture: 2-Layer Separation

- **Layer 1 — `core/` (Project-Agnostic, 8 Modules):** Copy this entire folder unchanged into any future project:
  - `00-qa-principles.md` — Core guardrails, Untrusted Content Guard, Model Routing, Human Decision Gate (`Bug PRD` vs `TBC`), 5 canonical status labels, anti-shallow design.
  - `01-triage-and-rca.md` — Token-lean failure triage (`CAT-1..6`), evidence-ranked RCA, narrowest-layer surgical patch, safe revert for dirty files.
  - `02-qa-release-check.md` — Deterministic final-state verification gate (read-only static check, fresh proof, conditional can-fail check, soft-assert audit, `git diff` boundary review).
  - `03-lessons-and-review.md` — Self-improving rolling log & periodic promotion/pruning protocol (plus gitignored `evals/` seed guidance).
  - `04-core-qa-thinking.md` — Requirement/SIT/edge-case analysis, 5-Tier topological dependency sequencing, 5-Factor prioritization (`P0–P3`, Waves 1–4), 4-level Risk Severity Matrix (`S1–S4`).
  - `05-project-onboarding.md` — Phase 0 read-only workspace discovery (including Hybrid guidance) and static 3-level Endpoint-to-UI mapping methodology (with optional per-project mapper script).
  - `06-test-authoring-and-audit.md` — 5-Layer coverage gap audit, canonical intra-feature order, portable anti-shallow assertion catalog, Dual-Track patterns (`@playwright/test` vs Cucumber BDD).
  - `07-script-first-browser-runner.md` — `O(1)` 2-tier script-first browser discovery, `flow.json` DSL, `probe` diagnosis, `waitForResponse` in click/type, best-effort PII redaction, inline auth, and hard 1x mechanism-correcting retry.
- **Portable Scripts (`scripts/` — Zero External Dependencies):**
  - `scripts/capture-flow.mjs` — Node + Playwright runner implementing `--discover` (`--wait-for`, `--pw-root`), `--flow`, timestamped `<out>/<runId>/` isolation, `probe`, `compareTo` line-diff + `expectContains`/`expectNotContains`, `_network.json`, `_console.json`, PII `mask`/best-effort redaction, and inline auth.
  - `scripts/parse-playwright-json.mjs` — Token-lean parser for `@playwright/test --reporter=json` (`suites` -> `specs` -> `tests` -> `results`), extracting `retries`/flaky attempts and full `results[].errors[]` for `expect.soft`.
  - `scripts/sync-wrappers.mjs` — SSOT sync and SHA-256 `--check` parity verifier between `wrappers/antigravity/` and workspace `.agents/`.
- **Starter Adapter Templates (`templates/`):**
  - `templates/project-profile.playwright-test.md` — Ready-to-copy Layer 2 starter for **Pure E2E Playwright (`@playwright/test` + POM + Fixtures)**.
  - `templates/project-profile.cucumber-bdd.md` — Ready-to-copy Layer 2 starter for **Playwright + Cucumber BDD**.
  - `templates/project-lessons.md` — Clean empty starter skeleton for Layer 2 parity gaps and rolling lessons log.
  - `templates/.env.example` — Starter `.env` template (`BASE_URL`, `BROWSER`, `HEADLESS`, `TEST_USERNAME`, `TEST_PASSWORD`) for Pure `@playwright/test` projects.
- **Layer 2 — `adapter/` (Project-Specific Overlay — Gitignored by Default):** Uniform `project-*.md` filenames generated locally per project without changing wrapper paths:
  - `project-profile.md` — Repo boundaries, verified commands, server controls, and framework overrides for the active workspace.
  - `project-lessons.md` — Active parity gaps, runtime/DOM pitfalls, and rolling lessons log.
  - `project-domain-map.md` — Active project's topological sequence, value chains, prioritization waves, and optional `endpoint-ui-map/` wiring.
  - `project-testing-patterns.md` — Active project's concrete UI rules and anti-shallow code patterns (prefaced with a heading-only Quick Index).
- **Thin Tool Wrappers (`wrappers/antigravity/` SSOT -> synced to `.agents/`):**
  - `wrappers/antigravity/rules/qa-kit-core.md` — Always-on thin guardrail, workspace precedence override, and router.
  - `wrappers/antigravity/skills/qa-triage-gate/SKILL.md` — On-demand wrapper for `core/01..03`.
  - `wrappers/antigravity/skills/qa-planning-and-audit/SKILL.md` — On-demand wrapper for `core/04..07`.

## Reusing in a New Project

1. Copy or clone `qa-agent-kit` (`core/`, `scripts/`, `templates/`, `wrappers/`, `.gitignore`) into the new workspace.
2. Run Phase 0 discovery (`core/05-project-onboarding.md`). **The agent MUST ask first whether the new project uses Pure E2E Playwright (`@playwright/test`), Playwright + Cucumber BDD, or Hybrid**, then seed `qa-agent-kit/adapter/project-profile.md` and `project-lessons.md` from `templates/`.
3. Add optional `project-domain-map.md` and `project-testing-patterns.md` inside `qa-agent-kit/adapter/` as the suite grows (keeping exact `project-*.md` filenames). Note: `adapter/` is gitignored by default so project-specific configs and lessons stay local to each workspace unless a team explicitly chooses to track them in their own project repository.
4. If using Antigravity, run `node qa-agent-kit/scripts/sync-wrappers.mjs` to install `.agents/` wrappers from `wrappers/antigravity/` (and verify anytime with `--check`).

*Note:* Static endpoint mapping (`map-endpoints.mjs`) is an optional per-project script (not bundled in `qa-agent-kit/scripts/`). Keep `adapter/`, `evals/`, `.auth/`, and `capture-output/` gitignored (already listed in `qa-agent-kit/.gitignore`).

---

## Attribution & Consolidated Concepts Registry

To respect and preserve credit for the original authors and source skills synthesized into `qa-agent-kit`, the table below records each source concept and where it now lives.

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
| `bdd-coverage-gap-audit` | `Bug PRD` 3-check gate, 5-Layer audit, Risk Severity | `core/00-qa-principles.md` (§3), `core/04-core-qa-thinking.md` (§4), `core/06-test-authoring-and-audit.md` |
| Anti-shallow testing patterns | Whole-state & state-retention assertion patterns | `core/06-test-authoring-and-audit.md` |
| Script-first browser runner concept | `O(1)` 2-tier discovery, `flow.json` DSL, 1x retry | `core/07-script-first-browser-runner.md` & `scripts/capture-flow.mjs` |
| `IDEAS-senior-qa-rigor.md` (`100x-engineer-skill` adaptation) | Tiered rigor (`Fast` vs `Senior Rigor`), Pre-Code Atomic Contract, Retry Cap = 2, Stop & Escalate (`Needs Human`), Can-Fail/Anti-Flake proof | `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/06-test-authoring-and-audit.md`, `templates/project-profile.*.md` |
| `Self-Improving-Missed-Cases-Loop` | `Missed-Case` rolling-log category, anti-PII hygiene, `project-lessons.md` pre-read in planning, concrete repro spec, token-lean 1-pass Adversarial Review, risk-based model hints | `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/03-lessons-and-review.md`, `core/06-test-authoring-and-audit.md`, `templates/project-lessons.md`, `wrappers/antigravity/skills/qa-planning-and-audit/SKILL.md` |

- External inspirations: *Antigravity Agentic Engineering SOP* (Phase 0–8) & *Stanford AI Index Report 2026* Ch. 2 §2.6 (empirical observations that agents still fail roughly one in three attempts on structured benchmarks and that WebArena and τ-bench grade resulting final states rather than action traces).
