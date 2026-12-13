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
  --require-tier <tiers> Comma-separated or repeated required tiers (e.g. smoke,critical)
  --allow-partial-tiers  Allow runs where @smoke tests exist but 0 passed (triage mode)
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
  const args = {
    files: [],
    requireTiers: [],
    allowPartialTiers: false,
    failOnFlaky: false,
    noExitFail: false,
    history: false,
    noHistory: false,
    reindex: false,
  };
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
    else if (k === '--require-tier' && argv[i + 1]) {
      const raw = argv[++i];
      for (const part of raw.split(',')) {
        const t = part.trim().toLowerCase();
        if (t) args.requireTiers.push(t.startsWith('@') ? t : `@${t}`);
      }
    } else if (k === '--allow-partial-tiers') args.allowPartialTiers = true;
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

function extractImageAttachments(result, fallbackSourceDir = null) {
  if (!result || !Array.isArray(result.attachments)) return [];
  return result.attachments
    .filter((a) => a && typeof a.contentType === 'string' && a.contentType.toLowerCase().startsWith('image/'))
    .map((a) => ({
      name: String(a.name || 'screenshot'),
      contentType: a.contentType,
      path: a.path ? String(a.path) : null,
      body: typeof a.body === 'string' ? a.body : null,
      sourceDir: a.sourceDir || fallbackSourceDir || null,
    }));
}

function extractSoftFindingsFromResult(result, { includeErrors = true } = {}) {
  if (!result) return [];
  const findings = includeErrors ? [...extractErrorsFromResult(result)] : [];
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

const VALID_EXEC_STATUSES = new Set(['passed', 'failed', 'timedOut', 'interrupted', 'skipped']);
const CUCUMBER_STATUSES = new Set(['passed', 'failed', 'pending', 'undefined', 'skipped', 'ambiguous', 'unknown']);
const CLOSED_DEFECT_STATUSES = new Set([
  'closed',
  'resolved',
  'verified',
  'fixed',
  'done',
  "won't fix",
  'wontfix',
  'duplicate',
]);

function normalizeCucumberStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return CUCUMBER_STATUSES.has(s) ? s : 'unknown';
}

