---
name: qa-triage-gate
description: >-
  Thin Antigravity wrapper routing QA failure triage, root-cause investigation, surgical test
  fixing, deterministic release-check verification, and periodic lessons capture to the portable
  qa-agent-kit/ templates ("analisa failure", "kenapa test gagal", "cek report", "perbaiki test
  yang gagal", "fix failing test", "triage", "qa release check", "review lessons").
---

# QA Triage & Verification Gate (Thin Antigravity Wrapper)

All rules and procedures live in the tool-agnostic `qa-agent-kit/` directory. Read and execute them in order without duplicating rules here:

1. **Guardrails & Profile:** Read `qa-agent-kit/core/00-qa-principles.md` and `qa-agent-kit/adapter/project-profile.md`.
2. **Known Pitfalls First:** Scan `qa-agent-kit/adapter/project-lessons.md` for the failing module or symptom before opening deep source files.
3. **Triage, RCA & Patch:** Execute `qa-agent-kit/core/01-triage-and-rca.md` (respecting the chosen Execution Mode: default `Analyze only`, or `Analyze then confirm`, or `Analyze and fix`).
4. **Verification Gate:** Before reporting any fix as complete, execute every applicable step in `qa-agent-kit/core/02-qa-release-check.md` and report using the 5 canonical status labels. Passed-on-retry = flaky finding (`core/00` §6 C6).
5. **Self-Improving Loop:** If a verified fix, real `Confirmed Defect`, or corrected wrong assumption reveals a reusable pitfall, propose at most 1 lesson entry following `qa-agent-kit/core/03-lessons-and-review.md` (or run periodic review when requested).

**Model Capability Hint (`core/00` §2 — advisory, IDE-agnostic):** `M1` (Fast/Economy) for mechanical `CAT-3A/3B/5` selector/wiring fixes from an explicit plan; `M2` (Standard/Balanced) for multi-step `Analyze and fix` triage (`M2` Phase 1–2 Plan -> `M1` Phase 3 + `02` verify); `M3` (Deep/Frontier) for cross-layer `CAT-1/CAT-6` RCA or `Confirmed Defect` proof.

*Consolidates and replaces former workspace skills `fix-failing-test`, `e2e-integration-patterns`, `investigate-first`, `surgical-patch`, `verify-and-stop`, `cucumber-json-failure-triage`, and `fe-widget-failure-root-cause` (full attribution in `qa-agent-kit/README.md`).*
