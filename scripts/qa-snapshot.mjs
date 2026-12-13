#!/usr/bin/env node
/**
 * Compact QA Workspace Snapshot (<= 1.5 KB, Zero External Dependencies)
 *
 * Prints a single-turn orientation summary (git branch/status, top-level dirs,
 * polyglot test/spec/feature file counts, manifests/scripts, and adapter status).
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);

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
  '__pycache__',
  '.venv',
  'target',
]);

export function parseArgs(argv) {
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

export function collectTestFiles(dir, rootDir, acc = [], depth = 0) {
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
    } else if (
      /\.(spec|test)\.(ts|js|mts|mjs|tsx|jsx)$|\.feature$/i.test(e.name) ||
      /^test_.*\.py$|_test\.(py|go)$|Tests?\.(java|kt|cs)$/i.test(e.name)
    ) {
      acc.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return acc;
}

function readProjectManifests(cwd) {
  const pkgPath = path.join(cwd, 'package.json');
  let scripts = [];
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      scripts = Object.keys(pkg.scripts || {});
    } catch {
      scripts = [];
    }
  }
  const otherManifests = ['pyproject.toml', 'requirements.txt', 'pom.xml', 'build.gradle', 'go.mod'].filter((m) =>
    fs.existsSync(path.join(cwd, m)),
  );
  return { scripts, otherManifests };
}

export const KIT_TOKEN_CAPS = {
  coreTotal: 17000,
  coreMaxFile: 2500,
  alwaysOnRule: 850,
};

function countMarkdownTokens(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return Math.round(trimmed.split(/\s+/).length * 1.3);
}

export function readKitBudget(cwd) {
  const candidates = [path.join(cwd, 'qa-agent-kit'), cwd];
  const kitDir = candidates.find((dir) => fs.existsSync(path.join(dir, 'core')));

  let coreFiles = 0;
  let coreLines = 0;
  let coreWords = 0;
  let maxFileTokens = 0;
  let maxFileTag = '-';

  if (kitDir) {
    const coreDir = path.join(kitDir, 'core');
    try {
      const entries = fs
        .readdirSync(coreDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.md'))
        .sort((a, b) => a.name.localeCompare(b.name));
      coreFiles = entries.length;
      for (const entry of entries) {
        const text = fs.readFileSync(path.join(coreDir, entry.name), 'utf8');
        if (text.length > 0) {
          coreLines += text.split(/\r?\n/).length;
          const trimmed = text.trim();
          if (trimmed) {
            const words = trimmed.split(/\s+/).length;
            coreWords += words;
            const fileTok = Math.round(words * 1.3);
            if (fileTok > maxFileTokens) {
              maxFileTokens = fileTok;
              maxFileTag = entry.name.split('-')[0] || entry.name.replace(/\.md$/i, '');
            }
          }
        }
      }
    } catch {
      // keep zeroed counts if core/ is unreadable
    }
  }

  const coreTokens = Math.round(coreWords * 1.3);

  const ruleCandidates = [
    path.join(cwd, '.agents', 'rules', 'qa-kit-core.md'),
    ...(kitDir ? [path.join(kitDir, 'wrappers', 'antigravity', 'rules', 'qa-kit-core.md')] : []),
  ];
  const rulePath = ruleCandidates.find((p) => fs.existsSync(p));
  let ruleTokens = null;
  if (rulePath) {
    try {
      ruleTokens = countMarkdownTokens(fs.readFileSync(rulePath, 'utf8'));
    } catch {
      ruleTokens = null;
    }
  }

  const overCaps = [];
  if (coreTokens > KIT_TOKEN_CAPS.coreTotal) overCaps.push(`CORE>${KIT_TOKEN_CAPS.coreTotal}`);
  if (maxFileTokens > KIT_TOKEN_CAPS.coreMaxFile) overCaps.push(`${maxFileTag}>${KIT_TOKEN_CAPS.coreMaxFile}`);
  if (ruleTokens !== null && ruleTokens > KIT_TOKEN_CAPS.alwaysOnRule) {
    overCaps.push(`RULE>${KIT_TOKEN_CAPS.alwaysOnRule}`);
  }
  const overSuffix = overCaps.length ? ` [OVER CAP: ${overCaps.join(', ')}]` : '';

  let lessonsSummary = 'missing';
  if (kitDir) {
    const lessonsPath = path.join(kitDir, 'adapter', 'project-lessons.md');
    if (fs.existsSync(lessonsPath)) {
      try {
        const text = fs.readFileSync(lessonsPath, 'utf8');
        const lines = text.split(/\r?\n/);
        let inRollingSection = false;
        let entries = 0;
        for (const line of lines) {
          if (/^##\s+3\.\s+Rolling Lessons Log\b/i.test(line)) {
            inRollingSection = true;
            continue;
          }
          if (inRollingSection && /^##\s+/.test(line)) break;
          if (inRollingSection && /^-\s+\[/.test(line)) entries += 1;
        }
        lessonsSummary = `${entries} entries${entries > 15 ? ' [PRUNE >15]' : ''}`;
      } catch {
        lessonsSummary = 'unreadable';
      }
    }
  }

  const maxPart = coreFiles > 0 ? `, max ${maxFileTag}:${maxFileTokens}/${KIT_TOKEN_CAPS.coreMaxFile}` : '';
  const rulePart = ruleTokens !== null ? ` | rule ~${ruleTokens}/${KIT_TOKEN_CAPS.alwaysOnRule} tok` : '';
  return `core ${coreFiles}f/${coreLines}L (~${coreTokens}/${KIT_TOKEN_CAPS.coreTotal} tok${maxPart})${rulePart}${overSuffix} | lessons ${lessonsSummary}`;
}

function trimToBytes(text, maxBytes) {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  const suffix = '\n... [truncated to byte cap]';
  const cut = Math.max(0, maxBytes - Buffer.byteLength(suffix, 'utf8'));
  return buf.subarray(0, cut).toString('utf8').replace(/\uFFFD+$/, '') + suffix;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node qa-snapshot.mjs [--cwd <dir>] [--max-bytes 1500]');
    process.exit(0);
  }

  const git = getGitSummary(args.cwd);
  const top = listTopLevel(args.cwd);
  const testFiles = collectTestFiles(args.cwd, args.cwd);
  const { scripts, otherManifests } = readProjectManifests(args.cwd);
  const profileExists =
    fs.existsSync(path.join(args.cwd, 'qa-agent-kit', 'adapter', 'project-profile.md')) ||
    fs.existsSync(path.join(args.cwd, 'adapter', 'project-profile.md'));
  const kitBudget = readKitBudget(args.cwd);

  const lines = [
    `# QA Snapshot: ${path.basename(args.cwd)}`,
    `- Git: ${git}`,
    `- Adapter profile: ${profileExists ? 'present' : 'missing (run Phase 0 onboarding)'}`,
    `- Kit budget: ${kitBudget}`,
    `- Top-level: ${top.join(', ') || '(empty)'}`,
    `- Scripts (${scripts.length}): ${scripts.slice(0, 15).join(', ') || 'none'}${scripts.length > 15 ? ' ...' : ''}${otherManifests.length ? ` | Manifests: ${otherManifests.join(', ')}` : ''}`,
    `- Test/Feature files (${testFiles.length}): ${testFiles.slice(0, 8).join(', ') || 'none'}${testFiles.length > 8 ? ` (+${testFiles.length - 8} more)` : ''}`,
  ];

  console.log(trimToBytes(lines.join('\n'), args.maxBytes));
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main();
}
