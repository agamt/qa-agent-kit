# Framework Adapter — Playwright (Track A: @playwright/test | Track B: Cucumber BDD on Playwright)

> Syntax-only translation of `core/00` §6, `02` §6, `04` §6, and `06` §4. Never duplicate principles here.

## A1. Command Map

**Track A (`@playwright/test`):**
- `static_command`: `npx tsc --noEmit` (plus `npx prettier --check <files>`)
- `discover_command`: `npx playwright test --list`
- `focused_command`: `npx playwright test <file> --grep "<title>"`
- `repeat_command`: `npx playwright test <file> --grep "<title>" --repeat-each=3`
- `parallel_command`: `npx playwright test <file> --workers=2 --fully-parallel`
- `tier_command`: `npx playwright test --grep "@smoke|@critical"` *(never escape `|` as `\|` in JS regex)*
- `exclude_command`: `npx playwright test --grep-invert "@quarantine|@mutating"`
- `parser_command`: `node qa-agent-kit/scripts/parse-playwright-json.mjs --file <REPORT_DIR>/results.json` (add `--html <REPORT_DIR>/triage-report.html` for print-to-PDF; `--label <init|regression|retest|uat>` when `REPORT_HISTORY=true`; `--reindex` to rebuild `<REPORT_DIR>/runs/index.md`; exits `1` on `Fail`, `0` tests, or expired `@quarantine`)

**Track B (Cucumber BDD on Playwright):**
- `static_command`: `npx tsc --noEmit -p .`
- `discover_command`: `npm run test:dry -- -p <profile>`
- `focused_command`: `npm run test:<profile> -- --name "<scenario>"`
- `repeat_command`: Run focused scenario 2x back-to-back after `state_reset_command`
- `parallel_command`: `npx cucumber-js -p <profile> --parallel 2 --order random`
- `tier_command`: `--tags "@smoke or @critical"`
- `exclude_command`: `--tags "not @quarantine and not @mutating"`
- `parser_command`: `node qa-agent-kit/scripts/parse-playwright-json.mjs --file <REPORT_DIR>/json/cucumber-report.json` (auto-detects Cucumber JSON + enforces 0-scenario & `@quarantine` gates; or project `npm run report:failures`)

## A2. Tag Syntax & Tier Selection

- **Track A:** Attach 1 tier + 1 layer tag via `{ tag: ['@smoke', '@ui'] }` on `test()` or `test.describe()`. Quarantine via `annotation: { type: 'quarantine', description: 'issue:ABC-1 expires:YYYY-MM-DD' }` alongside `@quarantine`. Deferred `S2–S4` `Confirmed Defect`: `test.fail(true, 'issue:ABC-2')` (triggers Confirmation Testing automatically when fixed).
- **Track B:** Place `@smoke @ui` above `Scenario` / `Feature`. For `@quarantine`, put `@issue:ABC-1 @expires:YYYY-MM-DD` tags or `quarantine issue:ABC-1 expires:YYYY-MM-DD` in the `Scenario` description line so JSON parsers validate expiry deterministically.

## A3. Env Loading & Multi-Target Config

- **Track A (`playwright.config.ts`):** `import 'dotenv/config'`; define `requireEnv(key)` that throws fast on missing required vars. Set:
  ```ts
  export const TEST_RUN_ID =
    process.env.TEST_RUN_ID?.trim() || process.env.GITHUB_RUN_ID || process.env.CI_PIPELINE_ID || `run-${Date.now().toString(36)}`;
  const grepInvert = process.env.ALLOW_MUTATION === 'false' ? /@quarantine|@mutating/ : /@quarantine/;
  ```
  Configure `use.baseURL = requireEnv('BASE_URL')`, `forbidOnly: !!process.env.CI`, `workers: process.env.WORKERS ? Number(process.env.WORKERS) : undefined`, and `grepInvert`.
- **Track B (`cucumber.cjs` + World):** Load `dotenv/config` at top of `cucumber.cjs`; validate required env and resolve `TEST_RUN_ID` fallback in `BeforeAll` / World constructor.

## A4. Fixed Execution Profile

