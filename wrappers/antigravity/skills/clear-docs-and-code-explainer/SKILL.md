---
name: clear-docs-and-code-explainer
description: >-
  Thin Antigravity wrapper routing clear technical documentation (60% ASD-STE100 + 40% Humanizer +
  compact Mermaid diagrams) and diagram-first code explanations for non-developers to the portable
  qa-agent-kit/ playbook ("rapikan dokumentasi", "tulis README", "buat laporan RCA", "jelaskan kode",
  "explain this code", "clear docs", "diagram alur kode").
---

# Clear Docs & Code Explainer (Thin Antigravity Wrapper)

All rules live in the self-contained `qa-agent-kit/` directory (zero external dependencies; `adapter/` untouched). Read and follow `qa-agent-kit/core/08-clear-docs-and-code-explainer.md`:

1. **Evidence First:** Read the target file, diff, or report before writing or explaining (`qa-agent-kit/core/00-qa-principles.md`).
2. **Mode 1 — Documentation (`core/08` §2):** Apply 60% ASD-STE100 (15–40 word sentences, 1 idea per sentence/bullet, active voice, consistent terms) + 40% Humanizer (no AI clichés, natural rhythm) + a 5–9 node Mermaid diagram for multi-step flows or architecture.
3. **Mode 2 — Code Explainer (`core/08` §3):** Start with a plain-language Mermaid flowchart (`Input -> Process/Decision -> Output`), explain each block using everyday language or QA analogies (what it does and why it matters, no line-by-line syntax unless asked), and close with 1 impact sentence on what breaks if the code is removed or changed.
4. **Final Check (`core/08` §4):** Verify clarity, diagram readability, and zero fabricated behavior before replying.
