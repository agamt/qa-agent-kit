#!/usr/bin/env node
/**
 * Compact QA Workspace Snapshot (<= 1.5 KB, Zero External Dependencies)
 *
 * Prints a single-turn orientation summary (git branch/status, top-level dirs,
 * test/spec/feature file counts, package.json scripts, and adapter status)
 * so agents avoid repeated `ls`/`find`/`grep` turns at session start.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'reports',
  'test-results',
  'playwright-report',
  '.next',
  '.nuxt',
  '.cache',
]);

function parseArgs(argv) {
  const args = { cwd: process.cwd(), maxBytes: 1500, help: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--help' || k === '-h') args.help = true;
    else if (k === '--cwd' && argv[i + 1]) args.cwd = path.resolve(argv[++i]);
    else if (k === '--max-bytes' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 300) args.maxBytes = Math.trunc(n);
    }
  }
  return args;
}

function getGitSummary(cwd) {
  try {
    const out = execFileSync(
      'git',
      ['--no-optional-locks', 'status', '--short', '--branch'],
      { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    const lines = out.split(/\r?\n/).filter(Boolean);
    const branch = (lines[0] || '').replace(/^##\s*/, '') || 'unknown';
    const dirtyCount = Math.max(0, lines.length - 1);
    return `${branch} (${dirtyCount} dirty)`;
  } catch {
    return 'non-git';
  }
}

function listTopLevel(cwd) {
  try {
    return fs
      .readdirSync(cwd, { withFileTypes: true })
      .filter((e) => !IGNORE_DIRS.has(e.name))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .slice(0, 16)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  } catch {
    return [];
  }
}

function collectTestFiles(dir, rootDir, acc = [], depth = 0) {
  if (depth > 5 || acc.length >= 200) return acc;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    if (IGNORE_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      collectTestFiles(full, rootDir, acc, depth + 1);
    } else if (/\.(spec|test)\.(ts|js|mts|mjs|tsx|jsx)$|\.feature$/i.test(e.name)) {
      acc.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return acc;
}

function readPackageScripts(cwd) {
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) return [];
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return Object.keys(pkg.scripts || {});
  } catch {
    return [];
  }
}

function trimToBytes(text, maxBytes) {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  const suffix = '\n... [truncated to byte cap]';
  const cut = Math.max(0, maxBytes - Buffer.byteLength(suffix, 'utf8'));
  return buf.subarray(0, cut).toString('utf8').replace(/\uFFFD+$/, '') + suffix;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('Usage: node qa-snapshot.mjs [--cwd <dir>] [--max-bytes 1500]');
  process.exit(0);
}

const git = getGitSummary(args.cwd);
const top = listTopLevel(args.cwd);
const testFiles = collectTestFiles(args.cwd, args.cwd);
const scripts = readPackageScripts(args.cwd);
const profileExists = fs.existsSync(path.join(args.cwd, 'qa-agent-kit', 'adapter', 'project-profile.md'));

const lines = [
  `# QA Snapshot: ${path.basename(args.cwd)}`,
  `- Git: ${git}`,
  `- Adapter profile: ${profileExists ? 'present' : 'missing (run Phase 0 onboarding)'}`,
  `- Top-level: ${top.join(', ') || '(empty)'}`,
  `- Scripts (${scripts.length}): ${scripts.slice(0, 15).join(', ') || 'none'}${scripts.length > 15 ? ' ...' : ''}`,
  `- Test/Feature files (${testFiles.length}): ${testFiles.slice(0, 8).join(', ') || 'none'}${testFiles.length > 8 ? ` (+${testFiles.length - 8} more)` : ''}`,
];

console.log(trimToBytes(lines.join('\n'), args.maxBytes));
