#!/usr/bin/env node
/**
 * Token-Lean Playwright Test JSON Report Parser (Zero Extra Dependencies)
 *
 * Parses `@playwright/test --reporter=json` output into a compact Markdown triage summary
 * without loading multi-megabyte JSON or raw screenshots into LLM context.
 *
 * Correctly handles:
 *   - Passed, Failed, Flaky (retries), and Skipped tests
 *   - Multiple `expect.soft(...)` errors via `result.errors[]`
 *   - ANSI color stripping and concise stack excerpts
 */

import fs from 'node:fs';
import path from 'node:path';

function printHelp() {
  console.log(`Usage:
  node parse-playwright-json.mjs --file <results.json> [--save <out.md>]

Options:
  --file <path>   Path to Playwright JSON reporter output (required)
  --save <path>   Optional Markdown output file path
  --help          Show this help message`);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--file') args.file = argv[++i];
    else if (k === '--save') args.save = argv[++i];
  }
  return args;
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function formatError(errObj) {
  if (!errObj) return 'Unknown error';
  const rawMsg = stripAnsi(errObj.message || errObj.value || String(errObj)).trim();
  const lines = rawMsg.split(/\r?\n/).map((l) => l.trimEnd());
  const compact = lines.slice(0, 8).join('\n');
  const loc = errObj.location ? ` (${errObj.location.file}:${errObj.location.line}:${errObj.location.column})` : '';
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
        acc.push({
          title: specTitle,
          fileLoc,
          projectName: testObj.projectName || 'default',
          status: testObj.status || 'unknown',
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
  const hasFailedAttempt = results.some((r) => r.status === 'failed' || r.status === 'timedOut' || r.status === 'interrupted');
  const lastResult = results[results.length - 1];
  const lastPassed = lastResult && lastResult.status === 'passed';

  if (t.status === 'skipped' || (lastResult && lastResult.status === 'skipped' && !hasFailedAttempt)) {
    return 'skipped';
  }
  if (t.status === 'flaky' || (hasFailedAttempt && lastPassed)) {
    return 'flaky';
  }
  if (t.status === 'unexpected' || (lastResult && lastResult.status !== 'passed')) {
    return 'failed';
  }
  return 'passed';
}

function extractProfileLine(data) {
  const cfg = data && data.config;
  if (!cfg || typeof cfg !== 'object') return null;
  const proj =
    (Array.isArray(cfg.filteredProjects) && cfg.filteredProjects[0]) ||
    (Array.isArray(cfg.projects) && cfg.projects[0]);
  const use = proj && proj.use;
  if (!use || typeof use !== 'object') return null;
  const headless = use.headless !== undefined ? String(use.headless) : 'unknown';
  const vp =
    use.viewport && use.viewport.width && use.viewport.height
      ? `${use.viewport.width}x${use.viewport.height}`
      : 'unknown';
  const tz = use.timezoneId || 'unknown';
  const locale = use.locale || 'unknown';
  return `Profile: headless=${headless} | viewport=${vp} | tz=${tz} | locale=${locale}`;
}

function buildMarkdownReport(reportPath, tests, profileLine = null) {
  const counts = { total: tests.length, passed: 0, failed: 0, flaky: 0, skipped: 0 };
  const failedItems = [];
  const flakyItems = [];

  for (const t of tests) {
    const kind = classifyTest(t);
    counts[kind]++;

    if (kind === 'failed') {
      const lastResult = t.results[t.results.length - 1];
      const errors = extractErrorsFromResult(lastResult);
      failedItems.push({
        ...t,
        attempts: t.results.length,
        errors: errors.length > 0 ? errors : t.results.flatMap(extractErrorsFromResult),
      });
    } else if (kind === 'flaky') {
      const failedAttempts = t.results.filter((r) => r.status !== 'passed');
      const errors = failedAttempts.flatMap(extractErrorsFromResult);
      flakyItems.push({
        ...t,
        attempts: t.results.length,
        errors,
      });
    }
  }

  const lines = [
    ...(profileLine ? [profileLine, ``] : []),
    `# Playwright JSON Triage Summary`,
    ``,
    `- **Source:** \`${path.basename(reportPath)}\``,
    `- **Counts:** Total: ${counts.total} | Passed: ${counts.passed} | Failed: ${counts.failed} | Flaky: ${counts.flaky} | Skipped: ${counts.skipped}`,
    ``,
  ];

  if (failedItems.length === 0 && flakyItems.length === 0) {
    lines.push(`0 failed and 0 flaky tests.`);
    return lines.join('\n') + '\n';
  }

  if (failedItems.length > 0) {
    lines.push(`## Failed Tests (${failedItems.length})`, ``);
    failedItems.forEach((item, idx) => {
      lines.push(
        `### ${idx + 1}. ${item.title}`,
        `- **Location:** \`${item.fileLoc}\` | **Project:** \`${item.projectName}\` | **Attempts:** ${item.attempts} | **Errors:** ${item.errors.length}`
      );
      item.errors.forEach((errText, eIdx) => {
        lines.push(`- **Error ${eIdx + 1}:**`, '```text', errText, '```');
      });
      lines.push(``);
    });
  }

  if (flakyItems.length > 0) {
    lines.push(`## Flaky Tests (${flakyItems.length})`, ``);
    flakyItems.forEach((item, idx) => {
      lines.push(
        `### ${idx + 1}. ${item.title}`,
        `- **Location:** \`${item.fileLoc}\` | **Project:** \`${item.projectName}\` | **Attempts:** ${item.attempts} (passed on retry)`
      );
      item.errors.forEach((errText, eIdx) => {
        lines.push(`- **Initial Failure ${eIdx + 1}:**`, '```text', errText, '```');
      });
      lines.push(``);
    });
  }

  return lines.join('\n') + '\n';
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

  const raw = fs.readFileSync(resolvedFile, 'utf8').replace(/^\uFEFF/, '');
  const data = JSON.parse(raw);

  const rootSuites = Array.isArray(data.suites) ? data.suites : [];
  const allTests = [];
  for (const s of rootSuites) {
    collectTests(s, [], allTests);
  }

  const profileLine = extractProfileLine(data);
  const md = buildMarkdownReport(resolvedFile, allTests, profileLine);
  if (args.save) {
    const savePath = path.resolve(args.save);
    fs.mkdirSync(path.dirname(savePath), { recursive: true });
    fs.writeFileSync(savePath, md, 'utf8');
    console.log(`Saved triage Markdown to ${savePath}`);
  }
  process.stdout.write(md);
}

main();
