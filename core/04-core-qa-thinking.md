# 04 — Core QA Thinking: Domain Analysis, Flow Sequencing & Prioritization (Portable Core)

Universal QA thinking module covering requirement/edge-case analysis, SIT design, topological business-flow sequencing, automation prioritization, and risk scoring. Works independently of any specific test framework or application stack.

## 1. Requirement, Edge-Case & SIT Analysis

Before writing test cases or automation for any feature:

1. **Ground Intent in Code & Specs:** If a ticket or AC exists, verify it against the real route, component, DTO/schema, and API handler. If no ticket exists, read the actual implementation first, summarize observed behavior, and ask one focused clarifying question only where behavior is ambiguous or contradicts domain invariants.
   - **3-Question Best-Guess Intake (Ambiguous Specs — Planning Phase Only):** When business rules are unclear or incomplete, ask up to 3 targeted questions with your code-backed best guess attached before designing scenarios: (a) *Actors & Cross-Role Handoffs* (who initiates, approves, or views?), (b) *Valid Rejection vs. Bug* (which failures are expected business rules vs. defects?), and (c) *Explicit Out-of-Scope / Exceptions* (cutoffs, overrides, or excluded states).
2. **Name Domain Anti-Goals:** Explicitly list what constitutes a severe failure even if the UI appears to work (financial/calculation accuracy, stock/inventory integrity, status state-machine violations, RBAC/permission leaks, silent data loss).
3. **Cover Core SIT Dimensions:**
   - **Happy Path & State Transitions:** End-to-end persistence across UI, API, DB, and downstream screens.
   - **Boundary & Format Guards:** Empty required inputs, min/max length, numeric/date bounds (`start >= end`, negative/zero amounts, future dates), whitespace/case normalization, invalid file MIME/size.
   - **Data Integrity Guards:** Duplicate key rejection (on both Create and Update) and Foreign-Key / In-Use protection on Delete.
   - **Role & Permission Boundaries:** Positive access for authorized roles and negative rejection for unauthorized personas.
   - **Security & Abuse-Case Baseline:** IDOR/BOLA (accessing or mutating another user/tenant's resource by ID), XSS/HTML/injection payloads in text and search inputs, expired/missing/revoked auth tokens, file upload MIME/extension/size spoofing, and sensitive data/PII/stack-trace leaks in API responses, console logs, or CSV/Excel exports.
   - **API Contract & Boundary Hygiene (Shift-Left):** Verify HTTP status semantics (`400` vs `401`/`403` vs `404` vs `409` Duplicate vs `422` Validation), consistent error response schema, pagination/filter bounds (`page <= 0`, `limit > max`, invalid `sort`), and idempotency/double-submit protection on mutating or payment endpoints.
   - **Resilience & Timing Edge Cases:** Network timeout or partial failure mid-multi-step transaction (no half-committed state), browser refresh or back-button during submit/checkout, concurrent edits on the same entity (two tabs/users — stale-version or last-write handling), and expired session/token mid-form submission.
   - **Cross-Screen Reflection (Two-Way):** Verify both **Create/Update reflection** and **Delete/Deactivate reversion** on every downstream consumer screen or report.
4. **Autonomous Testability Gate (Before Authoring):** Before writing test code, autonomously classify each proposed scenario by its lowest capable layer (`unit > @api > @ui`) and execution feasibility from actual code/env:
   - **`Automatable Now`** — seed, auth/role, endpoint, and selector/contract are ready.
   - **`Needs Harness / Seed`** — automatable once a specific missing seed, mock, or env flag is added (name the prerequisite).
   - **`Manual / Blocked`** — not safely automatable in current env (e.g., live third-party OTP/payment without sandbox).

### 1.1 Transaction Impact Tracing & Data Lineage (Universal)

For every transactional action (e.g., submit, approve/reject, earn/redeem, checkout/pay, cancel/void/refund/return, expire/reprocess), trace where the data enters, transforms, and is consumed — and validate all four lineage checkpoints:

1. **Upstream Rules & Inputs:** Identify every master config or business rule read during execution (rates, tiers, eligibility, quotas, pricing/currency, blacklists) and verify the transaction honors active rules.
2. **Primary State & Ledger Mutation:** Validate the exact state-machine transition, audit fields (`createdAt`/`updatedAt`/actor), and primary atomic delta (points/wallet balance, stock/inventory, amount).
3. **Downstream Consumers & Side Effects:** Trace every surface where the transaction flows and assert consistency:
   - *Balances, Quotas & Counters:* Member points/tier progress, remaining stock/reward quota, dashboard counters.
   - *User History & Detail Views:* Transaction history list, detail drawer/modal, status timeline.
   - *Backoffice Operations & Reports:* Approval/fulfillment queues, summary & detail reports, CSV/Excel exports, and scheduled/async jobs.
   - *Notifications & External Callbacks:* Emails, in-app notifications, webhooks, or reconciliation records.
4. **Reversal / Compensation Lineage (Two-Way):** Whenever a transaction is **cancelled, rejected, voided, refunded, or returned**, re-verify every affected downstream consumer in Step 3 to confirm accurate reversion (zero orphaned records, stale balances, or double-reversal).
- **Universal Mutation Delta & Cross-Surface Reconciliation:** Validate every data mutation (create, edit, delete, approve, cancel, refund, checkout) using pre- vs. post-action delta checks and cross-surface reconciliation — e.g., self-provisioned test records must shift list counts, balances, quotas, reports, and charts by the exact expected delta, and aggregated totals must reconcile across surfaces (`sum(buckets) === total KPI/table`).

## 2. The 5-Tier Topological Business-Flow Dependency Model

Never let sidebar layout or alphabetical filename sorting dictate test execution order or documentation order. Every screen or feature belongs to one of five dependency tiers executed top-down:

| Tier | Layer | Identification Rule |
|---|---|---|
| **Tier 1** | **System, Auth & Access Foundation** | Login, global system parameters, RBAC/role mapping, workflow approver routing. Unblocks all downstream features. |
| **Tier 2** | **Content & Reusable Assets** | Media galleries, email/notification templates, reusable CMS assets consumed by workflows. |
| **Tier 3A** | **Master Data — Base Entity (Parent)** | Create/Edit form calls **no** domain lookup/dropdown endpoint (e.g., `/dropdown`) or only static lookups. Must run first. |
| **Tier 3B** | **Master Data — Child Entity** | Form calls **one** Tier 3A parent lookup endpoint (e.g., `/dropdown`). Must follow its parent. |
| **Tier 3C** | **Master Data — Bridge / Mapping / Rule** | Joins or restricts entities by calling `>= 2` parent lookup endpoints (e.g., `/dropdown`) or attaching compliance/business rules. Must follow all parent entities. |
| **Tier 4** | **End-User / Transactional Journeys** | Public or authenticated user workflows that read Tier 1–3 configurations and generate transactional records. |
| **Tier 5** | **Operations, Monitoring & Reports** | Operational dashboards, approval/fulfillment actions, CSV/Excel exports, and audit/scheduler reports reading or mutating Tier 4 records. |

**Runner Sequencing Rule (CI-First):** The 5-Tier model governs **authoring order, seed/setup design, and prioritization** — not runtime execution order. At runtime, child tests provision parent data via API/setup hooks (`06-test-authoring-and-audit.md` §4). Global prerequisites (auth session, read-only base seed) use runner-level setup dependencies (syntax per framework adapter). Per-test sequential chaining is permitted only via `@serial` opt-in (`00-qa-principles.md` §6 C3).

## 3. 5-Factor Automation Prioritization Matrix (Waves 1–4)

Score candidate features or backlogs on a 1–5 scale across five weighted factors:

| Factor | Weight | Score `5` (Highest) | Score `3` (Medium) | Score `1` (Lowest) |
|---|---:|---|---|---|
| **F1 — Business & Financial Criticality** | 30% | Direct revenue/money, stock, reimbursement, or Auth/RBAC gatekeeper | Core user workflow or engagement lifecycle | Static lookup or passive informational screen |
| **F2 — Topological Unblocking Power** | 25% | Base/Parent entity read by `>= 3` downstream dropdowns, screens, or reports | Entity/Bridge read by 1–2 downstream screens | Leaf report with 0 downstream consumers |
| **F3 — Usage Frequency & Visibility** | 20% | High-traffic user journey or daily operational screen | Periodic config or weekly operational report | Rare/annual admin or diagnostic screen |
| **F4 — Technical & Regression Hazard** | 15% | Raw SQL aggregations, async queues/webhooks, multi-step state machines, cross-service proxies | Standard CRUD with FK/In-Use guards or cascading dropdowns | Simple single-table CRUD or basic list |
| **F5 — Automation ROI & Effort Saved** | 10% | Multi-screen E2E chain tedious/error-prone to test manually | Standard full CRUD + validation screen | Single-action read-only screen |

**Formula:** `Priority Score = 0.30*F1 + 0.25*F2 + 0.20*F3 + 0.15*F4 + 0.10*F5`

**Priority Tiers & Waves:**
- **`P0 — Critical` (`4.20–5.00`) / Wave 1:** Auth gatekeepers, core base master data, primary revenue/domain happy paths -> tagged `@smoke` (PR merge gate; see §6).
- **`P1 — High` (`3.40–4.19`) / Wave 2:** Bridge/rule configs, secondary lifecycles, state-mutating operational reports -> tagged `@critical` (staging promotion gate; see §6).
- **`P2 — Medium` (`2.50–3.39`) / Wave 3:** Read/export reports, secondary community/profile flows, templates -> tagged `@regression` (nightly full regression; see §6).
- **`P3 — Low` (`1.00–2.49`) / Wave 4:** Low-frequency admin configs and diagnostic logs -> tagged `@regression` (release candidate / on-demand; see §6).

**Golden Topological Constraint:** Within any dependency chain, **topological order overrides raw score** — never automate or execute a child/report screen before its parent setup and seed contract are stable.

## 4. 4-Level Risk Severity Matrix (`S1–S4`: Impact x Likelihood x Blast Radius)

Use **`S1–S4`** strictly for **Risk / Defect Severity** (keeping **`P0–P3` / Wave 1–4** reserved exclusively for Automation Prioritization in Section 3 so reports never mix priority and severity).

**Blast Radius Scale:**
- **Wide (`>= 3` downstream consumers):** Affects multiple modules, shared auth/payment infrastructure, or blocks downstream test tiers.
- **Cross-Screen (`1–2` downstream consumers):** Affects one or two dependent screens, dropdowns, or reports.
- **Isolated (`0` downstream consumers):** Contained within a single screen or leaf report.

| Severity | Impact x Likelihood | Typical Blast Radius & Triggers | Action Timing |
|---|---|---|---|
| **`S1 — Critical (Blocker)`** | `High x High` | **Wide (`>= 3`):** Payment/financial errors, auth/RBAC bypass, suite-blocking state pollution, or raw-SQL crashes. | Fix immediately before any lower severity. |
| **`S2 — High`** | `High x Medium`, `Medium x High`, or `High x Low` *(with Wide blast radius)* | **Cross-Screen (`1–2`) or high-impact rare failure:** Missing two-way cross-screen reflection, missing `In-Use`/`Duplicate` guards, broken core lifecycle transitions, or catastrophic edge cases (e.g., double-charge). | Fix immediately after `S1`. |
| **`S3 — Medium`** | `Medium x Medium`, `Medium x Low`, `High x Low` *(Isolated)*, or `Low x High` | **Isolated (`0`):** DTO boundary/format omissions, secondary search columns, pagination/cancel dialog gaps, or frequent minor UX annoyances. | Fix during standard feature hardening. |
| **`S4 — Low`** | `Low x Medium` or `Low x Low` | **Isolated (`0`):** Cosmetic formatting, non-critical sort hygiene, or minor cleanup with zero downstream impact. | Fix last or backlog. |

## 5. Defect & Pending Confirmation Reporting Standard

When reporting a `Confirmed Defect` or `Pending Confirmation` finding to developers or product owners (per `00-qa-principles.md` §3), include strictly:
1. **Classification:** `Confirmed Defect` (all 3 checks passed) or `Pending Confirmation` (rule confirmation needed).
2. **Observed vs Expected:** Exact symptom, API request/response status + body, and affected screen/flow.
3. **Reproduction Steps:** Minimal deterministic steps and environment/persona context.
4. **Code Path & Blast Radius:** Exact production `file:line` (read-only) and downstream consumers impacted.
5. **Open Question (for `Pending Confirmation` only):** Single concrete business-rule question needed to close ambiguity.

## 6. CI Pipeline Tier Mapping & Shift-Left Layering

| Tier Tag | Source Priority | Trigger | Target Env | Time Budget | Blocking |
|---|---|---|---|---|---|
| `@smoke` | `P0` | Every PR / commit | `TARGET_ENV=ci` or `local` | <= 5 min wall-clock (fail-fast) | Yes — merge gate |
| `@critical` | `P1` | Post-deploy to staging | `TARGET_ENV=staging` | <= 20 min | Yes — promotion gate |
| `@regression` | `P2–P3` | Nightly / scheduled + RC | `staging` / `ci` (sharded) | No hard cap | Blocks release candidate |

- **Cumulative Execution:** `@critical` runs `@smoke` + `@critical`; `@regression` runs all tiers. All blocking runs exclude `@quarantine` (`00-qa-principles.md` §6 C6).
- **Single Tier Rule:** Tag each test with the earliest tier where it must run (never assign multiple tier tags to one test).
- **Shift-Left Layering:** Prove every rule at the lowest capable layer (`unit > @api > @ui`). Keep validation matrices, boundary permutations, and RBAC permission grids at `@api`; reserve `@ui` for user-visible wiring, rendering, and cross-screen reflection. For `@smoke`, prefer `@api` checks plus 1 `@ui` happy path per `P0` journey.
- **Budget Breach:** If `@smoke` exceeds 5 minutes, demote the slowest specs to `@critical` or push checks down to `@api` — never delete coverage to meet the budget.

---
*Consolidated from `business-flow-sequencing` (skill & steering) and `bdd-coverage-gap-audit` §6 (Risk Matrix).*
