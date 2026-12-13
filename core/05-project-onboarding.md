# 05 — Project Onboarding & Static Endpoint-to-UI Mapping (Portable Core)

Read-only Phase 0 discovery procedure for entering any new project and generating a zero-token static Endpoint-to-UI map before writing or running tests.

## 1. Phase 0: Pre-Flight Workspace Discovery (`0 files edited`)

Whenever entering a new project or starting a new automation workspace, run read-only inspection first (start with `node qa-agent-kit/scripts/qa-snapshot.mjs` for a compact `<=1.5 KB` orientation) and populate `../adapter/project-profile.md`:

0. **Mandatory Stack Gate (ASK FIRST on New Automation Projects):**
   - **New project (no existing runner):** Ask in order before scaffolding:
     - **Q1 (Layers):** Target layers in scope (`UI Web`, `API`, `Mobile`)?
     - **Q2 (Framework):** Target automation framework? (`Playwright` has a bundled adapter in `../templates/adapters/playwright.md`; any other framework triggers Human Gate to author an on-demand adapter per §3).
     - **Q3 (If Playwright):** *"Untuk project Playwright baru ini, kamu mau pakai mode mana: **(1) Pure E2E Playwright (`@playwright/test` + POM/Fixtures)**, **(2) Playwright + Cucumber BDD (`.feature` + steps)**, atau **(3) Hybrid (keduanya)**?"*
   - **Existing repo:** Detect active framework/runner from manifests (`package.json`, `pom.xml`, `requirements.txt`, `build.gradle`, etc.), report findings, and confirm mode.
   - **Seeding (All New Projects):** Copy `../templates/.env.example` to `<test-dir>/.env.example` and create `.env` if missing (never overwrite `.env`; ensure `.env`, `.auth/`, and report dirs are gitignored). Seed `../adapter/project-profile.md` + `project-lessons.md` from `../templates/`, record `Framework Adapter: qa-agent-kit/templates/adapters/<framework>.md`, and configure runner per adapter §A3–A4 & §A9.
   - **Universal Env Keys (`00-qa-principles.md` §6 C2):** `TARGET_ENV`, `BASE_URL`, `API_URL`, `AUTH_MODE`, `TEST_USERNAME`, `TEST_PASSWORD`, `API_TOKEN`, `ALLOW_MUTATION`, `TEST_RUN_ID`, `TIMEZONE`, `LOCALE`, `RETRIES`, `REPORT_ENABLED`, `REPORT_TYPES`, `REPORT_DIR`, `EVIDENCE_MODE`, `UAT_MASK_SELECTORS` (adapter-specific keys live in the adapter).
   - **If Hybrid mode is chosen:** Combine the command and convention sections from both starter templates into one `project-profile.md`, keep tracks in separate folders with separate runner configs, and run the applicable verification gate (`02-qa-release-check.md`) for every track touched by a change.

1. **Map Repo Topology:** Identify whether the workspace is a single repo, monorepo, or multi-root multi-repo workspace. Record exact repo boundaries and which paths are **Forbidden (Production / Shared Team)** vs **Allowed (Test / Harness)**.
2. **Extract Real Scripts (`package.json` / build configs):** Record exact commands for static typecheck, read-only lint/format (flag any script with `--fix`/`--write` so it is never used as a check), unit/contract tests, dry-run/step validation, targeted E2E runs, and text failure parsers.
3. **Identify Auth, Env & Server Ownership:** Record non-secret env keys that switch behavior (local/mock vs staging/SSO), local ports, server startup/restart rules, and single-run concurrency locks. Record CI provider, tier-to-trigger mapping (`04-core-qa-thinking.md` §6), mutation-allowed envs (`ALLOW_MUTATION=true`), cleanup/reset API availability, and Execution Mode (`parallel` default | `serial` opt-in + reason).
4. **Lock Framework Overrides:** Document any project-specific test helpers, custom assertion/reporting wrappers, or style precedence rules that override generic skill defaults.
5. **Initialize Standardized Layer 2 Adapter Files (`../adapter/project-*.md`):** Always keep the 4 uniform adapter filenames across projects so core docs and tool wrappers never need path edits:
   - `project-profile.md` (repo boundaries, commands, overrides)
   - `project-lessons.md` (empty rolling log using the 3 categories in `03-lessons-and-review.md`)
   - `project-domain-map.md` (optional — topological sequence, value chains, prioritization waves, endpoint-map wiring)
   - `project-testing-patterns.md` (optional — concrete framework/UI code patterns for this project)
6. **Optional Live Page Discovery Setup:** Complete the 5-question onboarding checklist in `07-script-first-browser-runner.md` §6 if the project needs script-first DOM & API contract discovery (`../scripts/capture-flow.mjs --discover` -> `_map.json`).

---

## 2. Static Endpoint-to-UI Mapping Methodology

In workspaces with a backend API and one or more frontend apps, manually grepping endpoints across repos on every task wastes tokens and misses indirect calls. Where available, use an **optional per-project static mapper script** (e.g., `scripts/map-endpoints.mjs`, not bundled in `core/`) configured via `endpoint-map.config.json` to generate a 3-level catalog in `endpoint-ui-map/`:

