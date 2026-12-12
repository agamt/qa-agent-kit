# 08 — Clear Docs & Code Explainer (Portable Core)

Write clear technical documentation and explain code to non-developers without jargon or AI filler. This module has zero external dependencies and never modifies `adapter/`.

## 1. Mode Selection

Pick one mode based on the user's request. If the request covers both, run Mode 2 first, then Mode 1.

```mermaid
flowchart LR
  A["User Request"] --> B{"Write or edit docs?"}
  B -- Yes --> C["Mode 1: Documentation"]
  B -- No --> D{"Explain code logic?"}
  D -- Yes --> E["Mode 2: Code Explainer"]
  C --> F["Apply STE100 + Humanizer + Mermaid"]
  E --> G["Diagram-First + QA Analogy + Impact"]
```

---

## 2. Mode 1: Documentation (60% ASD-STE100 + 40% Humanizer + Mermaid)

Use this mode for `README.md`, `core/` playbooks, onboarding guides, and RCA or bug reports.

### 2.1 Clarity Core (60% ASD-STE100)

- **Short sentences:** Keep each sentence between 15 and 40 words. Split long clauses.
- **One idea per unit:** Put one action or concept in each sentence or bullet point.
- **Active voice:** Name the actor and use a direct verb (*"Run the sync script"*, not *"The sync script should be executed"*).
- **Consistent terms:** Pick one term for each concept and reuse it everywhere. Do not swap synonyms (*runner*, *engine*, *harness*) for the same component.

### 2.2 Natural Tone (40% Humanizer)

- **Cut AI clichés:** Remove words like *delve, comprehensive, seamless, leverage, robust, streamline, elevate, tapestry, unlock, game-changer*.
- **Avoid robotic patterns:** Skip forced *"not just X, but Y"* contrasts, empty openers (*"In today's fast-paced..."*), and generic summary closers.
- **Keep natural rhythm:** Vary sentence length within the 15–40 word window so the text reads like a calm engineer explaining a workflow to a teammate.

### 2.3 Architecture & Workflow Diagrams (Mermaid)

- Add one compact Mermaid diagram (**5 to 9 nodes**) whenever you document a multi-step workflow, pipeline, or architecture in `README.md`, `core/` playbooks, or RCA/bug reports.
- Use `flowchart LR` or `flowchart TD` with short, quoted labels when text contains punctuation or parentheses.
- Never place raw HTML tags inside Mermaid node labels.

---

## 3. Mode 2: Code Explainer (Diagram-First for Non-Developers)

Use this mode when a QA engineer, PM, BA, or stakeholder asks how a file, function, script, or test helper works.

### 3.1 Mandatory Structure

1. **Diagram First (Mermaid):** Start with a simple `flowchart LR` or `flowchart TD` showing `Input -> Process / Decision -> Output`.
   - Write every node label in plain human language.
   - Never put raw code syntax, regexes, type annotations, or chained method calls inside diagram labels.
2. **Block-by-Block Walkthrough:** Explain each diagram block in everyday language or a QA analogy (e.g., *gatekeeper*, *checklist*, *receipt*, *safety net*).
   - Focus on **what it does** and **why it matters**.
   - Do **not** explain syntax line-by-line unless the user explicitly asks for a line-by-line breakdown.
3. **1-Sentence Impact Closing:** End with exactly **one sentence** stating what breaks if someone deletes or changes this code.

### 3.2 Example Pattern (Reference)

```mermaid
flowchart LR
  I["Test Run Results"] --> P["Check Each Scenario"]
  P --> D{"Any Failure?"}
  D -- Yes --> O1["Flag Build as Red"]
  D -- No --> O2["Mark Build as Green"]
```

- **Check Each Scenario:** Like a QA lead scanning every row of a sign-off sheet before release.
- **Any Failure?:** Acts as a release gate so broken builds do not slip through.
- **Impact:** Removing this check lets failing tests pass CI silently and ship broken behavior to users.

---

## 4. Guardrails & Final Check

- **Evidence over assumption:** Always read the actual file or diff before explaining or documenting it (per `core/00-qa-principles.md`). Never guess behavior from filenames alone.
- **Layer isolation:** Keep this playbook project-agnostic. Never hardcode project paths, credentials, or repo-specific domain rules inside `core/`.
- **Quick self-check before replying:**
  - Mode 1: Are sentences concise, active, consistent, and free of AI clichés? Does a multi-step doc include a 5–9 node Mermaid diagram?
  - Mode 2: Does the reply start with a plain-language Mermaid diagram, explain blocks with analogies/purpose, and close with 1 impact sentence?
