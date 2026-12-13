# 07 — Script-First Browser Exploration & Capture Runner (Portable Core)

Token-efficient `O(1)` browser exploration, 3-Layer Knowledge Map (`_map.json`), semantic local diffing (`_delta.json`), and batch capture via `../scripts/capture-flow.mjs` instead of click-by-click browser MCP loops.

> **Zero-Config UX for Non-Technical Users:** Users never memorize CLI flags or write `flow.json` manually. On plain-language requests (e.g., *"Pelajari halaman Report ini"* or *"Cek kenapa tombol Export gagal"*), the AI runs **Level 1 -> Level 2 -> Level 3** automatically and reads `_map.json` / `_delta.json` offline first.

## 1. Why Script-First + 3-Layer Knowledge Map (`O(1)` vs `O(N)` Turns)

Click-by-click browser MCP loops cost 1 LLM turn and a large DOM snapshot per click (`O(N)`). `capture-flow.mjs` executes deterministic Playwright loops locally (`0` LLM tokens per action) and extracts a compact **3-Layer Knowledge Map (`_map.json`, ~2–6 KB, hard cap 16 KB)** built on **4 Universal Building Blocks**:

1. **Layer 1 — UI / DOM (Dual-Sweep `main` + active `body` portals):**
   - **`ui.interactive` (Block 1):** Visible controls (buttons, links, labeled inputs, comboboxes, tabs, switches) with Playwright-priority `loc`, `flags` (`disabled`, `required`, `invalid`, `checked`, `expanded`, `selected`), and collapsed duplicate counts (`dup`, cap `80`, portals first).
   - **`ui.data` (Block 2):** Structure separate from data: `tables` (`cols`, `rows`, **1 sample row** with cell actions, `pager`), `lists` (`count` + 1 `sample`), and capped `outline` (`h1–h3`, `<dl>`, KPI/empty-state text).
   - **`ui.feedback` & `ui.modals` (Block 3):** Visible alerts/toasts (`[role="alert"|"status"]`, `[aria-live]`), `[aria-invalid="true"]` errors, and portal dialogs (`[role="dialog"]`, `[aria-modal="true"]`).
2. **Layer 2 — Network Contract (`net`, Block 4):** Business `xhr`/`fetch` JSON responses (`2xx–5xx`), deduped by `METHOD + normalizedPath` (UUIDs/IDs -> `:id`; GraphQL `#op`), recording query keys (`q`), request keys (`req`), `st`, `step`, and flat response schema types (`res`, depth `3`, max `30` keys, body `> 512 KB` skipped, **zero raw values**).
3. **Layer 3 — Errors (`err`):** Deduped `console.error`, `pageerror`, and HTTP `>= 400` / `requestfailed` with repeat count `n`.

## 2. Escalation Ladder & Local Diffing (Level 1 -> Level 2 -> Level 3)

### Level 1 — Generic Discovery (Default, 1 Command)
```powershell
node qa-agent-kit/scripts/capture-flow.mjs --discover "<target-url>"
```
Writes into `<out>/<YYYYMMDD-HHMMSS-mmm>/` (default `<os.tmpdir()>/qa-kit-capture`):
- **`_map.json`** — Primary file for AI (auto-redacted, `<= 16 KB`, `meta.truncated: true` if trimmed).
- **`_summary.json`** — Run metrics, `deltas`, `handoff`, `runDir`.
- **`00-overview.png`** — Visual overview (do **not** load into LLM context unless visual layout check is strictly needed).

Run `node qa-agent-kit/scripts/capture-flow.mjs --help` for optional flags (`--within`, `--wait-for`, `--include-raw`, `--storage-state`, `--viewport`, `--headed`, `--channel`, `--pw-root`).

### Local Semantic Diffing (Zero LLM Comparison Overhead)
- **In-Flow Delta:** Set `"compareTo": "_01-before.map.json"` on `dumpMap` to emit `_delta.json` (`drift: "none" | "data" | "structure"`).
- **Cross-Run Diff (No Browser):** `node qa-agent-kit/scripts/capture-flow.mjs --diff "<baseline-map.json>" "<current-map.json>"` separates **data drift** from **structure drift**.

