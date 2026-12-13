#!/usr/bin/env node
/**
 * Portable Script-First Browser Exploration & Capture Runner (Zero Extra npm Dependencies — uses project Playwright runtime)
 *
 * Replaces click-by-click Playwright MCP loops with O(1)-turn local execution:
 *   - Level 1 Discovery (--discover <url>): _map.json (3-Layer Knowledge Map), 00-overview.png, _summary.json
 *   - Level 2 Scoped / Batch Flow (--flow <file.json>, --within, --include-raw): declarative actions,
 *     dumpMap + semantic _delta.json, probe, PII redaction, inline auth
 *   - Local Diffing (--diff <base-map.json> <curr-map.json>): zero-browser structure vs data drift diff
 *   - Level 3 Fast-Forward (--export-state <file>, --pause): lightweight state handoff without daemon overhead
 *
 * Resolves `playwright` from --pw-root / PW_ROOT, cwd, or script dir.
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
const MAP_CAPS = {
  maxBytes: 16 * 1024,
  maxInteractive: 80,
  maxTables: 5,
  maxLists: 5,
  maxOutline: 15,
  maxOutlineChars: 800,
  maxNetEndpoints: 25,
  maxNetBodyBytes: 512 * 1024,
  maxSchemaDepth: 3,
  maxSchemaKeys: 30,
  maxFeedback: 20,
  maxModals: 5,
  maxErrors: 20,
};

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
  node capture-flow.mjs --diff <base-map.json> <curr-map.json>
  node capture-flow.mjs --init-flow <flow.json>

Options:
  --discover <url>              Level 1 zero-config discovery -> _map.json, 00-overview.png, _summary.json
  --flow <file.json>            Level 2 batch execution using a declarative flow JSON
  --diff <base.json> <curr.json> Local structure vs data diff between two _map.json files (no browser)
  --init-flow <file.json>       Write a starter flow.json template (using dumpMap) and exit
  --out <dir>                   Base output directory; writes into <out>/<runId>/ (default: ${defaultOut})
  --within <selector>           Scope selector for --discover / dumpMap / dumpSnapshot / dumpHtml
  --wait-for <selector>         Wait for selector before --discover dumps (recommended for SPAs)
  --include-raw                 Also emit legacy _snapshot.txt, _region.html, _network.json, _console.json
  --storage-state <file>        Optional Playwright storageState JSON for --discover
  --export-state <file>         Level 3 handoff: save storageState JSON + final URL in _summary.json
  --pause                       Level 3 debug: call page.pause() at end/failure (requires --headed)
  --viewport <preset|WxH>       desktop (1366x768), desktop-wide (1440x900), mobile (390x844), or WxH
  --headed                      Run browser with visible UI (required for interactive MFA or --pause)
  --channel <name>              Browser channel: auto | chrome | msedge | chromium (default: chromium)
  --pw-root <dir>               Directory containing node_modules/playwright (or set PW_ROOT env var)
  --timeout <ms>                Default action timeout in ms (default: 30000)
  --help                        Show this help message

Flow JSON Actions (--flow / --init-flow):
  Navigation/Wait: goto, settle, waitForSelector, waitForText, waitForURL, waitForResponse
  Interactions:    click, type, select, check, uncheck, hover, press, scroll
  Inspect/Capture: dumpMap (compareTo -> _delta.json), probe, dumpHtml, dumpSnapshot, screenshot (mask)
  Explore-only:    wait, force: true (logs warning; never copy into test suites)`);
}

function parseArgs(argv) {
  const args = {
    out: path.join(os.tmpdir(), 'qa-kit-capture'),
    viewport: 'desktop',
    headed: false,
    includeRaw: false,
    pause: false,
    channel: 'chromium',
    timeout: 30000,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--headed') args.headed = true;
    else if (k === '--include-raw') args.includeRaw = true;
    else if (k === '--pause') args.pause = true;
    else if (k === '--discover') args.discover = argv[++i];
    else if (k === '--flow') args.flow = argv[++i];
    else if (k === '--diff') {
      args.diff = [argv[++i], argv[++i]];
    } else if (k === '--init-flow') args.initFlow = argv[++i];
    else if (k === '--out') args.out = path.resolve(argv[++i]);
    else if (k === '--within') args.within = argv[++i];
    else if (k === '--wait-for') args.waitFor = argv[++i];
    else if (k === '--storage-state') args.storageState = path.resolve(argv[++i]);
    else if (k === '--export-state') args.exportState = path.resolve(argv[++i]);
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

function normalizeApiPath(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const segments = u.pathname.split('/').map((seg) => {
      if (!seg) return seg;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ':id';
      if (/^[0-9a-f]{24}$/i.test(seg)) return ':id';
      if (/^\d+$/.test(seg)) return ':id';
      if (seg.length >= 20 && /^[A-Za-z0-9_-]+$/.test(seg) && /[A-Za-z]/.test(seg) && /\d/.test(seg)) return ':id';
      return seg;
    });
    const queryKeys = Array.from(new Set(Array.from(u.searchParams.keys()))).slice(0, 15);
    return { path: segments.join('/') || '/', queryKeys };
  } catch {
    return { path: redactUrl(rawUrl), queryKeys: [] };
  }
}

function primitiveTypeTag(val) {
  if (val === null) return 'null';
  const t = typeof val;
  if (t === 'string') return 'str';
  if (t === 'number') return 'num';
  if (t === 'boolean') return 'bool';
  return t;
}

function extractJsonSchema(value, maxDepth = MAP_CAPS.maxSchemaDepth, maxKeys = MAP_CAPS.maxSchemaKeys) {
  const out = [];
  const seen = new Set();
  let truncated = false;

  function pushKey(entry) {
    if (seen.has(entry)) return;
    if (out.length >= maxKeys) {
      truncated = true;
      return;
    }
    seen.add(entry);
    out.push(entry);
  }

  function walk(val, prefix, depth) {
    if (out.length >= maxKeys) {
      truncated = true;
      return;
    }
    if (val === null || typeof val !== 'object') {
      pushKey(`${prefix || '$root'}:${primitiveTypeTag(val)}`);
      return;
    }
    if (Array.isArray(val)) {
      const arrPrefix = `${prefix}[]`;
      if (val.length === 0) {
        pushKey(`${arrPrefix}:empty`);
        return;
      }
      const sample = val.find((x) => x !== null && x !== undefined);
      if (sample === undefined) {
        pushKey(`${arrPrefix}:null`);
        return;
      }
      if (typeof sample !== 'object') {
        pushKey(`${arrPrefix}:${primitiveTypeTag(sample)}`);
        return;
      }
      if (depth >= maxDepth) {
        pushKey(`${arrPrefix}:obj`);
        return;
      }
      walk(sample, arrPrefix, depth + 1);
      return;
    }

    const keys = Object.keys(val);
    if (keys.length === 0) {
      if (prefix) pushKey(`${prefix}:obj`);
      return;
    }
    for (const k of keys) {
      if (out.length >= maxKeys) {
        truncated = true;
        break;
      }
      const nextPrefix = prefix ? `${prefix}.${k}` : k;
      const child = val[k];
      if (child === null || typeof child !== 'object') {
        pushKey(`${nextPrefix}:${primitiveTypeTag(child)}`);
      } else if (depth >= maxDepth) {
        pushKey(`${nextPrefix}:${Array.isArray(child) ? 'arr' : 'obj'}`);
      } else {
        walk(child, nextPrefix, depth + 1);
      }
    }
  }

  walk(value, '', 0);
  if (truncated) out.push('...');
  return out;
}

function extractRequestMeta(method, postData) {
  if (!postData || typeof postData !== 'string') return { operationName: null, reqKeys: [] };
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { operationName: null, reqKeys: [] };
  try {
    const parsed = JSON.parse(postData);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { operationName: null, reqKeys: [] };
    }
    let operationName = null;
    if (typeof parsed.operationName === 'string' && parsed.operationName.trim()) {
      operationName = parsed.operationName.trim();
    } else if (typeof parsed.query === 'string') {
      const m = parsed.query.match(/\b(?:query|mutation|subscription)\s+([A-Za-z0-9_]+)/);
      if (m) operationName = m[1];
    }
    let reqKeys = [];
    if (parsed.variables && typeof parsed.variables === 'object' && !Array.isArray(parsed.variables)) {
      reqKeys = Object.keys(parsed.variables).slice(0, 15);
    } else {
      reqKeys = Object.keys(parsed)
        .filter((k) => k !== 'query' && k !== 'operationName')
        .slice(0, 15);
    }
    return { operationName, reqKeys };
  } catch {
    return { operationName: null, reqKeys: [] };
  }
}

function dedupeErrors(items, keyFn, maxItems = MAP_CAPS.maxErrors) {
  const byKey = new Map();
  for (const item of items) {
    const key = keyFn(item);
    const existing = byKey.get(key);
    if (existing) {
      existing._count++;
    } else if (byKey.size < maxItems) {
      byKey.set(key, { item: { ...item }, _count: 1 });
    }
  }
  return Array.from(byKey.values()).map(({ item, _count }) => (_count > 1 ? { ...item, n: _count } : item));
}

function pruneEmpty(obj) {
  if (Array.isArray(obj)) {
    return obj.map(pruneEmpty).filter((x) => x !== undefined);
  }
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) {
        const cleaned = pruneEmpty(v);
        if (cleaned.length > 0) out[k] = cleaned;
      } else if (typeof v === 'object') {
        const cleaned = pruneEmpty(v);
        if (Object.keys(cleaned).length > 0) out[k] = cleaned;
      } else {
        out[k] = v;
      }
    }
    return out;
  }
  return obj;
}

function enforceMapBudget(map, maxBytes = MAP_CAPS.maxBytes) {
  let clone = JSON.parse(JSON.stringify(map));
  const byteSize = (obj = clone) => Buffer.byteLength(JSON.stringify(obj, null, 2) + '\n', 'utf8');
  if (byteSize() <= maxBytes) return clone;

  let truncated = false;
  const trimSteps = [
    () => {
      if (clone.ui?.data?.outline?.length > 6) {
        clone.ui.data.outline = clone.ui.data.outline.slice(0, 6);
        truncated = true;
      }
    },
    () => {
      if (clone.ui?.data?.outline) {
        delete clone.ui.data.outline;
        truncated = true;
      }
    },
    () => {
      if (clone.ui?.data?.lists) {
        delete clone.ui.data.lists;
        truncated = true;
      }
    },
    () => {
      if (clone.ui?.interactive?.length > 40) {
        clone.ui.interactive = clone.ui.interactive.slice(0, 40);
        truncated = true;
      }
    },
    () => {
      if (Array.isArray(clone.net)) {
        for (const ep of clone.net) {
          if (Array.isArray(ep.res) && ep.res.length > 15) {
            ep.res = [...ep.res.slice(0, 15), '...'];
            truncated = true;
          }
        }
      }
    },
    () => {
      if (clone.ui?.interactive?.length > 20) {
        clone.ui.interactive = clone.ui.interactive.slice(0, 20);
        truncated = true;
      }
    },
    () => {
      if (Array.isArray(clone.net) && clone.net.length > 12) {
        clone.net = clone.net.slice(0, 12);
        truncated = true;
      }
    },
    () => {
      if (clone.ui?.data?.tables?.length > 1) {
        clone.ui.data.tables = clone.ui.data.tables.slice(0, 1);
        truncated = true;
      }
    },
    () => {
      if (clone.ui?.data?.tables) {
        delete clone.ui.data.tables;
        truncated = true;
      }
    },
    () => {
      if (Array.isArray(clone.net) && clone.net.length > 3) {
        clone.net = clone.net.slice(0, 3);
        truncated = true;
      }
    },
    () => {
      if (Array.isArray(clone.net) && clone.net.length > 0) {
        delete clone.net;
        truncated = true;
      }
    },
    () => {
      if (clone.ui?.feedback) {
        delete clone.ui.feedback;
        truncated = true;
      }
    },
    () => {
      if (clone.ui?.modals) {
        delete clone.ui.modals;
        truncated = true;
      }
    },
    () => {
      if (clone.err) {
        delete clone.err;
        truncated = true;
      }
    },
  ];

  for (const step of trimSteps) {
    if (byteSize() <= maxBytes) break;
    step();
  }

  if (truncated) {
    clone.meta = clone.meta || {};
    clone.meta.truncated = true;
  }
  clone = pruneEmpty(clone);

  // Re-check after adding meta.truncated and shrink interactive/meta progressively if still over budget
  while (byteSize(clone) > maxBytes && Array.isArray(clone.ui?.interactive) && clone.ui.interactive.length > 0) {
    const curLen = clone.ui.interactive.length;
    const nextLen = curLen > 10 ? Math.floor(curLen / 2) : curLen - 1;
    clone.ui.interactive = clone.ui.interactive.slice(0, nextLen);
    clone.meta = clone.meta || {};
    clone.meta.truncated = true;
    clone = pruneEmpty(clone);
  }
  if (byteSize(clone) > maxBytes && clone.ui) {
    delete clone.ui;
    clone.meta = clone.meta || {};
    clone.meta.truncated = true;
    clone = pruneEmpty(clone);
  }
  if (byteSize(clone) > maxBytes && clone.meta && typeof clone.meta.title === 'string') {
    clone.meta.title = clone.meta.title.slice(0, 40);
  }
  if (byteSize(clone) > maxBytes && clone.meta && typeof clone.meta.url === 'string') {
    clone.meta.url = clone.meta.url.slice(0, 60);
  }
  return clone;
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

function computeMapDelta(beforeMap, afterMap, fromName = 'before', toName = 'after') {
  const bUi = beforeMap?.ui || {};
  const aUi = afterMap?.ui || {};

  const bInter = new Set((bUi.interactive || []).map((x) => x.loc));
  const aInter = new Set((aUi.interactive || []).map((x) => x.loc));
  const interactiveAdded = Array.from(aInter).filter((x) => !bInter.has(x)).slice(0, 20);
  const interactiveRemoved = Array.from(bInter).filter((x) => !aInter.has(x)).slice(0, 20);

  const fbKey = (f) => `${f.kind || 'fb'}:${f.text || f.loc || ''}`;
  const bFb = new Set((bUi.feedback || []).map(fbKey));
  const aFb = new Set((aUi.feedback || []).map(fbKey));
  const feedbackAdded = Array.from(aFb).filter((x) => !bFb.has(x)).slice(0, 15);
  const feedbackRemoved = Array.from(bFb).filter((x) => !aFb.has(x)).slice(0, 15);

  const modKey = (m) => `${m.loc || 'dialog'}${m.title ? ` (${m.title})` : ''}`;
  const bMod = new Set((bUi.modals || []).map(modKey));
  const aMod = new Set((aUi.modals || []).map(modKey));
  const modalsOpened = Array.from(aMod).filter((x) => !bMod.has(x));
  const modalsClosed = Array.from(bMod).filter((x) => !aMod.has(x));

  const bTables = bUi.data?.tables || [];
  const aTables = aUi.data?.tables || [];
  const tableDiffs = [];
  let structureDrift = false;
  let dataDrift = false;

  if (bTables.length !== aTables.length) {
    structureDrift = true;
  }
  const maxT = Math.max(bTables.length, aTables.length);
  for (let i = 0; i < maxT; i++) {
    const bt = bTables[i];
    const at = aTables[i];
    if (!bt && at) {
      tableDiffs.push({ loc: at.loc || `table[${i}]`, change: 'added', rows: at.rows });
      structureDrift = true;
      continue;
    }
    if (bt && !at) {
      tableDiffs.push({ loc: bt.loc || `table[${i}]`, change: 'removed' });
      structureDrift = true;
      continue;
    }
    const bCols = bt.cols || [];
    const aCols = at.cols || [];
    const colsChanged = JSON.stringify(bCols) !== JSON.stringify(aCols);
    const rowsChanged = bt.rows !== at.rows;
    const sampleChanged = JSON.stringify(bt.sample || []) !== JSON.stringify(at.sample || []);
    const pagerChanged = (bt.pager || '') !== (at.pager || '');
    if (colsChanged) structureDrift = true;
    if (rowsChanged || sampleChanged || pagerChanged) dataDrift = true;
    if (colsChanged || rowsChanged || pagerChanged || sampleChanged) {
      const entry = { loc: at.loc || bt.loc || `table[${i}]` };
      if (rowsChanged) entry.rows = `${bt.rows}->${at.rows}`;
      if (pagerChanged) entry.pager = `${bt.pager || 'none'}->${at.pager || 'none'}`;
      if (colsChanged) {
        entry.colsChanged = true;
        const bColSet = new Set(bCols);
        const aColSet = new Set(aCols);
        const colsAdded = aCols.filter((c) => !bColSet.has(c));
        const colsRemoved = bCols.filter((c) => !aColSet.has(c));
        if (colsAdded.length) entry.colsAdded = colsAdded;
        if (colsRemoved.length) entry.colsRemoved = colsRemoved;
      } else if (sampleChanged && !rowsChanged && !pagerChanged) {
        entry.sampleChanged = true;
      }
      tableDiffs.push(entry);
    }
  }

  if (JSON.stringify(bUi.data?.outline || []) !== JSON.stringify(aUi.data?.outline || [])) {
    dataDrift = true;
  }
  if (JSON.stringify(bUi.data?.lists || []) !== JSON.stringify(aUi.data?.lists || [])) {
    dataDrift = true;
  }

  const bNet = new Map((beforeMap?.net || []).map((n) => [`${n.m} ${n.path}`, n]));
  const aNet = new Map((afterMap?.net || []).map((n) => [`${n.m} ${n.path}`, n]));
  const triggered = [];
  const schemaDiff = [];
  for (const [k, an] of aNet.entries()) {
    const bn = bNet.get(k);
    if (!bn) {
      triggered.push(`${k} (${an.st})`);
      dataDrift = true;
    } else {
      if (an.step !== undefined && bn.step !== undefined && an.step > bn.step) {
        triggered.push(`${k} (${an.st})`);
        dataDrift = true;
      } else if (an.st !== bn.st) {
        triggered.push(`${k} (${bn.st}->${an.st})`);
        structureDrift = true;
      }
      const bRes = new Set(bn.res || []);
      const aRes = new Set(an.res || []);
      const added = Array.from(aRes).filter((x) => !bRes.has(x) && x !== '...');
      const removed = Array.from(bRes).filter((x) => !aRes.has(x) && x !== '...');
      if (added.length || removed.length) {
        structureDrift = true;
        schemaDiff.push(pruneEmpty({ endpoint: k, added, removed }));
      }
    }
  }

  const bConsoleErrs = new Set((beforeMap?.err?.console || []).map((e) => `${e.type}:${e.msg}`));
  const aConsoleErrs = (afterMap?.err?.console || []).filter((e) => !bConsoleErrs.has(`${e.type}:${e.msg}`));
  const bNetErrs = new Set((beforeMap?.err?.net || []).map((e) => `${e.m} ${e.path} ${e.st || e.failure || ''}`));
  const aNetErrs = (afterMap?.err?.net || []).filter(
    (e) => !bNetErrs.has(`${e.m} ${e.path} ${e.st || e.failure || ''}`)
  );

  if (
    interactiveAdded.length ||
    interactiveRemoved.length ||
    feedbackAdded.length ||
    feedbackRemoved.length ||
    modalsOpened.length ||
    modalsClosed.length ||
    aConsoleErrs.length ||
    aNetErrs.length
  ) {
    structureDrift = true;
  }

  const drift = structureDrift ? 'structure' : dataDrift ? 'data' : 'none';
  const status = drift === 'none' ? 'NO_CHANGE' : 'CHANGED';

  const delta = {
    from: fromName,
    to: toName,
    status,
    drift,
    ui: pruneEmpty({
      interactiveAdded,
      interactiveRemoved,
      feedbackAdded,
      feedbackRemoved,
      modalsOpened,
      modalsClosed,
      tables: tableDiffs,
    }),
    net: pruneEmpty({
      triggered: triggered.slice(0, 15),
      schemaDiff: schemaDiff.slice(0, 10),
    }),
    err: {
      newConsole: aConsoleErrs.length,
      newNet: aNetErrs.length,
      ...(aConsoleErrs.length ? { console: aConsoleErrs.slice(0, 5) } : {}),
      ...(aNetErrs.length ? { net: aNetErrs.slice(0, 5) } : {}),
    },
  };

  return pruneEmpty({
    ...delta,
    err: delta.err,
  });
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
      { action: 'dumpMap', file: '_01-before.map.json' },
      { action: 'screenshot', file: '01-overview.png', fullPage: true, mask: [] },
    ],
  };
  fs.writeFileSync(resolved, JSON.stringify(template, null, 2) + '\n', 'utf8');
  console.log(`Created starter flow template: ${resolved}`);
}

function resolveAuthContextOptions(authConfig = null, cliOptions = {}) {
  const effective = cliOptions?.storageState
    ? { mode: 'storage-state', storageState: cliOptions.storageState }
    : authConfig || { mode: 'none' };
  const mode = effective.mode || 'none';

  if (mode === 'none') {
    return { mode: 'none', storageState: undefined };
  }
  if (mode === 'persistent') {
    return { mode: 'persistent', profileDir: effective.profileDir, storageState: undefined };
  }
  if (mode === 'storage-state') {
    const rawPath = effective.storageState;
    const statePath = rawPath ? path.resolve(rawPath) : '';
    if (!statePath || !fs.existsSync(statePath)) {
      throw new Error(`AUTH_STORAGE_STATE_MISSING: ${statePath || '(missing storageState path)'}`);
    }
    try {
      fs.accessSync(statePath, fs.constants.R_OK);
    } catch (err) {
      throw new Error(`AUTH_STORAGE_STATE_MISSING: ${statePath} (${err.message})`);
    }
    return { mode: 'storage-state', storageState: statePath };
  }
  return { mode, storageState: undefined };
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
  if (auth?.mode === 'storage-state' && auth?.storageState) {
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

function readQuotedArg(str, startIdx = 0) {
  let i = startIdx;
  while (i < str.length && /\s/.test(str[i])) i++;
  const quote = str[i];
  if (quote !== "'" && quote !== '"') return null;
  i++;
  let value = '';
  while (i < str.length) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      value += str[i + 1];
      i += 2;
      continue;
    }
    if (ch === quote) {
      return { value, nextIdx: i + 1 };
    }
    value += ch;
    i++;
  }
  return null;
}

function parsePlaywrightLocatorExpr(rawSelector) {
  const raw = String(rawSelector ?? '').trim();
  if (!raw) return { method: 'locator', arg: '' };

  const stripped = raw.startsWith('page.') ? raw.slice(5).trim() : raw;

  const locCall = /^locator\s*\(([\s\S]*)\)$/.exec(stripped);
  if (locCall) {
    const inner = locCall[1].trim();
    const first = readQuotedArg(inner, 0);
    if (first && inner.slice(first.nextIdx).trim() === '') {
      return { method: 'locator', arg: first.value };
    }
  }

  const m = /^(getByRole|getByLabel|getByPlaceholder|getByText|getByTestId|getByTitle|getByAltText)\s*\(([\s\S]*)\)$/.exec(
    stripped,
  );
  if (!m) return { method: 'locator', arg: raw };

  const method = m[1];
  const inner = m[2].trim();
  const first = readQuotedArg(inner, 0);
  if (!first) return { method: 'locator', arg: raw };

  const rest = inner.slice(first.nextIdx).trim();
  if (!rest) return { method, arg: first.value };
  if (!rest.startsWith(',') || method === 'getByTestId') return { method: 'locator', arg: raw };

  const optStr = rest.slice(1).trim();
  if (!optStr.startsWith('{') || !optStr.endsWith('}')) return { method: 'locator', arg: raw };

  const options = {};
  const exactMatch = /\bexact\s*:\s*(true|false)\b/.exec(optStr);
  if (exactMatch) options.exact = exactMatch[1] === 'true';

  const nameKeyMatch = /\bname\s*:\s*/.exec(optStr);
  if (nameKeyMatch) {
    const nameParsed = readQuotedArg(optStr, nameKeyMatch.index + nameKeyMatch[0].length);
    if (!nameParsed) return { method: 'locator', arg: raw };
    options.name = nameParsed.value;
  }

  return Object.keys(options).length > 0 ? { method, arg: first.value, options } : { method, arg: first.value };
}

