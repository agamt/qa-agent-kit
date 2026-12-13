#!/usr/bin/env node
/**
 * Token-Lean Playwright Test JSON Report Parser & ISTQB/UAT Printable HTML/PDF Exporter
 * (Zero External Dependencies)
 *
 * Parses Playwright JSON reporter output (`reports/results.json`) into:
 *   1. Compact Markdown triage summary (stdout / optional `--save <out.md>`)
 *   2. Optional printable HTML/PDF report (`--html <out.html>`) with:
 *      - Optional ISTQB metadata (`--meta <uat-meta.json>`) for Executive Summary, Scope,
 *        Exit Criteria Evaluation, Unresolved Defects, Residual Risks, and UAT Sign-Off
 *      - Automatic extraction of image attachments (`uat-step-*`, `uat-evidence`, failure
 *        screenshots) into `reports/evidence/` linked via relative paths (lightweight HTML)
 *
 * Correctly handles:
 *   - Top-level `errors[]` (globalSetup, config, or worker crashes)
 *   - 0-test guard (flags empty runs as Fail instead of false-green)
 *   - `test.fail()` (`expectedStatus === 'failed'`) vs unexpected passes/failures
 *   - Passed, Failed, Flaky (retries), and Skipped tests + `expect.soft(...)` errors
 *   - Run freshness metadata (`stats.startTime`, duration, file `mtime`)
 *   - ISTQB tier breakdown (`@smoke`, `@critical`, `@regression`) and `@quarantine` tracking
 */

import fs from 'node:fs';
import path from 'node:path';

function printHelp() {
  console.log(`Usage:
  node parse-playwright-json.mjs --file <reports/results.json> [--save <out.md>] [--html <out.html>] [--meta <uat-meta.json>] [--evidence-dir <dir>] [--title "<title>"]

Options:
  --file <path>          Path to Playwright JSON reporter output (required)
  --save <path>          Optional Markdown output file path
  --html <path>          Optional printable HTML (Save-as-PDF) output path
  --meta <path>          Optional ISTQB/UAT metadata JSON (see templates/uat-report-meta.example.json)
  --evidence-dir <dir>   Directory for extracted screenshot PNGs (default: <dirname(html)>/evidence)
  --title <text>         Optional report title override
  --help                 Show this help message`);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--file') args.file = argv[++i];
    else if (k === '--save') args.save = argv[++i];
    else if (k === '--html') args.html = argv[++i];
    else if (k === '--meta') args.meta = argv[++i];
    else if (k === '--evidence-dir') args.evidenceDir = argv[++i];
    else if (k === '--title') args.title = argv[++i];
  }
  return args;
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSlug(str, maxLen = 48) {
  return String(str || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen) || 'item';
}

