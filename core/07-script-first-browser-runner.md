# 07 — Script-First Browser Exploration & Capture Runner (Portable Core)

Token-efficient `O(1)` browser exploration, live DOM selector verification, and batch screenshot capture using `../scripts/capture-flow.mjs` instead of click-by-click Playwright MCP loops.

## 1. Why Script-First (`O(1)` vs `O(N)` Turns)

Driving a browser click-by-click through an AI MCP costs 1 LLM turn and a large DOM snapshot per click (`O(N)` turns). A script-first runner executes the deterministic Playwright loop locally at native speed (`0` LLM tokens per action) and brings the AI in only to read compact text dumps and decide selectors or flows (`2–3` turns total, regardless of page complexity).

Use click-by-click interactive browsing only for 1–2 ad-hoc debugging clicks. Use `capture-flow.mjs` for page discovery, selector verification before authoring Page Objects, `CAT-3B` failure diagnosis, and batch user-guide captures.

## 2. Two-Tier Workflow

### Tier 1 — Discovery (1 Command, Zero Flow JSON Needed)
Discover real DOM structure, live selectors, HTTP errors, and console errors without guessing:

```powershell
node qa-agent-kit/scripts/capture-flow.mjs --discover "<target-url>"
```

Each run writes into a fresh timestamped subfolder `<out>/<YYYYMMDD-HHMMSS-mmm>/` (default `--out` is `<os.tmpdir()>/qa-kit-capture`, never polluting tracked workspace folders and never deleting prior files).

Optional flags: `--out <dir>`, `--within "<css-selector>"`, `--wait-for "<css-selector>"` (wait for SPA content before dumping), `--storage-state "<path>"`, `--viewport desktop|desktop-wide|mobile|WxH`, `--headed`, `--channel auto|chrome|msedge`, `--pw-root "<dir>"` (or `PW_ROOT` env var).

Outputs produced in `<out>/<runId>/`:
- `00-overview.png` — Visual overview screenshot (read text dumps first; open image only if visual layout is required).
- `_snapshot.txt` — Compact Playwright `ariaSnapshot()` + interactive element inventory (`tag`, `role`, `id`, `data-testid`, `name`, `placeholder`, `text`, `disabled`).
- `_region.html` — Token-capped `outerHTML` of `--within` (or `main`/`body`) so custom `<div>` dropdowns and modals are visible.
- `_network.json` — All HTTP responses with status `>= 400` and failed network requests, with sensitive query parameters redacted (best-effort).
- `_console.json` — All `console.error` messages and uncaught `pageerror` exceptions (`0 console errors` check).
- `_summary.json` — Compact run metrics including `runId`, ISO `timestamp`, delta results, and exact `runDir` path.

### Tier 2 — Batch Verification or Capture (`flow.json`)
After reading Tier 1 text dumps, author one declarative `flow.json` and execute all interactions, state assertions, and screenshots in a single local run:

```powershell
node qa-agent-kit/scripts/capture-flow.mjs --flow "<path/to/flow.json>" --out "<output-dir>"
```

Scaffold a starter flow anytime with `--init-flow <path/to/flow.json>`.

## 3. Declarative `flow.json` Contract

```json
{
  "auth": {
    "mode": "storage-state",
    "storageState": ".auth/state.json",
    "loginUrlPart": "/login",
    "ssoButtonText": "Sign in with SSO",
    "successUrlPart": "/dashboard"
  },
  "viewport": "desktop",
  "networkAudit": true,
  "consoleAudit": true,
  "steps": [
    { "action": "goto", "url": "https://app.example.com/orders", "waitUntil": "networkidle" },
    { "action": "dumpSnapshot", "file": "_01-before.txt", "within": "main" },
    { "action": "dumpHtml", "file": "_01-filters.html", "within": ".filter-bar" },
    { "action": "screenshot", "file": "01-orders.png", "fullPage": true, "mask": [".user-email", ".phone-col"] },
    { "action": "type", "selector": "input[placeholder='Search']", "text": "ORD-102", "pressKeys": true },
    { "action": "click", "selector": "button:has-text('Search')", "waitForResponse": "/api/orders" },
    { "action": "waitForText", "selector": "main", "text": "ORD-102" },
    { "action": "dumpSnapshot", "file": "_02-after.txt", "within": "main", "compareTo": "_01-before.txt", "expectContains": ["ORD-102"] },
    { "action": "probe", "selector": "[role='combobox']", "file": "_probe-dropdown.json" }
  ]
}
```

