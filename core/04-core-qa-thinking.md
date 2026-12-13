# 04 — Core QA Thinking: Domain Analysis, Flow Sequencing & Prioritization (Portable Core)

Universal QA thinking module covering requirement/edge-case analysis, SIT design, topological sequencing, prioritization, and risk scoring. Framework- and stack-agnostic.

## 1. Requirement, Edge-Case & SIT Analysis

Before writing test cases or automation for any feature:

1. **Ground Intent in Code & Specs:** Verify any ticket/AC against the real route, component, DTO/schema, and API handler. Without a ticket, read implementation first, summarize observed behavior, and ask focused clarifying questions only on genuine ambiguity or domain invariant conflicts.
   - **3-Question Best-Guess Intake (Planning Only):** When rules are unclear, ask up to 3 targeted questions with your code-backed best guess attached: (a) *Actors & Handoffs*, (b) *Valid Rejection vs. Bug*, and (c) *Out-of-Scope / Exceptions*.
2. **Name Domain Anti-Goals:** List severe failures even if UI looks healthy (financial/calculation errors, stock integrity, state-machine violations, RBAC leaks, silent data loss).
3. **Cover Core SIT Dimensions:**
   - **Happy Path & State Transitions:** E2E persistence across UI, API, DB, and downstream screens.
   - **Black-Box Techniques (ISTQB CTFL v4.0 Ch. 4 — Shift-Left to `@api`/Unit):**
     - **EP & 2/3-Value BVA:** Test `min-1, min, max, max+1`, empty/null, `maxLen+1`, and pagination/filter bounds (`page <= 0`, `limit > max`, invalid `sort`) at `@api`/unit; at `@ui`, cover 1 valid partition + 1 validation wiring check.
     - **Decision Table Testing:** Enumerate multi-condition business rules (`Tier 3C`, pricing/discounts, eligibility, RBAC x state) in a compact `@api` data-driven table.
     - **State Transition Testing:** Cover valid transitions/reversals AND **invalid transition rejection** (`400`/`409`/`422` on forbidden jumps e.g. `Cancelled -> Paid`).
   - **Data Integrity Guards:** Duplicate key rejection (Create + Update) and FK / In-Use protection on Delete.
   - **Role & Permission Boundaries:** Positive access for authorized roles and negative rejection for unauthorized personas.
   - **Security & Abuse-Case Baseline:** IDOR/BOLA (cross-user/tenant resource ID access), XSS/injection payloads in text/search inputs, expired/missing/revoked tokens, upload MIME/extension/size spoofing, and PII/stack-trace leaks in API responses, logs, or CSV/Excel exports.
   - **API Contract Hygiene:** Verify HTTP status semantics (`400` vs `401`/`403` vs `404` vs `409` Duplicate vs `422` Validation), consistent error schema, and idempotency/double-submit protection on mutating/payment endpoints.
   - **Resilience & Timing Edge Cases:** Mid-transaction timeout/partial failure (no half-committed state), refresh/back-button during submit, concurrent edits (stale-version/last-write), and expired session mid-form.
   - **Cross-Screen Reflection (Two-Way):** Verify both **Create/Update reflection** and **Delete/Deactivate reversion** on every downstream consumer screen or report.
4. **Autonomous Testability Gate:** Classify each scenario by lowest capable layer (`unit > @api > @ui`) and readiness:
   - **`Automatable Now`** — seed, auth/role, endpoint, and verified source/`_map.json` selector/contract ready (**forbidden** if any step is `[UNEXPLORED]`).
   - **`Discovery Incomplete`** — contains `[UNEXPLORED]` wizard/flow steps lacking source or `_map.json`; complete `07` Level 2 `--flow` discovery before writing test code.
   - **`Needs Harness / Seed`** — blocked only by a specific missing seed, mock, or env flag (name it).
   - **`Manual / Blocked`** — unsafe or unautomatable in current env (e.g., live third-party OTP/payment without sandbox).

### 1.1 Transaction Impact Tracing & Data Lineage (Universal)

