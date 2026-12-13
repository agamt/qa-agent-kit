# 07 — Script-First Browser Exploration & Capture Runner (Portable Core)

Token-efficient `O(1)` browser exploration, 3-Layer Knowledge Map extraction (`_map.json`), semantic local diffing (`_delta.json`), and batch capture using `../scripts/capture-flow.mjs` instead of click-by-click Playwright MCP loops.

> **Zero-Config UX for Non-Technical Users:** Users never need to memorize CLI flags or write `flow.json` manually. When a user asks in plain language (e.g., *"Pelajari halaman Report ini dan buatkan skenario tesnya"* or *"Cek kenapa tombol Export gagal"*), the AI agent automatically executes the Escalation Ladder below (**Level 1 -> Level 2 -> Level 3**), reading `_map.json` / `_delta.json` offline first.

## 1. Why Script-First + 3-Layer Knowledge Map (`O(1)` vs `O(N)` Turns)

Driving a browser click-by-click through an AI MCP costs 1 LLM turn and a large DOM snapshot per click (`O(N)` turns). Dumping raw HTML/ARIA trees on every screen also wastes tokens on decorative wrappers and hundreds of repeated table rows.

`capture-flow.mjs` executes deterministic Playwright loops locally (`0` LLM tokens per action) and extracts a compact **3-Layer Knowledge Map (`_map.json`, ~2–6 KB, hard-capped at 16 KB)** built on **4 Universal Building Blocks** (zero per-page CSS hardcoding):

1. **Layer 1 — UI / DOM (Dual-Sweep `main` + active `body` portals):**
   - **Block 1 (`ui.interactive`):** Visible interactive controls (buttons, links, inputs with `type` + `<label>` name, comboboxes, tabs, checkboxes, switches) with pre-computed Playwright-priority `loc`, active `flags` (`disabled`, `required`, `invalid`, `checked`, `expanded`, `selected`), and collapsed duplicate counts (`dup`) so 50 identical row buttons consume 1 entry instead of 50 (cap: `80` items; active portals prioritized first).
   - **Block 2 (`ui.data`):** Verifiable data structures separating *structure* from *data*: `tables` (HTML `<table>` and ARIA `[role="grid"]`/`[role="table"]`: column headers `cols`, visible row count `rows`, **1 sample row** with cell action summaries like `[btn:View]`, and pagination text `pager`), meaningful `lists` (`count` + 1 `sample`), and a capped semantic `outline` (`h1–h3`, `<dl>`, concise non-table text for KPI cards/empty states).
   - **Block 3 (`ui.feedback` & `ui.modals`):** Visible toasts/alerts (`[role="alert"|"status"]`, `[aria-live]`), invalid fields (`[aria-invalid="true"]` + error text), and active dialogs (`[role="dialog"]`, `[aria-modal="true"]`) even when mounted as portals outside `<main>`.
2. **Layer 2 — Network Contract (`net`, Block 4):**
   - Business `xhr`/`fetch` JSON responses (`2xx–5xx`), deduplicated by `METHOD + normalizedPath` (IDs/UUIDs normalized to `:id`; GraphQL tagged `#operationName`), recording query param names (`q`), request body top-level keys (`req`), HTTP status (`st`), trigger `step` index (in `--flow`), and **flat response JSON key-paths + primitive types only** (`res`, max depth `3`, max `30` keys, body `> 512 KB` skipped, **zero raw values** to prevent PII leaks and token bloat).
3. **Layer 3 — Console & Network Errors (`err`):**
   - Deduplicated `console.error`, uncaught `pageerror`, and HTTP `>= 400` / `requestfailed` entries with repeat counter `n`.

## 2. Escalation Ladder & Local Diffing (Level 1 -> Level 2 -> Level 3)

Always start at **Level 1** and escalate only when an explicit exit trigger is met:

### Level 1 — Generic Discovery (Default, 1 Command, Zero Flow JSON)
```powershell
node qa-agent-kit/scripts/capture-flow.mjs --discover "<target-url>"
```

Each run writes into a fresh timestamped subfolder `<out>/<YYYYMMDD-HHMMSS-mmm>/` (default `--out` is `<os.tmpdir()>/qa-kit-capture`, never polluting tracked workspace folders and never deleting prior files).

Default Level 1 outputs in `<out>/<runId>/`:
- **`_map.json`** — **Primary file for the AI to read.** Compact 3-Layer Knowledge Map (auto-redacted, hard-capped at 16 KB; sets `meta.truncated: true` if trimmed).
- **`_summary.json`** — Run metrics (`runId`, `timestamp`, `status`, `netContractsCount`, `networkFailuresCount`, `consoleErrorsCount`, `deltas`, `handoff`, exact `runDir`).
- **`00-overview.png`** — Visual overview screenshot (do **not** open in LLM context unless visual layout confirmation is strictly needed).

