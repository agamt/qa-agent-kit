# Framework Adapter — Playwright (Track A: @playwright/test | Track B: Cucumber BDD on Playwright)

> Syntax-only translation of `core/00` §6, `02` §6, `04` §6, and `06` §4. Never duplicate principles here.

## A1. Command Map

| Operation | Track A: `@playwright/test` | Track B: Cucumber BDD |
|---|---|---|
| `static_command` | `npx tsc --noEmit` | `npx tsc --noEmit -p .` |
| `discover_command` | `npx playwright test --list` | `npm run test:dry -- -p <profile>` |
| `focused_command` | `npx playwright test <file> --grep "<title>"` | `npm run test:<profile> -- --name "<scenario>"` |
| `repeat_command` | `npx playwright test <file> --grep "<title>" --repeat-each=3` | Run focused scenario 2x back-to-back after `state_reset_command` |
| `parallel_command` | `npx playwright test <file> --workers=2 --fully-parallel` | `npx cucumber-js -p <profile> --parallel 2 --order random` |
| `tier_command` | `--grep "@smoke\|@critical"` | `--tags "@smoke or @critical"` |
| `exclude_command` | `--grep-invert "@quarantine\|@mutating"` | `--tags "not @quarantine and not @mutating"` |
| `parser_command` | `node qa-agent-kit/scripts/parse-playwright-json.mjs --file <REPORT_DIR>/results.json` | Project `npm run report:failures` |

## A2. Tag Syntax & Tier Selection

- **Track A (`@playwright/test`):** Attach 1 tier + 1 layer tag via `{ tag: ['@smoke', '@ui'] }` on `test()` or `test.describe()`. Quarantine via `annotation: { type: 'quarantine', description: 'issue:ABC-1 expires:YYYY-MM-DD' }` alongside `@quarantine`.
- **Track B (Cucumber BDD):** Place `@smoke @ui` above `Scenario` / `Feature`. For `@quarantine`, place `# quarantine issue:ABC-1 expires:YYYY-MM-DD` directly above the scenario tags.

## A3. Env Loading & Multi-Target Config

- **Track A (`playwright.config.ts`):** `import 'dotenv/config'`; define `requireEnv(key)` that throws fast on missing required vars. Set `use.baseURL = requireEnv('BASE_URL')`, `forbidOnly: !!process.env.CI`, `workers: process.env.WORKERS ? Number(process.env.WORKERS) : undefined`, and dynamic `grepInvert` combining `@quarantine` + (`process.env.ALLOW_MUTATION === 'false'` ? `@mutating` : none).
- **Track B (`cucumber.cjs` + World):** Load `dotenv/config` at top of `cucumber.cjs`; validate required env in World constructor / `BeforeAll`.

## A4. Fixed Execution Profile

- **Track A (`use` in `playwright.config.ts`):**
  ```ts
  viewport: parseViewport(process.env.VIEWPORT ?? '1366x768'),
  timezoneId: process.env.TIMEZONE ?? 'UTC',
  locale: process.env.LOCALE ?? 'en-US',
  headless: process.env.HEADLESS !== 'false',
  ```
- **Never** use `viewport: null` or `launchOptions: { args: ['--start-maximized'] }` as default (headed mode keeps fixed viewport).
- Place `viewport` after `...devices[...]` so device presets do not overwrite the locked `1366x768` viewport.
- **Track B:** Pass identical `viewport`, `timezoneId`, `locale`, and `headless` options to `browser.newContext(...)` and `chromium.launch(...)`.

## A5. Auth Strategy (Programmatic + Session Reuse)

- **Track A:** Define a `setup` project (`auth.setup.ts`) that saves `.auth/<role>.json` via `AUTH_MODE=api` (preferred) or `ui`; gate `mock` strictly to `TARGET_ENV=local`. Test projects set `dependencies: ['setup']` and `use: { storageState: '.auth/<role>.json' }`.
- **Track B:** Generate `.auth/<role>.json` once in `BeforeAll` and pass `storageState` to `browser.newContext(...)`.

## A6. Data Isolation Helpers (Setup / Teardown)

- **Track A:** Use `test.extend` fixtures providing `uid = \`${prefix}-${TEST_RUN_ID}-${testInfo.workerIndex}-${rand}\``, `request` (`APIRequestContext`) for API setup, and cleanup after `await use(...)` (always runs). Organize as `tests/<tier-module>/<feature>.spec.ts`, `pages/`, `fixtures/`, and `test.step(...)`.
- **Track B:** Use `Before` / `After` hooks storing created IDs on `World` for guaranteed teardown. Organize as `features/`, `steps/`, `pages/`.

