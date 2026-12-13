# Project Profile — `<project-name>` (Playwright + Cucumber BDD Starter Adapter)

> **Runner Mode:** `cucumber-bdd` (Playwright + `@cucumber/cucumber` + Page Object Model)
> **Framework Adapter:** `qa-agent-kit/templates/adapters/playwright.md` (Track B)
> **Execution Mode:** `parallel` (default) | `serial` (opt-in — reason: `<...>`, approved: `<who/date>`)
> Copy this file to `qa-agent-kit/adapter/project-profile.md` and fill in `<placeholders>` during Phase 0 onboarding (`../core/05-project-onboarding.md`).

## 1. Workspace Sub-Repo Map & Edit Policy

| Folder / Sub-Repo | Contents | Edit Policy |
|---|---|---|
| `<bdd-dir>/` | `src/features/`, `src/steps/`, `src/pages/`, `src/support/`, `cucumber.cjs`, `.env` | **Allowed** (narrowest test layer) |
| `<backend-repo>/libs/test/` *(optional)* | In-memory seeds, mocks, raw-SQL emulation, runner bootstrap | **Allowed** (test harness only; requires contract test + restart) |
| `<backend-repo>/src/` | Production backend application | **FORBIDDEN** (read-only for RCA evidence) |
| `<frontend-repo>/src/` | Production frontend application | **FORBIDDEN** (read-only for RCA evidence) |

## 2. Shell & Environment Rules

- Shell / OS: `<Windows PowerShell (npm.cmd / npx.cmd) | bash / zsh>`
- Non-secret env keys to inspect (never print secrets or `auth-state*.json`): `TARGET_ENV`, `BASE_URL`, `API_URL`, `AUTH_MODE`, `ALLOW_MUTATION`, `TEST_RUN_ID`, `TIMEZONE`, `LOCALE`, `RETRIES`, `REPORT_ENABLED`, `REPORT_TYPES`, `REPORT_DIR`, `EVIDENCE_MODE`, `UAT_MASK_SELECTORS`, `BROWSER`, `HEADLESS`, `VIEWPORT`, `WORKERS`, `SOFT_ASSERT`.
- **Shared environment guard:** Ask before running mutating scenarios when `AUTH_MODE` points to a shared non-local environment.
- **Concurrency lock:** `<e.g. 1 Playwright/Cucumber run at a time against shared in-memory backend>`

## 3. Verified Commands (`<bdd-dir>/package.json`)

- **Typecheck, Forbidden & Traceability Scan (read-only):** `node qa-agent-kit/scripts/run-qa-checks.mjs --fail-fast --check-forbidden --check-traceability "typecheck::npx tsc --noEmit -p ." "lint::npx prettier --check <changed files>"`
- **Step binding dry-run:** `npm run test:dry -- -p <profile>` (must report `0` undefined and `0` ambiguous steps)
- **Targeted scenario / profile run:** `npm run test:<profile>` or `npm run test:<profile> -- --name "<scenario>"` (never invoke `cucumber-js <file>` without `--profile` if `default` defines full-suite paths)
- **Flakiness proof (`repeat_command` — `Senior Rigor Track`):** `<e.g. run targeted scenario 2x back-to-back after state_reset_command>`
- **Text-only failure parser (fail-closed):** `node qa-agent-kit/scripts/parse-playwright-json.mjs --file reports/json/cucumber-report.json` (or project `npm run report:failures`; never read raw `reports/json/*.json`, `screenshots/*.png`, or `reports/html/**`)
- **Script-first live DOM & API discovery (`_map.json`):** `node qa-agent-kit/scripts/capture-flow.mjs --discover "<url>" --out "<temp-dir>"` (local structure diff: `--diff <base.json> <curr.json>`)
- **Endpoint-to-UI map refresh (if configured):** `npm run map:endpoints`
- **Harness contract tests (if applicable):** `<e.g. npx vitest run ...>`

## 4. Server Ownership & Seed Reset Rules

- **Agent-owned local test server(s):** `<fill command, ports, readiness string, or "None">`
- **User-owned dev server(s) (ask before touching):** `<e.g. frontend :5174, backoffice :5173>`
- **Seed reset rule (`state_reset_command`):** `<restart in-memory server before final proof if earlier runs mutated seeds>`
- **Mutation-allowed envs (`ALLOW_MUTATION=true`):** `<e.g. local, ci>`
- **Cleanup/reset API:** `<endpoint or "None (per-test teardown)">`
- **CI provider & tier triggers:** `<e.g. GitHub Actions: @smoke on PR, @critical on staging, @regression nightly>`
- **Artifact retention:** `<e.g. 7 days on failure>`

## 5. Report Matching & Defect Tracking Rules

- Pick reports by modification time (`LastWriteTime`), never alphabetical filename sort; match failure and soft-assert/bug reports to the exact same run timestamp.
- When `SOFT_ASSERT=true`, exit code `0` never proves `Clean Pass`; inspect the timestamp-matched soft-assert/bug report.
- **`Confirmed Defect` destination:** `<path to defect log or issue tracker>`
- **`Pending Confirmation` destination:** `<path to confirmation notes>`

## 6. Framework Overrides & Precedence Rules

- **Explicit topological `paths`:** Required only for `@serial` profiles; parallel profiles use `parallel: N` (adapter §A11).
- **Custom assertion / reporting wrappers:** `<document any custom validation-log expect wrapper or BasePage helpers that override generic Playwright rules>`
- **Gherkin style precedence:** `<document whether project testing patterns override generic declarative-only rules>`

## 7. Centralized Adapter References

- `qa-agent-kit/adapter/project-lessons.md` — Active parity gaps, DOM pitfalls, and rolling lessons log.
- `qa-agent-kit/adapter/project-domain-map.md` — Topological sequence, value chains, prioritization waves, and `endpoint-ui-map/` wiring.
- `qa-agent-kit/adapter/project-testing-patterns.md` — Concrete project-specific UI/BDD patterns.