Optional flags: `--out <dir>`, `--within "<css-selector>"`, `--wait-for "<css-selector>"` (recommended for SPAs), `--include-raw` (opt-in legacy `_snapshot.txt`, `_region.html`, `_network.json`, `_console.json`), `--storage-state "<path>"`, `--export-state "<path>"`, `--pause` (requires `--headed`), `--viewport desktop|desktop-wide|mobile|WxH`, `--headed`, `--channel auto|chrome|msedge`, `--pw-root "<dir>"` (or `PW_ROOT` env var).

### Local Semantic Diffing (Zero LLM Comparison Overhead)
Never ask an LLM to compare two full JSON maps side-by-side. Let the local script compute the diff and pass only the delta to the AI:
- **In-Flow Action Delta:** Add `"compareTo": "_01-before.map.json"` on a `dumpMap` step to emit `_delta.json` (classifies `drift: "none" | "data" | "structure"`, showing added/removed interactive locators, feedback, modals, table row/column changes, newly triggered APIs, API schema diffs, and new errors).
- **Cross-Run Baseline Diff (No Browser Launched):**
  ```powershell
  node qa-agent-kit/scripts/capture-flow.mjs --diff "<baseline-map.json>" "<current-map.json>"
  ```
  Instantly separates **data drift** (expected row count/value changes) from **structure drift** (broken columns, removed buttons, shifted API keys, or new console/network errors).

### Level 2 — Scoped Capture & Batch Verification (`--within`, `probe`, `--flow`)
Escalate to Level 2 when `meta.truncated: true` or a specific region (e.g., modal, filter bar, custom datepicker/dropdown) needs closer inspection or interactive verification:
- Scoped discovery: `node qa-agent-kit/scripts/capture-flow.mjs --discover "<url>" --within "[role='dialog']" --include-raw`
- Declarative batch flow: `node qa-agent-kit/scripts/capture-flow.mjs --flow "<path/to/flow.json>" --out "<output-dir>"` (scaffold a starter with `--init-flow <path/to/flow.json>`).

### Level 3 — Fast-Forward to Live Inspection (Opt-In, Non-Daemon)
Escalate to Level 3 **only** when one of these 3 gates is hit:
1. Hard 1x Retry (§5) is exhausted (`NO_CHANGE` or selector still fails after `probe` + 1 proven mechanism change);
2. The target lives in a complex non-DOM/stateful surface (canvas, drag-and-drop, cross-origin iframe, dynamic multi-step wizard);
3. The user explicitly asks for ad-hoc live exploratory debugging.