For every transactional action (submit, approve/reject, earn/redeem, checkout/pay, cancel/void/refund/return, expire/reprocess), validate all four lineage checkpoints:
1. **Upstream Rules & Inputs:** Verify active master configs/rules (rates, tiers, eligibility, quotas, pricing, blacklists) are honored.
2. **Primary State & Ledger Mutation:** Validate exact state transition, audit fields (`createdAt`/`updatedAt`/actor), and atomic delta (balance, stock, amount).
3. **Downstream Consumers & Side Effects:** Assert consistency across: *Balances/Quotas/Counters*, *User History & Detail Views*, *Backoffice Queues, Reports & CSV/Excel Exports*, and *Notifications/Webhooks/Reconciliation*.
4. **Reversal / Compensation Lineage (Two-Way):** On **cancel, reject, void, refund, or return**, re-verify every Step 3 consumer for accurate reversion (zero orphaned records, stale balances, or double-reversal).
- **Worker-Scoped Mutation Delta:** Scope pre- vs. post-action delta checks to `TEST_RUN_ID` or worker-isolated accounts/tenants so parallel workers never collide on global counts or totals.

## 2. The 5-Tier Topological Business-Flow Dependency Model

Execute authoring and seed design top-down by dependency tier (never sidebar/alphabetical order):

| Tier | Layer | Identification Rule |
|---|---|---|
| **Tier 1** | **System, Auth & Access** | Login, global params, RBAC, approver routing. Unblocks all downstream tiers. |
| **Tier 2** | **Content & Reusable Assets** | Media galleries, notification templates, reusable CMS assets. |
| **Tier 3A** | **Master Data — Base (Parent)** | Create/Edit calls **no** domain `/dropdown` lookup (or static only). Runs first. |
| **Tier 3B** | **Master Data — Child** | Calls **one** Tier 3A parent lookup. Follows its parent. |
| **Tier 3C** | **Master Data — Bridge / Rule** | Joins/restricts `>= 2` parent lookups or attaches compliance/business rules. |
| **Tier 4** | **End-User / Transactional** | Workflows reading Tier 1–3 configs and creating transactional records. |
| **Tier 5** | **Operations & Reports** | Dashboards, approval/fulfillment actions, CSV/Excel exports, and scheduler reports. |

**Runner Sequencing Rule (CI-First):** Governs authoring order and seed design — not runtime execution order. At runtime, child tests provision parents via API/setup hooks (`06` §4); global setup uses runner dependencies; sequential chaining requires `@serial` opt-in (`00` §6 C3).

## 3. 5-Factor Automation Prioritization Matrix (Waves 1–4)

Score candidate features 1–5 across five weighted factors:

| Factor | Weight | Score `5` (Highest) | Score `3` (Medium) | Score `1` (Lowest) |
|---|---:|---|---|---|
| **F1 — Business Criticality** | 30% | Revenue/money, stock, reimbursement, Auth/RBAC | Core workflow or engagement lifecycle | Static lookup or passive info |
| **F2 — Unblocking Power** | 25% | Base entity read by `>= 3` downstream screens | Read by 1–2 downstream screens | Leaf report (0 consumers) |
| **F3 — Usage Frequency** | 20% | High-traffic journey or daily ops screen | Periodic config or weekly report | Rare/annual admin screen |
| **F4 — Technical Hazard** | 15% | Raw SQL, async queues/webhooks, state machines | Standard CRUD with FK/In-Use guards | Simple single-table CRUD |
| **F5 — Automation ROI** | 10% | Multi-screen E2E chain error-prone manually | Standard CRUD + validation | Single-action read-only |

