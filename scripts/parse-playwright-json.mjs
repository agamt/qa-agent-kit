#!/usr/bin/env node
/**
 * Fail-Closed Playwright & Cucumber JSON Report Parser (Zero External Dependencies)
 *
 * Parses Playwright JSON (`reports/results.json`) or Cucumber JSON (`reports/json/*.json`)
 * into a compact Markdown triage summary (and optional printable HTML/PDF via render-uat-html.mjs).
 *
 * Fail-closed CI behavior (default): exits 1 when canonicalStatus === 'Fail'
 * (hard failures, globalErrors[], 0-test guard, or @quarantine governance violations).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { materializeEvidence, buildHtmlReport } from './render-uat-html.mjs';

const __filename = fileURLToPath(import.meta.url);

function printHelp() {
  console.log(`Usage:
  node parse-playwright-json.mjs --file <reports/results.json> [--file <shard2.json>] [options]

Options:
  --file <path>          Path to Playwright or Cucumber JSON report (repeatable for shards)
  --save <path>          Optional Markdown output file path
  --html <path>          Optional printable HTML (Save-as-PDF) output path
  --meta <path>          Optional ISTQB/UAT metadata JSON
  --evidence-dir <dir>   Directory for extracted screenshot PNGs (default: <dirname(html)>/evidence)
  --title <text>         Optional report title override
  --now <ISO|YYYY-MM-DD> Reference UTC date/timestamp for deterministic checks & archive naming
  --history              Force enable per-run archiving (overrides CI=true)
  --no-history           Force disable per-run archiving
  --label <string>       Run context label (e.g. init, regression, retest-BUG-12, uat)
  --runs-dir <dir>       Archive directory (default: <REPORT_DIR>/runs)
  --reindex              Rebuild <runs-dir>/index.md from disk without --file
  --fail-on-flaky        Exit 1 when status is 'Pass with Findings' (flaky or soft-assert findings)
  --no-exit-fail         Always exit 0 after printing summary (opt-out from fail-closed CI gate)
  --help                 Show this help message`);
}

export function parseArgs(argv) {
  const args = { files: [], failOnFlaky: false, noExitFail: false, history: false, noHistory: false, reindex: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--file' && argv[i + 1]) args.files.push(argv[++i]);
    else if (k === '--save' && argv[i + 1]) args.save = argv[++i];
    else if (k === '--html' && argv[i + 1]) args.html = argv[++i];
    else if (k === '--meta' && argv[i + 1]) args.meta = argv[++i];
    else if (k === '--evidence-dir' && argv[i + 1]) args.evidenceDir = argv[++i];
    else if (k === '--title' && argv[i + 1]) args.title = argv[++i];
    else if (k === '--now' && argv[i + 1]) args.now = argv[++i];
    else if (k === '--history') args.history = true;
    else if (k === '--no-history') args.noHistory = true;
    else if (k === '--label' && argv[i + 1]) args.label = argv[++i];
    else if (k === '--runs-dir' && argv[i + 1]) args.runsDir = argv[++i];
    else if (k === '--reindex') args.reindex = true;
    else if (k === '--fail-on-flaky') args.failOnFlaky = true;
    else if (k === '--no-exit-fail') args.noExitFail = true;
  }
  args.file = args.files[0];
  return args;
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return 'unknown';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const rem = (sec % 60).toFixed(0).padStart(2, '0');
  return `${m}m ${rem}s`;
}

function formatError(errObj) {
  if (!errObj) return 'Unknown error';
  const rawMsg = stripAnsi(errObj.message || errObj.value || String(errObj)).trim();
  const lines = rawMsg.split(/\r?\n/).map((l) => l.trimEnd());
  const compact = lines.slice(0, 8).join('\n');
  const loc = errObj.location
    ? ` (${errObj.location.file}:${errObj.location.line}:${errObj.location.column})`
    : '';
  return `${compact}${loc}`;
}

function extractErrorsFromResult(result) {
  if (!result) return [];
  if (Array.isArray(result.errors) && result.errors.length > 0) {
    return result.errors.map(formatError);
  }
  if (result.error) {
    return [formatError(result.error)];
  }
  return [];
}

function extractImageAttachments(result) {
  if (!result || !Array.isArray(result.attachments)) return [];
  return result.attachments
    .filter((a) => a && typeof a.contentType === 'string' && a.contentType.toLowerCase().startsWith('image/'))
    .map((a) => ({
      name: String(a.name || 'screenshot'),
      contentType: a.contentType,
      path: a.path ? String(a.path) : null,
      body: typeof a.body === 'string' ? a.body : null,
    }));
}

function extractSoftFindingsFromResult(result) {
  if (!result) return [];
  const findings = [...extractErrorsFromResult(result)];
  const attachments = Array.isArray(result.attachments) ? result.attachments : [];
  for (const a of attachments) {
    if (!a || !/soft[-_ ]?assert|finding|validation[-_ ]?fail/i.test(String(a.name || ''))) continue;
    let detail = '';
    if (typeof a.body === 'string' && a.body.trim()) {
      const ct = String(a.contentType || '').toLowerCase();
      if (!ct || ct.startsWith('text/') || ct.includes('json')) {
        try {
          detail = Buffer.from(a.body, 'base64').toString('utf8').trim();
        } catch {
          detail = a.body.trim();
        }
      }
    } else if (a.path) {
      detail = `attachment: ${a.path}`;
    }
    findings.push(`${a.name}${detail ? `: ${detail.slice(0, 400)}` : ''}`);
  }
  return findings;
}

function parseUtcDateMs(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return ms;
}

export function validateQuarantineNote(note, nowIsoDate = new Date().toISOString().slice(0, 10)) {
  const raw = String(note || '').trim();
  const issueMatch = /\bissue:([A-Za-z0-9_.-]+)\b/i.exec(raw);
  const expiresMatch = /\bexpires:(\d{4}-\d{2}-\d{2})\b/i.exec(raw);

  if (!issueMatch) {
    return { valid: false, reason: 'missing issue:<id> metadata on @quarantine' };
  }
  if (!expiresMatch) {
    return { valid: false, reason: 'missing expires:<YYYY-MM-DD> metadata on @quarantine' };
  }

  const expiresStr = expiresMatch[1];
  const expiresMs = parseUtcDateMs(expiresStr);
  if (expiresMs === null) {
    return { valid: false, reason: `invalid calendar date expires:${expiresStr}` };
  }

  const nowMs = parseUtcDateMs(nowIsoDate);
  if (nowMs === null) {
    return { valid: false, reason: `invalid reference date ${nowIsoDate}` };
  }

  const diffDays = Math.round((expiresMs - nowMs) / 86400000);
  if (diffDays < 0) {
    return { valid: false, reason: `@quarantine expired on ${expiresStr} (ref ${nowIsoDate})` };
  }
  if (diffDays > 14) {
    return { valid: false, reason: `@quarantine expires:${expiresStr} exceeds 14-day max (${diffDays}d)` };
  }

  return { valid: true, issue: issueMatch[1], expires: expiresStr, daysLeft: diffDays };
}

function extractTags(spec, testObj, specTitle) {
  const tagSet = new Set();
  if (Array.isArray(spec.tags)) {
    for (const raw of spec.tags) {
      const norm = String(raw || '').trim().toLowerCase();
      if (norm) tagSet.add(norm.startsWith('@') ? norm : `@${norm}`);
    }
  }
  const matches = String(specTitle || '').match(/@[a-z0-9_:-]+/gi) || [];
  for (const m of matches) tagSet.add(m.toLowerCase());
  const annotations = Array.isArray(testObj.annotations) ? testObj.annotations : [];
  for (const a of annotations) {
    if (a && String(a.type || '').toLowerCase() === 'quarantine') {
      tagSet.add('@quarantine');
    }
  }
  return [...tagSet];
}

function detectTier(tags) {
  if (tags.includes('@smoke')) return '@smoke';
  if (tags.includes('@critical')) return '@critical';
  if (tags.includes('@regression')) return '@regression';
  return 'untagged';
}

function collectTests(suite, titlePath = [], acc = []) {
  if (!suite) return acc;
  const nextPath = suite.title ? [...titlePath, suite.title] : titlePath;

  if (Array.isArray(suite.specs)) {
    for (const spec of suite.specs) {
      const specTitle = [...nextPath, spec.title].filter(Boolean).join(' > ');
      const fileLoc = `${spec.file || 'unknown'}:${spec.line || 0}`;
      const tests = Array.isArray(spec.tests) ? spec.tests : [];
      for (const testObj of tests) {
        const results = Array.isArray(testObj.results) ? testObj.results : [];
        const tags = extractTags(spec, testObj, specTitle);
        const annotations = Array.isArray(testObj.annotations) ? testObj.annotations : [];
        const quarantineAnn = annotations.find(
          (a) => a && String(a.type || '').toLowerCase() === 'quarantine',
        );
        const softAnns = annotations
          .filter((a) => a && /^(?:soft[-_ ]?assert|finding)$/i.test(String(a.type || '')))
          .map((a) => `${a.type}: ${String(a.description || '').trim()}`);
        acc.push({
          title: specTitle,
          shortTitle: spec.title || specTitle,
          fileLoc,
          projectName: testObj.projectName || 'default',
          status: testObj.status || 'unknown',
          expectedStatus: testObj.expectedStatus || 'passed',
          tags,
          tier: detectTier(tags),
          quarantineNote: quarantineAnn ? String(quarantineAnn.description || '').trim() : null,
          softAnns,
          results,
        });
      }
    }
  }

  if (Array.isArray(suite.suites)) {
    for (const child of suite.suites) {
      collectTests(child, nextPath, acc);
    }
  }
  return acc;
}

export function classifyTest(t) {
  const results = t.results;
  const expected = t.expectedStatus || 'passed';
  const lastResult = results[results.length - 1];
  const hasMismatchAttempt = results.some((r) => r.status !== expected && r.status !== 'skipped');
  const lastMatchesExpected = lastResult && lastResult.status === expected;

  if (
    t.status === 'skipped' ||
    expected === 'skipped' ||
    (lastResult && lastResult.status === 'skipped' && !hasMismatchAttempt)
  ) {
    return 'skipped';
  }
  if (t.status === 'flaky') return 'flaky';
  if (t.status === 'expected') return 'passed';
  if (t.status === 'unexpected') return 'failed';
  if (hasMismatchAttempt && lastMatchesExpected) return 'flaky';
  if (lastResult && lastResult.status !== expected) return 'failed';
  return 'passed';
}

function extractProfile(data) {
  const cfg = data && data.config;
  if (!cfg || typeof cfg !== 'object') return null;
  const proj =
    (Array.isArray(cfg.filteredProjects) && cfg.filteredProjects[0]) ||
    (Array.isArray(cfg.projects) && cfg.projects[0]);
  const use = proj && proj.use;
  if (!use || typeof use !== 'object') return null;
  return {
    headless: use.headless !== undefined ? String(use.headless) : 'unknown',
    viewport:
      use.viewport && use.viewport.width && use.viewport.height
        ? `${use.viewport.width}x${use.viewport.height}`
        : 'unknown',
    timezone: use.timezoneId || 'unknown',
    locale: use.locale || 'unknown',
  };
}

function computeCanonicalStatus(summary) {
  if (summary.globalErrors.length > 0) {
    return ['Fail', `${summary.globalErrors.length} top-level global/setup error(s) detected.`];
  }
  if (summary.counts.total === 0) {
    return ['Fail', '0 tests executed (Exit-0 Guard violation — check tag/grep filter or runner config).'];
  }
  if (summary.counts.failed > 0) {
    return ['Fail', `${summary.counts.failed} hard test failure(s) remain.`];
  }
  if (summary.quarantineViolations.length > 0) {
    return ['Fail', `${summary.quarantineViolations.length} @quarantine governance violation(s) detected.`];
  }
  if (summary.counts.passed === 0 && summary.counts.flaky === 0) {
    return [
      'Fail',
      `0 tests passed (${summary.counts.skipped}/${summary.counts.total} skipped — all-skipped Exit-0 Guard violation).`,
    ];
  }
  if (summary.counts.flaky > 0 || summary.softFindingItems.length > 0) {
    const parts = [];
    if (summary.counts.flaky > 0) parts.push(`${summary.counts.flaky} flaky test(s)`);
    if (summary.softFindingItems.length > 0) parts.push(`${summary.softFindingItems.length} soft-assert finding(s)`);
    return ['Pass with Findings', `${parts.join(' and ')} detected (core/00 §4 & §6 C6).`];
  }
  return ['Clean Pass', '0 hard failures, 0 global errors, 0 flaky/soft findings, 0 quarantine violations.'];
}

export function analyzeReport(
  reportPath,
  data,
  fileMtimeIso,
  nowIsoDate = new Date().toISOString().slice(0, 10),
) {
  const rootSuites = Array.isArray(data.suites) ? data.suites : [];
  const allTests = [];
  for (const s of rootSuites) collectTests(s, [], allTests);

  const globalErrors = Array.isArray(data.errors) ? data.errors.map(formatError) : [];
  const counts = { total: allTests.length, passed: 0, failed: 0, flaky: 0, skipped: 0 };
  const tierOrder = ['@smoke', '@critical', '@regression', 'untagged'];
  const tiers = Object.fromEntries(
    tierOrder.map((k) => [k, { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 }]),
  );

  const scenarios = [];
  const failedItems = [];
  const flakyItems = [];
  const softFindingItems = [];
  const quarantinedItems = [];
  const quarantineViolations = [];
  const expectedFailItems = [];
  let totalImages = 0;

  for (const t of allTests) {
    const kind = classifyTest(t);
    counts[kind]++;
    tiers[t.tier].total++;
    tiers[t.tier][kind]++;

    const lastResult = t.results[t.results.length - 1];
    const images = extractImageAttachments(lastResult);
    totalImages += images.length;

    scenarios.push({
      title: t.title,
      shortTitle: t.shortTitle,
      fileLoc: t.fileLoc,
      projectName: t.projectName,
      tier: t.tier,
      tags: t.tags,
      kind,
      attempts: t.results.length,
      duration: formatDuration(lastResult && lastResult.duration),
      images,
    });

    if (t.tags.includes('@quarantine')) {
      const noteText = [t.quarantineNote || '', ...t.tags].join(' ').trim();
      const qCheck = validateQuarantineNote(noteText, nowIsoDate);
      quarantinedItems.push({
        title: t.title,
        fileLoc: t.fileLoc,
        kind,
        note: t.quarantineNote || '(missing issue/expires annotation)',
      });
      if (!qCheck.valid) {
        quarantineViolations.push({
          title: t.title,
          fileLoc: t.fileLoc,
          note: t.quarantineNote || '',
          reason: qCheck.reason,
        });
      }
    }

    if (t.expectedStatus === 'failed' && kind === 'passed') {
      expectedFailItems.push({ title: t.title, fileLoc: t.fileLoc });
    }

    if (kind === 'failed') {
      let errors = extractErrorsFromResult(lastResult);
      if (errors.length === 0) errors = t.results.flatMap(extractErrorsFromResult);
      if (errors.length === 0 && t.expectedStatus === 'failed' && lastResult && lastResult.status === 'passed') {
        errors = ['Expected test to fail (test.fail()), but it passed unexpectedly — trigger Confirmation Testing.'];
      }
      failedItems.push({
        ...t,
        attempts: t.results.length,
        errors: errors.length > 0 ? errors : ['Test failed without error payload.'],
      });
    } else if (kind === 'flaky') {
      const mismatchAttempts = t.results.filter((r) => r.status !== (t.expectedStatus || 'passed'));
      const errors = mismatchAttempts.flatMap(extractErrorsFromResult);
      flakyItems.push({
        ...t,
        attempts: t.results.length,
        errors,
      });
    } else if (kind === 'passed') {
      const soft = [
        ...(t.softAnns || []),
        ...t.results.flatMap(extractSoftFindingsFromResult),
      ];
      if (soft.length > 0) {
        softFindingItems.push({
          title: t.title,
          fileLoc: t.fileLoc,
          tier: t.tier,
          findings: soft,
        });
      }
    }
  }

  const summary = {
    sourceFile: path.basename(reportPath),
    sourceDir: path.dirname(reportPath),
    runStarted: (data.stats && data.stats.startTime) || 'unknown',
    duration: formatDuration(data.stats && data.stats.duration),
    fileModified: fileMtimeIso,
    profile: extractProfile(data),
    counts,
    tiers,
    tierOrder,
    globalErrors,
    scenarios,
    failedItems,
    flakyItems,
    softFindingItems,
    quarantinedItems,
    quarantineViolations,
    expectedFailItems,
    totalImages,
  };
  const [canonicalStatus, statusReason] = computeCanonicalStatus(summary);
  summary.canonicalStatus = canonicalStatus;
  summary.statusReason = statusReason;
  return summary;
}

export function analyzeCucumberReport(
  reportPath,
  features,
  fileMtimeIso,
  nowIsoDate = new Date().toISOString().slice(0, 10),
) {
  const list = Array.isArray(features) ? features : [];
  const counts = { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 };
  const tierOrder = ['@smoke', '@critical', '@regression', 'untagged'];
  const tiers = Object.fromEntries(
    tierOrder.map((k) => [k, { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 }]),
  );

  const scenarios = [];
  const failedItems = [];
  const softFindingItems = [];
  const quarantinedItems = [];
  const quarantineViolations = [];
  let totalDurationNs = 0;
  let totalImages = 0;

  for (const feature of list) {
    const fTags = (feature.tags || []).map((t) => String(t.name || '').toLowerCase());
    const elements = Array.isArray(feature.elements) ? feature.elements : [];
    let pendingBgErrors = [];

    for (const el of elements) {
      const steps = Array.isArray(el.steps) ? el.steps : [];
      if (el.type === 'background') {
        pendingBgErrors = [];
        for (const st of steps) {
          const status = st.result?.status;
          if (status === 'failed' || status === 'undefined' || status === 'ambiguous') {
            pendingBgErrors.push(
              stripAnsi(st.result?.error_message || `Background step ${status}: ${st.name || ''}`).trim(),
            );
          }
        }
        continue;
      }

      counts.total++;
      const sTags = (el.tags || []).map((t) => String(t.name || '').toLowerCase());
      const tags = Array.from(new Set([...fTags, ...sTags]));
      const tier = detectTier(tags);
      tiers[tier].total++;

      const title = `${feature.name || 'Feature'} > ${el.name || 'Scenario'}`;
      const fileLoc = `${feature.uri || 'unknown'}:${el.line || 0}`;

      let scenarioNs = 0;
      const errors = [...pendingBgErrors];
      const soft = [];
      const images = [];
      let allSkipped = steps.length > 0;

      for (const st of steps) {
        const res = st.result || {};
        if (typeof res.duration === 'number') scenarioNs += res.duration;
        const stStatus = res.status || 'unknown';
        if (stStatus !== 'skipped' && stStatus !== 'pending') allSkipped = false;
        if (stStatus === 'failed' || stStatus === 'undefined' || stStatus === 'ambiguous') {
          errors.push(
            stripAnsi(res.error_message || `Step ${stStatus}: ${st.keyword || ''}${st.name || ''}`).trim(),
          );
        }
        const embeddings = Array.isArray(st.embeddings) ? st.embeddings : [];
        for (const emb of embeddings) {
          const mime = String(emb.mime_type || '').toLowerCase();
          if (mime.startsWith('image/')) {
            images.push({ name: st.name || 'evidence', contentType: mime, path: null, body: emb.data || null });
          } else if (mime.includes('text') || mime.includes('json')) {
            try {
              const decoded = Buffer.from(emb.data || '', 'base64').toString('utf8').trim();
              if (/soft[-_ ]?assert|finding|validation[-_ ]?fail/i.test(decoded)) {
                soft.push(decoded.slice(0, 400));
              }
            } catch {
              // ignore non-base64 text
            }
          }
        }
      }

      totalDurationNs += scenarioNs;
      totalImages += images.length;

      const kind = errors.length > 0 ? 'failed' : allSkipped ? 'skipped' : 'passed';
      counts[kind]++;
      tiers[tier][kind]++;

      scenarios.push({
        title,
        shortTitle: el.name || title,
        fileLoc,
        projectName: 'cucumber',
        tier,
        tags,
        kind,
        attempts: 1,
        duration: formatDuration(scenarioNs / 1e6),
        images,
      });

      if (tags.includes('@quarantine')) {
        const rawNote = [el.description || '', ...tags.map((t) => t.replace(/^@/, ''))].join(' ').trim();
        const qCheck = validateQuarantineNote(rawNote, nowIsoDate);
        quarantinedItems.push({
          title,
          fileLoc,
          kind,
          note: rawNote || '(missing issue/expires metadata)',
        });
        if (!qCheck.valid) {
          quarantineViolations.push({ title, fileLoc, note: rawNote, reason: qCheck.reason });
        }
      }

      if (kind === 'failed') {
        failedItems.push({ title, fileLoc, projectName: 'cucumber', tier, attempts: 1, errors });
      } else if (kind === 'passed' && soft.length > 0) {
        softFindingItems.push({ title, fileLoc, tier, findings: soft });
      }
    }
  }

  const summary = {
    sourceFile: path.basename(reportPath),
    sourceDir: path.dirname(reportPath),
    runStarted: fileMtimeIso,
    duration: formatDuration(totalDurationNs / 1e6),
    fileModified: fileMtimeIso,
    profile: null,
    counts,
    tiers,
    tierOrder,
    globalErrors: [],
    scenarios,
    failedItems,
    flakyItems: [],
    softFindingItems,
    quarantinedItems,
    quarantineViolations,
    expectedFailItems: [],
    totalImages,
  };
  const [canonicalStatus, statusReason] = computeCanonicalStatus(summary);
  summary.canonicalStatus = canonicalStatus;
  summary.statusReason = statusReason;
  return summary;
}

function mergePlaywrightJsons(parsedObjects) {
  const merged = { config: null, stats: { startTime: null, duration: 0 }, suites: [], errors: [] };
  for (const data of parsedObjects) {
    if (!merged.config && data.config) merged.config = data.config;
    if (data.stats) {
      if (!merged.stats.startTime && data.stats.startTime) merged.stats.startTime = data.stats.startTime;
      if (typeof data.stats.duration === 'number') merged.stats.duration += data.stats.duration;
    }
    if (Array.isArray(data.suites)) merged.suites.push(...data.suites);
    if (Array.isArray(data.errors)) merged.errors.push(...data.errors);
  }
  return merged;
}

function mergeCucumberJsons(parsedArrays) {
  return parsedArrays.flat();
}

export function buildMarkdownReport(summary, customTitle) {
  const p = summary.profile;
  const profileLine = p
    ? `Profile: headless=${p.headless} | viewport=${p.viewport} | tz=${p.timezone} | locale=${p.locale}`
    : null;

  const lines = [
    ...(profileLine ? [profileLine, ''] : []),
    `# ${customTitle || 'Test JSON Triage Summary'}`,
    '',
    `- **Status:** \`${summary.canonicalStatus}\` — ${summary.statusReason}`,
    `- **Source:** \`${summary.sourceFile}\` | **Run Started:** \`${summary.runStarted}\` | **File Modified:** \`${summary.fileModified}\` | **Duration:** \`${summary.duration}\``,
    `- **Counts:** Total: ${summary.counts.total} | Passed: ${summary.counts.passed} | Failed: ${summary.counts.failed} | Flaky: ${summary.counts.flaky} | Soft-Findings: ${summary.softFindingItems.length} | Skipped: ${summary.counts.skipped} | Global Errors: ${summary.globalErrors.length}`,
    '',
  ];

  const activeTiers = summary.tierOrder.filter((k) => summary.tiers[k].total > 0);
  if (activeTiers.length > 0) {
    lines.push('## Tier Breakdown', '', '| Tier | Total | Passed | Failed | Flaky | Skipped |', '|---|---:|---:|---:|---:|---:|');
    for (const tier of activeTiers) {
      const c = summary.tiers[tier];
      lines.push(`| \`${tier}\` | ${c.total} | ${c.passed} | ${c.failed} | ${c.flaky} | ${c.skipped} |`);
    }
    lines.push('');
  }

  if (summary.globalErrors.length > 0) {
    lines.push(`## Global / Setup Errors (${summary.globalErrors.length})`, '');
    summary.globalErrors.forEach((errText, idx) => {
      lines.push(`### Global Error ${idx + 1}`, '```text', errText, '```', '');
    });
  }

  if (summary.quarantineViolations.length > 0) {
    lines.push(`## Quarantine Governance Violations (${summary.quarantineViolations.length})`, '');
    summary.quarantineViolations.forEach((v, idx) => {
      lines.push(`- ${idx + 1}. **${v.title}** (\`${v.fileLoc}\`) — ${v.reason}`);
    });
    lines.push('');
  }

  if (summary.counts.total === 0 && summary.globalErrors.length === 0) {
    lines.push('**WARNING:** 0 tests executed. Treat this run as `Fail` (Exit-0 Guard per `core/02` §6).', '');
    return lines.join('\n');
  }

  if (
    summary.failedItems.length === 0 &&
    summary.flakyItems.length === 0 &&
    summary.softFindingItems.length === 0 &&
    summary.globalErrors.length === 0 &&
    summary.quarantineViolations.length === 0
  ) {
    lines.push('0 failed, 0 flaky, 0 soft-assert findings, and 0 global errors.');
  }

  if (summary.failedItems.length > 0) {
    lines.push(`## Failed Tests (${summary.failedItems.length})`, '');
    summary.failedItems.forEach((item, idx) => {
      lines.push(
        `### ${idx + 1}. ${item.title}`,
        `- **Location:** \`${item.fileLoc}\` | **Project:** \`${item.projectName}\` | **Tier:** \`${item.tier}\` | **Attempts:** ${item.attempts} | **Errors:** ${item.errors.length}`,
      );
      item.errors.forEach((errText, eIdx) => {
        lines.push(`- **Error ${eIdx + 1}:**`, '```text', errText, '```');
      });
      lines.push('');
    });
  }

  if (summary.flakyItems.length > 0) {
    lines.push(`## Flaky Tests (${summary.flakyItems.length})`, '');
    summary.flakyItems.forEach((item, idx) => {
      lines.push(
        `### ${idx + 1}. ${item.title}`,
        `- **Location:** \`${item.fileLoc}\` | **Tier:** \`${item.tier}\` | **Attempts:** ${item.attempts} (passed on retry)`,
      );
      item.errors.forEach((errText, eIdx) => {
        lines.push(`- **Initial Failure ${eIdx + 1}:**`, '```text', errText, '```');
      });
      lines.push('');
    });
  }

  if (summary.softFindingItems.length > 0) {
    lines.push(`## Soft-Assert / Non-Blocking Findings (${summary.softFindingItems.length})`, '');
    summary.softFindingItems.forEach((item, idx) => {
      lines.push(`### ${idx + 1}. ${item.title}`, `- **Location:** \`${item.fileLoc}\` | **Tier:** \`${item.tier}\``);
      item.findings.forEach((f) => lines.push('```text', f, '```'));
      lines.push('');
    });
  }

  if (summary.quarantinedItems.length > 0 || summary.expectedFailItems.length > 0) {
    lines.push('## Deviations (`@quarantine` / `test.fail()`)', '');
    for (const q of summary.quarantinedItems) {
      lines.push(`- \`@quarantine\` [${q.kind}] **${q.title}** (\`${q.fileLoc}\`) — ${q.note}`);
    }
    for (const ef of summary.expectedFailItems) {
      lines.push(`- \`test.fail()\` [expected fail] **${ef.title}** (\`${ef.fileLoc}\`)`);
    }
    lines.push('');
  }

  return lines.join('\n') + '\n';
}

export function resolveArchiveEnabled(flags = {}, env = process.env) {
  if (flags.noHistory) return false;
  if (flags.history) return true;
  const ciVal = String((env && env.CI) || '').trim();
  if (/^(true|1)$/i.test(ciVal)) return false;
  const histVal = String((env && env.REPORT_HISTORY) || '').trim();
  if (/^true$/i.test(histVal)) return true;
  return false;
}

function parseNowDate(nowInput) {
  if (!nowInput) return { date: new Date(), useUtc: false };
  const raw = String(nowInput).trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const useUtc = isDateOnly || raw.endsWith('Z');
  const date = new Date(isDateOnly ? `${raw}T00:00:00Z` : raw);
  if (Number.isNaN(date.getTime())) {
    return { date: new Date(), useUtc: false };
  }
  return { date, useUtc };
}

function formatArchiveTimestamp(date, useUtc) {
  const pad = (n) => String(n).padStart(2, '0');
  const y = useUtc ? date.getUTCFullYear() : date.getFullYear();
  const m = pad((useUtc ? date.getUTCMonth() : date.getMonth()) + 1);
  const d = pad(useUtc ? date.getUTCDate() : date.getDate());
  const hh = pad(useUtc ? date.getUTCHours() : date.getHours());
  const mm = pad(useUtc ? date.getUTCMinutes() : date.getMinutes());
  const ss = pad(useUtc ? date.getUTCSeconds() : date.getSeconds());
  return `${y}${m}${d}-${hh}${mm}${ss}`;
}

function sanitizeArchiveSegment(val, { lowercase = false, maxLen = 64, fallback = 'item' } = {}) {
  let s = String(val || '');
  if (lowercase) s = s.toLowerCase();
  s = s.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (maxLen > 0) s = s.slice(0, maxLen).replace(/-+$/g, '');
  return s || fallback;
}

function mapStatusToSlug(canonicalStatus) {
  const map = {
    'Clean Pass': 'CLEAN-PASS',
    'Pass with Findings': 'PASS-WITH-FINDINGS',
    Fail: 'FAIL',
    Blocked: 'BLOCKED',
    Unavailable: 'UNAVAILABLE',
  };
  return map[canonicalStatus] || String(canonicalStatus || 'UNKNOWN').toUpperCase().replace(/[^A-Z0-9]+/g, '-');
}

export function resolveRunsDir(args = {}, env = process.env) {
  if (args.runsDir) return path.resolve(args.runsDir);
  const baseDir = env.REPORT_DIR || path.dirname(args.save || args.html || 'reports/results.json') || 'reports';
  return path.resolve(path.join(baseDir, 'runs'));
}

export function rebuildRunsIndex(runsDir, nowIso = new Date().toISOString()) {
  fs.mkdirSync(runsDir, { recursive: true });
  const entries = fs.readdirSync(runsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  const runs = [];
  for (const entry of entries) {
    const metaPath = path.join(runsDir, entry.name, 'meta.json');
    if (!fs.existsSync(metaPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object') {
        runs.push({ ...parsed, folder: parsed.folder || entry.name });
      }
    } catch {
      // Skip corrupt meta.json safely
    }
  }

  runs.sort((a, b) => {
    const ta = Date.parse(a.timestamp || '') || 0;
    const tb = Date.parse(b.timestamp || '') || 0;
    if (tb !== ta) return tb - ta;
    return String(b.folder || '').localeCompare(String(a.folder || ''));
  });

  const lines = [
    '# Test Run History Index',
    '',
    `- **Total Archived Runs:** ${runs.length}`,
    `- **Last Updated:** ${nowIso}`,
    '',
  ];

  if (runs.length === 0) {
    lines.push('_No archived runs found._', '');
  } else {
    lines.push(
      '| Timestamp | Env | Label | Status | Pass / Fail / Flaky / Skip | Reports |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const r of runs) {
      const c = r.counts || {};
      const countsStr = `${c.passed ?? 0} / ${c.failed ?? 0} / ${c.flaky ?? 0} / ${c.skipped ?? 0}`;
      const folder = r.folder;
      const reportsCol = r.hasHtml
        ? `[Summary](./${folder}/summary.md) \\| [UAT HTML](./${folder}/uat-report.html)`
        : `[Summary](./${folder}/summary.md)`;
      lines.push(
        `| ${r.timestamp || ''} | ${r.env || 'local'} | ${r.label || 'run'} | ${r.status || ''} | ${countsStr} | ${reportsCol} |`,
      );
    }
    lines.push('');
  }

  fs.writeFileSync(path.join(runsDir, 'index.md'), lines.join('\n'), 'utf8');
  return runs.length;
}

function archiveRunReport({ summary, md, args, meta, env = process.env }) {
  const { date, useUtc } = parseNowDate(args.now);
  const timestampIso = date.toISOString();
  const tsSegment = formatArchiveTimestamp(date, useUtc);
  const envSlug = sanitizeArchiveSegment(env.TARGET_ENV || 'local', { lowercase: true, fallback: 'local' });
  const defaultLabel = env.EVIDENCE_MODE === 'uat-final' || Boolean(args.html) ? 'uat' : 'run';
  const labelSlug = sanitizeArchiveSegment(args.label || defaultLabel, {
    lowercase: false,
    maxLen: 32,
    fallback: 'run',
  });
  const statusSlug = mapStatusToSlug(summary.canonicalStatus);
  const baseName = `${tsSegment}_${envSlug}_${labelSlug}_${statusSlug}`;

  const runsDir = resolveRunsDir(args, env);
  fs.mkdirSync(runsDir, { recursive: true });
  let folder = baseName;
  let suffix = 2;
  while (fs.existsSync(path.join(runsDir, folder))) {
    folder = `${baseName}-${suffix++}`;
  }
  const runFolder = path.join(runsDir, folder);
  fs.mkdirSync(runFolder, { recursive: true });

  fs.writeFileSync(path.join(runFolder, 'summary.md'), md, 'utf8');

  let hasHtml = false;
  let hasEvidence = false;
  if (args.html) {
    const runHtmlPath = path.join(runFolder, 'uat-report.html');
    const runEvidenceDir = path.join(runFolder, 'evidence');
    const extracted = materializeEvidence(summary, runHtmlPath, runEvidenceDir);
    fs.writeFileSync(runHtmlPath, buildHtmlReport(summary, args.title, meta), 'utf8');
    hasHtml = true;
    hasEvidence = extracted > 0;
    if ((labelSlug === 'uat' || env.EVIDENCE_MODE === 'uat-final') && !args.meta) {
      console.error(
        '[warn] UAT HTML archived without --meta; pass --meta uat-report-meta.json for full ISTQB/UAT sign-off metadata.',
      );
    }
  }

  const metaJson = {
    folder,
    timestamp: timestampIso,
    env: envSlug,
    label: labelSlug,
    status: summary.canonicalStatus,
    counts: {
      passed: summary.counts.passed,
      failed: summary.counts.failed,
      flaky: summary.counts.flaky,
      skipped: summary.counts.skipped,
      total: summary.counts.total,
    },
    testRunId: env.TEST_RUN_ID || '',
    title: args.title || (meta && meta.reportTitle) || '',
    hasHtml,
    hasEvidence,
  };
  fs.writeFileSync(path.join(runFolder, 'meta.json'), JSON.stringify(metaJson, null, 2) + '\n', 'utf8');

  rebuildRunsIndex(runsDir, timestampIso);
  console.log(`Archived run report to ${runFolder}`);
  return { runsDir, runFolder, folder };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }
  if (args.reindex) {
    try {
      const runsDir = resolveRunsDir(args, process.env);
      const { date } = parseNowDate(args.now);
      const count = rebuildRunsIndex(runsDir, date.toISOString());
      console.log(`Rebuilt runs index at ${path.join(runsDir, 'index.md')} (${count} archived run(s))`);
      process.exit(0);
    } catch (err) {
      console.error(`[ERROR] Failed to rebuild runs index: ${err.message}`);
      process.exit(1);
    }
  }
  if (args.files.length === 0) {
    printHelp();
    process.exit(1);
  }

  const resolvedFiles = args.files.map((f) => path.resolve(f));
  for (const rf of resolvedFiles) {
    if (!fs.existsSync(rf)) {
      console.error(`[ERROR] JSON report not found: ${rf}`);
      process.exit(1);
    }
  }

  let meta = null;
  if (args.meta) {
    const resolvedMeta = path.resolve(args.meta);
    if (!fs.existsSync(resolvedMeta)) {
      console.error(`[ERROR] Metadata JSON not found: ${resolvedMeta}`);
      process.exit(1);
    }
    meta = JSON.parse(fs.readFileSync(resolvedMeta, 'utf8').replace(/^\uFEFF/, ''));
  }

  const nowIsoDate = (args.now || new Date().toISOString()).slice(0, 10);
  const stats = resolvedFiles.map((rf) => fs.statSync(rf));
  const latestMtimeIso = new Date(Math.max(...stats.map((s) => s.mtimeMs))).toISOString();
  const parsedList = resolvedFiles.map((rf) =>
    JSON.parse(fs.readFileSync(rf, 'utf8').replace(/^\uFEFF/, '')),
  );
  const arrayFlags = parsedList.map((d) => Array.isArray(d));
  const hasArray = arrayFlags.some(Boolean);
  const hasObject = arrayFlags.some((f) => !f);
  if (hasArray && hasObject) {
    console.error('[ERROR] Cannot mix Playwright JSON and Cucumber JSON files in one invocation');
    process.exit(1);
  }

  let summary;
  if (hasArray) {
    const mergedFeatures = parsedList.length === 1 ? parsedList[0] : mergeCucumberJsons(parsedList);
    summary = analyzeCucumberReport(resolvedFiles[0], mergedFeatures, latestMtimeIso, nowIsoDate);
  } else {
    const mergedData = parsedList.length === 1 ? parsedList[0] : mergePlaywrightJsons(parsedList);
    summary = analyzeReport(resolvedFiles[0], mergedData, latestMtimeIso, nowIsoDate);
  }

  const md = buildMarkdownReport(summary, args.title || (meta && meta.reportTitle));

  if (args.save) {
    const savePath = path.resolve(args.save);
    fs.mkdirSync(path.dirname(savePath), { recursive: true });
    fs.writeFileSync(savePath, md, 'utf8');
    console.log(`Saved triage Markdown to ${savePath}`);
  }
  if (args.html) {
    const htmlPath = path.resolve(args.html);
    fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
    const evidenceDir = args.evidenceDir
      ? path.resolve(args.evidenceDir)
      : path.join(path.dirname(htmlPath), 'evidence');
    const extracted = materializeEvidence(summary, htmlPath, evidenceDir);
    fs.writeFileSync(htmlPath, buildHtmlReport(summary, args.title, meta), 'utf8');
    console.log(
      `Saved printable HTML report (Save-as-PDF ready) to ${htmlPath}${extracted > 0 ? ` (${extracted} evidence image(s) in ${evidenceDir})` : ''}`,
    );
  }

  if (resolveArchiveEnabled(args, process.env)) {
    archiveRunReport({ summary, md, args, meta, env: process.env });
  }

  process.stdout.write(md);

  if (!args.noExitFail) {
    if (summary.canonicalStatus === 'Fail') {
      process.exitCode = 1;
    } else if (args.failOnFlaky && summary.canonicalStatus === 'Pass with Findings') {
      process.exitCode = 1;
    }
  }
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main();
}
