---
name: qa-grill
description: >-
  Thin Antigravity wrapper for /qa-grill: read-only Pre-Code Scenario Grill (Mode 1) and
  Post-Pass Cross-Model Audit (Mode 2) scoped to a single <domain>-<feature> 1-to-1 pair
  ("qa-grill", "/qa-grill", "grill skenario", "audit hasil test pass", "cross-model audit").
---

# `/qa-grill` — Scenario Grill & Cross-Model Audit (Thin Antigravity Wrapper)

All rules live in the self-contained `qa-agent-kit/` directory (zero external dependencies). Read and follow `qa-agent-kit/core/09-qa-grill.md` and `qa-agent-kit/core/06-test-authoring-and-audit.md` §0.1:

1. **Strictly Read-Only (Human Gate):** Never edit files, modify tests, or apply fixes during `/qa-grill` until the user answers and gives explicit permission.
2. **Locked 1-to-1 Scope:** Operate only on the target `<domain>-<feature>` pair (`scenarios/<domain>-<feature>.md` ↔ `tests/<layer>/<domain>-<feature>.<ext>` or `.feature` + directly imported POMs, `git diff`, and parsed report). Never scan the whole repo.
3. **Facts = AI, Decisions = User:** Verify code, specs, and parsed reports on disk yourself; only ask numbered questions with a **Recommended Answer** on business rules, risk trade-offs, or audit findings.
4. **Mode 1 (Pre-Code Scenario Grill):** Challenge negative/boundary gaps, parallel data isolation (`core/06` §4), flakiness risks, hidden assumptions, and 1-to-1 contract/tag compliance before coding.
5. **Mode 2 (Post-Pass Cross-Model Audit):** Audit contract drift/silent skips, tautological tests, false-green/weakened assertions, `qa-agent-kit` rule violations (`core/00` §1.4, §6), and execution proof parity — report in plain non-developer language referencing exact Scenario IDs.

**Model Capability Hint (`core/00` §2 — advisory, IDE-agnostic):** Prefer `M3` (Deep/Frontier) or a different model family than the author for Mode 1/Mode 2 `P0/S1` audits to prevent self-bias (read-only = low token cost).
