# 09 — `/qa-grill`: Pre-Code Scenario Grill & Post-Pass Cross-Model Audit (Portable Core)

Zero-dependency adversarial review playbook adapted from the `grill-me` approach for QA automation. Run it per `<domain>-<feature>` before coding (Mode 1) or in a **fresh chat session with a different model** after tests pass (Mode 2).

```mermaid
flowchart LR
  IN["/qa-grill <domain>-<feature>"] --> M{"Mode?"}
  M -- "Spec Drafted (Pre-Code)" --> M1["Mode 1: Scenario Grill"]
  M -- "Tests Pass (New Chat)" --> M2["Mode 2: Cross-Model Audit"]
  M1 --> R["Read-Only Inspection"]
  M2 --> R
  R --> Q["Numbered Findings + Recommendations"]
  Q --> G["Human Gate (No Edits Until Approved)"]
```

---

## 1. Mandatory Guardrails (Non-Negotiable)

1. **Strictly Read-Only:** Never edit files, change tests, update scenario specs, or run fixes during `/qa-grill`. Wait until the user answers and gives explicit permission (*Human Gate*).
2. **Facts = AI's Job, Decisions = User's Job:** Read the scenario spec, test code, Page Objects, `git diff`, and parsed report yourself. Never ask the user about facts verifiable on disk; only ask about business rules, risk trade-offs, or scope decisions.
3. **Structured Rounds + Recommended Answer:** Present numbered questions or findings with a concrete **Recommended Answer** on each item. Stop as soon as all assumptions and gaps are resolved — never pad extra rounds.
4. **Locked Scope:** Audit strictly one `<domain>-<feature>` pair (`scenarios/<domain>-<feature>.md` ↔ `tests/<layer>/<domain>-<feature>.<ext>` or `.feature`), never the whole repository at once.

---

## 2. Mode Selection

Pick the mode automatically from the workspace state (or the user's explicit request):
- **Mode 1 (Pre-Code Scenario Grill):** `scenarios/<domain>-<feature>.md` exists, and the mirrored test file does not yet exist or is not yet verified as passing.
- **Mode 2 (Post-Pass Cross-Model Audit):** Both `scenarios/<domain>-<feature>.md` and the mirrored test file exist, and the implementation has reported PASS.

---

## 3. Mode 1 — Pre-Code Scenario Grill

**Goal:** Catch blind spots before writing test code so the builder model implements the right contract on the first pass.

### 3.1 Read-Only Intake
1. Read `scenarios/<domain>-<feature>.md`.
2. Scan `../adapter/project-lessons.md` (`Missed-Case` and runtime pitfalls) if present.
3. Check referenced requirements, DTOs, `_map.json` discovery maps, or UI/API source files when available to verify facts before asking.

### 3.2 Grilling Checklist
Challenge the scenario spec across five areas:
1. **Negative & Boundary Paths:** Are invalid inputs, empty states, duplicate guards, permission/RBAC blocks, and state-transition guards covered?
2. **Parallel Data Isolation (`06` §4):** Does each scenario clearly specify Shared-Seed Read, Unique Dynamic Create (`<TEST_RUN_ID>`), or Self-Provisioned Mutate + teardown?
3. **Flakiness Risks (`00` §6 C5):** Are there hidden timing assumptions, shared mutable records, unverified selectors, or order-dependent steps?
4. **Hidden Business Assumptions:** Are expected values derived independently (not guessed), and are ambiguous rules flagged as `TBC`?
5. **1-to-1 Contract, Discovery Gate & Signal Exhaustion (`06` §0.1/§1, `07` §5):** Does `<domain>-<feature>.md` separate `Priority (P0–P3)` from `Risk Severity (S1–S4)`, cite real `Discovery Evidence` (blocking `Automatable Now` if any step is `[UNEXPLORED]`), map every `_map.json` `net[].res` guard & `ui.interactive` branch to a Scenario ID or `Dissent`, keep Mermaid <= 8–12 nodes, and tag every ID (`1 tier + 1 layer + @positive/@negative`)?

### 3.3 Mode 1 Output
- Group numbered questions by Scenario ID (`<PREFIX>-01`, etc.) or `General / Missing Scenario`.
- For every question, state **why it matters** in plain language and provide a **Recommended Answer**.
- Close by asking the user to confirm or override each recommendation before updating the spec or starting code.

---

## 4. Mode 2 — Post-Pass Cross-Model Audit

**Goal:** Independently audit a passing test suite from disk artifacts in a fresh chat session (ideally using a different/stronger model than the one that built the tests) to catch false-green tests and rule drift.

### 4.1 Read-Only Disk Intake (Token-Lean)
Read only the artifacts for `<domain>-<feature>`:
1. `scenarios/<domain>-<feature>.md` (the contract).
2. Mirrored test file `tests/<layer>/<domain>-<feature>.<ext>` (or `.feature` + step definitions) and only the Page Objects/fixtures it directly imports.
3. `git diff` for those files (when available).
4. Parsed test report via text parser (`../scripts/parse-playwright-json.mjs` or the parser in `../adapter/project-profile.md` — never raw multi-MB JSON or screenshots per `00` §1.6).

### 4.2 5-Point Audit Checklist
1. **Contract Drift & Silent Drops:** Every Scenario ID (`<PREFIX>-NN`) in `scenarios/<domain>-<feature>.md` is implemented with matching steps and expectations. Flag any silently skipped (`skip`, `@ignore`, `@quarantine` without Human Gate), deleted, or altered scenario.
2. **Tautological Tests:** Flag assertions that can never fail (comparing mock output to itself, non-null checks on hardcoded setup values, `>= 0` length checks, or zero-assertion steps).
3. **False Green / Weakened Assertions:** Flag surface checks (bare truthy checks, loose container text match without exact field parity, HTTP `200` without payload/success-flag verification, missing reload/downstream persistence proof) that stay green even when the feature breaks.
4. **`qa-agent-kit` Rule Violations:** Flag forbidden fixes (`00` §1.4: fixed sleeps, force-clicks, empty `catch`, per-test retries), hardcoded URLs/credentials (`00` §6 C2), missing CI-First tags (`00` §6 C1), shared-seed mutation (`06` §4), or `run-qa-checks.mjs --check-forbidden --check-traceability` failures.
5. **Execution Proof Parity:** Verify the parsed report actually executed and passed every Scenario ID in scope with zero hidden soft-asserts or retry-only passes (`00` §4, §6 C6).

### 4.3 Mode 2 Output (Non-Developer Friendly)
Write findings in **plain human language** so a non-developer QA or PO can make decisions immediately:
1. **Audit Verdict (1 line):** `Clean — Ready to Ship` | `Needs User Decision` | `Audit Failed — Fixes Needed`.
2. **Numbered Findings:** For each finding, include:
   - **Scenario ID:** Exact ID from `scenarios/<domain>-<feature>.md` (e.g., `CHK-02`).
   - **Issue (Plain Language):** What is wrong and what real bug could slip to production (put `file:line` secondary).
   - **Category:** `Silent Drop / Drift` | `Tautology` | `False Green` | `Rule Violation` | `Proof Gap`.
   - **Recommended Action:** Concrete fix or decision option.
3. **Human Gate Closing:** Ask the user which numbered items to fix or accept. Do **not** edit any file until the user approves.
