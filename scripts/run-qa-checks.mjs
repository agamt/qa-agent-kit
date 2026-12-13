#!/usr/bin/env node
/**
 * Batched QA Checks Runner with Folded Failure Output (Zero External Dependencies)
 *
 * Runs static checks, forbidden-pattern scans (--check-forbidden), and
 * Scenario ID traceability checks (--check-traceability) in a single command.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ANSI_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;

export function parseArgs(argv) {
  const args = {
    cwd: process.cwd(),
    failFast: false,
    maxBytes: 8800,
    commands: [],
    checkForbidden: false,
    checkTraceability: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--fail-fast') args.failFast = true;
    else if (k === '--check-forbidden') args.checkForbidden = true;
    else if (k === '--check-traceability') args.checkTraceability = true;
    else if (k === '--cwd' && argv[i + 1]) args.cwd = path.resolve(argv[++i]);
    else if (k === '--max-bytes' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 1000) args.maxBytes = Math.trunc(n);
    } else if (k === '--cmd' && argv[i + 1]) {
      args.commands.push(argv[++i]);
    } else if (!k.startsWith('--')) {
      args.commands.push(k);
    }
  }
  return args;
}

export function cleanOutput(raw) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const parts = line.split('\r');
      return parts[parts.length - 1].replace(ANSI_RE, '').trimEnd();
    })
    .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
    .join('\n')
    .trim();
}

export function foldHeadTail(text, maxChars = 2400) {
  if (!text || text.length <= maxChars) return text;
  const headLen = Math.floor(maxChars * 0.45);
  const tailLen = Math.floor(maxChars * 0.45);
  const omitted = text.length - headLen - tailLen;
  return `${text.slice(0, headLen)}\n... [folded ${omitted} chars] ...\n${text.slice(text.length - tailLen)}`;
}

function trimTotalBytes(text, maxBytes) {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  const suffix = '\n... [output capped to inline budget]';
  const cut = Math.max(0, maxBytes - Buffer.byteLength(suffix, 'utf8'));
  return buf.subarray(0, cut).toString('utf8').replace(/\uFFFD+$/, '') + suffix;
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'reports',
  'playwright-report',
  'test-results',
  'qa-agent-kit',
  '.agents',
  'scenarios',
  'docs',
]);

const CODE_FORBIDDEN_RULES = [
  {
    name: 'fixed-sleep',
    re: /\bwaitForTimeout\s*\(|\btime\.sleep\s*\(|\bThread\.sleep\s*\(|\bcy\.wait\s*\(\s*\d+|\bnew\s+Promise\s*\([^)]*setTimeout/,
  },
  { name: 'force-interaction', re: /\bforce\s*:\s*true\b/ },
  { name: 'debug-or-only-leftover', re: /\.(?:only|pause)\s*\(/ },
  { name: 'untracked-skip', re: /\b(?:test|it|describe)\.(?:skip|fixme)\s*\(|\b(?:xit|xdescribe)\s*\(/ },
  {
    name: 'empty-catch',
    re: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\.catch\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/,
  },
];

const FEATURE_FORBIDDEN_RULES = [
  { name: 'debug-or-only-leftover', re: /^\s*@only\b/i },
  { name: 'untracked-skip', re: /^\s*@(?:ignore|skip|wip|todo)\b/i },
];

export function isTargetTestFile(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  const base = path.posix.basename(norm);
  if (!/\.(?:[cm]?[jt]sx?|py|java|kt|cs|go|rb|feature)$/i.test(base)) return false;
  return (
    /(?:^|\/)(?:tests?|e2e|playwright|bdd|cypress|pages|fixtures|steps|support|features)\//i.test(norm) ||
    /\.(?:spec|test)\.[^.]+$/i.test(base) ||
    /^test_.*\.py$/i.test(base) ||
    /_test\.(?:py|go)$/i.test(base) ||
    /Test\.(?:java|kt|cs)$/i.test(base)
  );
}

function walkTestFiles(rootDir) {
  const files = [];
  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const full = path.join(dir, entry.name);
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (isTargetTestFile(rel)) files.push({ full, rel });
      }
    }
  }
  walk(rootDir);
  return files;
}

export function scanForbidden(rootDir) {
  const hits = [];
  let suppressed = 0;
  for (const { full, rel } of walkTestFiles(rootDir)) {
    const isFeature = /\.feature$/i.test(rel);
    const rules = isFeature ? FEATURE_FORBIDDEN_RULES : CODE_FORBIDDEN_RULES;
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (!isFeature && (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*'))) continue;
      if (isFeature && trimmed.startsWith('#')) continue;

      const hasAllow = /\bqa-kit-allow:\s*[A-Za-z0-9_.-]{3,}/i.test(line);
      for (const rule of rules) {
        if (rule.re.test(line)) {
          if (hasAllow && rule.name !== 'debug-or-only-leftover') {
            suppressed++;
            continue;
          }
          hits.push(`${rel}:${idx + 1}: [${rule.name}] ${trimmed.slice(0, 100)}`);
        }
      }
    }
  }
  hits.suppressed = suppressed;
  return hits;
}

function stripCommentLines(text, isFeature) {
  return String(text || '')
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      if (!t) return false;
      if (isFeature) return !t.startsWith('#');
      return !t.startsWith('//') && !t.startsWith('#') && !t.startsWith('*');
    })
    .join('\n');
}

function isExecutableSpecOrFeature(relPath) {
  const base = path.posix.basename(relPath.replace(/\\/g, '/'));
  return (
    /\.(?:spec|test)\.[^.]+$/i.test(base) ||
    /\.feature$/i.test(base) ||
    /^test_.*\.py$/i.test(base) ||
    /_test\.(?:py|go)$/i.test(base) ||
    /Test\.(?:java|kt|cs)$/i.test(base)
  );
}

export function scanTraceability(rootDir) {
  const rootWaveHits = [];
  try {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (entry.isFile() && /^wave\d*[-_].*(?:plan|scenario|spec|test).*\.md$/i.test(entry.name)) {
        rootWaveHits.push(
          `${entry.name}:1: forbidden root wave* batch plan/spec file (write 1-to-1 scenarios/<domain>-<feature>.md instead)`,
        );
      }
    }
  } catch {
    // ignore unreadable rootDir
  }

  const testFiles = walkTestFiles(rootDir);
  const specFiles = testFiles.filter((f) => isExecutableSpecOrFeature(f.rel));
  const scenariosDir = path.join(rootDir, 'scenarios');
  const mdFiles = fs.existsSync(scenariosDir)
    ? fs
        .readdirSync(scenariosDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.md') && e.name.toLowerCase() !== 'readme.md')
        .map((e) => path.join(scenariosDir, e.name))
    : [];

  if (mdFiles.length === 0) {
    if (specFiles.length === 0 && rootWaveHits.length === 0) {
      return { skipped: true, reason: 'no scenarios/ or test specs yet', hits: [] };
    }
    const missingHits = [...rootWaveHits];
    if (specFiles.length > 0) {
      missingHits.push(
        `scenarios/:1: missing scenarios/<domain>-<feature>.md contract for ${specFiles.length} test/feature file(s) (Spec-Before-Code Gate)`,
      );
    }
    return { skipped: false, checkedFiles: 0, hits: missingHits };
  }

  const hits = [...rootWaveHits];

  for (const mdPath of mdFiles) {
    const baseMd = path.basename(mdPath);
    const stem = path.basename(mdPath, '.md');
    const relMd = path.relative(rootDir, mdPath).replace(/\\/g, '/');
    const rawMd = fs.readFileSync(mdPath, 'utf8');
    const lines = rawMd.split(/\r?\n/);
    const hasRealUnexplored = /\[UNEXPLORED\b/i.test(rawMd.replace(/<[^>]*\[UNEXPLORED[^>]*>/gi, ''));
    let automatableLine = 0;

    if (/^wave\d*[-_]/i.test(baseMd)) {
      hits.push(`${relMd}:1: forbidden wave* batch filename (use <domain>-<feature>.md)`);
    }

    const paired = testFiles.filter((f) => path.posix.basename(f.rel).startsWith(`${stem}.`));
    if (paired.length === 0) {
      hits.push(`${relMd}:1: missing mirrored 1-to-1 test/feature file for '${stem}'`);
    }
    const pairedCorpus = paired
      .map((f) => stripCommentLines(fs.readFileSync(f.full, 'utf8'), /\.feature$/i.test(f.rel)))
      .join('\n');

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (/\|\s*\*\*Requirement\s*\/\s*Contract Ref\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim().replace(/^`+|`+$/g, '').trim();
        if (!valCell || /^(?:-|n\/a|tbd|todo)$/i.test(valCell) || /<[^>]+>/i.test(valCell)) {
          hits.push(`${relMd}:${idx + 1}: missing Requirement / Contract Ref value`);
        }
      }
      if (/\|\s*\*\*Risk Severity\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim().replace(/^`+|`+$/g, '').trim();
        if (!valCell || /<[^>]+>/i.test(valCell) || !/\bS[1-4]\b/.test(valCell)) {
          hits.push(`${relMd}:${idx + 1}: missing or invalid Risk Severity (expected S1–S4 separate from P0–P3)`);
        }
      }
      if (/\|\s*\*\*Discovery Evidence\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim().replace(/^`+|`+$/g, '').trim();
        if (!valCell || /^(?:-|n\/a|tbd|todo)$/i.test(valCell) || /<[^>]+>/i.test(valCell)) {
          hits.push(`${relMd}:${idx + 1}: missing Discovery Evidence (_map.json or source file:line)`);
        }
      }
      if (/\|\s*\*\*Testability\s*\/\s*Discovery(?:\s+Status)?\*\*\s*\|/i.test(line)) {
        const valCell = (line.split('|')[2] || '').trim();
        if (/\bAutomatable Now\b/i.test(valCell) && !/\|.*Automatable Now.*\|.*Discovery Incomplete/i.test(valCell)) {
          automatableLine = idx + 1;
        }
      }
      const idMatch = /^###\s+`?([A-Z][A-Z0-9]{1,11}-\d{2,4})`?\s*:/.exec(line.trim());
      if (idMatch) {
        const id = idMatch[1];
        const idRe = new RegExp(`\\b${id}\\b`);
        if (paired.length > 0 && !idRe.test(pairedCorpus)) {
          hits.push(`${relMd}:${idx + 1}: unimplemented Scenario ID ${id} (not found in mirrored ${stem}.* test/feature files)`);
        }
      }
    }

    if (automatableLine > 0 && hasRealUnexplored) {
      hits.push(
        `${relMd}:${automatableLine}: Automatable Now is forbidden while [UNEXPLORED] steps remain (use Discovery Incomplete)`,
      );
    }
  }

  return { skipped: false, checkedFiles: mdFiles.length, hits };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (args.commands.length === 0 && !args.checkForbidden && !args.checkTraceability)) {
    console.log(
      'Usage: node run-qa-checks.mjs [--cwd <dir>] [--fail-fast] [--max-bytes 8800] [--check-forbidden] [--check-traceability] "<cmd1>" ...',
    );
    process.exit(args.help ? 0 : 1);
  }

  const blocks = [];
  let firstFailCode = 0;

  if (args.checkForbidden) {
    const hits = scanForbidden(args.cwd);
    if (hits.length === 0) {
      const sup = hits.suppressed ? `, ${hits.suppressed} suppressed via qa-kit-allow` : '';
      blocks.push(`[PASS] check-forbidden (0 hits${sup})`);
    } else {
      firstFailCode = 1;
      blocks.push(`[FAIL] check-forbidden (${hits.length} hits)\n${foldHeadTail(hits.join('\n'))}`);
    }
  }

  if (args.checkTraceability) {
    const tr = scanTraceability(args.cwd);
    if (tr.skipped) {
      blocks.push(`[SKIP] check-traceability (${tr.reason})`);
    } else if (tr.hits.length === 0) {
      blocks.push(`[PASS] check-traceability (${tr.checkedFiles} spec file(s), 0 gaps)`);
    } else {
      if (firstFailCode === 0) firstFailCode = 1;
      blocks.push(`[FAIL] check-traceability (${tr.hits.length} gap(s))\n${foldHeadTail(tr.hits.join('\n'))}`);
    }
  }

  for (const rawSpec of args.commands) {
    if (args.failFast && firstFailCode !== 0) break;
    const sepIdx = rawSpec.indexOf('::');
    const name = sepIdx > 0 ? rawSpec.slice(0, sepIdx).trim() : rawSpec;
    const cmd = sepIdx > 0 ? rawSpec.slice(sepIdx + 2).trim() : rawSpec;

    const t0 = Date.now();
    const res = spawnSync(cmd, {
      cwd: args.cwd,
      shell: true,
      encoding: 'utf8',
      env: { CI: '1', ...process.env },
      maxBuffer: 10 * 1024 * 1024,
    });
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    const code = typeof res.status === 'number' ? res.status : 1;

    if (code === 0) {
      blocks.push(`[PASS] ${name} (${sec}s)`);
    } else {
      if (firstFailCode === 0) firstFailCode = code;
      const combined = cleanOutput([res.stdout, res.stderr].filter(Boolean).join('\n'));
      const folded = foldHeadTail(combined || '(no output)');
      blocks.push(`[FAIL] ${name} (exit ${code}, ${sec}s)\n${folded}`);
      if (args.failFast) break;
    }
  }

  console.log(trimTotalBytes(blocks.join('\n\n'), args.maxBytes));
  process.exit(firstFailCode);
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main();
}