Fast-Forward handoff flags (script stays a clean CLI — never spawns a lingering CDP daemon):
- `--export-state "<path/to/state.json>"`: runs deterministic steps up to the target state, saves fresh `storageState`, and logs `handoff: { url, storageState }` in `_summary.json` so a live browser session can jump straight to the authenticated URL.
- `--headed --pause`: opens Playwright Inspector at the exact target or failure state for manual inspection.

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
    { "action": "goto", "url": "https://app.example.com/reports/sales", "waitUntil": "networkidle" },
    { "action": "dumpMap", "file": "_01-before.map.json" },
    { "action": "screenshot", "file": "01-reports.png", "fullPage": true, "mask": [".user-email", ".phone-col"] },
    { "action": "type", "selector": "input[placeholder='Search']", "text": "ORD-102", "pressKeys": true },
    { "action": "click", "selector": "button:has-text('Apply Filter')", "waitForResponse": "/api/v1/reports" },
    { "action": "waitForText", "selector": "main", "text": "ORD-102" },
    {
      "action": "dumpMap",
      "file": "_02-after.map.json",
      "compareTo": "_01-before.map.json",
      "expectContains": ["ORD-102"]
    },
    { "action": "probe", "selector": "[role='combobox']", "file": "_probe-dropdown.json" }
  ]
}
```

### Supported Actions
- **Navigation & Waits:** `goto`, `settle`, `waitForSelector`, `waitForText`, `waitForURL`, `waitForResponse` (standalone, or **preferred**: set `"waitForResponse": "<urlPart>"` directly inside `click`/`type` so the response listener attaches before the action and avoids race conditions), `wait` (**exploration-only** — capped short transition wait; logs a warning and must never be copied into test suites).
- **Safe Interactions:** `click` (`trusted`, `nth`, `waitForResponse`; `force: true` is **exploration-only** — logs a warning and must never be copied into test suites), `type` (`fill` by default; `pressKeys: true` for live search/debounce `keyup` handlers; optional `clear`, `pressEnter`, `waitForResponse`), `select`, `check` / `uncheck` (idempotent), `hover`, `press`, `scroll`.
- **Inspection & Diffing:**
  - `dumpMap` (**preferred Level 1/2** — emits compact `_map.json`; supports `within`, `compareTo` -> semantic `*.delta.json` / `_delta.json`, `expectContains`, `expectNotContains`).
  - `probe` (read-only DOM/ARIA/visibility/parent/open-menu diagnostic JSON; supports optional `extraPopupSelectors`).
  - `dumpHtml` (Level 2 scoped `outerHTML` via `within`, token-capped at 40 KB).
  - `dumpSnapshot` (**legacy backward-compat** — emits `_snapshot.txt` with line-count `compareTo`; legacy flows that do not use `dumpMap` also keep writing `_network.json` and `_console.json`).
- **Capture & Best-Effort PII Protection:** `screenshot` (`fullPage`, `within`, and `mask: [...]`). Sensitive query parameters (`token`, `code`, `secret`, `key`, `password`, `sig`, `auth`) are stripped, response JSON values are never stored in `net`, and default/custom `redactPatterns` redact text dumps. **Note:** Automated redaction is **best-effort only**; keeping `.auth/` and capture output directories out of git remains mandatory.

## 4. Seamless Inline Authentication & Security Rules

- **`storage-state` (fast path):** Loads cookie + `localStorage` from JSON; if not redirected to `loginUrlPart`, runs steps immediately.
- **`sso-inline`:** Attempts 1x silent click on `ssoButtonText` when redirected to `loginUrlPart`. If still on login (e.g. MFA required) and running headed (`--headed`), pauses with a `LOGIN NEEDED` banner until `successUrlPart` is reached, saves fresh `storageState`, and continues the same run.
- **`persistent` (disposable clone):** Copies a master browser profile into a temporary directory per run so IndexedDB/MSAL sessions work without corrupting the master profile.
- **Mandatory Security Rule:** Keep `.auth/`, `storageState*.json`, and temporary capture output directories in `.gitignore`. Never commit session tokens or raw PII dumps.

## 5. Verification Discipline & Anti-Loop Rule (Hard 1x Retry)

1. **Behavior Verification (`before` vs `after`):** A clickable selector does not prove a filter, sort, or dropdown works. Capture `_01-before.map.json`, execute the real trigger mechanism (`pressKeys`, Enter, or Apply button), capture `_02-after.map.json` with `compareTo`, and inspect the generated semantic delta (`drift`, `ui.tables`, `net.triggered`, `ui.feedback`) to prove the state actually changed. Never treat `Refresh` or `Reset` as `Apply Filter`.
2. **Custom `<div>` Dropdown Rule (e.g., MUI, React-Select, Radix, Semantic-UI):** Options often mount as portals outside `<main>` only when opened. Always: (a) click container, (b) wait for menu/listbox container to become `visible`, (c) click option scoped inside the open menu, (d) verify selected value and dependent UI updated via `dumpMap` delta.
3. **Hard Cap — Max 1x Mechanism-Correcting Retry:**
   - **First failure or `NO_CHANGE`:** STOP immediately. Do **not** raise waits blindly or guess random selectors.
   - **Diagnose first:** Inspect `_map.json` (`err.net` `401`/`500`?, `err.console` JS crash?, `ui.feedback` validation error?), `_failure-probe.json`, or run Level 2 `probe` / scoped `dumpHtml` on the failing container.
   - **At most 1x retry with a proven mechanism change:** Adjust based on evidence (e.g. target parent wrapper, enable `trusted: true`, or switch to `pressKeys: true`).
   - **Still fails after 1x retry:** STOP. Record as an evidence-backed finding (`observed, dated, environment-scoped`) or escalate to Level 3 (`--export-state` / `--headed --pause`) — never enter an infinite retry loop.

## 6. New-Project Runner Onboarding Checklist (5 Questions)

Answer these 5 questions when adopting `capture-flow.mjs` in a new workspace:
1. Which browser binary is permitted (Playwright Chromium or corporate system Chrome/Edge via `--channel auto`)?
2. Which auth flow applies (form login, JWT/cookie `storageState`, or SSO + MFA inline/persistent)?
3. Which UI component library dominates (e.g., MUI, Ant Design, Bootstrap, Tailwind/Radix, custom)?
4. Which on-screen fields contain PII and must be listed in `mask` for screenshots?
5. What consumes the output (Playwright Test, Cucumber BDD, or Markdown/Confluence/`.docx` user guides)?

---
*Evolved with 3-Layer Knowledge Map (`_map.json`), 4 Universal Building Blocks, Dual-Sweep Portal Capture, Semantic Local Diffing (`_delta.json` / `--diff`), and Level 1–3 Escalation Ladder.*
