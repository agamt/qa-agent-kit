# Scenario Spec — `<domain>-<feature>`

> Copy this template to `scenarios/<domain>-<feature>.md` (e.g., `scenarios/checkout-cart.md`, `scenarios/auth-login.md`).
> Never use generic batch names like `wave2-scenario-spec.md` (`wave` belongs only in backlog/roadmap notes).
> This file mirrors `tests/<layer>/<domain>-<feature>.<ext>` (or `src/features/<layer>/<domain>-<feature>.feature`) 1-to-1, using identical scenario IDs (`<PREFIX>-01`, `<PREFIX>-02`, ...).

| Field | Value |
|---|---|
| **Domain / Feature** | `<domain>-<feature>` (e.g., `checkout-cart`) |
| **Requirement / Contract Ref** | `<Ticket / PRD / OpenAPI endpoint or black-box URL>` |
| **Mirrored Test File** | `tests/<layer>/<domain>-<feature>.<ext>` (e.g., `tests/api/checkout-cart.spec.ts`, `tests/ui/checkout-cart.spec.ts`) |
| **Scenario ID Prefix** | `<PREFIX>` (e.g., `CHK`, `AUTH`) |
| **Priority / Wave** | `P0 / Wave 1` *(automation priority — backlog label only, not part of filename)* |
| **Risk Severity** | `S1 — Critical` *(S1–S4 impact x likelihood x blast radius — separate from P0–P3)* |
| **Testability / Discovery** | `Automatable Now` \| `Discovery Incomplete` \| `Needs Harness / Seed` \| `Manual / Blocked` |
| **Discovery Evidence** | `<FE/API source file:line or ui-scout _map.json files; list [UNEXPLORED: reason] steps if any>` |
| **Grill Status** | `Draft` \| `Mode 1 Grilled` \| `Mode 2 Audited` |

---

## 1. High-Level Flow (Human Overview — Max 8–12 Nodes)

Keep this diagram plain-language so non-developers can verify the business flow and main branches at a glance.

```mermaid
flowchart TD
  S["Start: <Entry State>"] --> A["<Primary User or API Action>"]
  A --> D{"<Key Validation or Rule>"}
  D -- "Valid" --> OK["<Expected Success State>"]
  OK --> P["<Persistence or Downstream Effect>"]
  D -- "Invalid / Guard" --> ERR["<Expected Error & Unchanged State>"]
```

---

## 2. Scenario Contract (AI & Audit Layer — Text Only)

Use the exact `<PREFIX>-NN` ID in both this section and the test title (`test('<PREFIX>-01: ...')`).
Choose exactly one tier from Priority (P0 → `@smoke`, P1 → `@critical`, P2–P3 → `@regression`). Add one layer tag (`@ui` \| `@api` \| `@mobile`), one outcome tag (`@positive` \| `@negative`), and `@mutating` if the scenario writes data.

### `<PREFIX>-01`: `<Short scenario title — Happy Path>`
- **Tags:** `@smoke` `@ui` `@positive` `@mutating`
- **Data & Isolation:** `<Shared-Seed Read | Unique Create (<prefix>-<TEST_RUN_ID>) | Self-Provisioned Mutate + API teardown>`
- **Steps:**
  1. `<Precondition / entry action>`
  2. `<Core user or API action>`
  3. `<Submit / trigger state change>`
- **Expected (Must Verify):**
  - **UI / Response:** `<Exact visible state, message, or HTTP status + payload field>`
  - **Persistence / Effect:** `<Reload check or downstream/cross-screen reflection>`

### `<PREFIX>-02`: `<Short scenario title — Boundary / Rule Rejection (@api Shift-Left)>`
- **Tags:** `@smoke` `@api` `@negative`
- **Data & Isolation:** `<Shared-Seed Read (no mutation)>`
- **Steps:**
  1. `<Prepare out-of-range input (just below min or above max, e.g., qty = 0 or 100) or forbidden status change>`
  2. `<Send API request to target endpoint>`
- **Expected (Must Verify):**
  - **Response / Contract:** `<Exact 4xx HTTP status + error code/schema field>`
  - **Invariant:** `<State, row count, or balance remains unchanged>`

---

## 3. Open Questions (`TBC`) & Explicit Untested Risks

- **Open Questions (`TBC`):** *(None — resolve during `/qa-grill` Mode 1 before coding.)*
- **Explicit Untested Risks (Dissent):** *(Record any high-risk edge case intentionally deferred so it is never silently dropped.)*
