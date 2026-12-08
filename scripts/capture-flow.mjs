#!/usr/bin/env node
/**
 * Portable Script-First Browser Exploration & Capture Runner (Zero Extra Dependencies)
 *
 * Replaces click-by-click Playwright MCP loops with O(1)-turn local execution:
 *   - Tier 1 Discovery (--discover <url>): 00-overview.png, _snapshot.txt, _region.html, _network.json, _console.json
 *   - Tier 2 Batch Flow (--flow <file.json>): declarative actions, probe, before/after delta, PII mask, inline auth
 *
 * Resolves `playwright` from --pw-root / PW_ROOT, cwd, script dir, or sibling `playwright/` fallback.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VIEWPORT_PRESETS = {
  desktop: { width: 1366, height: 768 },
  'desktop-wide': { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};

const MAX_HTML_BYTES = 40 * 1024;
const MAX_INTERACTIVE_ITEMS = 120;
const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'id_token',
  'refresh_token',
  'code',
  'secret',
  'key',
  'api_key',
  'apikey',
  'password',
  'passwd',
  'sig',
  'signature',
  'auth',
]);

function formatRunId(date = new Date()) {
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-` +
    `${pad(date.getMilliseconds(), 3)}`
  );
}

function printHelp() {
  const defaultOut = path.join(os.tmpdir(), 'qa-kit-capture');
  console.log(`Usage:
  node capture-flow.mjs --discover <url> [options]
  node capture-flow.mjs --flow <flow.json> [options]
  node capture-flow.mjs --init-flow <flow.json>

Options:
  --discover <url>        Tier 1 zero-config discovery run on <url>
  --flow <file.json>      Tier 2 batch execution using a declarative flow JSON
  --init-flow <file.json> Write a starter flow.json template and exit
  --out <dir>             Base output directory; writes into <out>/<runId>/ (default: ${defaultOut})
  --within <selector>     Scope selector for --discover dumpSnapshot/dumpHtml (default: main, body)
  --wait-for <selector>   Wait for selector before --discover dumps (recommended for SPAs)
  --storage-state <file>  Optional Playwright storageState JSON for --discover
  --viewport <preset|WxH> desktop (1366x768), desktop-wide (1440x900), mobile (390x844), or WxH
  --headed                Run browser with visible UI (required for interactive MFA inline auth)
  --channel <name>        Browser channel: auto | chrome | msedge | chromium (default: chromium)
  --pw-root <dir>         Directory containing node_modules/playwright (or set PW_ROOT env var)
  --timeout <ms>          Default action timeout in ms (default: 30000)
  --help                  Show this help message`);
}

function parseArgs(argv) {
  const args = {
    out: path.join(os.tmpdir(), 'qa-kit-capture'),
    viewport: 'desktop',
    headed: false,
    channel: 'chromium',
    timeout: 30000,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--headed') args.headed = true;
    else if (k === '--discover') args.discover = argv[++i];
    else if (k === '--flow') args.flow = argv[++i];
    else if (k === '--init-flow') args.initFlow = argv[++i];
    else if (k === '--out') args.out = path.resolve(argv[++i]);
    else if (k === '--within') args.within = argv[++i];
    else if (k === '--wait-for') args.waitFor = argv[++i];
    else if (k === '--storage-state') args.storageState = path.resolve(argv[++i]);
    else if (k === '--viewport') args.viewport = argv[++i];
    else if (k === '--channel') args.channel = argv[++i];
    else if (k === '--pw-root') args.pwRoot = path.resolve(argv[++i]);
    else if (k === '--timeout') args.timeout = Number(argv[++i]) || 30000;
  }
  return args;
}

function resolveViewport(vp) {
  if (!vp) return VIEWPORT_PRESETS.desktop;
  if (typeof vp === 'object' && vp.width && vp.height) return vp;
  if (VIEWPORT_PRESETS[vp]) return VIEWPORT_PRESETS[vp];
  const m = String(vp).match(/^(\d+)x(\d+)$/i);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return VIEWPORT_PRESETS.desktop;
}

function loadPlaywright(pwRootArg) {
  const envRoot = process.env.PW_ROOT ? path.resolve(process.env.PW_ROOT) : null;
  const candidateRoots = [
    pwRootArg,
    envRoot,
    process.cwd(),
    __dirname,
    path.resolve(__dirname, '../..'),
    path.resolve(__dirname, '../../playwright'),
  ].filter(Boolean);

  for (const root of candidateRoots) {
    for (const pkg of ['playwright', '@playwright/test']) {
      try {
        const req = createRequire(path.join(root, 'package.json'));
        const mod = req(pkg);
        if (mod?.chromium) return mod;
      } catch {
        // try next candidate
      }
    }
  }
  throw new Error(
    'Could not resolve `playwright` or `@playwright/test`. Pass --pw-root <dir>, set PW_ROOT, or run from a directory with Playwright installed.'
  );
}

function redactUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  try {
    const u = new URL(rawUrl);
    for (const key of Array.from(u.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        u.searchParams.set(key, '[REDACTED]');
      }
    }
    return u.toString();
  } catch {
    return rawUrl.replace(
      /([?&](?:token|access_token|id_token|refresh_token|code|secret|key|api_key|apikey|password|passwd|sig|signature|auth)=)[^&#]*/gi,
      '$1[REDACTED]'
    );
  }
}

