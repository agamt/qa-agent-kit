# Test Completion Report Template (ISTQB CTFL v4.0 §5.3.2 / ISO 29119-3)

> **Portable, Framework-Agnostic & Zero-PII.** Never paste tokens, cookies, passwords, internal secret URLs, or production PII into this report.
> **Output Directory:** Store generated reports under `REPORT_DIR` (default `reports/`) — separate from Playwright's `test-results/`.
> **Stakeholder HTML/PDF Export (No Manual `.md` Conversion Needed):**
> - **Standard CI Summary:**
>   `node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --html reports/test-summary.html`
> - **Full ISTQB + UAT Visual Evidence Report (with `EVIDENCE_MODE=uat-final`):**
>   Copy `templates/uat-report-meta.example.json` to a local metadata JSON (e.g., `reports/uat-meta.json`), fill in the plain-language summary/risks/defects, and run:
>   `node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/results.json --meta reports/uat-meta.json --html reports/uat-report.html`
>   This writes a lightweight HTML report referencing masked screenshots in `reports/evidence/*.png` (relative links). Open `reports/uat-report.html` in Chrome/Edge and click **Print / Save as PDF** for a single stakeholder-ready PDF.

---

## Tier 1 — Compact Wave Summary (PR / End-of-Wave)

Use this compact mode at the end of a single Wave or feature PR to keep token usage lean while preserving ISTQB traceability.

### 1. Header & Execution Profile
- **Wave / Feature:** `<Wave N — domain-feature>`
- **Verdict (Canonical Status — `core/00` §4):** `<Clean Pass | Pass with Findings | Fail | Blocked | Unavailable>`
- **Target Env & Build:** `TARGET_ENV=<local|staging|ci>` | **Commit/Build:** `<sha-or-tag>` | **Run Timestamp:** `<ISO-8601>`
- **Locked Profile:** `VIEWPORT=<1366x768>` | `TIMEZONE=<UTC>` | `LOCALE=<en-US>`

### 2. Test Measures (From Deterministic Parser)

| Tier | Total | Passed | Failed | Flaky | Skipped |
|---|---:|---:|---:|---:|---:|
| `@smoke` | `0` | `0` | `0` | `0` | `0` |
| `@critical` | `0` | `0` | `0` | `0` | `0` |
| `@regression` | `0` | `0` | `0` | `0` | `0` |
| **Total** | **`0`** | **`0`** | **`0`** | **`0`** | **`0`** |

### 3. Deviations, Defects & Evidence
- **Deviations (`@quarantine` / Skipped / `Can-Fail` Proof):** `<none | list @quarantine (issue:<id>, expires:<YYYY-MM-DD>), skipped IDs, and 1-line Can-Fail proof>`
- **Unresolved Defects & Residual Risks:** `<none | ID, Confirmed Defect vs Pending Confirmation, Severity S1–S4, plain-language business impact>`
- **Evidence Paths:** `<reports/results.json, reports/test-summary.html (PDF-ready), reports/html/index.html, git diff summary>`
- **Lesson Candidate (Max 1 line — `core/03`):** `<none | 1 sanitized pattern line>`

---

## Tier 2 — Full Release Completion Report (Release / Milestone Sign-Off)

Use this full ISTQB CTFL v4.0 §5.3.2 structure for release candidates, milestones, or non-technical stakeholder sign-off.

### 1. Executive Summary (Plain Language)
- **Release / Milestone:** `<vX.Y.Z / Sprint N>`
- **Overall Verdict (`core/00` §4):** `<Clean Pass | Pass with Findings | Fail | Blocked | Unavailable>`
- **Release Recommendation:** `<Ready to Ship | Ship with Accepted Risks | Hold — Blockers Remain>`
- **Summary for Non-Technical Stakeholders (2–3 sentences):** `<What was tested, whether key user journeys work, and any user-facing risk in plain language.>`

### 2. Scope & Execution Profile
- **In-Scope Features / Modules:** `<list `<domain>-<feature>` pairs or modules>`
- **Out-of-Scope / Deferred:** `<explicitly excluded areas and reason>`
- **Target Environment:** `TARGET_ENV=<staging|ci>` | **App Version / Commit:** `<version / short-sha>`
- **Execution Profile:** `VIEWPORT=<1366x768>` | `TIMEZONE=<UTC>` | `LOCALE=<en-US>` | `AUTH_MODE=<api|ui>` | `ALLOW_MUTATION=<true|false>`
- **Run Window:** `<Start ISO-8601>` -> `<End ISO-8601>` | **Duration:** `<Xm Ys>`

### 3. Exit Criteria Evaluation (`core/00` §4 & `core/02`)

| Exit Criterion | Target | Observed | Result |
|---|---|---|---|
| Blocking tiers (`@smoke` / `@critical`) hard failures | `0` | `<N>` | `<Pass / Fail>` |
| Global / setup errors & 0-test guard | `0` errors, `> 0` tests | `<observed>` | `<Pass / Fail>` |
| Soft-assert & flaky audit | `0` unreviewed findings | `<N>` flaky, `<N>` soft | `<Pass / Findings>` |
| Open `S1` / `S2` `Confirmed Defect` | `0` blockers | `<N>` | `<Pass / Fail>` |
| Expired `@quarantine` tags | `0` | `<N>` | `<Pass / Fail>` |
| Diff boundary & Zero-Production-Touch | `0` violations | `<verified>` | `<Pass / Fail>` |

### 4. Test Measures (Deterministic Metrics)

| Tier | Total | Passed | Failed | Flaky | Skipped | Pass Rate |
|---|---:|---:|---:|---:|---:|---:|
| `@smoke` (`P0`) | `0` | `0` | `0` | `0` | `0` | `0%` |
| `@critical` (`P1`) | `0` | `0` | `0` | `0` | `0` | `0%` |
| `@regression` (`P2–P3`) | `0` | `0` | `0` | `0` | `0` | `0%` |
| **Total** | **`0`** | **`0`** | **`0`** | **`0`** | **`0`** | **`0%`** |

### 5. Deviations from Plan
- **Quarantined Tests (`@quarantine`):**
  - `<Scenario ID / Test Title>` — `issue:<id>`, `expires:<YYYY-MM-DD>`, reason: `<plain-language reason>`
- **Skipped / Descoped Tests:** `<list or None>`
- **`Can-Fail` (Sabotage) Verification Proof:** `<Scenario ID -> red on line X -> restored -> green | N/A>`
- **Environment / Harness Parity Notes:** `<any local-vs-staging difference noted in adapter/project-lessons.md or None>`

### 6. Unresolved Defects & Residual Risks

| Ref / Scenario ID | Classification | Severity | Plain-Language Impact | Status / Owner |
|---|---|---|---|---|
| `<ID>` | `<Confirmed Defect \| Pending Confirmation>` | `<S1–S4>` | `<Impact on end users / business>` | `<Open / Needs PO Decision>` |

### 7. Evidence Artifacts & Lessons Learned
- **Machine-Readable Source:** `reports/results.json` (parsed via `parse-playwright-json.mjs`) / `reports/junit.xml`
- **Stakeholder Report (HTML / PDF):** `reports/test-summary.html` (Print -> Save as PDF) & `reports/html/index.html`
- **Failure Artifacts (if any):** `test-results/` (screenshots, traces, videos — retained on failure only)
- **Lesson Learned (`core/03`, max 1 sanitized line):** `<none | 1-line reusable pattern>`