## A7. Waits, Allowed & Forbidden APIs

- **Allowed:** Web-first `expect(locator)`, `expect.poll(...)`, `page.waitForResponse(...)` (started before action), `page.waitForURL(...)`.
- **Forbidden:** `waitForTimeout(...)`, `{ force: true }`, `.only` / `@only`, `page.pause()`, `test.describe.serial` (except `@serial` opt-in).

## A8. Retry & Quarantine Config

- **Track A:** `retries: process.env.CI ? Math.min(Number(process.env.RETRIES || 1), 1) : 0`. Dedicated non-blocking quarantine job: `npx playwright test --grep "@quarantine"`.
- **Track B:** Pass `--retry 1` in CI profile only; exclude `@quarantine` from blocking profiles and run `--tags "@quarantine"` in a non-blocking job.

## A9. Artifact-on-Failure & Reporters

- **Track A:** `use: { screenshot: 'only-on-failure', trace: 'retain-on-failure', video: 'retain-on-failure' }`. Attach fixture-level `console.error` + `pageerror` collector (with explicit allowlist for known 3rd-party noise) and `testInfo.attach` for redacted API req/res on failure.
- **Reporters:** Always keep `'list'`. When `REPORT_ENABLED !== 'false'`, parse `REPORT_TYPES` (`html`, `json`, `junit`, or custom) into `REPORT_DIR` (`results.json`, `html` with `open: 'never'`, `junit.xml`).
- **Exit-0 Guard:** `@playwright/test` fails on 0 matched tests by default (never pass `--pass-with-no-tests`). Cucumber exits `0` on 0 scenarios, so CI must assert scenario count `> 0`.

## A10. CI Job Matrix

| Job | Filter | Target Env | Mode |
|---|---|---|---|
| PR Gate | `@smoke` | `TARGET_ENV=ci` | Blocking |
| Staging Deploy | `@smoke \| @critical` | `TARGET_ENV=staging` | Blocking |
| Nightly / RC | All (excl. `@quarantine`), `--shard=i/n` | `staging` / `ci` | Blocking RC |
| Quarantine | `@quarantine` | `staging` / `ci` | Non-blocking |

All jobs upload `REPORT_DIR` on failure.

## A11. Runtime / DOM Hygiene Syntax

1. **Idempotent Checkboxes, Placeholder Rows & Virtualized Grids:** Use `.check()` / `if (!(await cb.isChecked())) await cb.check()` instead of raw `.click()` (which toggles OFF on repeat calls); exclude empty-state placeholder rows (`"No records to display"`) when counting table rows; never assume off-screen columns are mounted in virtualized grids (scroll horizontally or verify row action readiness).
2. **Async List Count, Skeleton Reuse & Animated Counters:** `locator.count()` does not auto-wait — wait for the list container or first row to settle before counting. When skeleton loaders reuse the real content class while empty, assert `toHaveText(/\S/)` before reading; for animated counters/progress bars, poll via `expect.poll` or exact `toHaveText` until settled.
3. **Overlay Guards, Center-Scroll & Responsive Nav:** Register `page.addLocatorHandler(...)` for lazy-loaded cookie/consent banners (never `waitForTimeout` or `{ force: true }`); scroll interactive targets to viewport center (`block: 'center'`) to clear sticky headers/footers (and scroll the visible upload wrapper for hidden `<input type="file">`); handle both desktop top-bar and burger-drawer navigation dynamically.
4. **Native Dialogs, Post-Submit Redirects & Modal Scoping:** Start `page.waitForEvent('dialog')` **before** clicking and assert the dialog message text to catch silent error alerts. For immediate post-submit redirects (`window.location.href`), intercept the response (`page.route` + `route.fetch()` + `route.fulfill()`) and await `waitForURL` before navigating again. Always scope locators inside the active modal wrapper and avoid loose union selectors (`a, b`) that can match background elements.
5. **Fresh Page-Object Lifecycle & HTTP `200` Envelope Trap:** Construct Page Objects per scenario from the active `page` (never cache instances in module-level variables across scenarios). Never treat HTTP `200` alone as business success on envelope APIs (`{ isSuccess: false }`) — always assert the success flag/payload (and accept `[200, 201]` on `POST` unless a specific status is required).
6. **Track B Profile Paths:** In `cucumber.cjs`, explicit topological `paths` are required only for `@serial` profiles; parallel profiles use `parallel: N`.
