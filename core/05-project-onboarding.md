# 05 — Project Onboarding & Static Endpoint-to-UI Mapping (Portable Core)

Read-only Phase 0 discovery procedure for entering any new project and generating a zero-token static Endpoint-to-UI map before writing or running tests.

## 1. Phase 0: Pre-Flight Workspace Discovery (`0 files edited`)

Whenever entering a new project or starting a new automation workspace, run read-only inspection first (start with `node qa-agent-kit/scripts/qa-snapshot.mjs` for a compact `<=1.5 KB` orientation) and populate `../adapter/project-profile.md`:

0. **Mandatory Runner-Mode Gate (ASK FIRST on New Automation Projects):**
   - **If starting a new automation suite (no existing test runner yet):** You **MUST** ask the user before scaffolding folders or generating `adapter/project-profile.md`:
     > *"Untuk project automation baru ini, kamu mau pakai mode mana: **(1) Pure E2E Playwright (`@playwright/test` + POM/Fixtures)**, **(2) Playwright + Cucumber BDD (`.feature` + steps)**, atau **(3) Hybrid (keduanya)**?"*
   - **If onboarding an existing repository:** Detect the active runner from `package.json` (`@playwright/test` vs `@cucumber/cucumber`), report what was found, and confirm whether to stay on that mode or add a parallel track.
   - Seed `../adapter/project-profile.md` from the matching starter template in `../templates/` (`project-profile.playwright-test.md` or `project-profile.cucumber-bdd.md`) and seed `../adapter/project-lessons.md` from `../templates/project-lessons.md`.
   - **For new Pure `@playwright/test` (or Hybrid) projects:** Also copy `../templates/.env.example` to `<e2e-dir>/.env.example` and create `<e2e-dir>/.env` if missing (never overwrite an existing `.env`, and ensure `.env` and report output folders are in `.gitignore`). Configure `playwright.config.ts` to load `.env` (`BASE_URL`, `BROWSER`, `HEADLESS`, `TEST_USERNAME`, `TEST_PASSWORD`, `REPORT_ENABLED`, `REPORT_TYPES`, `REPORT_DIR`), launch maximized when `HEADLESS=false` (`viewport: null` without fixed `deviceScaleFactor`, plus `launchOptions: { args: ['--start-maximized'] }` for Chromium), and build the `reporter` array dynamically from `REPORT_ENABLED` and `REPORT_TYPES`.
   - **If Hybrid mode is chosen:** Combine the command and convention sections from both starter templates into one `project-profile.md`, keep tracks in separate folders (e.g., `tests-e2e/` for `@playwright/test` and `bdd/` for Cucumber) with separate runner configs, and run the applicable verification gate (`02-qa-release-check.md`) for every track touched by a change.

1. **Map Repo Topology:** Identify whether the workspace is a single repo, monorepo, or multi-root multi-repo workspace. Record exact repo boundaries and which paths are **Forbidden (Production / Shared Team)** vs **Allowed (Test / Harness)**.
2. **Extract Real Scripts (`package.json` / build configs):** Record exact commands for static typecheck, read-only lint/format (flag any script with `--fix`/`--write` so it is never used as a check), unit/contract tests, dry-run/step validation, targeted E2E runs, and text failure parsers.
3. **Identify Auth, Env & Server Ownership:** Record non-secret env keys that switch behavior (local/mock vs staging/SSO), local ports, server startup/restart rules, and single-run concurrency locks.
4. **Lock Framework Overrides:** Document any project-specific test helpers, custom assertion/reporting wrappers, or style precedence rules that override generic skill defaults.
5. **Initialize Standardized Layer 2 Adapter Files (`../adapter/project-*.md`):** Always keep the 4 uniform adapter filenames across projects so core docs and tool wrappers never need path edits:
   - `project-profile.md` (repo boundaries, commands, overrides)
   - `project-lessons.md` (empty rolling log using the 3 categories in `03-lessons-and-review.md`)
   - `project-domain-map.md` (optional — topological sequence, value chains, prioritization waves, endpoint-map wiring)
   - `project-testing-patterns.md` (optional — concrete framework/UI code patterns for this project)
6. **Optional Live Page Discovery Setup:** Complete the 5-question onboarding checklist in `07-script-first-browser-runner.md` §6 if the project needs script-first DOM selector discovery (`../scripts/capture-flow.mjs --discover`).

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

---
*Consolidated from `endpoint-ui-mapping` (skill & steering) and Antigravity SOP Phase 0.*
