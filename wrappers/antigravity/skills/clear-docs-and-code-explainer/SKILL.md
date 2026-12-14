---
name: clear-docs-and-code-explainer
description: >-
  Thin Antigravity wrapper routing clear technical documentation (purpose-first structure, plain
  active language, selective Mermaid diagrams, comprehension checks) and plain-language code
  explanations for non-developers to the portable qa-agent-kit/ playbook ("rapikan dokumentasi",
  "tulis README", "buat laporan RCA", "jelaskan kode", "explain this code", "clear docs",
  "diagram alur kode").
---

# Clear Docs & Code Explainer (Thin Antigravity Wrapper)

All rules live in the self-contained `qa-agent-kit/` directory (zero external dependencies; `adapter/` untouched). Read and follow `qa-agent-kit/templates/optional-skills/clear-docs-and-code-explainer.md`:

1. **Evidence First (§2):** Read the actual file, diff, test, or report before writing (`qa-agent-kit/core/00-qa-principles.md`). Distinguish written agent rules, tested tool behavior, and examples.
2. **Purpose First (§1–§2):** Match structure to the document type (Portfolio README, User Guide, Code Explanation, Issue/RCA). Use one idea per sentence, plain active voice, consistent terms defined on first use, and no AI filler or duplicate paragraphs.
3. **Selective Diagrams & Code Walkthrough (§3–§4):** Add a plain-language Mermaid diagram only for branching or multi-source flows, preceded by a short text answer. Explain code from the user's question with real project inputs/outputs and provable impact.
4. **Comprehension Check (§5):** Verify that the target reader can act on the doc or explain the decision and its proof without undefined jargon or fabricated claims.
