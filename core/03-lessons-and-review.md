# 03 — Self-Improving Lessons & Periodic Review Protocol (Portable Core)

Disciplined, low-noise learning loop that converts repeated QA failures into permanent deterministic protections without bloating agent context or polluting generic core rules.

## 1. Strict Admission Filter (Only 4 High-Value Categories)

Do **not** log one-off typos, routine task notes, or transient network blips. Only record a lesson in `../adapter/project-lessons.md` if it falls into one of these four categories and would save another session from repeating a costly mistake:

1. **`Env/Harness`** — Local-vs-dev parity gaps, mock/ORM quirks, seed consumption traps, raw-SQL or webhook simulation gaps.
2. **`UI/DOM`** — Proven selector collisions, async layout shifts, framework-specific quirks (virtualized grids, shared modals, native alerts, redirects).
3. **`Triage`** — Misleading error signatures, false-alarm patterns, or non-obvious API contract behaviors.
4. **`Missed-Case`** — Escaped bugs or missed edge cases (domain blind spots, boundary/state combinations, race conditions) that must be checked proactively during future test planning (`04`/`06`).

## 2. Rolling Log Format (1 Line Per Pattern)

Keep entries ultra-compact so scanning `../adapter/project-lessons.md` costs minimal tokens:

```text
- [Module] | [Env/Harness | UI/DOM | Triage | Missed-Case] | <Symptom or Blind-Spot Trigger> :: <Root Cause, Proven Fix, or Mandatory Check> | <YYYY-MM-DD>
```

**Rules:**
- **Merge duplicates:** If a matching lesson already exists, update its wording or date rather than adding a near-duplicate line.
- **No PII / No Multi-Line Repro Bloat:** Never paste real user emails, tokens, secrets, or multi-line repro scripts into `project-lessons.md` (keep concrete repro steps in test cases or bug reports per `04`/`06`; keep lessons to 1 sanitized pattern line).
- **Keep Layer 2 isolated:** Never paste project-specific class names, repo paths, proprietary business rules, or seed IDs into `qa-agent-kit/core/`.

## 3. Capture Cadence (Light Post-Task Proposal)

At the end of a verified fix, confirmed `Bug PRD`, or corrected wrong assumption (during `01-triage-and-rca.md` or session handoff):
- Propose **at most 1** concrete lesson candidate in the final output (or append directly if the user explicitly asked to record lessons).
- Skip proposing a lesson if the fix was trivial or already covered in `../adapter/project-lessons.md`.

## 4. Periodic Review & Promotion (Weekly / End-of-Sprint)

Avoid brittle automatic `seen: 3x` counters inside LLM prompts. Instead, run a focused 10-minute review periodically (or whenever the Rolling Log exceeds 15 lines) and classify maturity lightly (**`tentative`** for 1-off observations vs **`proven`** for recurring patterns or `S1/S2`-impact lessons). Promote **only `proven`** lessons using this priority ladder:

1. **Promote to Deterministic Code / Guardrail First (Best):**
   - Repeated selector/UI trap -> enforce in a shared Page Object helper or component wrapper.
   - Repeated mock/seed/ORM bug -> add a regression contract test in the test harness.
   - Repeated runner/lint mistake -> encode in a script or verification check.
2. **Promote to `qa-agent-kit/core/` (Only If Project-Agnostic & Sanitized):**
   - If a lesson (especially a recurring `Missed-Case`) applies across *any* future project regardless of stack, strip all project-specific details and distill it into 1–2 concise heuristic lines in `04-core-qa-thinking.md`, `06-test-authoring-and-audit.md`, or the matching `core/*.md` file — while merging/pruning overlapping rules so `core/` stays lean.
3. **Keep in `adapter/project-lessons.md`:**
   - Project-specific runtime facts that cannot be fully enforced in code yet.
4. **Prune / Archive:**
   - Delete entries that are now fixed upstream, enforced by tests/helpers, or obsolete.

## 5. Effectiveness Check (Anti-Illusion Metric)

Measure whether the loop works by tracking observable outcomes across sprints:
- Are recurring failures in the same module decreasing?
- Are triage sessions reaching root cause on the first pass without repeated wrong assumptions?
- Is `adapter/project-lessons.md` staying concise (never growing unbounded)?
- **Optional Field-Test Seed (`evals/`, gitignored):** During live usage, optionally save 2–3 sanitized failure reports alongside their verified root-cause triage inside `qa-agent-kit/evals/` (always gitignored to prevent PII/token leaks) as raw benchmark material for future prompt regression checks. Grade benchmark runs with **`pass@k`** consistency across attempts, separating **deterministic graders** (exit codes, `parse-playwright-json.mjs` / parser output) from **human/LLM graders** (RCA accuracy and missed-case quality).

---
*Enhanced with `Missed-Case` capture, anti-PII hygiene, and `04`/`06` heuristic promotion from `Self-Improving-Missed-Cases-Loop`.*