function resolvePlaywrightLocator(page, rawSelector) {
  const parsed = parsePlaywrightLocatorExpr(rawSelector);
  if (parsed.method === 'locator' || typeof page[parsed.method] !== 'function') {
    return page.locator(parsed.arg);
  }
  return parsed.options ? page[parsed.method](parsed.arg, parsed.options) : page[parsed.method](parsed.arg);
}

async function resolveScopeLocator(page, within, timeout = 30000) {
  if (within) {
    let loc;
    try {
      loc = resolvePlaywrightLocator(page, within);
    } catch (err) {
      throw new Error(`SCOPE_INVALID: Invalid scope selector "${within}" (${err?.message || err})`);
    }
    try {
      await loc.first().waitFor({ state: 'attached', timeout });
    } catch (err) {
      const msg = String(err?.message || err);
      if (/SyntaxError|not a valid selector|Unexpected token|Unsupported/i.test(msg)) {
        throw new Error(`SCOPE_INVALID: Invalid scope selector "${within}" (${msg})`);
      }
      // Check count after timeout so missing scope always throws SCOPE_NOT_FOUND
    }
    let count;
    try {
      count = await loc.count();
    } catch (err) {
      throw new Error(`SCOPE_INVALID: Invalid scope selector "${within}" (${err?.message || err})`);
    }
    if (count === 0) {
      throw new Error(`SCOPE_NOT_FOUND: Explicit scope "${within}" matched 0 elements.`);
    }
    if (count > 1) {
      throw new Error(`SCOPE_AMBIGUOUS: Explicit scope "${within}" matched ${count} elements (expected 1).`);
    }
    return loc.first();
  }
  const main = page.locator('main').first();
  if ((await main.count()) > 0) return main;
  return page.locator('body');
}