- **Level A (API <-> Frontend HTTP Client):** Matches backend route decorators/handlers (`METHOD /api/...`) to frontend HTTP calls (`axios`, `fetch`, or custom request wrappers) and multi-service base URLs.
- **Level B (HTTP Client -> Service/Hook -> Component -> UI Entry):** Walks DI containers or ES module imports and route tables/component registries to map each endpoint to user-facing routes (`/path`) or mounted widgets.
- **Level C (Backend Handler -> DB Tables & Testing Hazards):** Traces handlers to database tables (`tablesRead` vs `tablesWritten`) and flags local/in-memory testing hazards (`$queryRaw` / `$executeRaw`, async `queue` jobs, external webhooks).

### Minimal `endpoint-map.config.json` Schema (Example: NestJS Backend + React SPA)

Place next to the QA project's `package.json` (paths resolved relative to the config file):

```json
{
  "outDir": "endpoint-ui-map",
  "backend": {
    "framework": "nestjs",
    "dir": "../<backend-repo>",
    "roots": ["apps", "libs", "src"],
    "globalPrefix": "api",
    "globalPrefixExclude": ["/health"],
    "defaultVersion": null
  },
  "frontends": [
    {
      "id": "<short-id>",
      "label": "<Display Label>",
      "dir": "../<frontend-repo>",
      "srcDir": "src",
      "aliases": { "@/": "src/" },
      "containerFile": "src/container.ts",
      "envFiles": [".env", ".env.development"],
      "servicesDir": "src/services",
      "enginesDir": "src/engines",
      "entries": {
        "kind": "routes",
        "pagesDir": "src/pages",
        "routeFiles": ["src/routes/index.tsx"]
      }
    }
  ]
}
```

- Set `"containerFile": null` if the frontend uses direct ES module imports instead of a DI container.
- Use `"entries.kind": "registry"` (with `widgetsDir` and `registryFile`) for CMS/widget-mounted frontends.

### Generated Artifact Catalog (Read Only the File You Need)

| File in `endpoint-ui-map/` | Purpose |
|---|---|
| `README.md` | High-level coverage summary across backend modules and frontends. |
| `<module>.md` | **Forward map (API -> UI):** Find which UI screen consumes a changed backend route (or confirm headless skip). |
| `_by-page-<id>.md` / `_by-widget.md` | **Reverse map (UI -> APIs):** List every direct (`bold`) and shared endpoint a target screen triggers so seeds/mocks are complete. |
| `_by-table.md` | **Level C cross-screen map:** List every Producer (Writer) and Consumer (Reader) per DB table plus raw-SQL/queue hazards. |
| `_unmapped.md` | **Static drift audit:** (1) headless backend routes, (2) frontend calls with no backend route (API drift bugs), (3) unused service methods, (4) service-level-only matches. |
| `endpoint-ui-map.json` | Machine-readable JSON for CI checks, automated blast-radius tagging, or contract tests. |

### Key Workflows

1. **Refresh After API/UI Changes:** Run the project's `map:endpoints` command whenever controllers, services, or routes change. Never hand-edit generated files inside `endpoint-ui-map/`.
2. **Query Before Authoring Tests:** Read `_by-page-*.md` / `_by-widget.md` to know exact routes and APIs before touching test code; skip UI tests for verified headless routes (`_unmapped.md` Section 1).
3. **Audit Drift Before Running E2E:** Check `_unmapped.md` Section 2 first — frontend URLs with no matching backend route are integration defects.
4. **Plan Cross-Screen Seeds & Hazards:** Read `_by-table.md` before writing seeds so fixtures satisfy every downstream Reader screen and every raw-SQL/queue/webhook hazard is emulated in local test harnesses.

## 3. Framework Adapter Contract

A framework adapter translates portable `core/` contracts into concrete syntax for one automation framework (**syntax only, never principles**). Target `<= 150` lines at `../templates/adapters/<framework>.md`.

Required headings in order:
`A1 Command Map` · `A2 Tag Syntax & Tier Selection` · `A3 Env Loading & Multi-Target Config` · `A4 Fixed Execution Profile` · `A5 Auth Strategy (Programmatic + Session Reuse)` · `A6 Data Isolation Helpers (Setup / Teardown)` · `A7 Waits, Allowed & Forbidden APIs` · `A8 Retry & Quarantine Config` · `A9 Artifact-on-Failure & Reporters` · `A10 CI Job Matrix` · `A11 Runtime / DOM Hygiene Syntax`.

v0.3 bundles `playwright.md` (covering Track A `@playwright/test` and Track B Cucumber BDD). Adapters for other frameworks (Cypress, Appium, Selenium, Pytest/API, etc.) are authored on demand via Human Gate using `playwright.md` as structural reference.

---
*Consolidated from `endpoint-ui-mapping` (skill & steering) and Antigravity SOP Phase 0.*
