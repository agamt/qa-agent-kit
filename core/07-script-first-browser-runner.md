# 07 · UI Scout browser discovery

## 1. Level 1 · Map one page

Run from the target project. Pass --pw-root DIR or PW_ROOT to use another project's Playwright. Copy the whole scripts/ directory when installing the kit.

    node qa-agent-kit/scripts/ui-scout.mjs --discover https://example.org --wait-for main --within main

The output directory defaults to the system temp directory, qa-kit-ui-scout/run-*. Use --out DIR to choose another parent. Read _map.json first. Its schemaVersion is 2. ui contains controls, tables/lists, feedback and dialogs. net describes fetch/XHR traffic; err records error categories. A locator of null needs fresh discovery. Each map fits 16,384 UTF-8 bytes including formatting. meta.truncated describes the public artifact; meta.complete describes observed coverage.

## 2. Level 2 · Scope and multi-step flows

    node qa-agent-kit/scripts/ui-scout.mjs --init-flow flow.json
    node qa-agent-kit/scripts/ui-scout.mjs --flow flow.json
    node qa-agent-kit/scripts/ui-scout.mjs --diff before.map.json after.map.json

Example flow (after authorization to interact in the target environment):

    {"schemaVersion":2,"steps":[
      {"action":"goto","url":"https://example.org"},
      {"action":"dumpMap","file":"before.map.json"},
      {"action":"click","selector":"#apply","waitForResponse":"/api/report"},
      {"action":"dumpMap","file":"after.map.json","compareTo":"before.map.json"}
    ]}

A flow accepts goto, settle, waitForSelector, waitForText, waitForURL, waitForResponse, click, type, select, check, uncheck, hover, press, scroll, dumpMap, probe and screenshot. Use type.text, press.key and select.value. Use explicit waits for the state the scenario needs. Scope selectors must be unique. A step can specify frame (iframe selector) and within (selector in that frame). Changes may autosave before final submit. Run interactions only on TARGET_ENV=local or with explicit shared-environment authorization and ALLOW_MUTATION=true.

Artifact file and compareTo names are local to the run. Give each dump its own file name. compareTo writes _delta.json; choose deltaFile for subsequent comparisons. Offline diff prints JSON. Complete diff: none/data/structure. Incomplete map: partial. Unsupported map version: UNSUPPORTED_MAP_VERSION. Record unobserved steps as [UNEXPLORED: reason].

## 3. Assertions and diagnosis

dumpMap accepts expectContains and expectNotContains arrays. Match normalized, case-sensitive substrings; match: "exact" and caseInsensitive: true are optional. Evidence is rendered text, names from the selected subtree and visible non-password control values. URL, selector and document title are metadata. Text found is decisive; absence proves an expectation only on complete observations. Virtualized rows and unvisited frames can make a negative finding inconclusive.

Exit 0 = pass; 1 = failure/input/runtime; 2 = inconclusive. Read _summary.json reasonCode for browser runs. Inspect _failure.map.json and _failure-probe.json for the failed step. Try one mechanism-correcting retry; escalate to human inspection if still blocked.

## 4. Evidence and credentials

Screenshots are off by default. --screenshot or a screenshot step opts in. --no-screenshot overrides both. Password fields, payment autocomplete and data-sensitive elements are masked; use --mask CSS (repeatable) or step.mask for project-specific content. Keep artifacts outside Git. Network output excludes body values, raw headers and URL query values. UI labels and sample rows may still contain application-specific sensitive content; use synthetic fixture data.

## 5. Level 3 · Authentication and interactive inspection

Guest is default. --storage-state FILE selects explicit login state. Flow auth paths resolve relative to the flow. Supported modes: guest, storage-state, sso-inline (loginUrlPart, successUrlPart, ssoButtonText, optional storageState), persistent (profileDir, disposable clone). CLI paths resolve from the calling directory. Use --headed --pause for interactive inspection and --export-state FILE only for explicitly requested credential export. Keep state under .auth/.

## 6. Project onboarding

Confirm browser/channel, auth mode, UI library, masking selectors and evidence consumer. Use --help for CLI options. Do not claim a page was explored without a map or source evidence.