function redactArtifactDeep(value, redactEnabled = true, extraPatterns = []) {
  if (!redactEnabled || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const urlRedacted = /^https?:\/\//i.test(value) ? redactUrl(value) : value;
    return redactText(urlRedacted, true, extraPatterns);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactArtifactDeep(item, true, extraPatterns));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redactArtifactDeep(v, true, extraPatterns);
    }
    return out;
  }
  return value;
}

function assertScopedContent(content, expectContains, expectNotContains, label = 'scoped content') {
  const hay = String(content || '');
  if (Array.isArray(expectContains)) {
    for (const expected of expectContains) {
      if (!hay.includes(expected)) {
        throw new Error(`${label} expectContains failed: "${expected}" not found`);
      }
    }
  }
  if (Array.isArray(expectNotContains)) {
    for (const forbidden of expectNotContains) {
      if (hay.includes(forbidden)) {
        throw new Error(`${label} expectNotContains failed: "${forbidden}" still present`);
      }
    }
  }
}

function redactMapStrings(node, enabled, extraPatterns) {
  return redactArtifactDeep(node, enabled, extraPatterns);
}

async function buildKnowledgeMap(page, opts) {
  const { within, timeout = 30000, viewport, netMap, networkFailures, consoleErrors, shouldRedact, extraRedact } = opts;
  const url = redactUrl(page.url());
  const title = redactText(await page.title().catch(() => ''), shouldRedact, extraRedact);

  const explicitScope = within ? await resolveScopeLocator(page, within, timeout) : null;
  const runSweep = (rootEl, { withinSel, caps }) => {
    const isVisible = (el) => {
          if (!el || el.nodeType !== 1) return false;
          if (typeof el.checkVisibility === 'function') {
            if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
          } else {
            const s = window.getComputedStyle(el);
            if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
            if (el.getClientRects().length === 0) return false;
          }
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        };

        const clean = (str, max = 80) =>
          String(str || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, max);

        const escQuote = (str) => String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const buildIdLoc = (id) => (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(id) ? `#${id}` : `[id='${escQuote(id)}']`);

        const getLabelText = (el) => {
          const labelledBy = el.getAttribute('aria-labelledby');
          if (labelledBy) {
            const parts = labelledBy
              .split(/\s+/)
              .map((id) => document.getElementById(id)?.innerText || '')
              .filter(Boolean);
            if (parts.length) return clean(parts.join(' '));
          }
          if (el.id) {
            try {
              const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
              if (lbl) return clean(lbl.innerText);
            } catch {
              // ignore invalid CSS escape
            }
          }
          const wrapping = el.closest('label');
          if (wrapping) {
            const clone = wrapping.cloneNode(true);
            clone.querySelectorAll('input,select,textarea,button').forEach((c) => c.remove());
            const t = clean(clone.innerText || clone.textContent);
            if (t) return t;
          }
          return '';
        };

        const getRole = (el) => {
          const explicit = el.getAttribute('role');
          if (explicit) return explicit.toLowerCase();
          const tag = el.tagName.toLowerCase();
          if (tag === 'button' || tag === 'summary') return 'button';
          if (tag === 'a' && el.hasAttribute('href')) return 'link';
          if (tag === 'textarea') return 'textbox';
          if (tag === 'select') return 'combobox';
          if (tag === 'input') {
            const t = (el.getAttribute('type') || 'text').toLowerCase();
            if (t === 'checkbox') return 'checkbox';
            if (t === 'radio') return 'radio';
            if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
            if (t === 'number') return 'spinbutton';
            if (t === 'search') return 'searchbox';
            return 'textbox';
          }
          return tag;
        };

        const getAccName = (el) => {
          const aria = clean(el.getAttribute('aria-label'));
          if (aria) return aria;
          const lbl = getLabelText(el);
          if (lbl) return lbl;
          const tag = el.tagName.toLowerCase();
          if (tag === 'input') {
            const t = (el.getAttribute('type') || 'text').toLowerCase();
            if (t === 'submit' || t === 'button' || t === 'reset') {
              const v = clean(el.value);
              if (v) return v;
            }
            const ph = clean(el.getAttribute('placeholder'));
            if (ph) return ph;
          }
          if (tag === 'textarea') {
            const ph = clean(el.getAttribute('placeholder'));
            if (ph) return ph;
          }
          const txt = clean(el.innerText);
          if (txt) return txt;
          const title = clean(el.getAttribute('title'));
          if (title) return title;
          const imgAlt = clean(el.querySelector('img[alt]')?.getAttribute('alt'));
          return imgAlt || '';
        };

        const buildContainerLoc = (el, fallbackTag) => {
          const testId = el.getAttribute('data-testid') || el.getAttribute('data-test') || el.getAttribute('data-cy');
          if (testId) {
            const attr = el.hasAttribute('data-testid')
              ? 'data-testid'
              : el.hasAttribute('data-test')
                ? 'data-test'
                : 'data-cy';
            return `[${attr}='${escQuote(testId)}']`;
          }
          if (el.id) return buildIdLoc(el.id);
          const role = el.getAttribute('role');
          const ariaLabel = clean(el.getAttribute('aria-label'), 50);
          if (role && ariaLabel) return `[role='${role}'][aria-label='${escQuote(ariaLabel)}']`;
          if (role) return `[role='${role}']`;
          if (ariaLabel) return `${fallbackTag}[aria-label='${escQuote(ariaLabel)}']`;
          return fallbackTag;
        };

        const buildInteractiveLoc = (el, role, name) => {
          const testId = el.getAttribute('data-testid');
          if (testId) return `[data-testid='${escQuote(testId)}']`;
          const altTest = el.getAttribute('data-test') || el.getAttribute('data-cy');
          if (altTest) {
            const attr = el.hasAttribute('data-test') ? 'data-test' : 'data-cy';
            return `[${attr}='${escQuote(altTest)}']`;
          }
          const tag = el.tagName.toLowerCase();
          const isFormCtrl = tag === 'input' || tag === 'select' || tag === 'textarea';
          const lbl = isFormCtrl ? getLabelText(el) : '';
          if (lbl) return `getByLabel('${escQuote(lbl)}')`;
          const ph = isFormCtrl ? clean(el.getAttribute('placeholder')) : '';
          if (role && name && !isFormCtrl) {
            return `getByRole('${role}', { name: '${escQuote(name)}' })`;
          }
          if (ph) return `getByPlaceholder('${escQuote(ph)}')`;
          if (role && name) {
            return `getByRole('${role}', { name: '${escQuote(name)}' })`;
          }
          if (el.id) return buildIdLoc(el.id);
          const nameAttr = el.getAttribute('name');
          if (nameAttr) return `${tag}[name='${escQuote(nameAttr)}']`;
          return tag;
        };

        let primaryRoot = null;
        let scopeLabel = 'body';
        let portals = [];

        if (withinSel && rootEl) {
          primaryRoot = rootEl;
          scopeLabel = withinSel;
        } else {
          const mainEl = document.querySelector('main');
          primaryRoot = mainEl || document.body;
          scopeLabel = mainEl ? 'main' : 'body';
          const portalCandidates = Array.from(
            document.querySelectorAll(
              '[role="dialog"],[aria-modal="true"],[role="alert"],[role="status"],[role="listbox"],[role="menu"]'
            )
          ).filter((el) => isVisible(el) && !primaryRoot.contains(el));
          portals = portalCandidates.filter(
            (el) => !portalCandidates.some((other) => other !== el && other.contains(el))
          );
          if (portals.length > 0) scopeLabel = `${scopeLabel}+portals`;
        }

        const roots = [...portals, primaryRoot].filter(Boolean);
        const interSelector =
          'button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"],[role="tab"],[role="combobox"],[role="menuitem"],[role="checkbox"],[role="radio"],[role="switch"]';

        const allVisibleInteractive = [];
        const visitedEl = new Set();
        for (const root of roots) {
          const isPortalRoot = portals.includes(root);
          const list = [
            ...(root.matches && root.matches(interSelector) ? [root] : []),
            ...Array.from(root.querySelectorAll(interSelector)),
          ];
          for (const el of list) {
            if (visitedEl.has(el) || !isVisible(el)) continue;
            visitedEl.add(el);
            allVisibleInteractive.push({ el, inPortal: isPortalRoot });
          }
        }

        const locCounts = new Map();
        const mappedInteractive = allVisibleInteractive.map(({ el, inPortal }) => {
          const role = getRole(el);
          const name = getAccName(el);
          const loc = buildInteractiveLoc(el, role, name);
          locCounts.set(loc, (locCounts.get(loc) || 0) + 1);
          return { el, inPortal, role, name, loc };
        });

        const interactive = [];
        const emittedLoc = new Set();
        for (const item of mappedInteractive) {
          if (interactive.length >= caps.maxInteractive) break;
          const count = locCounts.get(item.loc) || 1;
          if (count > 1) {
            if (emittedLoc.has(item.loc)) continue;
            emittedLoc.add(item.loc);
          }
          const { el, inPortal, role, name, loc } = item;
          const tag = el.tagName.toLowerCase();
          const flags = [];
          if (el.disabled || el.getAttribute('aria-disabled') === 'true') flags.push('disabled');
          if (el.required || el.getAttribute('aria-required') === 'true') flags.push('required');
          if (el.getAttribute('aria-invalid') === 'true') flags.push('invalid');
          if (el.checked || el.getAttribute('aria-checked') === 'true') flags.push('checked');
          if (el.getAttribute('aria-expanded') === 'true') flags.push('expanded');
          if (el.getAttribute('aria-selected') === 'true') flags.push('selected');

          const entry = { role };
          if (name) entry.name = name;
          if (tag === 'input') {
            const inputType = (el.getAttribute('type') || 'text').toLowerCase();
            if (inputType !== 'text') entry.type = inputType;
          }
          entry.loc = loc;
          if (inPortal) entry.in = 'portal';
          if (flags.length) entry.flags = flags;
          if (count > 1) entry.dup = count;
          interactive.push(entry);
        }

        // Tables & ARIA grids
        const tables = [];
        const tableNodes = [];
        for (const root of roots) {
          for (const t of Array.from(root.querySelectorAll('table,[role="grid"],[role="table"]'))) {
            if (!isVisible(t)) continue;
            if (tableNodes.some((other) => other.contains(t))) continue;
            tableNodes.push(t);
          }
        }
        for (const t of tableNodes.slice(0, caps.maxTables)) {
          const isHtmlTable = t.tagName.toLowerCase() === 'table';
          let colNodes = isHtmlTable
            ? Array.from(t.querySelectorAll('thead th'))
            : Array.from(t.querySelectorAll('[role="columnheader"]'));
          if (isHtmlTable && colNodes.length === 0) {
            const firstRow = t.querySelector('tr');
            if (firstRow) colNodes = Array.from(firstRow.querySelectorAll('th'));
          }
          const cols = colNodes
            .filter((c) => isVisible(c))
            .map((c) => clean(c.innerText || c.getAttribute('aria-label'), 40))
            .filter(Boolean)
            .slice(0, 25);

          let rowNodes = isHtmlTable
            ? Array.from(t.querySelectorAll('tbody tr'))
            : Array.from(t.querySelectorAll('[role="row"]')).filter(
                (r) => !r.querySelector('[role="columnheader"]')
              );
          if (isHtmlTable && rowNodes.length === 0) {
            rowNodes = Array.from(t.querySelectorAll('tr')).filter((r) => !r.querySelector('th'));
          }
          const visibleRows = rowNodes.filter((r) => isVisible(r));

          let sample = [];
          if (visibleRows.length > 0) {
            const firstBodyRow = visibleRows[0];
            const cells = isHtmlTable
              ? Array.from(firstBodyRow.querySelectorAll('td,th'))
              : Array.from(firstBodyRow.querySelectorAll('[role="gridcell"],[role="cell"]'));
            sample = cells.slice(0, 25).map((cell) => {
              const actions = Array.from(cell.querySelectorAll('button,a[href],[role="button"]'))
                .filter((a) => isVisible(a))
                .map((a) => {
                  const tagKind = a.tagName.toLowerCase() === 'a' ? 'link' : 'btn';
                  return `${tagKind}:${getAccName(a) || 'icon'}`;
                })
                .slice(0, 4);
              const cellText = clean(cell.innerText, 50);
              if (actions.length > 0 && (!cellText || actions.every((act) => cellText.includes(act.split(':')[1])))) {
                return `[${actions.join(', ')}]`;
              }
              return cellText;
            });
          }

          let pager = '';
          const container = t.closest('section,article,main,[role="dialog"]') || t.parentElement;
          if (container) {
            const pagerEl = container.querySelector(
              'nav[aria-label*="pag" i],[role="navigation"][aria-label*="pag" i],[class*="paginat" i],[data-testid*="paginat" i]'
            );
            if (pagerEl && isVisible(pagerEl)) {
              pager = clean(pagerEl.innerText, 60);
            } else {
              const m = (container.innerText || '').match(
                /\b(?:\d+\s*[-–]\s*\d+\s+(?:of|\/)\s+\d+|Page\s+\d+\s+of\s+\d+)\b/i
              );
              if (m) pager = clean(m[0], 60);
            }
          }

          const tEntry = {
            loc: buildContainerLoc(t, isHtmlTable ? 'table' : '[role="grid"]'),
            rows: visibleRows.length,
          };
          if (cols.length) tEntry.cols = cols;
          if (sample.length) tEntry.sample = sample;
          if (pager) tEntry.pager = pager;
          tables.push(tEntry);
        }

        // Meaningful lists (excluding nav/header/footer/menus)
        const lists = [];
        for (const root of roots) {
          for (const lst of Array.from(root.querySelectorAll('ul,ol,[role="list"]'))) {
            if (lists.length >= caps.maxLists) break;
            if (!isVisible(lst)) continue;
            if (lst.closest('nav,header,footer,[role="menu"],[role="menubar"],table')) continue;
            const items = Array.from(lst.children).filter((c) => isVisible(c));
            if (items.length < 2) continue;
            const sample = clean(items[0].innerText, 80);
            if (!sample) continue;
            lists.push({
              loc: buildContainerLoc(lst, lst.tagName.toLowerCase()),
              count: items.length,
              sample,
            });
          }
        }

        // Semantic outline (headings, <dl>, concise non-table/non-nav text for KPI cards & empty states)
        const outline = [];
        const outlineSeen = new Set();
        let outlineChars = 0;
        const pushOutline = (line) => {
          const text = clean(line, 100);
          if (!text || text.length < 2 || outlineSeen.has(text)) return;
          if (outline.length >= caps.maxOutline || outlineChars + text.length > caps.maxOutlineChars) return;
          outlineSeen.add(text);
          outline.push(text);
          outlineChars += text.length;
        };

        for (const root of roots) {
          for (const h of Array.from(root.querySelectorAll('h1,h2,h3'))) {
            if (!isVisible(h) || h.closest('nav')) continue;
            const t = clean(h.innerText, 80);
            if (t) pushOutline(`${h.tagName.toLowerCase()}: ${t}`);
          }
          for (const dl of Array.from(root.querySelectorAll('dl'))) {
            if (!isVisible(dl)) continue;
            const dts = Array.from(dl.querySelectorAll('dt'));
            for (const dt of dts) {
              const dd = dt.nextElementSibling?.tagName === 'DD' ? dt.nextElementSibling : null;
              if (dd && isVisible(dt)) {
                pushOutline(`${clean(dt.innerText, 40)}: ${clean(dd.innerText, 50)}`);
              }
            }
          }
          // Concise non-table leaf text snippets (captures KPI summary cards & empty states without CSS heuristics)
          const leafCandidates = Array.from(root.querySelectorAll('p,span,div,strong,small,dd,figcaption')).filter(
            (el) =>
              isVisible(el) &&
              el.children.length === 0 &&
              !el.closest('table,[role="grid"],nav,header,footer,button,a,label,ul,ol,script,style,svg')
          );
          for (const el of leafCandidates) {
            if (outline.length >= caps.maxOutline || outlineChars >= caps.maxOutlineChars) break;
            const txt = clean(el.innerText, 90);
            if (!txt || txt.length < 2) continue;
            // Pair short label + adjacent value inside same card wrapper when obvious
            const next = el.nextElementSibling;
            if (
              next &&
              next.children.length === 0 &&
              isVisible(next) &&
              txt.length <= 35 &&
              clean(next.innerText, 40).length <= 35 &&
              /[\d$%€£¥]/.test(next.innerText || '')
            ) {
              pushOutline(`${txt}: ${clean(next.innerText, 40)}`);
            } else if (txt.length >= 4) {
              pushOutline(txt);
            }
          }
        }

        // Feedback signals (toasts, live regions, validation errors)
        const feedback = [];
        const fbSeen = new Set();
        const pushFeedback = (entry) => {
          const key = `${entry.kind}:${entry.text || entry.loc}`;
          if (fbSeen.has(key) || feedback.length >= caps.maxFeedback) return;
          fbSeen.add(key);
          feedback.push(entry);
        };

        const queryScopeRoot = withinSel && primaryRoot ? primaryRoot : document;
        for (const el of Array.from(
          queryScopeRoot.querySelectorAll('[role="alert"],[role="status"],[aria-live="assertive"],[aria-live="polite"]')
        )) {
          if (!isVisible(el)) continue;
          const text = clean(el.innerText, 120);
          if (!text) continue;
          const inPortal = !primaryRoot.contains(el);
          const kind = el.getAttribute('role') || 'live';
          const entry = { kind, loc: buildContainerLoc(el, el.tagName.toLowerCase()), text };
          if (inPortal) entry.in = 'portal';
          pushFeedback(entry);
        }

        for (const el of Array.from(queryScopeRoot.querySelectorAll('[aria-invalid="true"]'))) {
          if (!isVisible(el)) continue;
          const errId = el.getAttribute('aria-errormessage') || el.getAttribute('aria-describedby');
          let errText = '';
          if (errId) {
            errText = errId
              .split(/\s+/)
              .map((id) => clean(document.getElementById(id)?.innerText, 100))
              .filter(Boolean)
              .join(' ');
          }
          if (!errText && typeof el.validationMessage === 'string') {
            errText = clean(el.validationMessage, 100);
          }
          const role = getRole(el);
          const name = getAccName(el);
          const entry = { kind: 'invalid', loc: buildInteractiveLoc(el, role, name) };
          if (errText) entry.text = errText;
          pushFeedback(entry);
        }

        // Modals / Dialogs
        const modals = [];
        for (const dlg of Array.from(queryScopeRoot.querySelectorAll('[role="dialog"],[aria-modal="true"]'))) {
          if (modals.length >= caps.maxModals) break;
          if (!isVisible(dlg)) continue;
          const title =
            clean(dlg.getAttribute('aria-label'), 80) ||
            (dlg.getAttribute('aria-labelledby')
              ? clean(document.getElementById(dlg.getAttribute('aria-labelledby'))?.innerText, 80)
              : '') ||
            clean(dlg.querySelector('h1,h2,h3,h4,[role="heading"]')?.innerText, 80);
          const countInter = Array.from(dlg.querySelectorAll(interSelector)).filter((x) => isVisible(x)).length;
          const entry = { loc: buildContainerLoc(dlg, '[role="dialog"]'), interactive: countInter };
          if (title) entry.title = title;
          modals.push(entry);
        }

        return {
          scopeLabel,
          totalInteractiveMatched: mappedInteractive.length,
          ui: {
            interactive,
            data: { tables, lists, outline },
            feedback,
            modals,
          },
        };
  };

  const domResult = explicitScope
    ? await explicitScope.evaluate(runSweep, { withinSel: within, caps: MAP_CAPS })
    : await page
        .locator(':root')
        .evaluate(runSweep, { withinSel: null, caps: MAP_CAPS })
        .catch(() => ({
          scopeLabel: 'body',
          totalInteractiveMatched: 0,
          ui: { interactive: [], data: { tables: [], lists: [], outline: [] }, feedback: [], modals: [] },
        }));

  const net = Array.from(netMap.values())
    .slice(0, MAP_CAPS.maxNetEndpoints)
    .map((entry) =>
      pruneEmpty({
        m: entry.m,
        path: entry.path,
        q: entry.q,
        req: entry.req,
        st: entry.st,
        step: entry.step,
        res: entry.res,
      })
    );

  const errConsole = dedupeErrors(
    consoleErrors.map((e) => ({ type: e.type, msg: String(e.text || '').slice(0, 180) })),
    (e) => `${e.type}:${e.msg}`
  );
  const errNet = dedupeErrors(
    networkFailures.map((e) => {
      const norm = normalizeApiPath(e.url || '');
      return pruneEmpty({ m: e.method, path: norm.path, st: e.status, failure: e.failure });
    }),
    (e) => `${e.m || ''}:${e.path || ''}:${e.st || e.failure || ''}`
  );

  const rawMap = pruneEmpty({
    v: 1,
    meta: {
      url,
      title,
      scope: domResult.scopeLabel,
      vp: viewport ? `${viewport.width}x${viewport.height}` : undefined,
      ...(domResult.totalInteractiveMatched > MAP_CAPS.maxInteractive ? { truncated: true } : {}),
    },
    ui: redactMapStrings(domResult.ui, shouldRedact, extraRedact),
    net,
    err: pruneEmpty({ console: errConsole, net: errNet }),
  });

  return enforceMapBudget(rawMap, MAP_CAPS.maxBytes);
}