function extFromContentType(ct, filePath) {
  const lower = String(ct || '').toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  if (lower.includes('webp')) return '.webp';
  const ext = filePath ? path.extname(filePath).toLowerCase() : '';
  return ext || '.png';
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

function extractTags(spec, testObj, specTitle) {
  const tagSet = new Set();
  if (Array.isArray(spec.tags)) {
    for (const raw of spec.tags) {
      const norm = String(raw || '').trim().toLowerCase();
      if (norm) tagSet.add(norm.startsWith('@') ? norm : `@${norm}`);
    }
  }
  const matches = String(specTitle || '').match(/@[a-z0-9_-]+/gi) || [];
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

function classifyTest(t) {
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
  if (t.status === 'flaky') {
    return 'flaky';
  }
  if (t.status === 'expected') {
    return 'passed';
  }
  if (t.status === 'unexpected') {
    return 'failed';
  }
  if (hasMismatchAttempt && lastMatchesExpected) {
    return 'flaky';
  }
  if (lastResult && lastResult.status !== expected) {
    return 'failed';
  }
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

function analyzeReport(reportPath, data, fileMtimeIso) {
  const rootSuites = Array.isArray(data.suites) ? data.suites : [];
  const allTests = [];
  for (const s of rootSuites) {
    collectTests(s, [], allTests);
  }

  const globalErrors = Array.isArray(data.errors) ? data.errors.map(formatError) : [];
  const counts = { total: allTests.length, passed: 0, failed: 0, flaky: 0, skipped: 0 };
  const tierOrder = ['@smoke', '@critical', '@regression', 'untagged'];
  const tiers = Object.fromEntries(
    tierOrder.map((k) => [k, { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 }]),
  );

  const scenarios = [];
  const failedItems = [];
  const flakyItems = [];
  const quarantinedItems = [];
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
      quarantinedItems.push({
        title: t.title,
        fileLoc: t.fileLoc,
        kind,
        note: t.quarantineNote || '(missing issue/expires annotation)',
      });
    }
    if (t.expectedStatus === 'failed' && kind === 'passed') {
      expectedFailItems.push({ title: t.title, fileLoc: t.fileLoc });
    }

    if (kind === 'failed') {
      let errors = extractErrorsFromResult(lastResult);
      if (errors.length === 0) errors = t.results.flatMap(extractErrorsFromResult);
      if (errors.length === 0 && t.expectedStatus === 'failed' && lastResult && lastResult.status === 'passed') {
        errors = ['Expected test to fail (test.fail()), but it passed unexpectedly.'];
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
    }
  }

  let canonicalStatus = 'Clean Pass';
  let statusReason = '0 hard failures, 0 global errors, 0 flaky tests.';
  if (globalErrors.length > 0) {
    canonicalStatus = 'Fail';
    statusReason = `${globalErrors.length} top-level global/setup error(s) detected.`;
  } else if (counts.total === 0) {
    canonicalStatus = 'Fail';
    statusReason = '0 tests executed (Exit-0 Guard violation — check tag/grep filter or runner config).';
  } else if (counts.failed > 0) {
    canonicalStatus = 'Fail';
    statusReason = `${counts.failed} hard test failure(s) remain.`;
  } else if (counts.flaky > 0) {
    canonicalStatus = 'Pass with Findings';
    statusReason = `${counts.flaky} flaky test(s) passed only on retry (core/00 §6 C6).`;
  }

  const stats = data && data.stats && typeof data.stats === 'object' ? data.stats : {};

  return {
    sourceFile: path.basename(reportPath),
    sourceDir: path.dirname(reportPath),
    runStarted: stats.startTime || 'unknown',
    duration: formatDuration(stats.duration),
    fileModified: fileMtimeIso,
    profile: extractProfile(data),
    canonicalStatus,
    statusReason,
    counts,
    tiers,
    tierOrder,
    globalErrors,
    scenarios,
    failedItems,
    flakyItems,
    quarantinedItems,
    expectedFailItems,
    totalImages,
  };
}

function materializeEvidence(summary, htmlPath, evidenceDir) {
  const htmlDir = path.dirname(htmlPath);
  let extracted = 0;
  let seq = 1;

  for (const sc of summary.scenarios) {
    sc.evidenceLinks = [];
    for (const img of sc.images) {
      const ext = extFromContentType(img.contentType, img.path);
      const fileName = `${String(seq).padStart(2, '0')}-${sanitizeSlug(sc.shortTitle, 32)}-${sanitizeSlug(img.name, 24)}${ext}`;
      const destPath = path.join(evidenceDir, fileName);

      let written = false;
      if (img.body) {
        fs.mkdirSync(evidenceDir, { recursive: true });
        fs.writeFileSync(destPath, Buffer.from(img.body, 'base64'));
        written = true;
      } else if (img.path) {
        const candidates = [
          path.resolve(img.path),
          path.resolve(summary.sourceDir, img.path),
        ];
        const existing = candidates.find((p) => fs.existsSync(p));
        if (existing) {
          fs.mkdirSync(evidenceDir, { recursive: true });
          fs.copyFileSync(existing, destPath);
          written = true;
        }
      }

      if (written) {
        const rel = path.relative(htmlDir, destPath).replace(/\\/g, '/');
        sc.evidenceLinks.push({ label: img.name, relPath: rel });
        extracted++;
        seq++;
      }
    }
  }
  return extracted;
}

function buildMarkdownReport(summary, customTitle) {
  const p = summary.profile;
  const profileLine = p
    ? `Profile: headless=${p.headless} | viewport=${p.viewport} | tz=${p.timezone} | locale=${p.locale}`
    : null;

  const lines = [
    ...(profileLine ? [profileLine, ''] : []),
    `# ${customTitle || 'Playwright JSON Triage Summary'}`,
    '',
    `- **Status:** \`${summary.canonicalStatus}\` — ${summary.statusReason}`,
    `- **Source:** \`${summary.sourceFile}\` | **Run Started:** \`${summary.runStarted}\` | **File Modified:** \`${summary.fileModified}\` | **Duration:** \`${summary.duration}\``,
    `- **Counts:** Total: ${summary.counts.total} | Passed: ${summary.counts.passed} | Failed: ${summary.counts.failed} | Flaky: ${summary.counts.flaky} | Skipped: ${summary.counts.skipped} | Global Errors: ${summary.globalErrors.length} | Image Evidence: ${summary.totalImages}`,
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

  if (summary.counts.total === 0 && summary.globalErrors.length === 0) {
    lines.push('**WARNING:** 0 tests executed. Treat this run as `Fail` (Exit-0 Guard per `core/02` §6).', '');
    return lines.join('\n');
  }

  if (summary.failedItems.length === 0 && summary.flakyItems.length === 0 && summary.globalErrors.length === 0) {
    lines.push('0 failed, 0 flaky, and 0 global errors.');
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
        `- **Location:** \`${item.fileLoc}\` | **Project:** \`${item.projectName}\` | **Tier:** \`${item.tier}\` | **Attempts:** ${item.attempts} (passed on retry)`,
      );
      item.errors.forEach((errText, eIdx) => {
        lines.push(`- **Initial Failure ${eIdx + 1}:**`, '```text', errText, '```');
      });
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

function buildHtmlReport(summary, customTitle, meta = null) {
  const title = customTitle || (meta && meta.reportTitle) || 'QA Test Execution Report';
  const badgeClass =
    summary.canonicalStatus === 'Clean Pass'
      ? 'badge-pass'
      : summary.canonicalStatus === 'Pass with Findings'
        ? 'badge-warn'
        : 'badge-fail';
  const p = summary.profile || { headless: 'unknown', viewport: 'unknown', timezone: 'unknown', locale: 'unknown' };
  const activeTiers = summary.tierOrder.filter((k) => summary.tiers[k].total > 0);

  const tierRows = activeTiers
    .map((tier) => {
      const c = summary.tiers[tier];
      const rate = c.total > 0 ? `${Math.round((c.passed / c.total) * 100)}%` : '0%';
      return `<tr><td><code>${escapeHtml(tier)}</code></td><td>${c.total}</td><td>${c.passed}</td><td>${c.failed}</td><td>${c.flaky}</td><td>${c.skipped}</td><td>${rate}</td></tr>`;
    })
    .join('\n');

  const execSummaryHtml = meta
    ? `<section class="card">
        <h2>1. Executive Summary &amp; Scope</h2>
        ${meta.release || meta.targetEnv || meta.buildCommit ? `<p class="meta">Release: <strong>${escapeHtml(meta.release || 'N/A')}</strong> · Target Env: <code>${escapeHtml(meta.targetEnv || 'N/A')}</code> · Build/Commit: <code>${escapeHtml(meta.buildCommit || 'N/A')}</code>${meta.recommendation ? ` · Recommendation: <strong>${escapeHtml(meta.recommendation)}</strong>` : ''}</p>` : ''}
        ${meta.executiveSummary ? `<p>${escapeHtml(meta.executiveSummary)}</p>` : ''}
        ${Array.isArray(meta.inScope) && meta.inScope.length ? `<p class="meta"><strong>In-Scope:</strong> ${meta.inScope.map(escapeHtml).join(', ')}</p>` : ''}
        ${Array.isArray(meta.outOfScope) && meta.outOfScope.length ? `<p class="meta"><strong>Out-of-Scope:</strong> ${meta.outOfScope.map(escapeHtml).join(', ')}</p>` : ''}
      </section>`
    : '';

  const defects = meta && Array.isArray(meta.defects) ? meta.defects : [];
  const openBlockers = defects.filter(
    (d) =>
      String(d.classification || '').toLowerCase() === 'confirmed defect' &&
      /^s[12]$/i.test(String(d.severity || '')),
  ).length;
  const blockingFails = summary.tiers['@smoke'].failed + summary.tiers['@critical'].failed;

  const exitCriteriaHtml = meta
    ? `<section class="card">
        <h2>2. Exit Criteria Evaluation (ISTQB CTFL v4.0 §5.3.2)</h2>
        <table>
          <thead><tr><th>Exit Criterion</th><th>Target</th><th>Observed</th><th>Result</th></tr></thead>
          <tbody>
            <tr><td>Blocking tiers (<code>@smoke</code> / <code>@critical</code>) hard failures</td><td>0</td><td>${blockingFails}</td><td>${blockingFails === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-fail">Fail</span>'}</td></tr>
            <tr><td>Global / setup errors &amp; 0-test guard</td><td>0 errors, &gt; 0 tests</td><td>${summary.globalErrors.length} errors, ${summary.counts.total} tests</td><td>${summary.globalErrors.length === 0 && summary.counts.total > 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-fail">Fail</span>'}</td></tr>
            <tr><td>Flaky / retry-only findings</td><td>0 unreviewed</td><td>${summary.counts.flaky} flaky</td><td>${summary.counts.flaky === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-warn">Findings</span>'}</td></tr>
            <tr><td>Open <code>S1</code> / <code>S2</code> Confirmed Defects</td><td>0 blockers</td><td>${openBlockers}</td><td>${openBlockers === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-fail">Fail</span>'}</td></tr>
            <tr><td>Quarantined tests (<code>@quarantine</code>)</td><td>0 expired</td><td>${summary.quarantinedItems.length} active</td><td>${summary.quarantinedItems.length === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-warn">Review</span>'}</td></tr>
          </tbody>
        </table>
      </section>`
    : '';

  const scenariosWithEvidence = summary.scenarios.filter((s) => Array.isArray(s.evidenceLinks) && s.evidenceLinks.length > 0);
  const evidenceGalleryHtml =
    scenariosWithEvidence.length > 0
      ? `<section class="card">
          <h2>Scenario Results &amp; Visual Evidence (${scenariosWithEvidence.length})</h2>
          ${scenariosWithEvidence
            .map((sc, idx) => {
              const pill =
                sc.kind === 'passed'
                  ? '<span class="pill-pass">PASS</span>'
                  : sc.kind === 'flaky'
                    ? '<span class="pill-warn">FLAKY</span>'
                    : sc.kind === 'skipped'
                      ? '<span class="pill-muted">SKIP</span>'
                      : '<span class="pill-fail">FAIL</span>';
              const figs = sc.evidenceLinks
                .map(
                  (ev) =>
                    `<figure><a href="${escapeHtml(ev.relPath)}" target="_blank"><img src="${escapeHtml(ev.relPath)}" alt="${escapeHtml(ev.label)}" loading="lazy" /></a><figcaption>${escapeHtml(ev.label)}</figcaption></figure>`,
                )
                .join('');
              return `<div class="ev-card">
                <div class="ev-head"><strong>${idx + 1}. ${escapeHtml(sc.shortTitle)}</strong> ${pill} <code>${escapeHtml(sc.tier)}</code> <span class="meta">${escapeHtml(sc.duration)}</span></div>
                <div class="ev-grid">${figs}</div>
              </div>`;
            })
            .join('')}
        </section>`
      : '';

  const globalErrHtml =
    summary.globalErrors.length > 0
      ? `<section class="card"><h2>Global / Setup Errors (${summary.globalErrors.length})</h2>${summary.globalErrors
          .map((e, i) => `<div class="issue"><h3>Global Error ${i + 1}</h3><pre>${escapeHtml(e)}</pre></div>`)
          .join('')}</section>`
      : '';

  const failedHtml =
    summary.failedItems.length > 0
      ? `<section class="card"><h2>Failed Tests (${summary.failedItems.length})</h2>${summary.failedItems
          .map(
            (item, i) =>
              `<div class="issue"><h3>${i + 1}. ${escapeHtml(item.title)}</h3><p class="meta">Location: <code>${escapeHtml(item.fileLoc)}</code> · Project: <code>${escapeHtml(item.projectName)}</code> · Tier: <code>${escapeHtml(item.tier)}</code> · Attempts: ${item.attempts}</p>${item.errors.map((e) => `<pre>${escapeHtml(e)}</pre>`).join('')}</div>`,
          )
          .join('')}</section>`
      : '';

  const flakyHtml =
    summary.flakyItems.length > 0
      ? `<section class="card"><h2>Flaky Tests (${summary.flakyItems.length})</h2>${summary.flakyItems
          .map(
            (item, i) =>
              `<div class="issue warn-box"><h3>${i + 1}. ${escapeHtml(item.title)}</h3><p class="meta">Location: <code>${escapeHtml(item.fileLoc)}</code> · Tier: <code>${escapeHtml(item.tier)}</code> · Passed on retry (${item.attempts} attempts)</p>${item.errors.map((e) => `<pre>${escapeHtml(e)}</pre>`).join('')}</div>`,
          )
          .join('')}</section>`
      : '';

  const canFailList = meta && Array.isArray(meta.canFailProof) ? meta.canFailProof : [];
  const devItems = [
    ...summary.quarantinedItems.map(
      (q) => `<li><code>@quarantine</code> (${escapeHtml(q.kind)}) <strong>${escapeHtml(q.title)}</strong> — ${escapeHtml(q.note)}</li>`,
    ),
    ...summary.expectedFailItems.map(
      (ef) => `<li><code>test.fail()</code> (expected failure) <strong>${escapeHtml(ef.title)}</strong></li>`,
    ),
    ...canFailList.map((cf) => `<li><code>Can-Fail Proof</code> — ${escapeHtml(cf)}</li>`),
  ];
  const devHtml =
    devItems.length > 0 ? `<section class="card"><h2>Deviations &amp; Can-Fail Proof</h2><ul>${devItems.join('')}</ul></section>` : '';

  const risks = meta && Array.isArray(meta.residualRisks) ? meta.residualRisks : [];
  const defectsRisksHtml =
    defects.length > 0 || risks.length > 0
      ? `<section class="card">
          <h2>Unresolved Defects &amp; Residual Risks</h2>
          ${
            defects.length > 0
              ? `<table><thead><tr><th>Ref / ID</th><th>Classification</th><th>Severity</th><th>Business Impact</th><th>Status</th></tr></thead><tbody>${defects
                  .map(
                    (d) =>
                      `<tr><td><code>${escapeHtml(d.id)}</code></td><td>${escapeHtml(d.classification)}</td><td><strong>${escapeHtml(d.severity)}</strong></td><td>${escapeHtml(d.impact)}</td><td>${escapeHtml(d.status)}</td></tr>`,
                  )
                  .join('')}</tbody></table>`
              : ''
          }
          ${risks.length > 0 ? `<h3>Residual Risks</h3><ul>${risks.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>` : ''}
        </section>`
      : '';

  const lessonHtml =
    meta && meta.lessonLearned
      ? `<section class="card"><h2>Lesson Learned (core/03)</h2><p>${escapeHtml(meta.lessonLearned)}</p></section>`
      : '';

  const signOffHtml =
    meta && meta.signOff && typeof meta.signOff === 'object'
      ? `<section class="card">
          <h2>UAT &amp; Release Sign-Off</h2>
          <table>
            <thead><tr><th>Role</th><th>Approver / Date</th><th>Signature / Notes</th></tr></thead>
            <tbody>
              <tr><td>QA Lead</td><td>${escapeHtml(meta.signOff.qaLead || '________________')}</td><td>________________</td></tr>
              <tr><td>Product Owner / Business</td><td>${escapeHtml(meta.signOff.productOwner || '________________')}</td><td>________________</td></tr>
              <tr><td>Tech Lead</td><td>${escapeHtml(meta.signOff.techLead || '________________')}</td><td>________________</td></tr>
            </tbody>
          </table>
        </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  :root { --bg:#f8fafc; --card:#ffffff; --text:#0f172a; --muted:#475569; --border:#e2e8f0; --pass:#15803d; --pass-bg:#dcfce7; --warn:#b45309; --warn-bg:#fef3c7; --fail:#b91c1c; --fail-bg:#fee2e2; }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:var(--bg); color:var(--text); line-height:1.5; }
  .wrap { max-width: 980px; margin: 0 auto; }
  header { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; margin-bottom:20px; border-bottom:2px solid var(--border); padding-bottom:14px; }
  h1 { margin:0 0 6px; font-size:22px; }
  h2 { margin:0 0 12px; font-size:16px; }
  h3 { margin:12px 0 6px; font-size:14px; }
  .meta { color:var(--muted); font-size:13px; margin:4px 0; }
  .badge { display:inline-block; padding:4px 12px; border-radius:999px; font-weight:700; font-size:13px; }
  .badge-pass, .pill-pass { background:var(--pass-bg); color:var(--pass); }
  .badge-warn, .pill-warn { background:var(--warn-bg); color:var(--warn); }
  .badge-fail, .pill-fail { background:var(--fail-bg); color:var(--fail); }
  .pill-muted { background:#e2e8f0; color:#334155; }
  .pill-pass, .pill-warn, .pill-fail, .pill-muted { display:inline-block; padding:2px 8px; border-radius:999px; font-weight:600; font-size:11px; }
  .print-btn { padding:8px 14px; border:1px solid var(--border); border-radius:6px; background:var(--card); cursor:pointer; font-size:13px; font-weight:600; white-space:nowrap; }
  .grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap:10px; margin-bottom:16px; }
  .kpi { background:var(--card); border:1px solid var(--border); border-radius:8px; padding:12px; text-align:center; }
  .kpi .num { font-size:22px; font-weight:700; }
  .kpi .lbl { font-size:12px; color:var(--muted); text-transform:uppercase; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:8px; padding:16px; margin-bottom:16px; }
  table { width:100%; border-collapse:collapse; font-size:13px; margin-bottom:8px; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--border); }
  th { background:#f1f5f9; font-weight:600; }
  .issue { border-left:4px solid var(--fail); padding:8px 12px; margin-bottom:12px; background:#fff5f5; border-radius:4px; page-break-inside:avoid; }
  .warn-box { border-left-color:var(--warn); background:#fffbeb; }
  .ev-card { border:1px solid var(--border); border-radius:6px; padding:12px; margin-bottom:12px; page-break-inside:avoid; }
  .ev-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px; }
  .ev-grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap:10px; }
  figure { margin:0; border:1px solid var(--border); border-radius:6px; overflow:hidden; background:#f8fafc; }
  figure img { display:block; width:100%; height:auto; max-height:360px; object-fit:contain; background:#fff; }
  figcaption { padding:6px 8px; font-size:12px; color:var(--muted); border-top:1px solid var(--border); }
  pre { margin:6px 0 0; padding:10px; background:#0f172a; color:#f8fafc; border-radius:6px; font-size:12px; overflow-x:auto; white-space:pre-wrap; word-break:break-word; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:12px; }
  @page { size: A4; margin: 14mm; }
  @media print {
    body { background:#fff; padding:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    .print-btn { display:none; }
    .card { box-shadow:none; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>${escapeHtml(title)}</h1>
      <div><span class="badge ${badgeClass}">${escapeHtml(summary.canonicalStatus)}</span> <span class="meta">${escapeHtml(summary.statusReason)}</span></div>
      <p class="meta">Source: <code>${escapeHtml(summary.sourceFile)}</code> · Started: <code>${escapeHtml(summary.runStarted)}</code> · Modified: <code>${escapeHtml(summary.fileModified)}</code> · Duration: <code>${escapeHtml(summary.duration)}</code></p>
      <p class="meta">Profile: headless=${escapeHtml(p.headless)} · viewport=${escapeHtml(p.viewport)} · tz=${escapeHtml(p.timezone)} · locale=${escapeHtml(p.locale)}</p>
    </div>
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </header>

  <section class="grid">
    <div class="kpi"><div class="num">${summary.counts.total}</div><div class="lbl">Total</div></div>
    <div class="kpi"><div class="num" style="color:var(--pass)">${summary.counts.passed}</div><div class="lbl">Passed</div></div>
    <div class="kpi"><div class="num" style="color:var(--fail)">${summary.counts.failed}</div><div class="lbl">Failed</div></div>
    <div class="kpi"><div class="num" style="color:var(--warn)">${summary.counts.flaky}</div><div class="lbl">Flaky</div></div>
    <div class="kpi"><div class="num">${summary.counts.skipped}</div><div class="lbl">Skipped</div></div>
    <div class="kpi"><div class="num" style="color:var(--fail)">${summary.globalErrors.length}</div><div class="lbl">Global Err</div></div>
  </section>

  ${execSummaryHtml}
  ${exitCriteriaHtml}
  ${activeTiers.length > 0 ? `<section class="card"><h2>Test Measures by Tier</h2><table><thead><tr><th>Tier</th><th>Total</th><th>Passed</th><th>Failed</th><th>Flaky</th><th>Skipped</th><th>Pass Rate</th></tr></thead><tbody>${tierRows}</tbody></table></section>` : ''}
  ${evidenceGalleryHtml}
  ${globalErrHtml}
  ${failedHtml}
  ${flakyHtml}
  ${devHtml}
  ${defectsRisksHtml}
  ${lessonHtml}
  ${signOffHtml}
</div>
</body>
</html>
`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.file) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const resolvedFile = path.resolve(args.file);
  if (!fs.existsSync(resolvedFile)) {
    console.error(`[ERROR] JSON report not found: ${resolvedFile}`);
    process.exit(1);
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

  const stat = fs.statSync(resolvedFile);
  const raw = fs.readFileSync(resolvedFile, 'utf8').replace(/^\uFEFF/, '');
  const data = JSON.parse(raw);

  const summary = analyzeReport(resolvedFile, data, stat.mtime.toISOString());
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
  process.stdout.write(md);
}

main();
