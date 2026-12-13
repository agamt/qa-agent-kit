# Scenario Spec — `<domain>-<feature>`

> Copy this template to `scenarios/<domain>-<feature>.md` (e.g., `scenarios/checkout-cart.md`, `scenarios/auth-login.md`).
> Never use generic batch names like `wave2-scenario-spec.md` (`wave` belongs only in backlog/roadmap notes).
> This file mirrors `tests/<layer>/<domain>-<feature>.spec.ts` 1-to-1, using identical scenario IDs (`<PREFIX>-01`, `<PREFIX>-02`, ...).

| Field | Value |
|---|---|
| **Domain / Feature** | `<domain>-<feature>` (e.g., `checkout-cart`) |
| **Mirrored Test File** | `tests/<layer>/<domain>-<feature>.spec.ts` |
| **Scenario ID Prefix** | `<PREFIX>` (e.g., `CHK`, `AUTH`) |
| **Priority / Wave** | `P0 / Wave 1` *(backlog label only — not part of filename)* |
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
Every scenario must declare 1 tier tag (`@smoke` \| `@critical` \| `@regression`), 1 layer tag (`@ui` \| `@api` \| `@mobile`), and outcome tag (`@positive` \| `@negative`), plus `@mutating` if it writes data.

### `<PREFIX>-01`: `<Short scenario title — Happy Path>`
- **Tags:** `@critical` `@ui` `@positive` `@mutating`
- **Data & Isolation:** `<Shared-Seed Read | Unique Create (<prefix>-<TEST_RUN_ID>) | Self-Provisioned Mutate + API teardown>`
- **Steps:**
  1. `<Precondition / entry action>`
  2. `<Core user or API action>`
  3. `<Submit / trigger state change>`
- **Expected (Must Verify):**
  - **UI / Response:** `<Exact visible state, message, or HTTP status + payload field>`
  - **Persistence / Effect:** `<Reload check or downstream/cross-screen reflection>`

### `<PREFIX>-02`: `<Short scenario title — Negative / Guard Path>`
- **Tags:** `@critical` `@ui` `@negative`
- **Data & Isolation:** `<Shared-Seed Read (no mutation)>`
- **Steps:**
  1. `<Navigate or prepare invalid input / guard trigger>`
  2. `<Attempt blocked action>`
- **Expected (Must Verify):**
  - **Error / Guard:** `<Exact validation message, error dialog body, or 4xx status + error code>`
  - **Invariant:** `<State, row count, or balance remains unchanged>`

---

## 3. Open Questions (`TBC`) & Explicit Untested Risks

- **Open Questions (`TBC`):** *(None — resolve during `/qa-grill` Mode 1 before coding.)*
- **Explicit Untested Risks (Dissent):** *(Record any high-risk edge case intentionally deferred so it is never silently dropped.)*
