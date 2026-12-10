# Idea Note: Senior QA Rigor ("No Almost-Works" Standard)

> **Status:** Consolidated / Implemented into `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/06-test-authoring-and-audit.md`, and `templates/project-profile.*.md` (together with `Self-Improving-Missed-Cases-Loop`)  
> **Inspiration:** `100x-engineer-skill` (atomic decomposition, strict per-block verification, fixing "the last 10%") adapted to `qa-agent-kit`.

## Problem Statement

In QA automation, "almost works" manifests as:
- False-green tests (assertions too weak or change-detector only)
- Flaky tests (timing assumptions, missing `waitForResponse`, order dependence)
- Fragile locators (`.first()`, `.nth()`, non-unique CSS)
- Unisolated state (tests leaking or mutating shared seeds)

`qa-agent-kit` v0.2.1 already covers ~65% of this via `00-qa-principles.md` (Anti-Shallow Design, Forbidden Fixes, `Bug PRD` gate) and `02-qa-release-check.md` (Conditional Can-Fail Check, `--repeat-each=3`). The missing ~35% is enforcing **pre-code atomic contracts**, **hard retry/escalation caps**, **explicit red-proof/isolation tracking**, and a **lightweight second-chair adversarial self-check**.

---

## Target Architecture: Option C (Hybrid Core + Tiered Rigor)

Do **not** create a separate standalone skill (avoids duplicating `02-qa-release-check.md` and causing rule drift). Instead, extend Layer 1 (`core/`) and Layer 2 (`templates/`/`adapter/`) with a two-tier execution model:

| Aspect | Layer 1: Portable Core (`core/`) | Layer 2: Project Adapter (`adapter/`) |
|---|---|---|
| **Execution Tiering** | Define **Fast Track** vs **Senior Rigor Track** rules. | Map which suites/tags (`P0/P1`, critical paths) trigger Senior Rigor. |
| **Atomic Contract** | Require 4-line Pre-Code Contract before authoring/refactoring. | Project-specific `data-testid` conventions, seed paths, and domain map. |
| **4 Verification Gates** | Gate definitions, pass/fail criteria, Retry Cap = 2, Stop & Escalate triggers. | Concrete CLI commands (`repeat_command`, `state_reset_command`, `--list`/`--dry-run`). |

---

## Token-Efficiency & Guardrails

1. **Strict Retry Cap (Max 2x per block):** Retry #2 is forbidden unless backed by a **new evidence-based hypothesis** (stack trace, API payload, DOM diff). Two consecutive failures with the same symptom = **Hard Stop & Escalate**.
2. **Deterministic CLI-First Verification:** Rely on exit codes and text parsers (`parse-playwright-json.mjs`, `parse-failed-report.mjs`). Never loop DOM snapshots or screenshots per block.
3. **Fail-Fast Cost Funnel (Cheap -> Expensive):**  
   `Static Check (tsc/lint)` -> `Dry-Run / --list` -> `1x Focused Run` -> `Conditional Can-Fail` -> `3x Anti-Flake`.
4. **Mandatory Stop & Escalate Triggers:**
   - Retry cap (2x) reached on the same block.
   - Failure meets `Bug PRD` or `TBC` criteria (`core/00` §3).
   - Only path to green requires a Forbidden Fix (`waitForTimeout`, `{ force: true }`, weakened assertion, or touching prod code).
   - Missing seed/env prerequisite or shared non-local state impact.

---

## 4 Verification Gates (Sharpened for Real-World QA)

| Gate | Rule (Anti-Over-Engineering) | Mandatory For | Skip For |
|---|---|---|---|
| **1. Risk & Boundary Decomposition** | Write a concise **4-line Pre-Code Contract**: (1) Break Target ("Name the Break"), (2) Seed/Isolation Plan, (3) Strict Locator Source, (4) Expected Final State (UI + API/Reload). | New scenarios, major refactors, `P0/P1` | 1-line locator fix |
| **2. Locator & Data Contract Check** | Static-first check in source/fixtures or 1x `capture-flow.mjs --discover`. Require strict unique locators (no `.first()`/`.nth()` unless ordered list). | New scenarios, `CAT-1/CAT-2` fixes | Pure assertion/data-only tweak |
| **3. Mutation / Negative Check** | Enforce Conditional Can-Fail: temporarily sabotage expected value/target once for **newly authored or tightened assertions**, log 1-line proof (`red on line X -> restored -> green`). | Brand-new or tightened assertions | Fixing a test that already failed red in Phase 1 |
| **4. Anti-Flake & Isolation Run** | Run `repeat_command` (e.g., `--repeat-each=3` or 2x back-to-back with `state_reset_command`) + static grep confirming zero `waitForTimeout`, `{ force: true }`, and order dependence. | `P0/P1` new tests, flaky-test fixes, stateful/mutating flows | Static/non-flaky `P2/P3` fixes |

---

## MVP Implementation Plan (When Ready)

1. **`core/00-qa-principles.md`:** Add **Execution Depth Tier** (`Fast Track` vs `Senior Rigor Track`).
2. **`core/06-test-authoring-and-audit.md`:** Add **Pre-Code Atomic Contract** (Gates 1 & 2) for `Senior Rigor Track`.
3. **`core/02-qa-release-check.md`:** Add **Retry Cap = 2**, **Stop & Escalate** triggers, 1-line **Can-Fail & Isolation proof** requirement, and a 1-question **Adversarial Self-Check** (*"If the backend/UI silently broke the core business rule, is this test guaranteed to fail?"*) before claiming `Clean Pass`.
4. **`templates/project-profile.*.md`:** Add `repeat_command` and `state_reset_command` fields.
