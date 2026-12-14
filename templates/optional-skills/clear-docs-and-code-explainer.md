# Optional Skill — Clear Docs & Code Explainer

Write clear technical documentation and explain code to non-developers without jargon, inflated claims, or AI filler. This optional module has zero external dependencies and never modifies `adapter/`.

## 1. Pick the Document Purpose First

Choose the structure based on what the reader needs to do after reading — before choosing style or diagrams:

| Request type | Start with | End with |
|---|---|---|
| **Portfolio README** | A concrete problem the reader can picture and the decision it shows | Verifiable proof (link to test or output), clear boundaries, and how to try it |
| **User Guide / How-To** | The reader's goal and what they need ready before starting | How to know they succeeded, what to do if blocked, and the next step |
| **Code Explanation (Non-Technical)** | A direct answer to the user's question | Concrete input, visible output, and provable impact or next verification step |
| **Issue / RCA Report** | What happened, who is affected, and what was expected | Evidence, what is still unknown, and the decision needed |

If a request asks to explain code and then update documentation, explain first and write second.

---

## 2. Core Writing Rules (All Modes)

- **Verify before writing:** Read the actual file, diff, test, or report first (`../../core/00-qa-principles.md`). Separate written rules for an AI agent, deterministic behavior proven by automated tests, and illustrative examples.
- **One idea per sentence:** Keep sentences direct and active. Do not pad short, complete sentences (*"Every test was skipped."* needs no filler).
- **Define technical terms on first use:** Use consistent terms across the document. Keep exact UI or CLI strings when the reader must match what appears on screen (e.g., `Skipped`, `CONFLICT`, `Fail`), and explain what they mean the first time.
- **Cut AI filler and duplication:** Remove clichés (*delve, comprehensive, seamless, leverage, robust, streamline, game-changer*), forced *"not just X, but Y"* contrasts, and generic closers. If two paragraphs communicate the same decision, delete one.
- **Answer first, keep sections scannable:** Put the core takeaway at the top of each section so readers do not have to wade through background before getting the answer.

---

## 3. Diagrams (When They Actually Help)

- Add a Mermaid diagram (`flowchart LR` or `flowchart TD`) **only** when the reader must follow branching decisions, handoffs, or multiple data sources that a short list cannot show clearly.
- Put a 1-sentence summary **before** the diagram so readers on mobile or plain text editors still get the point.
- Keep labels in plain human language. Quote labels that contain punctuation or parentheses, and never put raw code syntax or HTML tags inside node labels.

---

## 4. Explaining Code to Non-Developers

When a QA engineer, PM, BA, or stakeholder asks how a script, helper, or function works:

1. **Answer the question first:** State in 1–2 plain sentences what the code does for the team.
2. **Show the flow:** Use a simple plain-language list or Mermaid diagram (`Input -> Decision / Check -> Output`) only if branching or multiple sources are involved.
3. **Walk through with concrete project examples:** Use real inputs and visible outputs from the codebase instead of line-by-line syntax (unless the user explicitly asks for line-by-line detail).
4. **Close with provable impact or next check:** State what breaks or what check to run next based only on evidence you read — never speculate about deletion side effects you cannot verify.

---

## 5. Guardrails & Comprehension Check

- **Layer isolation:** Keep this playbook project-agnostic. Never hardcode project paths, credentials, or repo-specific domain rules here.
- **Comprehension check before replying:**
  - **Portfolio README:** Can a reader explain the risk, the decision, and where to verify the proof without opening the code?
  - **User Guide:** Can a reader pick the right task, copy the prompt or command, and tell whether the result means success, conflict, or missing evidence?
  - **Code Explanation:** Can the reader restate what the code does in their own words without hitting undefined jargon?
  - **Issue / RCA Report:** Are proven facts clearly separated from unknowns and next decisions?
