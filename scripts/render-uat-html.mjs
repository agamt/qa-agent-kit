/**
 * Printable UAT / ISTQB HTML & Evidence Extractor (Zero External Dependencies)
 *
 * Extracted from parse-playwright-json.mjs to keep the CI failure parser lean
 * while supporting stakeholder-ready HTML/PDF reports with masked screenshots.
 */

import fs from 'node:fs';
import path from 'node:path';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSlug(str, maxLen = 48) {
  return (
    String(str || 'item')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, maxLen) || 'item'
  );
}

export function extFromContentType(ct, filePath) {
  const lower = String(ct || '').toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  if (lower.includes('webp')) return '.webp';
  const ext = filePath ? path.extname(filePath).toLowerCase() : '';
  return ext || '.png';
}

export function materializeEvidence(summary, htmlPath, evidenceDir) {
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
        const rawRel = path.relative(htmlDir, destPath).replace(/\\/g, '/');
        const rel = rawRel.startsWith('.') ? rawRel : `./${rawRel}`;
        sc.evidenceLinks.push({ label: img.name, relPath: rel });
        extracted++;
        seq++;
      }
    }
  }
  return extracted;
}

export function buildHtmlReport(summary, customTitle, meta = null) {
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
  const qViolations = Array.isArray(summary.quarantineViolations) ? summary.quarantineViolations : [];
  const softFindings = Array.isArray(summary.softFindingItems) ? summary.softFindingItems : [];

  const exitCriteriaHtml = meta
    ? `<section class="card">
        <h2>2. Exit Criteria Evaluation (ISTQB CTFL v4.0 §5.3.2)</h2>
        <table>
          <thead><tr><th>Exit Criterion</th><th>Target</th><th>Observed</th><th>Result</th></tr></thead>
          <tbody>
            <tr><td>Blocking tiers (<code>@smoke</code> / <code>@critical</code>) hard failures</td><td>0</td><td>${blockingFails}</td><td>${blockingFails === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-fail">Fail</span>'}</td></tr>
            <tr><td>Global / setup errors &amp; 0-test guard</td><td>0 errors, &gt; 0 tests</td><td>${summary.globalErrors.length} errors, ${summary.counts.total} tests</td><td>${summary.globalErrors.length === 0 && summary.counts.total > 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-fail">Fail</span>'}</td></tr>
            <tr><td>Soft-assert &amp; flaky findings</td><td>0 unreviewed</td><td>${summary.counts.flaky} flaky, ${softFindings.length} soft</td><td>${summary.counts.flaky === 0 && softFindings.length === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-warn">Findings</span>'}</td></tr>
            <tr><td>Open <code>S1</code> / <code>S2</code> Confirmed Defects</td><td>0 blockers</td><td>${openBlockers}</td><td>${openBlockers === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-fail">Fail</span>'}</td></tr>
            <tr><td>Quarantined tests (<code>@quarantine</code>)</td><td>0 violations</td><td>${qViolations.length} violation(s), ${summary.quarantinedItems.length} active</td><td>${qViolations.length > 0 ? '<span class="pill-fail">Fail</span>' : summary.quarantinedItems.length === 0 ? '<span class="pill-pass">Pass</span>' : '<span class="pill-warn">Governed</span>'}</td></tr>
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

  const softHtml =
    softFindings.length > 0
      ? `<section class="card"><h2>Soft-Assert / Non-Blocking Findings (${softFindings.length})</h2>${softFindings
          .map(
            (item, i) =>
              `<div class="issue warn-box"><h3>${i + 1}. ${escapeHtml(item.title)}</h3><p class="meta">Location: <code>${escapeHtml(item.fileLoc)}</code> · Tier: <code>${escapeHtml(item.tier)}</code></p>${item.findings.map((f) => `<pre>${escapeHtml(f)}</pre>`).join('')}</div>`,
          )
          .join('')}</section>`
      : '';

  const qViolationsHtml =
    qViolations.length > 0
      ? `<section class="card"><h2>Quarantine Governance Violations (${qViolations.length})</h2>${qViolations
          .map(
            (v, i) =>
              `<div class="issue"><h3>${i + 1}. ${escapeHtml(v.title)}</h3><p class="meta">Location: <code>${escapeHtml(v.fileLoc)}</code> · Reason: <strong>${escapeHtml(v.reason)}</strong></p>${v.note ? `<pre>${escapeHtml(v.note)}</pre>` : ''}</div>`,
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
  ${qViolationsHtml}
  ${failedHtml}
  ${flakyHtml}
  ${softHtml}
  ${devHtml}
  ${defectsRisksHtml}
  ${lessonHtml}
  ${signOffHtml}
</div>
</body>
</html>
`;
}