### Level 2 — Scoped Capture, Multi-Step Wizards & Batch Flow
Escalate whenever `meta.truncated: true`, a specific container/interaction needs verification, or a journey spans a **dynamic multi-step wizard / stateful flow** (cart -> auth -> address -> payment, multi-tab forms, chained modals):
- Scoped: `node qa-agent-kit/scripts/capture-flow.mjs --discover "<url>" --within "[role='dialog']" --include-raw`
- Batch flow: `node qa-agent-kit/scripts/capture-flow.mjs --flow "<flow.json>"` (starter: `--init-flow <flow.json>`; `selector` accepts `_map.json` `loc` strings directly, e.g., `getByRole`/`getByLabel`/`getByPlaceholder`; step failures auto-dump `_failure.map.json` + `_failure-probe.json`).
- **Wizard Mutation Guard (`00` §1.7, §6 C4):** Automate form progression and step transitions with `dumpMap` per step (`_01-cart.map.json` -> `_02-shipping.map.json`); execute final mutating submit **only** when `TARGET_ENV=local` or `ALLOW_MUTATION=true` — otherwise stop right before final submit and tag post-submit `[UNEXPLORED: mutation-gated]`.
- **Micro-Example (`flow.json` steps using `_map.json` `loc`):**
  ```json
  { "action": "click", "selector": "getByRole('button', { name: 'Proceed to checkout' })", "waitForResponse": "/api/cart" },
  { "action": "dumpMap", "file": "_02-auth-step.map.json", "compareTo": "_01-cart.map.json" }
  ```

### Level 3 — Fast-Forward to Live Inspection (Opt-In, Non-Daemon)
Escalate **only** when: (1) 1x retry (§5) fails (`NO_CHANGE`), (2) target is non-DOM/complex (canvas, drag-drop, cross-origin iframe), or (3) user asks for live debugging.
- `--export-state "<state.json>"`: runs up to target state and logs `handoff: { url, storageState }`.
- `--headed --pause`: opens Playwright Inspector at the exact failure/target state.

## 3. Declarative `flow.json` Contract

Run `--init-flow <path>` or `--help` for the full starter JSON and action list. Core contract rules:
- **Wait Strategy:** Prefer inline `"waitForResponse": "<urlPart>"` on `click`/`type` so listeners attach before the action. `wait` and `force: true` are **exploration-only** (warned in logs; never copy into test suites).
- **Safe Interactions:** Use `type` (`pressKeys: true` for debounced search), idempotent `check`/`uncheck`, `select`, `hover`, `press`, `scroll`.
- **Inspection & Diffing:** `dumpMap` (preferred; supports `within`, `compareTo`, `expectContains`, `expectNotContains`), `probe` (`extraPopupSelectors`), `dumpHtml` (`40 KB` cap), `dumpSnapshot` (legacy).
- **Capture & PII Protection:** `screenshot` (`fullPage`, `within`, `mask`). Sensitive query params (`token`, `code`, `secret`, `key`, `password`, `sig`, `auth`) are stripped and `net` omits raw values, but redaction is **best-effort** — keep `.auth/` and capture output dirs out of git.

## 4. Seamless Inline Authentication & Security Rules

- **`storage-state`:** Loads cookie + `localStorage` JSON; runs immediately if not redirected to `loginUrlPart`.
- **`sso-inline`:** 1x silent click on `ssoButtonText`; if still on login (e.g. MFA) with `--headed`, pauses with `LOGIN NEEDED` until `successUrlPart`, saves fresh `storageState`, and continues.
- **`persistent`:** Disposable temp clone of master browser profile so IndexedDB/MSAL sessions stay intact.
- **Security:** Keep `.auth/`, `storageState*.json`, and capture outputs in `.gitignore`; never commit tokens or raw PII.

## 5. Verification Discipline & Anti-Loop Rule (Hard 1x Retry)

1. **Behavior Verification (`before` vs `after`):** Capture `_01-before.map.json`, run the real trigger (`pressKeys`, Enter, or Apply), capture `_02-after.map.json` with `compareTo`, and inspect `_delta.json` (`drift`, `ui.tables`, `net`, `ui.feedback`). Never treat `Refresh`/`Reset` as `Apply Filter`.
2. **Custom `<div>` Dropdowns (MUI, React-Select, Radix):** Click container -> wait for portal menu/listbox `visible` -> click option scoped inside open menu -> verify dependent UI via `dumpMap` delta.
3. **Hard Cap — Max 1x Mechanism-Correcting Retry:** On first failure or `NO_CHANGE`, stop raising waits blindly. Diagnose `_map.json` (`err`, `ui.feedback`), `_failure-probe.json`, or Level 2 `probe`/`dumpHtml`, retry **at most 1x** with a proven mechanism change (`trusted: true`, `pressKeys: true`, parent wrapper), then stop and report or escalate to Level 3.
4. **Discovery Completeness Gate (*No `_map.json`, No Claim*):** Never invent selectors, API schemas, or `Automatable Now` status for any page or wizard step lacking `_map.json` (or local FE component source). Explicitly label unmapped steps `[UNEXPLORED: <exact reason>]`.

## 6. New-Project Runner Onboarding Checklist (5 Questions)

1. Permitted browser binary (Playwright Chromium or corporate Chrome/Edge via `--channel auto`)?
2. Auth flow (form login, `storageState`, or SSO + MFA inline/persistent)?
3. Dominant UI library (MUI, Ant Design, Bootstrap, Tailwind/Radix, custom)?
4. On-screen PII fields requiring `screenshot.mask`?
5. Output consumer (Playwright Test, Cucumber BDD, or Markdown/Confluence/`.docx` guide)?
