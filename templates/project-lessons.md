# Project Lessons & Proven Pitfalls — `<project-name>` (Layer 2 Adapter)

> Copy this file to `qa-agent-kit/adapter/project-lessons.md` during Phase 0 onboarding (`../core/05-project-onboarding.md`).

Proven runtime, harness, and DOM pitfalls for `<project-name>`. Scan the relevant section before opening deep source code during triage, and check Section 1 before labeling any failure a `Confirmed Defect`.

---

## 1. Local vs Dev Parity Gaps (Rule Out First Before Calling `Confirmed Defect`)

| Symptom Seen Locally | Local-Only Cause | Proven Fix / Shim |
|---|---|---|
| `<Example: Auth bypass empty claim>` | `<Local mock difference>` | `<Gated local fix>` |

---

## 2. Runtime, DOM & API Pitfalls

Record only confirmed project-specific quirks (navigation, async shifts, modals, custom dropdowns, API status quirks):

- *(None yet — add confirmed entries below as discovered.)*

---

## 3. Rolling Lessons Log

Append new high-value patterns here using `../core/03-lessons-and-review.md` format (`- [Module] | [Env/Harness | UI/DOM | Triage | Missed-Case] | <Symptom or Blind-Spot Trigger> :: <Root Cause, Proven Fix, or Mandatory Check> | <YYYY-MM-DD>` — 1 sanitized line, no PII/secrets), and review periodically:

- *(No entries yet.)*
