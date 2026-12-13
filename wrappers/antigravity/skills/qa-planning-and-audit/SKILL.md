---
name: qa-planning-and-audit
description: >-
  Thin Antigravity wrapper routing End-to-End QA Thinking (requirement/SIT/edge-case analysis,
  5-tier topological business-flow sequencing, 5-factor P0-P3 prioritization, risk severity matrix),
  Phase 0 project onboarding, static endpoint-to-UI mapping, and 5-layer test authoring /
  coverage gap audit to the self-contained qa-agent-kit/ templates.
---

# QA Planning, Onboarding & Coverage Audit (Thin Antigravity Wrapper)

All rules and procedures live in the self-contained `qa-agent-kit/` directory (zero dependency on external hub or sibling repository skill folders).

> **Strict Lazy-Loading (Token Guard):** Read `qa-agent-kit/core/00-qa-principles.md` + `qa-agent-kit/adapter/project-profile.md`, then load **ONLY** the single numbered `core/` module required for the active sub-task below — **never** preload `04`, `05`, `06`, and `07` together in one turn.

> **Sequential Phase Order (1 Module per Turn on New / Black-Box Work):** `(1) Adapter missing? -> core/05 (Phase 0 Stack Gate)` -> `(2) Live UI / multi-step wizard unmapped? -> core/07 (--discover then Level 2 --flow; tag [UNEXPLORED])` -> `(3) Readiness & Scoring -> core/04 (block Automatable Now on [UNEXPLORED]; separate P0–P3 & S1–S4)` -> `(4) Spec-Before-Code -> core/06 (write scenarios/<domain>-<feature>.md + offer /qa-grill Mode 1 BEFORE test code)` -> `(5) Final Gate -> core/02`.

Route by task:

1. **Always start with:** `qa-agent-kit/core/00-qa-principles.md`, `qa-agent-kit/adapter/project-profile.md`, and `qa-agent-kit/adapter/project-lessons.md` (especially `Missed-Case` and runtime pitfalls before designing scenarios).
2. **Requirement/SIT Analysis, Flow Sequencing & Prioritization (`P0–P3` / Waves 1–4, Risk Severity `S1–S4`):** Execute `qa-agent-kit/core/04-core-qa-thinking.md` + `qa-agent-kit/adapter/project-domain-map.md`.
3. **New Project Onboarding (Phase 0) & Static Endpoint-to-UI Mapping (`endpoint-ui-map/`):** Execute `qa-agent-kit/core/05-project-onboarding.md` + `qa-agent-kit/adapter/project-domain-map.md` §1. **Mandatory Stack Gate on New Automation Projects:** Ask in order (`Q1` layers -> `Q2` framework -> `Q3` Playwright track), then seed `adapter/project-profile.md` from `qa-agent-kit/templates/`.
4. **Test Authoring, 5-Layer Coverage Gap Audit & Anti-Shallow Hardening:** Execute `qa-agent-kit/core/06-test-authoring-and-audit.md` + `qa-agent-kit/adapter/project-testing-patterns.md` + the framework adapter declared in `adapter/project-profile.md` (CI tiers: `04` §6; isolation: `06` §4) (read its **Quick Index** first, search by exact heading text, and open only the matching pattern section rather than loading the entire file; for `P0/P1` / `Senior Rigor Track`, enforce the 4-line Pre-Code Contract and 1-pass token-lean Adversarial Self-Review — skip for small/`P2–P3` changes; verify via `qa-agent-kit/core/02-qa-release-check.md` before reporting done).
5. **Script-First Live DOM & API Discovery (No Playwright MCP Loop):** Execute `qa-agent-kit/core/07-script-first-browser-runner.md` using `node qa-agent-kit/scripts/capture-flow.mjs` (`--discover` -> `_map.json`, `--flow` -> `dumpMap`/`_delta.json`, `--diff`, `probe`, Level 1 -> Level 2 -> Level 3 Escalation Ladder).

**Model Capability Hint & Wave Boundary (`core/00` §2 — advisory, IDE-agnostic):** `M2` (Standard/Balanced) for Phase 0 onboarding, multi-step discovery, QA Thinking, & `scenarios/*.md`; `M1` (Fast/Economy) for mechanical Phase 3–4 `.spec.ts` coding & 1-file tweaks from an approved spec (`M2` Plan -> `M1` Execute); `M3` (Deep/Frontier) for 5-layer coverage audits & `P0/S1` cross-model reviews. Enforce **1 Wave = 1 chat session** (`session-handoff` + fresh chat before starting a new wave).

*Consolidates `endpoint-ui-mapping`, `business-flow-sequencing`, `bdd-coverage-gap-audit`, and anti-shallow testing patterns (full attribution in `qa-agent-kit/README.md`).*