export function classifyTest(t) {
  const results = Array.isArray(t.results) ? t.results : [];
  if (results.length === 0 || !results.some((r) => r && VALID_EXEC_STATUSES.has(r.status))) {
    return 'invalid';
  }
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
  if (lastResult && VALID_EXEC_STATUSES.has(lastResult.status)) return 'passed';
  return 'invalid';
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

export function evaluateReleaseGate(analysis, options = {}) {
  const {
    requireTiers = [],
    allowPartialTiers = false,
    failOnFlaky = false,
    meta = null,
    evidenceSummary = analysis.evidenceSummary || null,
    isUatMode = Boolean(evidenceSummary && evidenceSummary.isUatMode),
  } = options;

  const counts = analysis.counts || { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0, invalid: 0, pending: 0, incomplete: 0 };
  const tiers = analysis.tiers || {};
  const globalErrors = Array.isArray(analysis.globalErrors) ? analysis.globalErrors : [];
  const quarantineViolations = Array.isArray(analysis.quarantineViolations) ? analysis.quarantineViolations : [];
  const quarantinedItems = Array.isArray(analysis.quarantinedItems) ? analysis.quarantinedItems : [];
  const softFindingItems = Array.isArray(analysis.softFindingItems) ? analysis.softFindingItems : [];

  const defects = meta && Array.isArray(meta.defects) ? meta.defects : [];
  const openBlockers = defects.filter((d) => {
    const isConfirmed = String(d && d.classification ? d.classification : '').trim().toLowerCase() === 'confirmed defect';
    const isS1S2 = /^s[12]$/i.test(String(d && d.severity ? d.severity : '').trim());
    const status = String(d && d.status ? d.status : '').trim().toLowerCase();
    const isClosed = status !== '' && CLOSED_DEFECT_STATUSES.has(status);
    return isConfirmed && isS1S2 && !isClosed;
  }).length;

  const reasons = [];
  if (globalErrors.length > 0) {
    reasons.push(`GLOBAL_ERRORS: ${globalErrors.length} top-level global/setup error(s) detected.`);
  }
  if (counts.total === 0) {
    reasons.push('ZERO_TESTS_EXECUTED: 0 tests executed (Exit-0 Guard violation — check tag/grep filter or runner config).');
  }
  if ((counts.invalid || 0) > 0) {
    reasons.push(`INVALID_OR_EMPTY_TEST_RESULT: ${counts.invalid} test(s) have empty results[] or invalid execution status.`);
  }
  if ((counts.incomplete || 0) > 0 || (counts.pending || 0) > 0) {
    reasons.push(
      `INCOMPLETE_CUCUMBER_STEPS: ${counts.incomplete || 0} incomplete scenario(s) (${counts.pending || 0} with pending steps).`,
    );
  }
  if (counts.failed > 0) {
    reasons.push(`HARD_TEST_FAILURES: ${counts.failed} hard test failure(s) remain.`);
  }
  if (quarantineViolations.length > 0) {
    reasons.push(`QUARANTINE_VIOLATIONS: ${quarantineViolations.length} @quarantine governance violation(s) detected.`);
  }
  if (counts.total > 0 && counts.passed === 0 && counts.flaky === 0 && (counts.invalid || 0) === 0 && (counts.incomplete || 0) === 0) {
    reasons.push(
      `ALL_TESTS_SKIPPED: 0 tests passed (${counts.skipped}/${counts.total} skipped — all-skipped Exit-0 Guard violation).`,
    );
  }

  const normalizedReqTiers = Array.from(
    new Set(
      (Array.isArray(requireTiers) ? requireTiers : [])
        .map((t) => String(t || '').trim().toLowerCase())
        .filter(Boolean)
        .map((t) => (t.startsWith('@') ? t : `@${t}`)),
    ),
  );

  const tierFailures = [];
  if (!allowPartialTiers && tiers['@smoke'] && tiers['@smoke'].total > 0 && tiers['@smoke'].passed === 0) {
    const msg = `REQUIRED_TIER_ZERO_PASSED: smoke (0/${tiers['@smoke'].total} passed)`;
    reasons.push(msg);
    tierFailures.push(msg);
  }
  for (const reqTier of normalizedReqTiers) {
    if (reqTier === '@smoke' && !allowPartialTiers && tiers['@smoke'] && tiers['@smoke'].total > 0 && tiers['@smoke'].passed === 0) {
      continue;
    }
    const tc = tiers[reqTier];
    const total = tc ? tc.total : 0;
    const passed = tc ? tc.passed : 0;
    if (total === 0 || passed === 0) {
      const msg = `REQUIRED_TIER_ZERO_PASSED: ${reqTier.replace(/^@/, '')} (${passed}/${total} passed)`;
      reasons.push(msg);
      tierFailures.push(msg);
    }
  }

  if (openBlockers > 0) {
    reasons.push(`OPEN_BLOCKER_DEFECTS: ${openBlockers} open S1/S2 Confirmed Defect(s).`);
  }

  if (evidenceSummary && evidenceSummary.missing > 0 && isUatMode) {
    reasons.push(`MISSING_EVIDENCE: ${evidenceSummary.missing}/${evidenceSummary.expected} evidence file(s) missing.`);
  }

  let canonicalStatus;
  let statusReason;
  let exitCode;
  if (reasons.length > 0) {
    canonicalStatus = 'Fail';
    statusReason = reasons[0];
    exitCode = 1;
  } else if (counts.flaky > 0 || softFindingItems.length > 0) {
    const parts = [];
    if (counts.flaky > 0) parts.push(`${counts.flaky} flaky test(s)`);
    if (softFindingItems.length > 0) parts.push(`${softFindingItems.length} soft-assert finding(s)`);
    canonicalStatus = 'Pass with Findings';
    statusReason = `${parts.join(' and ')} detected (core/00 §4 & §6 C6).`;
    exitCode = failOnFlaky ? 1 : 0;
  } else {
    canonicalStatus = 'Clean Pass';
    statusReason = '0 hard failures, 0 global errors, 0 flaky/soft findings, 0 quarantine violations.';
    exitCode = 0;
  }

  const blockingFails = ((tiers['@smoke'] && tiers['@smoke'].failed) || 0) + ((tiers['@critical'] && tiers['@critical'].failed) || 0);
  const allSkipped = counts.total > 0 && counts.passed === 0 && counts.flaky === 0;
  const hasExecIntegrityFail =
    globalErrors.length > 0 ||
    counts.total === 0 ||
    (counts.invalid || 0) > 0 ||
    (counts.incomplete || 0) > 0 ||
    (counts.pending || 0) > 0;

  const criteria = [
    {
      id: 'blocking-tiers',
      label: 'Blocking & required tiers (@smoke / @critical)',
      target: '0 hard fails & required tiers passed',
      observed: `${blockingFails} blocking fail(s)${tierFailures.length > 0 ? `; ${tierFailures.join('; ')}` : ''}`,
      status: blockingFails > 0 || tierFailures.length > 0 || allSkipped ? 'Fail' : 'Pass',
      detail: tierFailures.join('; ') || (allSkipped ? 'All tests skipped' : 'All required tiers passed'),
    },
    {
      id: 'execution-integrity',
      label: 'Execution integrity (global errors, 0-test & step/result guard)',
      target: '0 errors, > 0 valid tests',
      observed: `${globalErrors.length} errors, ${counts.total} tests (${counts.invalid || 0} invalid, ${counts.incomplete || 0} incomplete)`,
      status: hasExecIntegrityFail ? 'Fail' : 'Pass',
      detail: hasExecIntegrityFail ? 'Execution integrity violation' : 'Valid execution results',
    },
    {
      id: 'hard-failures',
      label: 'Hard test failures',
      target: '0 failed',
      observed: `${counts.failed} failed / ${counts.passed} passed / ${counts.skipped} skipped`,
      status: counts.failed > 0 || counts.total === 0 || allSkipped ? 'Fail' : 'Pass',
      detail: counts.failed > 0 ? `${counts.failed} hard failure(s)` : allSkipped ? '0 passed (all skipped)' : '0 hard failures',
    },
    {
      id: 'soft-flaky',
      label: 'Soft-assert & flaky findings',
      target: '0 unreviewed',
      observed: `${counts.flaky} flaky, ${softFindingItems.length} soft`,
      status: counts.flaky === 0 && softFindingItems.length === 0 ? 'Pass' : 'Warn',
      badgeText: counts.flaky === 0 && softFindingItems.length === 0 ? 'Pass' : 'Findings',
      detail: `${counts.flaky} flaky, ${softFindingItems.length} soft`,
    },
    {
      id: 'open-blockers',
      label: 'Open S1 / S2 Confirmed Defects',
      target: '0 blockers',
      observed: `${openBlockers}`,
      status: openBlockers === 0 ? 'Pass' : 'Fail',
      detail: `${openBlockers} open S1/S2 Confirmed Defect(s)`,
    },
    {
      id: 'quarantine',
      label: 'Quarantined tests (@quarantine)',
      target: '0 violations',
      observed: `${quarantineViolations.length} violation(s), ${quarantinedItems.length} active`,
      status: quarantineViolations.length > 0 ? 'Fail' : quarantinedItems.length === 0 ? 'Pass' : 'Warn',
      badgeText: quarantineViolations.length > 0 ? 'Fail' : quarantinedItems.length === 0 ? 'Pass' : 'Governed',
      detail: `${quarantineViolations.length} violation(s)`,
    },
  ];

  if (evidenceSummary && evidenceSummary.expected > 0) {
    criteria.push({
      id: 'evidence',
      label: 'Visual evidence materialization',
      target: `${evidenceSummary.expected} materialized, 0 missing`,
      observed: `${evidenceSummary.materialized} materialized, ${evidenceSummary.missing} missing`,
      status: evidenceSummary.missing === 0 ? 'Pass' : isUatMode ? 'Fail' : 'Warn',
      detail: evidenceSummary.missing > 0 ? `Missing: ${evidenceSummary.missingPaths.join(', ')}` : 'All evidence materialized',
    });
  }

  const rawRec = meta ? (meta.releaseRecommendation ?? meta.recommendation ?? '') : '';
  const approvesRelease = typeof rawRec === 'string' && /ready\s+to\s+ship|approve|go\b/i.test(rawRec);
  const hasConflict = Boolean(
    approvesRelease && (canonicalStatus === 'Fail' || canonicalStatus === 'Blocked' || openBlockers > 0),
  );
  const recommendationConflict = {
    hasConflict,
    recommendation: String(rawRec || ''),
    message: hasConflict
      ? `Meta recommendation "${rawRec}" conflicts with gate status "${canonicalStatus}" (openBlockers: ${openBlockers}).`
      : '',
  };

  return {
    canonicalStatus,
    statusReason,
    exitCode,
    reasons,
    criteria,
    openBlockers,
    recommendationConflict,
  };
}

function applyReleaseGate(summary, options = {}) {
  const evaluation = evaluateReleaseGate(summary, options);
  summary.evaluation = evaluation;
  summary.canonicalStatus = evaluation.canonicalStatus;
  summary.statusReason = evaluation.statusReason;
  return evaluation;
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
  const counts = { total: allTests.length, passed: 0, failed: 0, flaky: 0, skipped: 0, invalid: 0, pending: 0, incomplete: 0 };
  const tierOrder = ['@smoke', '@critical', '@regression', 'untagged'];
  const tiers = Object.fromEntries(
    tierOrder.map((k) => [k, { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0, invalid: 0, incomplete: 0 }]),
  );

  const scenarios = [];
  const failedItems = [];
  const invalidItems = [];
  const flakyItems = [];
  const softFindingItems = [];
  const quarantinedItems = [];
  const quarantineViolations = [];
  const expectedFailItems = [];
  let totalImages = 0;

  for (const t of allTests) {
    const kind = classifyTest(t);
    counts[kind] = (counts[kind] || 0) + 1;
    tiers[t.tier].total++;
    tiers[t.tier][kind] = (tiers[t.tier][kind] || 0) + 1;

    const lastResult = t.results[t.results.length - 1];
    const images = extractImageAttachments(lastResult, path.dirname(path.resolve(reportPath)));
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
      const issueMatch = /\bissue:([A-Za-z0-9_.-]+)\b/i.exec(
        [t.title, ...t.tags, ...t.results.flatMap(extractErrorsFromResult)].join(' '),
      );
      expectedFailItems.push({
        title: t.title,
        fileLoc: t.fileLoc,
        issue: issueMatch ? issueMatch[1] : null,
      });
    }

    if (kind === 'invalid') {
      invalidItems.push({
        title: t.title,
        fileLoc: t.fileLoc,
        tier: t.tier,
        reason: 'Empty results[] or missing valid execution status.',
      });
    } else if (kind === 'failed') {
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
      const isExpectedFail = t.expectedStatus === 'failed';
      const soft = [
        ...(t.softAnns || []),
        ...t.results.flatMap((r) => extractSoftFindingsFromResult(r, { includeErrors: !isExpectedFail })),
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
    sourceDir: path.dirname(path.resolve(reportPath)),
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
    invalidItems,
    incompleteItems: [],
    flakyItems,
    softFindingItems,
    quarantinedItems,
    quarantineViolations,
    expectedFailItems,
    totalImages,
  };
  applyReleaseGate(summary);
  return summary;
}

export function analyzeCucumberReport(
  reportPath,
  features,
  fileMtimeIso,
  nowIsoDate = new Date().toISOString().slice(0, 10),
) {
  const list = Array.isArray(features) ? features : [];
  const counts = { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0, invalid: 0, pending: 0, incomplete: 0 };
  const tierOrder = ['@smoke', '@critical', '@regression', 'untagged'];
  const tiers = Object.fromEntries(
    tierOrder.map((k) => [k, { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0, invalid: 0, incomplete: 0 }]),
  );

  const scenarios = [];
  const failedItems = [];
  const incompleteItems = [];
  const softFindingItems = [];
  const quarantinedItems = [];
  const quarantineViolations = [];
  let totalDurationNs = 0;
  let totalImages = 0;

  for (const feature of list) {
    const fTags = (feature.tags || []).map((t) => String(t.name || '').toLowerCase());
    const elements = Array.isArray(feature.elements) ? feature.elements : [];
    const featureSourceDir = feature._sourceDir || path.dirname(path.resolve(reportPath));
    let pendingBgErrors = [];
    let pendingBgIncomplete = [];

    for (const el of elements) {
      const steps = Array.isArray(el.steps) ? el.steps : [];
      if (el.type === 'background') {
        pendingBgErrors = [];
        pendingBgIncomplete = [];
        for (const st of steps) {
          const status = normalizeCucumberStatus(st.result?.status);
          if (status === 'failed' || status === 'undefined' || status === 'ambiguous') {
            pendingBgErrors.push(
              stripAnsi(st.result?.error_message || `Background step ${status}: ${st.name || ''}`).trim(),
            );
          } else if (status === 'pending' || status === 'unknown') {
            pendingBgIncomplete.push(`Background step ${status}: ${st.name || ''}`);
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
      const incompleteReasons = [...pendingBgIncomplete];
      const soft = [];
      const images = [];
      let hasPending = pendingBgIncomplete.some((r) => r.includes('pending'));
      let allStepsSkipped = steps.length > 0;
      let allStepsPassed = steps.length > 0;
      let allHooksPassed = true;

      const hooks = [
        ...(Array.isArray(el.before) ? el.before : []),
        ...(Array.isArray(el.after) ? el.after : []),
      ];
      for (const hk of hooks) {
        const hkRes = hk && hk.result ? hk.result : {};
        if (typeof hkRes.duration === 'number') scenarioNs += hkRes.duration;
        const hkStatus = normalizeCucumberStatus(hkRes.status);
        if (hkStatus !== 'passed') allHooksPassed = false;
        if (hkStatus === 'failed' || hkStatus === 'undefined' || hkStatus === 'ambiguous') {
          errors.push(stripAnsi(hkRes.error_message || `Hook ${hkStatus}`).trim());
        } else if (hkStatus === 'pending' || hkStatus === 'unknown') {
          if (hkStatus === 'pending') hasPending = true;
          incompleteReasons.push(`Hook status: ${hkStatus}`);
        }
      }

      if (steps.length === 0) {
        incompleteReasons.push('Scenario has 0 steps.');
      }

      for (const st of steps) {
        const res = st.result || {};
        if (typeof res.duration === 'number') scenarioNs += res.duration;
        const stStatus = normalizeCucumberStatus(res.status);
        if (stStatus !== 'skipped') allStepsSkipped = false;
        if (stStatus !== 'passed') allStepsPassed = false;

        if (stStatus === 'failed' || stStatus === 'undefined' || stStatus === 'ambiguous') {
          errors.push(
            stripAnsi(res.error_message || `Step ${stStatus}: ${st.keyword || ''}${st.name || ''}`).trim(),
          );
        } else if (stStatus === 'pending' || stStatus === 'unknown') {
          if (stStatus === 'pending') hasPending = true;
          incompleteReasons.push(`Step ${stStatus}: ${st.keyword || ''}${st.name || ''}`.trim());
        }

        const embeddings = Array.isArray(st.embeddings) ? st.embeddings : [];
        for (const emb of embeddings) {
          const mime = String(emb.mime_type || '').toLowerCase();
          if (mime.startsWith('image/')) {
            images.push({
              name: st.name || 'evidence',
              contentType: mime,
              path: null,
              body: emb.data || null,
              sourceDir: featureSourceDir,
            });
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

      let kind;
      if (errors.length > 0) {
        kind = 'failed';
      } else if (incompleteReasons.length > 0 || !allHooksPassed || (!allStepsPassed && !allStepsSkipped)) {
        kind = 'incomplete';
        if (hasPending) counts.pending++;
      } else if (allStepsSkipped) {
        kind = 'skipped';
      } else {
        kind = 'passed';
      }

      counts[kind] = (counts[kind] || 0) + 1;
      tiers[tier][kind] = (tiers[tier][kind] || 0) + 1;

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
      } else if (kind === 'incomplete') {
        incompleteItems.push({ title, fileLoc, projectName: 'cucumber', tier, reasons: incompleteReasons });
      } else if (kind === 'passed' && soft.length > 0) {
        softFindingItems.push({ title, fileLoc, tier, findings: soft });
      }
    }
  }

  const summary = {
    sourceFile: path.basename(reportPath),
    sourceDir: path.dirname(path.resolve(reportPath)),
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
    invalidItems: [],
    incompleteItems,
    flakyItems: [],
    softFindingItems,
    quarantinedItems,
    quarantineViolations,
    expectedFailItems: [],
    totalImages,
  };
  applyReleaseGate(summary);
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

  const extraCounts = [];
  if (summary.counts.pending > 0) extraCounts.push(`Pending: ${summary.counts.pending}`);
  if (summary.counts.incomplete > 0) extraCounts.push(`Incomplete: ${summary.counts.incomplete}`);
  if (summary.counts.invalid > 0) extraCounts.push(`Invalid: ${summary.counts.invalid}`);
  const extraCountsStr = extraCounts.length > 0 ? ` | ${extraCounts.join(' | ')}` : '';

  const lines = [
    ...(profileLine ? [profileLine, ''] : []),
    `# ${customTitle || 'Test JSON Triage Summary'}`,
    '',
    `- **Status:** \`${summary.canonicalStatus}\` — ${summary.statusReason}`,
    `- **Source:** \`${summary.sourceFile}\` | **Run Started:** \`${summary.runStarted}\` | **File Modified:** \`${summary.fileModified}\` | **Duration:** \`${summary.duration}\``,
    `- **Counts:** Total: ${summary.counts.total} | Passed: ${summary.counts.passed} | Failed: ${summary.counts.failed} | Flaky: ${summary.counts.flaky} | Soft-Findings: ${summary.softFindingItems.length} | Skipped: ${summary.counts.skipped}${extraCountsStr} | Global Errors: ${summary.globalErrors.length}`,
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

  if (summary.evaluation && summary.evaluation.reasons.length > 1) {
    lines.push('## Gate Evaluation Reasons', '');
    for (const r of summary.evaluation.reasons) {
      lines.push(`- ${r}`);
    }
    lines.push('');
  }

  if (summary.evidenceSummary && summary.evidenceSummary.missing > 0) {
    lines.push(
      `## Missing Evidence (${summary.evidenceSummary.missing}/${summary.evidenceSummary.expected})`,
      '',
      ...summary.evidenceSummary.missingPaths.map((mp) => `- \`${mp}\``),
      '',
    );
  }

  if (
    summary.failedItems.length === 0 &&
    summary.flakyItems.length === 0 &&
    summary.softFindingItems.length === 0 &&
    summary.globalErrors.length === 0 &&
    summary.quarantineViolations.length === 0 &&
    (!summary.invalidItems || summary.invalidItems.length === 0) &&
    (!summary.incompleteItems || summary.incompleteItems.length === 0)
  ) {
    lines.push('0 failed, 0 flaky, 0 soft-assert findings, and 0 global errors.');
  }

  if (summary.invalidItems && summary.invalidItems.length > 0) {
    lines.push(`## Invalid / Empty Test Results (${summary.invalidItems.length})`, '');
    summary.invalidItems.forEach((item, idx) => {
      lines.push(`- ${idx + 1}. **${item.title}** (\`${item.fileLoc}\`) — ${item.reason}`);
    });
    lines.push('');
  }

  if (summary.incompleteItems && summary.incompleteItems.length > 0) {
    lines.push(`## Incomplete / Pending Cucumber Scenarios (${summary.incompleteItems.length})`, '');
    summary.incompleteItems.forEach((item, idx) => {
      lines.push(`- ${idx + 1}. **${item.title}** (\`${item.fileLoc}\`) — ${item.reasons.join('; ')}`);
    });
    lines.push('');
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
    const evStats = materializeEvidence(summary, runHtmlPath, runEvidenceDir);
    fs.writeFileSync(runHtmlPath, buildHtmlReport(summary, args.title, meta), 'utf8');
    hasHtml = true;
    hasEvidence = evStats.materialized > 0;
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

function isValidPlaywrightReport(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  return (
    Array.isArray(data.suites) ||
    Array.isArray(data.errors) ||
    Boolean(data.config && typeof data.config === 'object')
  );
}

function isValidCucumberReport(data) {
  if (!Array.isArray(data)) return false;
  return data.every(
    (f) =>
      f &&
      typeof f === 'object' &&
      !Array.isArray(f) &&
      (Array.isArray(f.elements) || typeof f.name === 'string' || typeof f.uri === 'string'),
  );
}

function stampPlaywrightAttachmentOrigin(data, fileDir) {
  const walkSuite = (suite) => {
    if (!suite || typeof suite !== 'object') return;
    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        if (!Array.isArray(spec.tests)) continue;
        for (const t of spec.tests) {
          if (!Array.isArray(t.results)) continue;
          for (const r of t.results) {
            if (!Array.isArray(r.attachments)) continue;
            for (const a of r.attachments) {
              if (a && typeof a === 'object' && !a.sourceDir) {
                a.sourceDir = fileDir;
              }
            }
          }
        }
      }
    }
    if (Array.isArray(suite.suites)) {
      for (const child of suite.suites) walkSuite(child);
    }
  };
  if (Array.isArray(data.suites)) {
    for (const s of data.suites) walkSuite(s);
  }
}

function stampCucumberFeatureOrigin(features, fileDir) {
  for (const f of features) {
    if (f && typeof f === 'object' && !f._sourceDir) {
      f._sourceDir = fileDir;
    }
  }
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
  const seenFiles = new Set();
  for (const rf of resolvedFiles) {
    const key = process.platform === 'win32' ? rf.toLowerCase() : rf;
    if (seenFiles.has(key)) {
      console.error(`[ERROR] DUPLICATE_INPUT_FILE: ${rf}`);
      process.exit(1);
    }
    seenFiles.add(key);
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
  const parsedList = resolvedFiles.map((rf) => {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(rf, 'utf8').replace(/^\uFEFF/, ''));
    } catch (err) {
      console.error(`[ERROR] INVALID_REPORT_FORMAT: ${rf} (${err.message})`);
      process.exit(1);
    }
    const isPw = isValidPlaywrightReport(parsed);
    const isCuke = isValidCucumberReport(parsed);
    if (!isPw && !isCuke) {
      console.error(`[ERROR] INVALID_REPORT_FORMAT: ${rf}`);
      process.exit(1);
    }
    const fileDir = path.dirname(rf);
    if (isPw) stampPlaywrightAttachmentOrigin(parsed, fileDir);
    if (isCuke) stampCucumberFeatureOrigin(parsed, fileDir);
    return parsed;
  });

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

  const gateOptions = {
    requireTiers: args.requireTiers,
    allowPartialTiers: args.allowPartialTiers,
    failOnFlaky: args.failOnFlaky,
    meta,
    isUatMode: Boolean(args.html && args.meta),
  };

  let evaluation = applyReleaseGate(summary, gateOptions);

  if (args.html) {
    const htmlPath = path.resolve(args.html);
    fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
    const evidenceDir = args.evidenceDir
      ? path.resolve(args.evidenceDir)
      : path.join(path.dirname(htmlPath), 'evidence');
    const evStats = materializeEvidence(summary, htmlPath, evidenceDir);
    summary.evidenceSummary = { ...evStats, isUatMode: Boolean(args.meta) };
    evaluation = applyReleaseGate(summary, { ...gateOptions, evidenceSummary: summary.evidenceSummary });
    fs.writeFileSync(htmlPath, buildHtmlReport(summary, args.title, meta), 'utf8');
    console.log(
      `Saved printable HTML report (Save-as-PDF ready) to ${htmlPath}${evStats.materialized > 0 ? ` (${evStats.materialized} evidence image(s) in ${evidenceDir})` : ''}`,
    );
  }

  const md = buildMarkdownReport(summary, args.title || (meta && meta.reportTitle));

  if (args.save) {
    const savePath = path.resolve(args.save);
    fs.mkdirSync(path.dirname(savePath), { recursive: true });
    fs.writeFileSync(savePath, md, 'utf8');
    console.log(`Saved triage Markdown to ${savePath}`);
  }

  if (resolveArchiveEnabled(args, process.env)) {
    archiveRunReport({ summary, md, args, meta, env: process.env });
  }

  process.stdout.write(md);

  if (!args.noExitFail && evaluation.exitCode === 1) {
    process.exitCode = 1;
  }
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main();
}