- **Track A (`use` in `playwright.config.ts`):**
  ```ts
  viewport: parseViewport(process.env.VIEWPORT ?? '1366x768'),
  timezoneId: process.env.TIMEZONE ?? 'UTC',
  locale: process.env.LOCALE ?? 'en-US',
  headless: process.env.HEADLESS !== 'false',
  ```
- **Never** use `viewport: null` or `launchOptions: { args: ['--start-maximized'] }` as default. Place `viewport` after `...devices[...]` so presets never overwrite `1366x768`.
- **Track B:** Pass identical `viewport`, `timezoneId`, `locale`, and `headless` options to `browser.newContext(...)` and `chromium.launch(...)`.

## A5. Auth Strategy (Programmatic + Per-Worker Isolation)

- **Track A:** Default `AUTH_MODE=api` in a `setup` project (`auth.setup.ts`) saving `.auth/<role>.json` (`mock` gated to `TARGET_ENV=local`). For parallel tests mutating user-scoped state (cart, wallet, quota, single-session tokens), provision worker-indexed states (`.auth/<role>-w${testInfo.parallelIndex}.json`) instead of sharing one mutable account across workers.
- **Track B:** Generate `.auth/<role>.json` (or per-worker state via `process.env.CUCUMBER_WORKER_ID`) in `BeforeAll`/`Before` and pass `storageState` to `browser.newContext(...)`.

## A6. Data Isolation Helpers & 1-to-1 Layout

- **Track A:** Organize as `scenarios/<domain>-<feature>.md` <-> `tests/<layer>/<domain>-<feature>.spec.ts` (`tests/api/`, `tests/ui/`), `pages/`, `fixtures/`. Use `test.extend` fixtures providing `uid = \`${prefix}-${TEST_RUN_ID}-${testInfo.workerIndex}-${rand}\``, `request` (`APIRequestContext`) for API setup, and `finally`/post-`use()` teardown.
- **Crash-Resilient TTL Janitor:** On `ALLOW_MUTATION=true` runs, run a pre/post sweep deleting stale records matching test prefix + older than TTL (e.g., `> 2h`) so worker crashes never leak state.
- **Track B:** Organize as `src/features/<layer>/<domain>-<feature>.feature`, `src/steps/`, `src/pages/`, `src/support/`. Store created IDs on `World` for guaranteed `After` teardown.

## A7. Waits, Allowed & Forbidden APIs

- **Allowed:** Web-first `expect(locator)`, `expect.poll(...)`, `page.waitForResponse(...)` (started before action), `page.waitForURL(...)`.
- **Forbidden:** `waitForTimeout(...)`, `{ force: true }`, `.only` / `@only`, `.skip` / `@ignore` (without Human Gate), `page.pause()`, `test.describe.serial` (except `@serial` opt-in).

## A8. Retry & Quarantine Config

- **Track A:** `retries: process.env.CI ? Math.min(Number(process.env.RETRIES || 1), 1) : 0`. Non-blocking quarantine job: `npx playwright test --grep "@quarantine"`.
- **Track B:** Pass `--retry 1` in CI profile only; exclude `@quarantine` from blocking profiles and run `--tags "@quarantine"` non-blocking.

## A9. Artifact-on-Failure, Reporters & Sharding

- **Directory Separation (Mandatory):** Keep `outputDir: 'test-results'` strictly separate from `REPORT_DIR` (default `'reports'`).
- **Track A (`playwright.config.ts`):** Set `outputDir: 'test-results'` and `use: { screenshot: 'only-on-failure', trace: 'retain-on-failure', video: 'retain-on-failure' }`. Attach fixture-level `console.error` + `pageerror` collector and `testInfo.attach` for redacted API req/res on failure.
  ```ts
  const reportDir = process.env.REPORT_DIR || 'reports';
  const reportEnabled = process.env.REPORT_ENABLED !== 'false';
  const reportTypes = (process.env.REPORT_TYPES || 'html,json,junit').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const reporters: ReporterDescription[] = [['list']];
  if (process.env.PW_SHARDED === 'true') {
    reporters.push(['blob', { outputDir: `${reportDir}/blob` }]);
  } else {
    if (reportEnabled && reportTypes.includes('html')) reporters.push(['html', { outputFolder: `${reportDir}/html`, open: 'never' }]);
    if (reportEnabled && reportTypes.includes('junit')) reporters.push(['junit', { outputFile: `${reportDir}/junit.xml` }]);
    if (process.env.CI || (reportEnabled && reportTypes.includes('json'))) reporters.push(['json', { outputFile: `${reportDir}/results.json` }]);
  }
  ```
  When sharded (`PW_SHARDED=true`), merge shards in CI before parsing: `npx playwright merge-reports --reporter html,json,junit <REPORT_DIR>/blob` (set `PLAYWRIGHT_JSON_OUTPUT_NAME=<REPORT_DIR>/results.json`), then run `parse-playwright-json.mjs`.