function redactText(text, enabled = true, extraPatterns = []) {
  if (!enabled || typeof text !== 'string') return text;
  let out = text
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]');

  if (Array.isArray(extraPatterns)) {
    for (const pat of extraPatterns) {
      if (!pat) continue;
      try {
        out = out.replace(new RegExp(pat, 'g'), '[REDACTED]');
      } catch {
        // ignore invalid user pattern
      }
    }
  }
  return out;
}

function computeLineDiffCounts(beforeText, afterText) {
  const beforeLines = beforeText.split(/\r?\n/);
  const afterLines = afterText.split(/\r?\n/);
  const counts = new Map();
  for (const line of beforeLines) {
    counts.set(line, (counts.get(line) || 0) + 1);
  }
  let added = 0;
  for (const line of afterLines) {
    const c = counts.get(line) || 0;
    if (c > 0) counts.set(line, c - 1);
    else added++;
  }
  let removed = 0;
  for (const remaining of counts.values()) {
    removed += remaining;
  }
  return { added, removed };
}

function initFlowTemplate(targetPath) {
  const resolved = path.resolve(targetPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const template = {
    auth: {
      mode: 'none',
      storageState: '.auth/state.json',
      loginUrlPart: '/login',
      ssoButtonText: 'Sign in with SSO',
      successUrlPart: '/dashboard',
    },
    viewport: 'desktop',
    networkAudit: true,
    consoleAudit: true,
    redactText: true,
    redactPatterns: [],
    steps: [
      { action: 'goto', url: 'https://example.com', waitUntil: 'networkidle' },
      { action: 'dumpSnapshot', file: '_01-before.txt', within: 'main' },
      { action: 'dumpHtml', file: '_01-region.html', within: 'main' },
      { action: 'screenshot', file: '01-overview.png', fullPage: true, mask: [] },
    ],
  };
  fs.writeFileSync(resolved, JSON.stringify(template, null, 2) + '\n', 'utf8');
  console.log(`Created starter flow template: ${resolved}`);
}

async function launchBrowserContext(playwright, opts) {
  const { channel, headed, viewport, auth } = opts;
  const channelsToTry =
    channel === 'auto'
      ? [undefined, 'msedge', 'chrome']
      : channel === 'chromium'
        ? [undefined]
        : [channel];

  let tempProfileDir = null;

  if (auth?.mode === 'persistent' && auth.profileDir) {
    tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-kit-profile-'));
    if (fs.existsSync(auth.profileDir)) {
      fs.cpSync(auth.profileDir, tempProfileDir, { recursive: true });
    }
    let lastErr;
    for (const ch of channelsToTry) {
      try {
        const context = await playwright.chromium.launchPersistentContext(tempProfileDir, {
          headless: !headed,
          viewport,
          ...(ch ? { channel: ch } : {}),
        });
        return { browser: null, context, tempProfileDir };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  }

  let browser;
  let lastErr;
  for (const ch of channelsToTry) {
    try {
      browser = await playwright.chromium.launch({
        headless: !headed,
        ...(ch ? { channel: ch } : {}),
      });
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!browser) throw lastErr;

  const contextOpts = { viewport };
  if (auth?.storageState && fs.existsSync(auth.storageState)) {
    contextOpts.storageState = auth.storageState;
  }
  const context = await browser.newContext(contextOpts);
  return { browser, context, tempProfileDir };
}

async function handleInlineAuthIfNeeded(page, context, auth, headed) {
  if (!auth || auth.mode === 'none' || !auth.loginUrlPart) return;
  if (!page.url().includes(auth.loginUrlPart)) return;

  if (auth.ssoButtonText) {
    const ssoBtn = page.getByRole('button', { name: auth.ssoButtonText }).first();
    if (await ssoBtn.isVisible().catch(() => false)) {
      await ssoBtn.click();
      await page.waitForLoadState('networkidle').catch(() => {});
      if (auth.successUrlPart && page.url().includes(auth.successUrlPart)) {
        if (auth.storageState) {
          fs.mkdirSync(path.dirname(auth.storageState), { recursive: true });
          await context.storageState({ path: auth.storageState });
        }
        return;
      }
    }
  }

  if (!page.url().includes(auth.loginUrlPart)) return;
  if (!headed) {
    throw new Error(
      `Redirected to login (${redactUrl(page.url())}) while headless. Re-run with --headed to complete inline auth/MFA.`
    );
  }

  console.log('\n=== LOGIN NEEDED: Complete login/MFA in the browser window ===');
  const waitMs = auth.loginTimeoutMs || 180000;
  if (auth.successUrlPart) {
    await page.waitForURL((u) => u.toString().includes(auth.successUrlPart), { timeout: waitMs });
  } else {
    await page.waitForURL((u) => !u.toString().includes(auth.loginUrlPart), { timeout: waitMs });
  }
  if (auth.storageState) {
    fs.mkdirSync(path.dirname(auth.storageState), { recursive: true });
    await context.storageState({ path: auth.storageState });
    console.log(`Saved fresh storageState to ${auth.storageState}`);
  }
}

async function resolveScopeLocator(page, within) {
  if (within) {
    const loc = page.locator(within).first();
    if ((await loc.count()) > 0) return loc;
  }
  const main = page.locator('main').first();
  if ((await main.count()) > 0) return main;
  return page.locator('body');
}

async function buildCompactSnapshot(page, within) {
  const scope = await resolveScopeLocator(page, within);
  const url = redactUrl(page.url());
  const title = await page.title().catch(() => '');

  let ariaText = '';
  if (typeof scope.ariaSnapshot === 'function') {
    ariaText = await scope.ariaSnapshot().catch(() => '');
  }

  const inventory = await scope
    .evaluate((root, maxItems) => {
      const sel =
        'h1,h2,h3,button,a[href],input,select,textarea,[role="button"],[role="tab"],[role="combobox"],[role="menuitem"],th';
      const nodes = Array.from(root.querySelectorAll(sel));
      const out = [];
      for (const el of nodes) {
        if (out.length >= maxItems) break;
        const style = window.getComputedStyle(el);
        const hidden = style.display === 'none' || style.visibility === 'hidden';
        if (hidden) continue;
        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role') || '';
        const id = el.id ? `#${el.id}` : '';
        const testId = el.getAttribute('data-testid') ? `[data-testid="${el.getAttribute('data-testid')}"]` : '';
        const name = el.getAttribute('name') ? `[name="${el.getAttribute('name')}"]` : '';
        const placeholder = el.getAttribute('placeholder') ? `placeholder="${el.getAttribute('placeholder')}"` : '';
        const disabled = el.disabled || el.getAttribute('aria-disabled') === 'true' ? 'DISABLED' : '';
        const text = (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        out.push(
          [tag + id + testId + name, role ? `role=${role}` : '', placeholder, disabled, text ? `"${text}"` : '']
            .filter(Boolean)
            .join(' ')
        );
      }
      return { totalMatched: nodes.length, shown: out.length, items: out };
    }, MAX_INTERACTIVE_ITEMS)
    .catch(() => ({ totalMatched: 0, shown: 0, items: [] }));

  const visibleText = await scope
    .evaluate((root) => {
      const raw = root.innerText || '';
      return raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n')
        .slice(0, 8000);
    })
    .catch(() => '');

  const lines = [
    `URL: ${url}`,
    `Title: ${title}`,
    `Interactive Elements (${inventory.shown}/${inventory.totalMatched}):`,
    ...inventory.items.map((x) => `- ${x}`),
  ];
  if (visibleText) {
    lines.push('', 'Visible Text:', visibleText);
  }
  if (ariaText) {
    lines.push('', 'ARIA Snapshot:', ariaText.slice(0, 20000));
  }
  return lines.join('\n') + '\n';
}

async function runProbe(page, selector, extraPopupSelectors = []) {
  const loc = page.locator(selector);
  const count = await loc.count();
  const first = loc.first();
  const visible = count > 0 ? await first.isVisible().catch(() => false) : false;
  const enabled = count > 0 ? await first.isEnabled().catch(() => false) : false;
  const box = count > 0 ? await first.boundingBox().catch(() => null) : null;

  const popupQuery = [
    '[role="dialog"]',
    '[role="listbox"]',
    '[role="menu"]',
    '[aria-modal="true"]',
    ...(Array.isArray(extraPopupSelectors) ? extraPopupSelectors : []),
  ].join(',');

  const domInfo =
    count > 0
      ? await first
          .evaluate((el, q) => {
            const style = window.getComputedStyle(el);
            const parent = el.parentElement;
            const openMenus = Array.from(document.querySelectorAll(q))
              .filter((m) => {
                const s = window.getComputedStyle(m);
                return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) !== 0;
              })
              .map((m) => ({
                tag: m.tagName.toLowerCase(),
                id: m.id || null,
                classes: (m.className && String(m.className).slice(0, 120)) || null,
                role: m.getAttribute('role') || null,
              }));
            return {
              tag: el.tagName.toLowerCase(),
              id: el.id || null,
              classes: (el.className && String(el.className).slice(0, 200)) || null,
              text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120),
              ariaExpanded: el.getAttribute('aria-expanded'),
              ariaSelected: el.getAttribute('aria-selected'),
              ariaDisabled: el.getAttribute('aria-disabled'),
              computedDisplay: style.display,
              computedVisibility: style.visibility,
              pointerEvents: style.pointerEvents,
              parent: parent
                ? {
                    tag: parent.tagName.toLowerCase(),
                    id: parent.id || null,
                    classes: (parent.className && String(parent.className).slice(0, 200)) || null,
                    ariaExpanded: parent.getAttribute('aria-expanded'),
                  }
                : null,
              visiblePopupsOrModals: openMenus,
            };
          }, popupQuery)
          .catch(() => null)
      : null;

  return { selector, url: redactUrl(page.url()), count, visible, enabled, boundingBox: box, dom: domInfo };
}

async function runWithOptionalResponse(page, step, timeout, actionFn) {
  if (!step.waitForResponse) {
    await actionFn();
    return;
  }
  const spec =
    typeof step.waitForResponse === 'string'
      ? { urlPart: step.waitForResponse, status: null }
      : step.waitForResponse;
  const respPromise = page.waitForResponse(
    (res) => res.url().includes(spec.urlPart) && (spec.status == null || res.status() === spec.status),
    { timeout }
  );
  await Promise.all([respPromise, actionFn()]);
}

async function executeStep(page, context, step, runDir, defaultTimeout, flow, headed, deltaResults, isDiscover) {
  const timeout = step.timeout || defaultTimeout;
  const auth = flow.auth;
  const shouldRedact = flow.redactText !== false;
  const extraRedact = flow.redactPatterns;

  if (!isDiscover && (step.action === 'wait' || (step.action === 'click' && step.force))) {
    console.warn(
      `[WARN exploration-only] action="${step.action}"${step.force ? ' (force: true)' : ''} — exploration only; never copy into test suites.`
    );
  }

  const getLoc = (sel) => {
    const base = page.locator(sel);
    return typeof step.nth === 'number' ? base.nth(step.nth) : base.first();
  };

  switch (step.action) {
    case 'goto': {
      await page.goto(step.url, { waitUntil: step.waitUntil || 'load', timeout });
      await handleInlineAuthIfNeeded(page, context, auth, headed);
      break;
    }
    case 'settle': {
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(Math.min(Number(step.ms) || 300, 1000));
      break;
    }
    case 'click': {
      const loc = getLoc(step.selector);
      await loc.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
      await runWithOptionalResponse(page, step, timeout, async () => {
        if (step.trusted) {
          const box = await loc.boundingBox({ timeout });
          if (!box) throw new Error(`Element has no bounding box for trusted click: ${step.selector}`);
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        } else {
          await loc.click({ force: Boolean(step.force), timeout });
        }
      });
      break;
    }
    case 'type': {
      const loc = getLoc(step.selector);
      await loc.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
      await runWithOptionalResponse(page, step, timeout, async () => {
        if (step.clear !== false) await loc.fill('', { timeout });
        if (step.pressKeys) {
          await loc.pressSequentially(String(step.text ?? ''), { delay: step.delay ?? 35, timeout });
        } else {
          await loc.fill(String(step.text ?? ''), { timeout });
        }
        if (step.pressEnter) await loc.press('Enter', { timeout });
      });
      break;
    }
    case 'select': {
      await getLoc(step.selector).selectOption(step.value, { timeout });
      break;
    }
    case 'check': {
      const loc = getLoc(step.selector);
      if (!(await loc.isChecked({ timeout }))) await loc.check({ timeout });
      break;
    }
    case 'uncheck': {
      const loc = getLoc(step.selector);
      if (await loc.isChecked({ timeout })) await loc.uncheck({ timeout });
      break;
    }
    case 'hover': {
      await getLoc(step.selector).hover({ timeout });
      break;
    }
    case 'press': {
      if (step.selector) await getLoc(step.selector).press(step.key, { timeout });
      else await page.keyboard.press(step.key);
      break;
    }
    case 'scroll': {
      await getLoc(step.selector).scrollIntoViewIfNeeded({ timeout });
      break;
    }
    case 'waitForSelector': {
      await getLoc(step.selector).waitFor({ state: step.state || 'visible', timeout });
      break;
    }
    case 'waitForText': {
      const loc = step.selector ? getLoc(step.selector) : page.locator('body');
      await loc.filter({ hasText: step.text }).first().waitFor({ state: 'visible', timeout });
      break;
    }
    case 'waitForURL': {
      await page.waitForURL(new RegExp(step.pattern), { timeout });
      break;
    }
    case 'waitForResponse': {
      await page.waitForResponse((res) => res.url().includes(step.urlPart), { timeout });
      break;
    }
    case 'wait': {
      await page.waitForTimeout(Math.min(Number(step.ms) || 300, 5000));
      break;
    }
    case 'dumpSnapshot': {
      const rawText = await buildCompactSnapshot(page, step.within);
      const text = redactText(rawText, shouldRedact, extraRedact);
      const fileName = step.file || '_snapshot.txt';
      const outPath = path.join(runDir, fileName);
      fs.writeFileSync(outPath, text, 'utf8');

      if (Array.isArray(step.expectContains)) {
        for (const expected of step.expectContains) {
          if (!text.includes(expected)) {
            throw new Error(`dumpSnapshot expectContains failed: "${expected}" not found in ${fileName}`);
          }
        }
      }
      if (Array.isArray(step.expectNotContains)) {
        for (const forbidden of step.expectNotContains) {
          if (text.includes(forbidden)) {
            throw new Error(`dumpSnapshot expectNotContains failed: "${forbidden}" still present in ${fileName}`);
          }
        }
      }

      if (step.compareTo) {
        const prevPath = path.join(runDir, step.compareTo);
        if (!fs.existsSync(prevPath)) {
          throw new Error(`compareTo file not found in runDir: ${prevPath}`);
        }
        const prev = fs.readFileSync(prevPath, 'utf8');
        const status = prev === text ? 'NO_CHANGE' : 'CHANGED';
        const { added, removed } = computeLineDiffCounts(prev, text);
        deltaResults.push({ before: step.compareTo, after: fileName, status, added, removed });
      }
      break;
    }
    case 'dumpHtml': {
      const scope = await resolveScopeLocator(page, step.within);
      let html = await scope.evaluate((el) => el.outerHTML).catch(() => '');
      html = redactText(html, shouldRedact, extraRedact);
      if (html.length > MAX_HTML_BYTES) {
        html = html.slice(0, MAX_HTML_BYTES) + '\n<!-- TRUNCATED AT 40KB -->\n';
      }
      const outPath = path.join(runDir, step.file || '_region.html');
      fs.writeFileSync(outPath, html, 'utf8');
      break;
    }
    case 'probe': {
      const info = await runProbe(page, step.selector, step.extraPopupSelectors);
      const outPath = path.join(runDir, step.file || '_probe.json');
      fs.writeFileSync(outPath, JSON.stringify(info, null, 2) + '\n', 'utf8');
      break;
    }
    case 'screenshot': {
      const outPath = path.join(runDir, step.file || 'screenshot.png');
      const mask = Array.isArray(step.mask) ? step.mask.map((s) => page.locator(s)) : [];
      if (step.within) {
        await getLoc(step.within).screenshot({ path: outPath, mask, timeout });
      } else {
        await page.screenshot({ path: outPath, fullPage: Boolean(step.fullPage), mask, timeout });
      }
      break;
    }
    default:
      throw new Error(`Unsupported step action: "${step.action}"`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (!args.discover && !args.flow && !args.initFlow)) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }
  if (args.initFlow) {
    initFlowTemplate(args.initFlow);
    process.exit(0);
  }

  const isDiscover = Boolean(args.discover);
  let flow;
  if (isDiscover) {
    const discoverSteps = [{ action: 'goto', url: args.discover, waitUntil: 'load' }];
    if (args.waitFor) {
      discoverSteps.push({ action: 'waitForSelector', selector: args.waitFor });
    } else {
      discoverSteps.push({ action: 'settle', ms: 300 });
    }
    discoverSteps.push(
      { action: 'dumpSnapshot', file: '_snapshot.txt', within: args.within },
      { action: 'dumpHtml', file: '_region.html', within: args.within },
      { action: 'screenshot', file: '00-overview.png', fullPage: true }
    );
    flow = {
      auth: args.storageState ? { mode: 'storage-state', storageState: args.storageState } : { mode: 'none' },
      viewport: args.viewport,
      networkAudit: true,
      consoleAudit: true,
      redactText: true,
      steps: discoverSteps,
    };
  } else {
    const rawFlow = fs.readFileSync(path.resolve(args.flow), 'utf8').replace(/^\uFEFF/, '');
    flow = JSON.parse(rawFlow);
  }

  const now = new Date();
  const runId = formatRunId(now);
  const runDir = path.join(args.out, runId);
  fs.mkdirSync(runDir, { recursive: true });

  const startedAt = Date.now();
  const playwright = loadPlaywright(args.pwRoot);
  const viewport = resolveViewport(flow.viewport || args.viewport);
  const { browser, context, tempProfileDir } = await launchBrowserContext(playwright, {
    channel: args.channel,
    headed: args.headed,
    viewport,
    auth: flow.auth,
  });

  const networkFailures = [];
  const consoleErrors = [];
  const deltaResults = [];
  const shouldRedact = flow.redactText !== false;
  const extraRedact = flow.redactPatterns;
  let failedStep = null;
  let completedSteps = 0;

  try {
    const page = context.pages()[0] || (await context.newPage());
    if (flow.networkAudit !== false) {
      page.on('response', (res) => {
        if (res.status() >= 400) {
          networkFailures.push({
            type: 'http_error',
            status: res.status(),
            method: res.request().method(),
            url: redactUrl(res.url()),
          });
        }
      });
      page.on('requestfailed', (req) => {
        networkFailures.push({
          type: 'request_failed',
          method: req.method(),
          url: redactUrl(req.url()),
          failure: req.failure()?.errorText || 'unknown',
        });
      });
    }
    if (flow.consoleAudit !== false) {
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push({ type: 'console.error', text: redactText(msg.text(), shouldRedact, extraRedact) });
        }
      });
      page.on('pageerror', (err) => {
        consoleErrors.push({
          type: 'pageerror',
          text: redactText(String(err?.message || err), shouldRedact, extraRedact),
        });
      });
    }

    const steps = Array.isArray(flow.steps) ? flow.steps : [];
    for (let idx = 0; idx < steps.length; idx++) {
      const step = steps[idx];
      try {
        await executeStep(page, context, step, runDir, args.timeout, flow, args.headed, deltaResults, isDiscover);
        completedSteps++;
      } catch (err) {
        failedStep = {
          index: idx,
          action: step.action,
          selector: step.selector || null,
          url: redactUrl(page.url()),
          error: redactText(String(err?.message || err).split('\n')[0], shouldRedact, extraRedact),
        };
        if (step.selector) {
          failedStep.probe = await runProbe(page, step.selector, step.extraPopupSelectors).catch(() => null);
        }
        fs.writeFileSync(
          path.join(runDir, '_failure-probe.json'),
          JSON.stringify(failedStep, null, 2) + '\n',
          'utf8'
        );
        break;
      }
    }

    if (flow.networkAudit !== false) {
      fs.writeFileSync(path.join(runDir, '_network.json'), JSON.stringify(networkFailures, null, 2) + '\n', 'utf8');
    }
    if (flow.consoleAudit !== false) {
      fs.writeFileSync(path.join(runDir, '_console.json'), JSON.stringify(consoleErrors, null, 2) + '\n', 'utf8');
    }

    const summary = {
      runId,
      timestamp: now.toISOString(),
      status: failedStep ? 'FAILED' : 'OK',
      mode: isDiscover ? 'discover' : 'flow',
      viewport,
      stepsCompleted: completedSteps,
      stepsTotal: steps.length,
      networkFailuresCount: networkFailures.length,
      consoleErrorsCount: consoleErrors.length,
      deltas: deltaResults,
      failedStep,
      elapsedMs: Date.now() - startedAt,
      runDir,
    };
    fs.writeFileSync(path.join(runDir, '_summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

    console.log(
      `[${summary.status}] runId=${runId} steps=${completedSteps}/${steps.length} netErr=${networkFailures.length} consoleErr=${consoleErrors.length} elapsed=${summary.elapsedMs}ms out=${runDir}`
    );
    for (const d of deltaResults) {
      console.log(`[DELTA] ${d.before} -> ${d.after}: ${d.status} (+${d.added}/-${d.removed} lines)`);
    }
    if (failedStep) {
      console.error(`[FAIL step #${failedStep.index} ${failedStep.action}] ${failedStep.error}`);
      process.exitCode = 1;
    }
  } finally {
    await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (tempProfileDir) fs.rmSync(tempProfileDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`[ERROR] ${err?.message || err}`);
  process.exit(1);
});