### Supported Actions
- **Navigation & Waits:** `goto`, `waitForSelector`, `waitForText`, `waitForURL`, `waitForResponse` (standalone, or **preferred**: set `"waitForResponse": "<urlPart>"` directly inside `click`/`type` so the response listener attaches before the action and avoids race conditions), `wait` (**exploration-only** — capped short transition wait; logs a warning and must never be copied into test suites).
- **Safe Interactions:** `click` (`trusted`, `nth`, `waitForResponse`; `force: true` is **exploration-only** — logs a warning and must never be copied into test suites), `type` (`fill` by default; `pressKeys: true` for live search/debounce `keyup` handlers; optional `clear`, `pressEnter`, `waitForResponse`), `select`, `check` / `uncheck` (idempotent), `hover`, `press`, `scroll`.
- **Lightweight Inspection:** `dumpSnapshot` (optional `within`, `compareTo` — throws if `before` file is missing and reports `+added/-removed` line diff counts — plus `expectContains` / `expectNotContains` to prevent false `CHANGED` from dynamic noise), `dumpHtml` (scoped via `within`, token-capped), `probe` (read-only DOM/ARIA/visibility/parent/open-menu diagnostic JSON; supports optional `extraPopupSelectors`).
- **Capture & Best-Effort PII Protection:** `screenshot` (`fullPage`, `within`, and `mask: [...]`). Sensitive query parameters (`token`, `code`, `secret`, `key`, `password`, `sig`, `auth`) are stripped in `_network.json` and optional `redactPatterns` / default email-token patterns redact text dumps. **Note:** Automated redaction is **best-effort only** (regex cannot catch all PII); keeping `.auth/` and capture output directories out of git remains mandatory.

## 4. Seamless Inline Authentication & Security Rules

- **`storage-state` (fast path):** Loads cookie + `localStorage` from JSON; if not redirected to `loginUrlPart`, runs steps immediately.
- **`sso-inline`:** Attempts 1x silent click on `ssoButtonText` when redirected to `loginUrlPart`. If still on login (e.g. MFA required) and running headed (`--headed`), pauses with a `LOGIN NEEDED` banner until `successUrlPart` is reached, saves fresh `storageState`, and continues the same run.
- **`persistent` (disposable clone):** Copies a master browser profile into a temporary directory per run so IndexedDB/MSAL sessions work without corrupting the master profile.
- **Mandatory Security Rule:** Keep `.auth/`, `storageState*.json`, and temporary capture output directories in `.gitignore`. Never commit session tokens or raw PII dumps.

## 5. Verification Discipline & Anti-Loop Rule (Hard 1x Retry)

1. **Behavior Verification (`before` vs `after`):** A clickable selector does not prove a filter, sort, or dropdown works. Capture `_before.txt`, execute the real trigger mechanism (`pressKeys`, Enter, or Search button), capture `_after.txt` with `compareTo`, and confirm the state actually changed. Never treat `Refresh` or `Reset` as `Apply Filter`.
2. **Custom `<div>` Dropdown Rule (e.g., MUI, React-Select, Radix, Semantic-UI):** Options often mount only when opened. Always: (a) click container, (b) wait for menu/listbox container to become `visible`, (c) click option scoped inside the open menu, (d) verify selected value and dependent UI updated.
3. **Hard Cap — Max 1x Mechanism-Correcting Retry:**
   - **First failure or `NO_CHANGE`:** STOP immediately. Do **not** raise waits blindly or guess random selectors.
   - **Diagnose first:** Inspect `_network.json` (`401`/`500`?), `_console.json` (JS crash?), `_region.html`, and run `probe` on the failing element to check `aria-expanded`, `display`/`visibility`, parent classes, and open popovers.
   - **At most 1x retry with a proven mechanism change:** Adjust based on evidence (e.g. target parent wrapper, enable `trusted: true`, or switch to `pressKeys: true`).
   - **Still fails after 1x retry:** STOP. Record as an evidence-backed finding (`observed, dated, environment-scoped`) and move on — never enter an infinite retry loop.

## 6. New-Project Runner Onboarding Checklist (5 Questions)

Answer these 5 questions when adopting `capture-flow.mjs` in a new workspace:
1. Which browser binary is permitted (Playwright Chromium or corporate system Chrome/Edge via `--channel auto`)?
2. Which auth flow applies (form login, JWT/cookie `storageState`, or SSO + MFA inline/persistent)?
3. Which UI component library dominates (e.g., MUI, Ant Design, Bootstrap, Tailwind/Radix, custom)?
4. Which on-screen fields contain PII and must be listed in `mask` for screenshots?
5. What consumes the output (Playwright Test, Cucumber BDD, or Markdown/Confluence/`.docx` user guides)?

---
*Distilled from `catatan-konsep-script-first-pengganti-mcp-playwright.md` and enhanced with `--discover` zero-config mode, `_console.json` audit, and `compareTo` snapshot delta checks.*
