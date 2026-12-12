# Idea Note: Senior QA Rigor ("No Almost-Works" Standard)

> **Status:** Implemented in `core/00-qa-principles.md`, `core/02-qa-release-check.md`, `core/06-test-authoring-and-audit.md`, and `templates/project-profile.*.md` (alongside `Self-Improving-Missed-Cases-Loop`).  
> **Inspiration:** `100x-engineer-skill` (atomic decomposition, strict per-block verification, and closing "the last 10%") adapted for `qa-agent-kit`.

## Problem Statement

In QA automation, "almost works" shows up in four recurring ways:

- **False-green tests:** Assertions are too weak or only check static labels.
- **Flaky tests:** Suites rely on timing assumptions, missing `waitForResponse` calls, or fixed test order.
- **Fragile locators:** Selectors depend on `.first()`, `.nth()`, or non-unique CSS chains.
- **Unisolated state:** Tests leak or mutate shared seed records across runs.

`qa-agent-kit` v0.2.1 already addresses ~65% of these gaps through `00-qa-principles.md` (Anti-Shallow Design, Forbidden Fixes, Defect Confirmation Gate) and `02-qa-release-check.md` (Conditional Can-Fail Check, `--repeat-each=3`). The remaining ~35% requires **pre-code atomic contracts**, **hard retry caps**, **explicit red-proof tracking**, and a **second-chair adversarial self-check**.

```mermaid
flowchart LR
  S["Static Check (tsc/lint)"] --> D["Dry-Run / --list"]
  D --> F["1x Focused Run"]
  F --> M["Conditional Can-Fail Check"]
  M --> R["3x Anti-Flake Run"]
  R --> P["Clean Pass"]
  F -- "2x same failure" --> H["Stop & Escalate (Needs Human)"]
```

---

## Target Architecture: Hybrid Core + Tiered Rigor

Extend Layer 1 (`core/`) and Layer 2 (`templates/`/`adapter/`) with a two-tier execution model instead of creating a separate standalone skill that duplicates `02-qa-release-check.md`.

| Aspect | Layer 1: Portable Core (`core/`) | Layer 2: Project Adapter (`adapter/`) |
|---|---|---|
| **Execution Tiering** | Define **Fast Track** vs **Senior Rigor Track** rules. | Map which suites or tags (`P0/P1`, critical paths) trigger Senior Rigor. |
| **Atomic Contract** | Require a 4-line Pre-Code Contract before authoring or refactoring. | Define project `data-testid` conventions, seed paths, and domain map. |
| **4 Verification Gates** | Define gates, pass/fail criteria, Retry Cap = 2, and escalation triggers. | Provide concrete CLI commands (`repeat_command`, `state_reset_command`, `--list`/`--dry-run`). |

---

## Token-Efficiency & Guardrails

1. **Enforce a strict retry cap (max 2x per block):** Run Retry #2 only when you have a new evidence-based hypothesis (stack trace, API payload, or DOM diff). Stop and escalate after two consecutive failures with the same symptom.
2. **Verify via deterministic CLI output:** Check exit codes and text parsers (`parse-playwright-json.mjs`, `parse-failed-report.mjs`). Never loop DOM snapshots or screenshots on every block.
3. **Follow the fail-fast cost funnel:** Run checks from cheapest to most expensive (`Static Check` -> `Dry-Run` -> `1x Focused Run` -> `Conditional Can-Fail` -> `3x Anti-Flake`).
4. **Stop and escalate (`Needs Human`) when any trigger hits:**
   - The retry cap (2x) is reached on the same block.
   - Evidence meets `Confirmed Defect` or `Pending Confirmation` criteria (`core/00` §3).
   - The only path to green requires a Forbidden Fix (`waitForTimeout`, `{ force: true }`, weakened assertion, or editing production code).
   - Required seeds, environment setup, or shared non-local state are missing or at risk.

---

## 4 Verification Gates

| Gate | Rule | Mandatory For | Skip For |
|---|---|---|---|
| **1. Risk & Boundary Decomposition** | Write a **4-line Pre-Code Contract**: (1) Break Target, (2) Seed/Isolation Plan, (3) Strict Locator Source, and (4) Expected Final State (UI + API/Reload). | New scenarios, major refactors, `P0/P1` | 1-line locator fix |
| **2. Locator & Data Contract Check** | Inspect source/fixtures statically first or run `capture-flow.mjs --discover` once. Require unique locators (avoid `.first()`/`.nth()` unless testing an ordered list). | New scenarios, `CAT-1/CAT-2` fixes | Pure assertion or data tweak |
| **3. Mutation / Negative Check** | Run the Conditional Can-Fail Check once on **newly authored or tightened assertions**, and log a 1-line proof (`red on line X -> restored -> green`). | Brand-new or tightened assertions | Fixing a test that already failed red in Phase 1 |
| **4. Anti-Flake & Isolation Run** | Run `repeat_command` (e.g., `--repeat-each=3` or 2x back-to-back with `state_reset_command`) and grep to confirm zero `waitForTimeout`, `{ force: true }`, or order dependence. | `P0/P1` new tests, flaky fixes, mutating flows | Static or non-flaky `P2/P3` fixes |

---

## Implementation Summary

1. **`core/00-qa-principles.md`:** Added **Execution Depth Tier** (`Fast Track` vs `Senior Rigor Track`).
2. **`core/06-test-authoring-and-audit.md`:** Added the **Pre-Code Atomic Contract** (Gates 1 & 2) for `Senior Rigor Track`.
3. **`core/02-qa-release-check.md`:** Added **Retry Cap = 2**, **Stop & Escalate** triggers, 1-line **Can-Fail & Isolation proof**, and the **Adversarial Self-Check** before claiming `Clean Pass`.
4. **`templates/project-profile.*.md`:** Added `repeat_command` and `state_reset_command` fields.