async function buildCompactSnapshot(page, within, timeout = 30000) {
  const scope = await resolveScopeLocator(page, within, timeout);
  const url = redactUrl(page.url());
  const title = within ? '' : await page.title().catch(() => '');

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
        const visible =
          typeof el.checkVisibility === 'function'
            ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
            : el.getClientRects().length > 0;
        if (!visible) continue;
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
    ...(within ? [`Scope: ${within}`] : [`Title: ${title}`]),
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
  const loc = resolvePlaywrightLocator(page, selector);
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

async function flushPendingNetReads(pendingNetReads, maxWaitMs = 1500) {
  if (!pendingNetReads || pendingNetReads.size === 0) return;
  await Promise.race([
    Promise.allSettled(Array.from(pendingNetReads)),
    new Promise((resolve) => setTimeout(resolve, maxWaitMs)),
  ]);
}

async function executeStep(page, context, step, runDir, defaultTimeout, flow, headed, runtime, isDiscover) {
  const timeout = step.timeout || defaultTimeout;
  const auth = flow.auth;
  const shouldRedact = flow.redactText !== false;
  const extraRedact = flow.redactPatterns;
  const { deltaResults, netMap, networkFailures, consoleErrors, pendingNetReads, viewport } = runtime;

  if (!isDiscover && (step.action === 'wait' || (step.action === 'click' && step.force))) {
    console.warn(
      `[WARN exploration-only] action="${step.action}"${step.force ? ' (force: true)' : ''} — exploration only; never copy into test suites.`
    );
  }

  const getLoc = (sel) => {
    const base = resolvePlaywrightLocator(page, sel);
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
    case 'dumpMap': {
      await flushPendingNetReads(pendingNetReads);
      const mapObj = await buildKnowledgeMap(page, {
        within: step.within,
        timeout,
        viewport,
        netMap,
        networkFailures,
        consoleErrors,
        shouldRedact,
        extraRedact,
      });
      const safeMapObj = redactArtifactDeep(mapObj, shouldRedact, extraRedact);
      const fileName = step.file || '_map.json';
      const outPath = path.join(runDir, fileName);
      const serialized = JSON.stringify(safeMapObj, null, 2) + '\n';
      fs.writeFileSync(outPath, serialized, 'utf8');

      const scopedUiText = JSON.stringify(safeMapObj.ui || {}, null, 2);
      assertScopedContent(scopedUiText, step.expectContains, step.expectNotContains, `dumpMap (${fileName})`);

      if (step.compareTo) {
        const prevPath = path.join(runDir, step.compareTo);
        if (!fs.existsSync(prevPath)) {
          throw new Error(`compareTo file not found in runDir: ${prevPath}`);
        }
        const prevMap = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
        const delta = computeMapDelta(prevMap, safeMapObj, step.compareTo, fileName);
        const deltaFile =
          step.deltaFile ||
          (fileName === '_map.json' ? '_delta.json' : fileName.replace(/\.json$/i, '.delta.json'));
        fs.writeFileSync(path.join(runDir, deltaFile), JSON.stringify(delta, null, 2) + '\n', 'utf8');
        deltaResults.push({
          type: 'map',
          before: step.compareTo,
          after: fileName,
          deltaFile,
          status: delta.status,
          drift: delta.drift,
        });
      }
      break;
    }
    case 'dumpSnapshot': {
      const rawText = await buildCompactSnapshot(page, step.within, timeout);
      const text = redactText(rawText, shouldRedact, extraRedact);
      const fileName = step.file || '_snapshot.txt';
      const outPath = path.join(runDir, fileName);
      fs.writeFileSync(outPath, text, 'utf8');

      assertScopedContent(text, step.expectContains, step.expectNotContains, `dumpSnapshot (${fileName})`);

      if (step.compareTo) {
        const prevPath = path.join(runDir, step.compareTo);
        if (!fs.existsSync(prevPath)) {
          throw new Error(`compareTo file not found in runDir: ${prevPath}`);
        }
        const prev = fs.readFileSync(prevPath, 'utf8');
        const status = prev === text ? 'NO_CHANGE' : 'CHANGED';
        const { added, removed } = computeLineDiffCounts(prev, text);
        deltaResults.push({ type: 'lines', before: step.compareTo, after: fileName, status, added, removed });
      }
      break;
    }
    case 'dumpHtml': {
      const scope = await resolveScopeLocator(page, step.within, timeout);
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
      const safeInfo = redactArtifactDeep(info, shouldRedact, extraRedact);
      const outPath = path.join(runDir, step.file || '_probe.json');
      fs.writeFileSync(outPath, JSON.stringify(safeInfo, null, 2) + '\n', 'utf8');
      break;
    }
    case 'screenshot': {
      const outPath = path.join(runDir, step.file || 'screenshot.png');
      const mask = Array.isArray(step.mask) ? step.mask.map((s) => resolvePlaywrightLocator(page, s)) : [];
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

function runLocalDiffCli(basePathArg, currPathArg) {
  if (!basePathArg || !currPathArg) {
    console.error('Usage: node capture-flow.mjs --diff <base-map.json> <curr-map.json>');
    process.exit(1);
  }
  const basePath = path.resolve(basePathArg);
  const currPath = path.resolve(currPathArg);
  if (!fs.existsSync(basePath)) {
    console.error(`Baseline map not found: ${basePath}`);
    process.exit(1);
  }
  if (!fs.existsSync(currPath)) {
    console.error(`Current map not found: ${currPath}`);
    process.exit(1);
  }
  const baseMap = JSON.parse(fs.readFileSync(basePath, 'utf8').replace(/^\uFEFF/, ''));
  const currMap = JSON.parse(fs.readFileSync(currPath, 'utf8').replace(/^\uFEFF/, ''));
  const delta = computeMapDelta(baseMap, currMap, path.basename(basePath), path.basename(currPath));
  console.log(JSON.stringify(delta, null, 2));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (!args.discover && !args.flow && !args.initFlow && !args.diff)) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }
  if (args.initFlow) {
    initFlowTemplate(args.initFlow);
    process.exit(0);
  }
  if (args.diff) {
    runLocalDiffCli(args.diff[0], args.diff[1]);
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
    discoverSteps.push({ action: 'dumpMap', file: '_map.json', within: args.within });
    if (args.includeRaw) {
      discoverSteps.push(
        { action: 'dumpSnapshot', file: '_snapshot.txt', within: args.within },
        { action: 'dumpHtml', file: '_region.html', within: args.within }
      );
    }
    discoverSteps.push({ action: 'screenshot', file: '00-overview.png', fullPage: true });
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
    if (!Array.isArray(flow.steps) || flow.steps.length === 0) {
      throw new Error('EMPTY_FLOW_STEPS: Flow must define a non-empty steps[] array.');
    }
  }

  const resolvedAuth = resolveAuthContextOptions(flow.auth, { storageState: args.storageState });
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
    auth: resolvedAuth,
  });

  const networkFailures = [];
  const consoleErrors = [];
  const deltaResults = [];
  const netMap = new Map();
  const pendingNetReads = new Set();
  const shouldRedact = flow.redactText !== false;
  const extraRedact = flow.redactPatterns;
  const steps = Array.isArray(flow.steps) ? flow.steps : [];
  const usesDumpMap = steps.some((s) => s.action === 'dumpMap');
  const writeLegacyAuditFiles = args.includeRaw || flow.includeRaw === true || (!isDiscover && !usesDumpMap);

  let currentStepIndex = 0;
  let failedStep = null;
  let completedSteps = 0;
  let handoff = null;

  try {
    const page = context.pages()[0] || (await context.newPage());
    if (flow.networkAudit !== false) {
      page.on('response', (res) => {
        const req = res.request();
        const status = res.status();
        const method = req.method();
        const rawUrl = res.url();

        if (status >= 400) {
          networkFailures.push({
            type: 'http_error',
            status,
            method,
            url: redactUrl(rawUrl),
          });
        }

        const rType = typeof req.resourceType === 'function' ? req.resourceType() : '';
        if (rType !== 'xhr' && rType !== 'fetch') return;

        const headers = typeof res.headers === 'function' ? res.headers() : {};
        const ct = String(headers['content-type'] || '').toLowerCase();
        if (!ct.includes('application/json') && !ct.includes('+json')) return;

        const norm = normalizeApiPath(rawUrl);
        const postData = typeof req.postData === 'function' ? req.postData() : null;
        const { operationName, reqKeys } = extractRequestMeta(method, postData);
        const finalPath = operationName ? `${norm.path}#${operationName}` : norm.path;
        const key = `${method} ${finalPath}`;
        const stepIdx = isDiscover ? undefined : currentStepIndex;
        const contentLen = Number(headers['content-length'] || 0);

        const recordContract = (schemaKeys) => {
          const existing = netMap.get(key);
          if (existing) {
            existing.st = status;
            if (stepIdx !== undefined) existing.step = stepIdx;
            if (norm.queryKeys.length) {
              existing.q = Array.from(new Set([...(existing.q || []), ...norm.queryKeys])).slice(0, 15);
            }
            if (reqKeys.length) {
              existing.req = Array.from(new Set([...(existing.req || []), ...reqKeys])).slice(0, 15);
            }
            if (schemaKeys.length) {
              existing.res = Array.from(new Set([...(existing.res || []), ...schemaKeys])).slice(
                0,
                MAP_CAPS.maxSchemaKeys
              );
            }
          } else if (netMap.size < MAP_CAPS.maxNetEndpoints) {
            netMap.set(key, {
              m: method,
              path: finalPath,
              q: norm.queryKeys,
              req: reqKeys,
              st: status,
              step: stepIdx,
              res: schemaKeys,
            });
          }
        };

        if (contentLen > MAP_CAPS.maxNetBodyBytes) {
          recordContract(['[SKIPPED_LARGE_BODY]']);
          return;
        }

        const p = Promise.resolve()
          .then(async () => {
            const text = await res.text().catch(() => '');
            if (!text) {
              recordContract([]);
              return;
            }
            if (Buffer.byteLength(text, 'utf8') > MAP_CAPS.maxNetBodyBytes) {
              recordContract(['[SKIPPED_LARGE_BODY]']);
              return;
            }
            try {
              const parsed = JSON.parse(text);
              recordContract(extractJsonSchema(parsed));
            } catch {
              recordContract([]);
            }
          })
          .finally(() => {
            pendingNetReads.delete(p);
          });
        pendingNetReads.add(p);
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

    const runtime = { deltaResults, netMap, networkFailures, consoleErrors, pendingNetReads, viewport };

    for (let idx = 0; idx < steps.length; idx++) {
      currentStepIndex = idx;
      const step = steps[idx];
      try {
        await executeStep(page, context, step, runDir, args.timeout, flow, args.headed, runtime, isDiscover);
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
        await flushPendingNetReads(pendingNetReads);
        const failMap = await buildKnowledgeMap(page, {
          within: step.within,
          timeout: step.timeout || args.timeout,
          viewport,
          netMap,
          networkFailures,
          consoleErrors,
          shouldRedact,
          extraRedact,
        }).catch(() => null);
        if (failMap) {
          const safeFailMap = redactArtifactDeep(failMap, shouldRedact, extraRedact);
          fs.writeFileSync(path.join(runDir, '_failure.map.json'), JSON.stringify(safeFailMap, null, 2) + '\n', 'utf8');
          failedStep.failureMap = '_failure.map.json';
        }
        const safeFailedStep = redactArtifactDeep(failedStep, shouldRedact, extraRedact);
        fs.writeFileSync(
          path.join(runDir, '_failure-probe.json'),
          JSON.stringify(safeFailedStep, null, 2) + '\n',
          'utf8'
        );
        break;
      }
    }

    await flushPendingNetReads(pendingNetReads);

    if (args.exportState) {
      fs.mkdirSync(path.dirname(args.exportState), { recursive: true });
      await context.storageState({ path: args.exportState });
      handoff = { url: redactUrl(page.url()), storageState: args.exportState };
    }

    if (args.pause) {
      if (args.headed) {
        console.log('\n=== LEVEL 3 PAUSE: Inspect live state in Playwright Inspector, then resume to exit ===');
        await page.pause();
      } else {
        console.warn('[WARN] --pause ignored in headless mode; re-run with --headed to use interactive pause.');
      }
    }

    if (writeLegacyAuditFiles) {
      if (flow.networkAudit !== false) {
        fs.writeFileSync(path.join(runDir, '_network.json'), JSON.stringify(networkFailures, null, 2) + '\n', 'utf8');
      }
      if (flow.consoleAudit !== false) {
        fs.writeFileSync(path.join(runDir, '_console.json'), JSON.stringify(consoleErrors, null, 2) + '\n', 'utf8');
      }
    }

    const summary = {
      runId,
      timestamp: now.toISOString(),
      status: failedStep ? 'FAILED' : 'OK',
      mode: isDiscover ? 'discover' : 'flow',
      viewport,
      stepsCompleted: completedSteps,
      stepsTotal: steps.length,
      netContractsCount: netMap.size,
      networkFailuresCount: networkFailures.length,
      consoleErrorsCount: consoleErrors.length,
      deltas: deltaResults,
      failedStep,
      ...(handoff ? { handoff } : {}),
      elapsedMs: Date.now() - startedAt,
      runDir,
    };
    const safeSummary = redactArtifactDeep(summary, shouldRedact, extraRedact);
    fs.writeFileSync(path.join(runDir, '_summary.json'), JSON.stringify(safeSummary, null, 2) + '\n', 'utf8');

    console.log(
      `[${summary.status}] runId=${runId} steps=${completedSteps}/${steps.length} api=${netMap.size} netErr=${networkFailures.length} consoleErr=${consoleErrors.length} elapsed=${summary.elapsedMs}ms out=${runDir}`
    );
    for (const d of deltaResults) {
      if (d.type === 'map') {
        console.log(`[DELTA] ${d.before} -> ${d.after}: ${d.status} (drift=${d.drift}, file=${d.deltaFile})`);
      } else {
        console.log(`[DELTA] ${d.before} -> ${d.after}: ${d.status} (+${d.added}/-${d.removed} lines)`);
      }
    }
    if (handoff) {
      console.log(`[HANDOFF] url=${handoff.url} state=${handoff.storageState}`);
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

export {
  MAP_CAPS,
  parseArgs,
  redactUrl,
  redactText,
  redactArtifactDeep,
  normalizeApiPath,
  extractJsonSchema,
  extractRequestMeta,
  dedupeErrors,
  enforceMapBudget,
  computeMapDelta,
  computeLineDiffCounts,
  buildKnowledgeMap,
  buildCompactSnapshot,
  assertScopedContent,
  resolveScopeLocator,
  resolveAuthContextOptions,
  parsePlaywrightLocatorExpr,
  resolvePlaywrightLocator,
};

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main().catch((err) => {
    console.error(`[ERROR] ${err?.message || err}`);
    process.exit(1);
  });
}
