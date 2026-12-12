#!/usr/bin/env node
/**
 * Batched QA Checks Runner with Folded Failure Output (Zero External Dependencies)
 *
 * Runs multiple read-only static checks or dry-runs in a single command:
 *   - Strips ANSI escape codes and carriage-return spinner noise
 *   - Collapses PASS checks into 1-line summaries
 *   - Folds long FAIL outputs with head-tail truncation (<= 8.8 KB total)
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ANSI_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;

function parseArgs(argv) {
  const args = { cwd: process.cwd(), failFast: false, maxBytes: 8800, commands: [], checkForbidden: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--fail-fast') args.failFast = true;
    else if (k === '--check-forbidden') args.checkForbidden = true;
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

function cleanOutput(raw) {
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

function foldHeadTail(text, maxChars = 2400) {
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

const FORBIDDEN_PATTERNS = ['waitForTimeout(', 'force: true', '.only('];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'playwright-report', 'test-results']);

function isTargetTestFile(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  const base = path.posix.basename(norm);
  if (!/\.(?:[cm]?[jt]sx?)$/.test(base)) return false;
  return (
    norm.startsWith('tests/') ||
    norm.startsWith('pages/') ||
    /\.(?:spec|test)\.[^.]+$/.test(base)
  );
}

function scanForbidden(rootDir) {
  const hits = [];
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
        const rel = path.relative(rootDir, full);
        if (!isTargetTestFile(rel)) continue;
        const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
        for (let idx = 0; idx < lines.length; idx++) {
          for (const pat of FORBIDDEN_PATTERNS) {
            if (lines[idx].includes(pat)) {
              hits.push(`${rel.replace(/\\/g, '/')}:${idx + 1}: ${pat}`);
            }
          }
        }
      }
    }
  }
  walk(rootDir);
  return hits;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || (args.commands.length === 0 && !args.checkForbidden)) {
  console.log(
    'Usage: node run-qa-checks.mjs [--cwd <dir>] [--fail-fast] [--max-bytes 8800] [--check-forbidden] "<cmd1>" "<cmd2>" ...',
  );
  process.exit(args.help ? 0 : 1);
}

const blocks = [];
let firstFailCode = 0;

if (args.checkForbidden) {
  const hits = scanForbidden(args.cwd);
  if (hits.length === 0) {
    blocks.push('[PASS] check-forbidden (0 hits)');
  } else {
    firstFailCode = 1;
    blocks.push(`[FAIL] check-forbidden (${hits.length} hits)\n${foldHeadTail(hits.join('\n'))}`);
  }
}

for (const rawSpec of args.commands) {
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