**Formula:** `Priority Score = 0.30*F1 + 0.25*F2 + 0.20*F3 + 0.15*F4 + 0.10*F5`
- **`P0 — Critical` (`4.20–5.00`) / Wave 1:** Auth gatekeepers, base master data, primary happy paths -> `@smoke` (PR gate).
- **`P1 — High` (`3.40–4.19`) / Wave 2:** Bridge/rule configs, secondary lifecycles, mutating ops reports -> `@critical` (staging gate).
- **`P2 — Medium` (`2.50–3.39`) / Wave 3:** Read/export reports, secondary profile/template flows -> `@regression` (nightly).
- **`P3 — Low` (`1.00–2.49`) / Wave 4:** Low-frequency admin configs & diagnostics -> `@regression` (RC / on-demand).
- **Golden Topological Constraint:** Within any dependency chain, topological order overrides raw score.

## 4. 4-Level Risk Severity Matrix (`S1–S4`: Impact x Likelihood x Blast Radius)

Reserve **`S1–S4`** for Risk/Defect Severity (never mix with `P0–P3`). Every test plan, wave table, and scenario spec must expose **separate** `Priority (P0–P3)` and `Risk Severity (S1–S4)` columns/fields — e.g., `| CHK-01 | P0 (@smoke) | S1 (Payment) | Discovery Incomplete ([UNEXPLORED: step 3]) |`. Blast Radius: **Wide** (`>= 3` consumers), **Cross-Screen** (`1–2`), **Isolated** (`0`).

| Severity | Impact x Likelihood | Typical Blast Radius & Triggers | Action Timing |
|---|---|---|---|
| **`S1 — Critical`** | `High x High` | **Wide (`>= 3`):** Payment/financial errors, auth/RBAC bypass, suite-blocking state pollution, raw-SQL crash. | Fix immediately. |
| **`S2 — High`** | `High x Medium`, `Medium x High`, or `High x Low` *(Wide)* | **Cross-Screen (`1–2`) / high-impact rare:** Missing two-way reflection, missing `In-Use`/`Duplicate` guards, broken core transitions, double-charge. | Fix immediately after `S1`. |
| **`S3 — Medium`** | `Medium x Medium/Low`, `High x Low` *(Isolated)*, `Low x High` | **Isolated (`0`):** DTO boundary/format gaps, secondary search columns, pagination/cancel dialog gaps. | Fix in feature hardening. |
| **`S4 — Low`** | `Low x Medium/Low` | **Isolated (`0`):** Cosmetic formatting, minor sort hygiene, zero downstream impact. | Fix last or backlog. |

## 5. Defect & Pending Confirmation Reporting Standard

Report `Confirmed Defect` or `Pending Confirmation` findings (`00` §3) with strictly:
1. **Classification:** `Confirmed Defect` (3/3 checks pass) or `Pending Confirmation`.
2. **Observed vs Expected:** Symptom, API status/body, affected screen/flow.
3. **Reproduction Steps:** Minimal deterministic steps and env/persona context.
4. **Code Path & Blast Radius:** Exact production `file:line` (read-only) and impacted consumers.
5. **Open Question (`Pending Confirmation` only):** Single concrete business-rule question.

## 6. CI Pipeline Tier Mapping & Shift-Left Layering

| Tier Tag | Priority | Trigger | Target Env | Time Budget | Blocking |
|---|---|---|---|---|---|
| `@smoke` | `P0` | Every PR / commit | `ci` or `local` | <= 5 min (fail-fast) | Yes — merge gate |
| `@critical` | `P1` | Post-deploy staging | `staging` | <= 20 min | Yes — promotion gate |
| `@regression` | `P2–P3` | Nightly / RC | `staging` / `ci` (sharded) | No hard cap | Blocks RC |

- **Cumulative Execution & Single Tier:** `@critical` runs `@smoke` + `@critical`; `@regression` runs all tiers (all exclude `@quarantine` per `00` §6 C6). Tag each test with **1** earliest tier.
- **Shift-Left Layering:** Prove rules at the lowest capable layer (`unit > @api > @ui`). Keep validation matrices, boundary grids, and RBAC matrices at `@api`; reserve `@ui` for wiring, rendering, and cross-screen reflection (`@smoke` = `@api` checks + 1 `@ui` happy path per `P0`).
- **Budget Breach:** If `@smoke` > 5 min, demote slowest specs to `@critical` or push down to `@api` — never delete coverage.
