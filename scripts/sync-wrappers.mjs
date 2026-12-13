#!/usr/bin/env node
/**
 * Sync & Drift Check for Antigravity Wrappers
 *
 * SSOT: qa-agent-kit/wrappers/antigravity/
 * Target: <workspace>/.agents/ (or --target <dir>)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const WRAPPER_FILES = [
  'rules/qa-kit-core.md',
  'skills/qa-triage-gate/SKILL.md',
  'skills/qa-planning-and-audit/SKILL.md',
  'skills/clear-docs-and-code-explainer/SKILL.md',
  'skills/qa-grill/SKILL.md',
];

function parseArgs(argv) {
  const args = {
    check: false,
    target: path.resolve(__dirname, '../../.agents'),
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--check') args.check = true;
    else if (k === '--target') args.target = path.resolve(argv[++i]);
    else if (k === '--help' || k === '-h') args.help = true;
  }
  return args;
}

export function sha256(filePath) {
  const normalized = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node sync-wrappers.mjs [--check] [--target <agents-dir>]');
    process.exit(0);
  }

  const ssotDir = path.resolve(__dirname, '../wrappers/antigravity');
  let hasDrift = false;

  for (const rel of WRAPPER_FILES) {
    const src = path.join(ssotDir, rel);
    const dst = path.join(args.target, rel);

    if (!fs.existsSync(src)) {
      console.error(`[MISSING SSOT] ${src}`);
      process.exit(1);
    }

    if (args.check) {
      if (!fs.existsSync(dst)) {
        console.error(`[MISSING] ${rel} -> ${dst}`);
        hasDrift = true;
        continue;
      }
      const srcHash = sha256(src);
      const dstHash = sha256(dst);
      if (srcHash !== dstHash) {
        console.error(`[DRIFT] ${rel} (src=${srcHash.slice(0, 12)} dst=${dstHash.slice(0, 12)})`);
        hasDrift = true;
      } else {
        console.log(`[OK] ${rel} (${srcHash.slice(0, 12)})`);
      }
    } else {
      const normalized = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, normalized, 'utf8');
      console.log(`[SYNCED] ${rel} -> ${dst}`);
    }
  }

  if (args.check) {
    if (hasDrift) {
      console.error('WRAPPER DRIFT DETECTED. Run: node qa-agent-kit/scripts/sync-wrappers.mjs');
      process.exit(1);
    }
    console.log('ALL WRAPPERS IN SYNC');
  }
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main();
}