- **UAT Evidence Mode (`EVIDENCE_MODE=uat-final`):** Attach masked pre-teardown `@ui` screenshots via `UAT_MASK_SELECTORS` in `fixtures/index.ts` (zero-cost no-op in default `on-failure` mode).
- **Per-Run History (`REPORT_HISTORY=true`):** Archives self-contained `summary.md`, `meta.json`, and isolated `uat-report.html` + `./evidence/` into `<REPORT_DIR>/runs/<ts>_<env>_<label>_<STATUS>/` (auto-disabled when `CI=true` unless `--history`); keep `reports/` (including `reports/runs/`) gitignored.
- **Track B (`cucumber.cjs`):** Write `json:${reportDir}/json/cucumber-report.json` (plus `html`/`junit` when `REPORT_ENABLED !== 'false'`) and parse with `parse-playwright-json.mjs` (enforces 0-scenario Fail guard).

## A10. CI Job Matrix

| Job | Filter | Target Env | Mode |
|---|---|---|---|
| PR Gate | `@smoke` | `TARGET_ENV=ci` | Blocking |
| Staging Deploy | `@smoke\|@critical` (run `"@smoke|@critical"` in CLI) | `TARGET_ENV=staging` | Blocking |
| Nightly / RC | All (excl. `@quarantine`), `--shard=i/n` + `blob` -> `merge-reports` | `staging` / `ci` | Blocking RC |
| Quarantine | `@quarantine` | `staging` / `ci` | Non-blocking |

## A11. Runtime / DOM Hygiene Syntax

1. **Idempotent Checkboxes, Placeholders & Virtualized Grids:** Use `.check()` / `if (!(await cb.isChecked())) await cb.check()`; exclude empty-state placeholder rows when counting; scroll horizontally before reading virtualized columns.
2. **Async List Count, Skeletons & Counters:** Wait for container/first row before `locator.count()`; assert `toHaveText(/\S/)` on skeleton-reused nodes; poll animated counters with `expect.poll`.
3. **Overlays, Center-Scroll & Responsive Nav:** Register `page.addLocatorHandler(...)` for lazy banners; scroll targets with `block: 'center'`; handle desktop + drawer nav dynamically.
4. **Dialogs, Redirects & Modals:** Start `page.waitForEvent('dialog')` before click; intercept post-submit redirects (`page.route`) and `waitForURL`; scope locators inside active modal wrappers.
5. **Fresh Page Objects & Envelope APIs:** Construct Page Objects per test from active `page`; assert business `{ isSuccess }` payload alongside `[200, 201]` status.

## A12. API Layer (`@api`) Contract & BVA Syntax

```ts
const bvaCases = [
  { name: 'min-1 (reject)', qty: 0, status: 400 },
  { name: 'min (accept)', qty: 1, status: 201 },
  { name: 'max (accept)', qty: 99, status: 201 },
  { name: 'max+1 (reject)', qty: 100, status: 422 },
];
for (const tc of bvaCases) {
  test(`ORD-BVA ${tc.name}`, { tag: ['@smoke', '@api'] }, async ({ request }) => {
    const res = await request.post(`${process.env.API_URL}/orders`, { data: { qty: tc.qty } });
    expect(res.status()).toBe(tc.status);
  });
}
```
