import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  validateQuarantineNote,
  analyzeReport,
  analyzeCucumberReport,
  buildMarkdownReport,
  evaluateReleaseGate,
} from '../parse-playwright-json.mjs';
import { scanForbidden, scanTraceability } from '../run-qa-checks.mjs';
import {
  redactUrl,
  redactText,
  redactArtifactDeep,
  normalizeApiPath,
  computeMapDelta,
  enforceMapBudget,
  parsePlaywrightLocatorExpr,
  resolvePlaywrightLocator,
  resolveScopeLocator,
  resolveAuthContextOptions,
  buildCompactSnapshot,
  assertScopedContent,
} from '../capture-flow.mjs';
import { KIT_TOKEN_CAPS, readKitBudget } from '../qa-snapshot.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PARSER_PATH = path.resolve(__dirname, '../parse-playwright-json.mjs');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makePwSpec(title, { tags = ['@smoke', '@ui'], status = 'expected', expectedStatus = 'passed', results, annotations = [] } = {}) {
  return {
    title: 'checkout.spec.ts',
    specs: [
      {
        title,
        file: 'tests/ui/checkout.spec.ts',
        line: 10,
        tags,
        tests: [
          {
            projectName: 'chromium',
            status,
            expectedStatus,
            annotations,
            results: results || [{ status: expectedStatus, duration: 120, attachments: [] }],
          },
        ],
      },
    ],
  };
}

test('parse-playwright-json: empty suites fails closed (status Fail + CLI exit 1)', () => {
  const dir = makeTmpDir('qa-pw-empty-');
  try {
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify({ suites: [], errors: [] }), 'utf8');
    const summary = analyzeReport(file, { suites: [], errors: [] }, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Fail');

    const res = spawnSync(process.execPath, [PARSER_PATH, '--file', file, '--now', '2026-12-13'], {
      encoding: 'utf8',
    });
    assert.equal(res.status, 1);
    assert.match(res.stdout, /0 tests executed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: globalSetup errors[] and hard failures exit 1', () => {
  const summaryErr = analyzeReport(
    'results.json',
    { suites: [makePwSpec('CHK-01')], errors: [{ message: 'globalSetup crash' }] },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(summaryErr.canonicalStatus, 'Fail');
  assert.equal(summaryErr.globalErrors.length, 1);

  const summaryFail = analyzeReport(
    'results.json',
    {
      suites: [
        makePwSpec('CHK-01', {
          status: 'unexpected',
          results: [{ status: 'failed', duration: 90, error: { message: 'Expected 200 got 500' } }],
        }),
      ],
      errors: [],
    },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(summaryFail.canonicalStatus, 'Fail');
  assert.equal(summaryFail.failedItems.length, 1);
});

test('parse-playwright-json: flaky and soft-assert findings yield Pass with Findings and --fail-on-flaky exits 1', () => {
  const dir = makeTmpDir('qa-pw-flaky-');
  try {
    const data = {
      suites: [
        makePwSpec('CHK-01 flaky', {
          status: 'flaky',
          results: [
            { status: 'failed', duration: 80, error: { message: 'Timeout' } },
            { status: 'passed', duration: 100, attachments: [] },
          ],
        }),
        makePwSpec('CHK-02 soft-assert', {
          status: 'expected',
          results: [
            {
              status: 'passed',
              duration: 50,
              attachments: [
                {
                  name: 'soft-assert-finding',
                  contentType: 'text/plain',
                  body: Buffer.from('Total mismatch: expected 100 got 99').toString('base64'),
                },
              ],
            },
          ],
        }),
      ],
      errors: [],
    };
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');

    const summary = analyzeReport(file, data, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Pass with Findings');
    assert.equal(summary.flakyItems.length, 1);
    assert.equal(summary.softFindingItems.length, 1);

    const resDefault = spawnSync(process.execPath, [PARSER_PATH, '--file', file, '--now', '2026-12-13'], {
      encoding: 'utf8',
    });
    assert.equal(resDefault.status, 0);

    const resStrict = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--now', '2026-12-13', '--fail-on-flaky'],
      { encoding: 'utf8' },
    );
    assert.equal(resStrict.status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: @quarantine governance validates issue, calendar date, expiry, and 14-day cap', () => {
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2026-12-20', '2026-12-13').valid, true);
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2026-12-01', '2026-12-13').valid, false);
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2027-01-15', '2026-12-13').valid, false);
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2026-02-31', '2026-12-13').valid, false);
  assert.equal(validateQuarantineNote('expires:2026-12-20', '2026-12-13').valid, false);

  const expiredSummary = analyzeReport(
    'results.json',
    {
      suites: [
        makePwSpec('CHK-03', {
          tags: ['@regression', '@ui', '@quarantine'],
          annotations: [{ type: 'quarantine', description: 'issue:QA-101 expires:2026-12-01' }],
        }),
      ],
      errors: [],
    },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(expiredSummary.canonicalStatus, 'Fail');
  assert.equal(expiredSummary.quarantineViolations.length, 1);
});

test('parse-playwright-json: unexpected pass on test.fail() triggers Fail', () => {
  const summary = analyzeReport(
    'results.json',
    {
      suites: [
        makePwSpec('CHK-04', {
          status: 'unexpected',
          expectedStatus: 'failed',
          results: [{ status: 'passed', duration: 60 }],
        }),
      ],
      errors: [],
    },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(summary.canonicalStatus, 'Fail');
  assert.match(summary.failedItems[0].errors[0], /Confirmation Testing/);
});

test('parse-playwright-json: HTML + evidence extraction works via render-uat-html.mjs', () => {
  const dir = makeTmpDir('qa-pw-html-');
  try {
    const pngBase64 = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    const jsonFile = path.join(dir, 'results.json');
    const htmlFile = path.join(dir, 'report.html');
    const data = {
      suites: [
        makePwSpec('CHK-05', {
          results: [
            {
              status: 'passed',
              duration: 100,
              attachments: [{ name: 'uat-step-final', contentType: 'image/png', body: pngBase64 }],
            },
          ],
        }),
      ],
      errors: [],
    };
    fs.writeFileSync(jsonFile, JSON.stringify(data), 'utf8');
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', jsonFile, '--html', htmlFile, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 0);
    assert.equal(fs.existsSync(htmlFile), true);
    const evFiles = fs.readdirSync(path.join(dir, 'evidence'));
    assert.equal(evFiles.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: Cucumber Track B array format + 0-scenario Fail guard', () => {
  const emptyCuke = analyzeCucumberReport('cucumber.json', [], '2026-12-13T00:00:00Z', '2026-12-13');
  assert.equal(emptyCuke.canonicalStatus, 'Fail');

  const cukeData = [
    {
      name: 'Checkout',
      uri: 'src/features/ui/checkout.feature',
      tags: [{ name: '@ui' }],
      elements: [
        {
          type: 'scenario',
          name: 'CHK-01 Happy Path',
          line: 5,
          tags: [{ name: '@smoke' }],
          steps: [{ keyword: 'Then ', name: 'ok', result: { status: 'passed', duration: 5000000 } }],
        },
        {
          type: 'scenario',
          name: 'CHK-02 Guard',
          line: 10,
          tags: [{ name: '@critical' }],
          steps: [
            {
              keyword: 'Then ',
              name: 'fails',
              result: { status: 'failed', duration: 2000000, error_message: 'Boom' },
            },
          ],
        },
      ],
    },
  ];
  const res = analyzeCucumberReport('cucumber.json', cukeData, '2026-12-13T00:00:00Z', '2026-12-13');
  assert.equal(res.canonicalStatus, 'Fail');
  assert.equal(res.counts.passed, 1);
  assert.equal(res.counts.failed, 1);
  assert.equal(res.tiers['@smoke'].passed, 1);
  assert.equal(res.tiers['@critical'].failed, 1);
  assert.match(buildMarkdownReport(res), /CHK-02 Guard/);
});

test('run-qa-checks: scanForbidden & scanTraceability enforce fixtures, steps, features, and Scenario IDs', () => {
  const dir = makeTmpDir('qa-checks-');
  try {
    fs.mkdirSync(path.join(dir, 'fixtures'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/steps'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/features'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests/ui'), { recursive: true });

    fs.writeFileSync(path.join(dir, 'fixtures/auth.ts'), 'await page.waitForTimeout(500);\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'src/steps/cart.steps.ts'), 'await fn().catch(() => {});\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'src/features/cart.feature'), '@only\nScenario: X\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'tests/ui/checkout-cart.spec.ts'),
      'await btn.click({ force: true }); // qa-kit-allow: legacy-portal\ntest("CHK-01: ok", async () => {});\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'scenarios/checkout-cart.md'),
      '| **Requirement / Contract Ref** | `JIRA-42` |\n### `CHK-01`: Ok\n### `CHK-02`: Missing\n',
      'utf8',
    );

    const forbidden = scanForbidden(dir);
    assert.equal(forbidden.length, 3);

    const trFail = scanTraceability(dir);
    assert.equal(trFail.hits.length, 1);
    assert.match(trFail.hits[0], /CHK-02/);

    fs.appendFileSync(path.join(dir, 'tests/ui/checkout-cart.spec.ts'), 'test("CHK-02: guard", async () => {});\n');
    const trPass = scanTraceability(dir);
    assert.equal(trPass.hits.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('capture-flow: pure helpers redact secrets, normalize IDs, and classify deltas', () => {
  assert.equal(
    redactUrl('https://app.test/cb?token=secret123&page=2'),
    'https://app.test/cb?token=%5BREDACTED%5D&page=2',
  );
  assert.equal(redactText('Bearer abc.def.ghi alice@example.com'), 'Bearer [REDACTED] [REDACTED_EMAIL]');
  assert.equal(
    normalizeApiPath('https://api.test/orders/550e8400-e29b-41d4-a716-446655440000/items/42').path,
    '/orders/:id/items/:id',
  );

  const base = {
    ui: { interactive: [{ loc: 'btnA' }], data: { tables: [{ loc: 'table', cols: ['ID'], rows: 5 }] } },
    net: [{ m: 'GET', path: '/api/items', st: 200, res: ['id:num'] }],
  };
  const same = computeMapDelta(base, base);
  assert.equal(same.status, 'NO_CHANGE');

  const dataOnly = computeMapDelta(base, {
    ...base,
    ui: { ...base.ui, data: { tables: [{ loc: 'table', cols: ['ID'], rows: 6 }] } },
  });
  assert.equal(dataOnly.drift, 'data');

  const struct = computeMapDelta(base, {
    ...base,
    ui: { ...base.ui, data: { tables: [{ loc: 'table', cols: ['ID', 'Name'], rows: 5 }] } },
  });
  assert.equal(struct.drift, 'structure');

  const bigMap = {
    meta: { url: 'https://x.test' },
    ui: { interactive: Array.from({ length: 80 }, (_, i) => ({ loc: `btn-${i}-${'x'.repeat(80)}` })) },
  };
  const capped = enforceMapBudget(bigMap, 2500);
  assert.equal(capped.meta.truncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(capped), 'utf8') <= 2500);
});

test('parse-playwright-json: 100% skipped suite fails closed (status Fail + CLI exit 1)', () => {
  const dir = makeTmpDir('qa-pw-allskip-');
  try {
    const data = {
      suites: [
        makePwSpec('CHK-01 skipped', { status: 'skipped', expectedStatus: 'skipped', results: [{ status: 'skipped', duration: 0 }] }),
        makePwSpec('CHK-02 skipped', { status: 'skipped', expectedStatus: 'skipped', results: [{ status: 'skipped', duration: 0 }] }),
      ],
      errors: [],
    };
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');

    const summary = analyzeReport(file, data, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Fail');
    assert.match(summary.statusReason, /all-skipped Exit-0 Guard/);

    const res = spawnSync(process.execPath, [PARSER_PATH, '--file', file, '--now', '2026-12-13'], {
      encoding: 'utf8',
    });
    assert.equal(res.status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: multi-file --file merges Cucumber Track B JSON shards', () => {
  const dir = makeTmpDir('qa-cuke-merge-');
  try {
    const shard1 = [
      {
        name: 'Auth',
        uri: 'src/features/api/auth.feature',
        tags: [{ name: '@api' }],
        elements: [
          {
            type: 'scenario',
            name: 'AUTH-01 Login',
            line: 4,
            tags: [{ name: '@smoke' }],
            steps: [{ keyword: 'Then ', name: 'ok', result: { status: 'passed', duration: 1000000 } }],
          },
        ],
      },
    ];
    const shard2 = [
      {
        name: 'Cart',
        uri: 'src/features/ui/cart.feature',
        tags: [{ name: '@ui' }],
        elements: [
          {
            type: 'scenario',
            name: 'CART-01 Add',
            line: 5,
            tags: [{ name: '@critical' }],
            steps: [{ keyword: 'Then ', name: 'fails', result: { status: 'failed', duration: 2000000, error_message: 'Err' } }],
          },
        ],
      },
    ];
    const f1 = path.join(dir, 'cuke-1.json');
    const f2 = path.join(dir, 'cuke-2.json');
    fs.writeFileSync(f1, JSON.stringify(shard1), 'utf8');
    fs.writeFileSync(f2, JSON.stringify(shard2), 'utf8');

    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', f1, '--file', f2, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 1);
    assert.match(res.stdout, /Total: 2 \| Passed: 1 \| Failed: 1/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run-qa-checks: catches fixme/@wip, blocks qa-kit-allow on .only, rejects wave* & comment-only IDs', () => {
  const dir = makeTmpDir('qa-checks-strict-');
  try {
    fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests/ui'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/features'), { recursive: true });

    fs.writeFileSync(
      path.join(dir, 'tests/ui/checkout-cart.spec.ts'),
      [
        'test.fixme("CHK-00: broken", async () => {});',
        'test.only("CHK-01: focused", async () => {}); // qa-kit-allow: temporary',
        'await btn.click({ force: true }); // qa-kit-allow: legacy-portal',
        '// CHK-02 only in comment',
        'test("CHK-01: ok", async () => {});',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(path.join(dir, 'src/features/other.feature'), '@wip\nScenario: Y\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'scenarios/checkout-cart.md'),
      '| **Requirement / Contract Ref** | `TBD` |\n### `CHK-01`: Ok\n### `CHK-02`: CommentOnly\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'scenarios/wave2-cart.md'),
      '| **Requirement / Contract Ref** | `JIRA-9` |\n',
      'utf8',
    );

    const forbidden = scanForbidden(dir);
    assert.equal(forbidden.length, 3);
    assert.equal(forbidden.suppressed, 1);

    const tr = scanTraceability(dir);
    assert.equal(tr.hits.length, 4);
    assert.ok(tr.hits.some((h) => /Requirement \/ Contract Ref/.test(h)));
    assert.ok(tr.hits.some((h) => /CHK-02/.test(h)));
    assert.ok(tr.hits.some((h) => /forbidden wave\* batch filename/.test(h)));
    assert.ok(tr.hits.some((h) => /missing mirrored 1-to-1/.test(h)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('capture-flow: parsePlaywrightLocatorExpr & resolvePlaywrightLocator resolve _map.json loc strings and CSS fallbacks', () => {
  assert.deepEqual(parsePlaywrightLocatorExpr("getByRole('button', { name: 'Proceed (Step 2)' })"), {
    method: 'getByRole',
    arg: 'button',
    options: { name: 'Proceed (Step 2)' },
  });
  assert.deepEqual(parsePlaywrightLocatorExpr('page.getByRole("button", { name: "Cardholder\'s Name", exact: true })'), {
    method: 'getByRole',
    arg: 'button',
    options: { exact: true, name: "Cardholder's Name" },
  });
  assert.deepEqual(parsePlaywrightLocatorExpr("getByLabel('Cardholder\\'s Name')"), {
    method: 'getByLabel',
    arg: "Cardholder's Name",
  });
  assert.deepEqual(parsePlaywrightLocatorExpr("getByPlaceholder('Your email *')"), {
    method: 'getByPlaceholder',
    arg: 'Your email *',
  });
  assert.deepEqual(parsePlaywrightLocatorExpr("getByText('Sign in', { exact: true })"), {
    method: 'getByText',
    arg: 'Sign in',
    options: { exact: true },
  });
  assert.deepEqual(parsePlaywrightLocatorExpr("getByTestId('proceed-1')"), {
    method: 'getByTestId',
    arg: 'proceed-1',
  });
  assert.deepEqual(parsePlaywrightLocatorExpr('page.locator("[data-test=\'nav-cart\']")'), {
    method: 'locator',
    arg: "[data-test='nav-cart']",
  });
  assert.deepEqual(parsePlaywrightLocatorExpr("[data-test='nav-cart']"), {
    method: 'locator',
    arg: "[data-test='nav-cart']",
  });

  const calls = [];
  const mockPage = {
    getByRole: (role, opts) => calls.push(['getByRole', role, opts]),
    getByLabel: (text, opts) => calls.push(['getByLabel', text, opts]),
    getByPlaceholder: (text, opts) => calls.push(['getByPlaceholder', text, opts]),
    getByTestId: (id) => calls.push(['getByTestId', id]),
    locator: (sel) => calls.push(['locator', sel]),
  };
  resolvePlaywrightLocator(mockPage, "getByRole('button', { name: 'Proceed (Step 2)' })");
  resolvePlaywrightLocator(mockPage, "getByLabel('Email')");
  resolvePlaywrightLocator(mockPage, "getByPlaceholder('Your email *')");
  resolvePlaywrightLocator(mockPage, "getByTestId('proceed-1')");
  resolvePlaywrightLocator(mockPage, "[data-test='nav-cart']");

  assert.deepEqual(calls, [
    ['getByRole', 'button', { name: 'Proceed (Step 2)' }],
    ['getByLabel', 'Email', undefined],
    ['getByPlaceholder', 'Your email *', undefined],
    ['getByTestId', 'proceed-1'],
    ['locator', "[data-test='nav-cart']"],
  ]);
});

test('run-qa-checks: scanTraceability fails closed on specs without scenarios/, root wave* plans, and Automatable Now with [UNEXPLORED]', () => {
  const dir = makeTmpDir('qa-checks-spec-gate-');
  try {
    fs.mkdirSync(path.join(dir, 'tests/ui'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tests/ui/checkout.spec.ts'), 'test("CHK-01: ok", async () => {});\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'wave1-toolshop-test-plan.md'), '# Plan\n', 'utf8');

    const noScenarios = scanTraceability(dir);
    assert.equal(noScenarios.skipped, false);
    assert.equal(noScenarios.hits.length, 2);
    assert.ok(noScenarios.hits.some((h) => /forbidden root wave\*/.test(h)));
    assert.ok(noScenarios.hits.some((h) => /Spec-Before-Code Gate/.test(h)));

    fs.rmSync(path.join(dir, 'wave1-toolshop-test-plan.md'));
    fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'scenarios/checkout.md'),
      [
        '| **Requirement / Contract Ref** | `https://example.test/checkout` |',
        '| **Risk Severity** | `TBD` |',
        '| **Testability / Discovery** | `Automatable Now` |',
        '| **Discovery Evidence** | `<fill>` |',
        '### `CHK-01`: Ok',
        '- `[UNEXPLORED: payment step]`',
      ].join('\n'),
      'utf8',
    );

    const badSpec = scanTraceability(dir);
    assert.equal(badSpec.skipped, false);
    assert.equal(badSpec.hits.length, 3);
    assert.ok(badSpec.hits.some((h) => /Risk Severity/.test(h)));
    assert.ok(badSpec.hits.some((h) => /Discovery Evidence/.test(h)));
    assert.ok(badSpec.hits.some((h) => /Automatable Now is forbidden/.test(h)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('qa-snapshot: readKitBudget enforces Two-Tier Token Budget caps (17000 total, 2500 max-file, 850 rule)', () => {
  assert.deepEqual(KIT_TOKEN_CAPS, { coreTotal: 17000, coreMaxFile: 2500, alwaysOnRule: 850 });
  const workspaceRoot = path.resolve(__dirname, '../../..');
  const liveSummary = readKitBudget(workspaceRoot);
  assert.match(liveSummary, /\/17000 tok/);
  assert.match(liveSummary, /\/2500\)/);
  assert.match(liveSummary, /\/850 tok/);
  assert.equal(/\[OVER CAP/.test(liveSummary), false);

  const dir = makeTmpDir('qa-budget-over-');
  try {
    fs.mkdirSync(path.join(dir, 'core'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'core/99-huge.md'), 'word '.repeat(2600), 'utf8');
    const overSummary = readKitBudget(dir);
    assert.match(overSummary, /\[OVER CAP: 99>2500\]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: REPORT_HISTORY default off writes latest only without runs/', () => {
  const dir = makeTmpDir('qa-hist-off-');
  try {
    const file = path.join(dir, 'results.json');
    const saveFile = path.join(dir, 'reports', 'summary.md');
    const runsDir = path.join(dir, 'reports', 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');

    const env = { ...process.env, REPORT_HISTORY: '', CI: '' };
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--save', saveFile, '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(res.status, 0);
    assert.equal(fs.existsSync(saveFile), true);
    assert.equal(fs.existsSync(runsDir), false);

    const envFalse = { ...process.env, REPORT_HISTORY: 'false', CI: '' };
    const resFalse = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--save', saveFile, '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
      { encoding: 'utf8', env: envFalse },
    );
    assert.equal(resFalse.status, 0);
    assert.equal(fs.existsSync(runsDir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: REPORT_HISTORY=true + --label creates archive folder, meta.json, and index.md', () => {
  const dir = makeTmpDir('qa-hist-basic-');
  try {
    const file = path.join(dir, 'results.json');
    const runsDir = path.join(dir, 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');

    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--label', 'regression', '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(res.status, 0);

    const expectedFolder = '20261213-100000_local_regression_CLEAN-PASS';
    const runFolder = path.join(runsDir, expectedFolder);
    assert.equal(fs.existsSync(path.join(runFolder, 'summary.md')), true);
    const meta = JSON.parse(fs.readFileSync(path.join(runFolder, 'meta.json'), 'utf8'));
    assert.equal(meta.folder, expectedFolder);
    assert.equal(meta.timestamp, '2026-12-13T10:00:00.000Z');
    assert.equal(meta.env, 'local');
    assert.equal(meta.label, 'regression');
    assert.equal(meta.status, 'Clean Pass');
    assert.deepEqual(meta.counts, { passed: 1, failed: 0, flaky: 0, skipped: 0, total: 1 });
    assert.equal(meta.hasHtml, false);
    assert.equal(meta.hasEvidence, false);

    const indexMd = fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8');
    assert.match(indexMd, /Total Archived Runs:\*\* 1/);
    assert.match(indexMd, /20261213-100000_local_regression_CLEAN-PASS\/summary\.md/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: archived HTML isolates ./evidence/ even if latest evidence/ is deleted', () => {
  const dir = makeTmpDir('qa-hist-html-');
  try {
    const pngBase64 = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    const file = path.join(dir, 'results.json');
    const latestHtml = path.join(dir, 'reports', 'uat-report.html');
    const latestEvidence = path.join(dir, 'reports', 'evidence');
    const runsDir = path.join(dir, 'reports', 'runs');
    fs.writeFileSync(
      file,
      JSON.stringify({
        suites: [
          makePwSpec('CHK-05', {
            results: [
              {
                status: 'passed',
                duration: 100,
                attachments: [{ name: 'uat-step-final', contentType: 'image/png', body: pngBase64 }],
              },
            ],
          }),
        ],
        errors: [],
      }),
      'utf8',
    );

    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--html', latestHtml, '--runs-dir', runsDir, '--now', '2026-12-13T11:00:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(res.status, 0);
    assert.match(res.stderr, /\[warn\] UAT HTML archived without --meta/);

    fs.rmSync(latestEvidence, { recursive: true, force: true });

    const runFolder = path.join(runsDir, '20261213-110000_local_uat_CLEAN-PASS');
    const archivedHtml = fs.readFileSync(path.join(runFolder, 'uat-report.html'), 'utf8');
    assert.match(archivedHtml, /src="\.\/evidence\//);
    assert.equal(/\.\.\/evidence\//.test(archivedHtml), false);

    const archivedEvFiles = fs.readdirSync(path.join(runFolder, 'evidence'));
    assert.equal(archivedEvFiles.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: archive precedence (CI=true disables, --history overrides CI, --no-history always disables)', () => {
  const dir = makeTmpDir('qa-hist-prec-');
  try {
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');

    const runsCi = path.join(dir, 'runs-ci');
    const resCi = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--runs-dir', runsCi, '--now', '2026-12-13T12:00:00Z'],
      { encoding: 'utf8', env: { ...process.env, CI: 'true', REPORT_HISTORY: 'true' } },
    );
    assert.equal(resCi.status, 0);
    assert.equal(fs.existsSync(runsCi), false);

    const runsCiForce = path.join(dir, 'runs-ci-force');
    const resCiForce = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--history', '--runs-dir', runsCiForce, '--now', '2026-12-13T12:00:00Z'],
      { encoding: 'utf8', env: { ...process.env, CI: 'true', REPORT_HISTORY: '' } },
    );
    assert.equal(resCiForce.status, 0);
    assert.equal(fs.existsSync(path.join(runsCiForce, 'index.md')), true);

    const runsNoHist = path.join(dir, 'runs-no-hist');
    const resNoHist = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--no-history', '--runs-dir', runsNoHist, '--now', '2026-12-13T12:00:00Z'],
      { encoding: 'utf8', env: { ...process.env, CI: '', REPORT_HISTORY: 'true' } },
    );
    assert.equal(resNoHist.status, 0);
    assert.equal(fs.existsSync(runsNoHist), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: --reindex self-heals index.md after manual folder deletion', () => {
  const dir = makeTmpDir('qa-hist-reindex-');
  try {
    const file = path.join(dir, 'results.json');
    const runsDir = path.join(dir, 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');
    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };

    assert.equal(
      spawnSync(
        process.execPath,
        [PARSER_PATH, '--file', file, '--label', 'init', '--runs-dir', runsDir, '--now', '2026-12-13T09:00:00Z'],
        { encoding: 'utf8', env },
      ).status,
      0,
    );
    assert.equal(
      spawnSync(
        process.execPath,
        [PARSER_PATH, '--file', file, '--label', 'regression', '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
        { encoding: 'utf8', env },
      ).status,
      0,
    );

    assert.match(fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8'), /Total Archived Runs:\*\* 2/);

    const deletedFolder = '20261213-090000_local_init_CLEAN-PASS';
    fs.rmSync(path.join(runsDir, deletedFolder), { recursive: true, force: true });

    const reindexRes = spawnSync(
      process.execPath,
      [PARSER_PATH, '--reindex', '--runs-dir', runsDir, '--now', '2026-12-13T10:05:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(reindexRes.status, 0);

    const updatedIndex = fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8');
    assert.match(updatedIndex, /Total Archived Runs:\*\* 1/);
    assert.equal(updatedIndex.includes(deletedFolder), false);
    assert.match(updatedIndex, /20261213-100000_local_regression_CLEAN-PASS/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: identical --now and parameters append -2 collision suffix without overwriting', () => {
  const dir = makeTmpDir('qa-hist-collision-');
  try {
    const file = path.join(dir, 'results.json');
    const runsDir = path.join(dir, 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');
    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };
    const cliArgs = [PARSER_PATH, '--file', file, '--label', 'init', '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'];

    assert.equal(spawnSync(process.execPath, cliArgs, { encoding: 'utf8', env }).status, 0);
    assert.equal(spawnSync(process.execPath, cliArgs, { encoding: 'utf8', env }).status, 0);

    assert.equal(fs.existsSync(path.join(runsDir, '20261213-100000_local_init_CLEAN-PASS', 'summary.md')), true);
    assert.equal(fs.existsSync(path.join(runsDir, '20261213-100000_local_init_CLEAN-PASS-2', 'summary.md')), true);
    const indexMd = fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8');
    assert.match(indexMd, /Total Archived Runs:\*\* 2/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('R1 Tier Gate: @smoke skipped + @regression passed fails closed; @smoke passed passes; --require-tier critical enforces', () => {
  const dir = makeTmpDir('qa-r1-tier-');
  try {
    const r1Data = {
      suites: [
        makePwSpec('SMK-01 skipped', {
          tags: ['@smoke', '@ui'],
          status: 'skipped',
          expectedStatus: 'skipped',
          results: [{ status: 'skipped', duration: 0 }],
        }),
        makePwSpec('REG-01 passed', {
          tags: ['@regression', '@ui'],
          status: 'expected',
          expectedStatus: 'passed',
          results: [{ status: 'passed', duration: 50 }],
        }),
      ],
      errors: [],
    };
    const f1 = path.join(dir, 'r1.json');
    fs.writeFileSync(f1, JSON.stringify(r1Data), 'utf8');

    const summary = analyzeReport(f1, r1Data, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Fail');
    assert.ok(summary.evaluation.reasons.some((r) => /REQUIRED_TIER_ZERO_PASSED/.test(r)));

    const resFail = spawnSync(process.execPath, [PARSER_PATH, '--file', f1, '--now', '2026-12-13'], { encoding: 'utf8' });
    assert.equal(resFail.status, 1);
    assert.match(resFail.stdout, /REQUIRED_TIER_ZERO_PASSED/);

    const smokePassData = {
      suites: [makePwSpec('SMK-01 passed', { tags: ['@smoke', '@ui'] })],
      errors: [],
    };
    const f2 = path.join(dir, 'smoke-pass.json');
    fs.writeFileSync(f2, JSON.stringify(smokePassData), 'utf8');
    const resPass = spawnSync(process.execPath, [PARSER_PATH, '--file', f2, '--now', '2026-12-13'], { encoding: 'utf8' });
    assert.equal(resPass.status, 0);
    assert.match(resPass.stdout, /Clean Pass/);

    const resReqCrit = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', f2, '--require-tier', 'critical', '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(resReqCrit.status, 1);
    assert.match(resReqCrit.stdout, /REQUIRED_TIER_ZERO_PASSED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-01 Playwright: empty results[] fails closed; expected test.fail() is not softFinding; unexpected pass fails', () => {
  const dir = makeTmpDir('qa-p101-');
  try {
    const emptyResData = {
      suites: [
        {
          title: 'empty.spec.ts',
          specs: [{ title: 'EMP-01', file: 'tests/ui/empty.spec.ts', line: 1, tags: ['@smoke'], tests: [{ results: [] }] }],
        },
      ],
      errors: [],
    };
    const fEmpty = path.join(dir, 'empty-res.json');
    fs.writeFileSync(fEmpty, JSON.stringify(emptyResData), 'utf8');
    const sEmpty = analyzeReport(fEmpty, emptyResData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sEmpty.canonicalStatus, 'Fail');
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fEmpty, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 1);

    const expectedFailData = {
      suites: [
        makePwSpec('TF-01 known bug issue:BUG-42', {
          tags: ['@smoke'],
          status: 'expected',
          expectedStatus: 'failed',
          results: [{ status: 'failed', duration: 40, error: { message: 'Expected button disabled' } }],
        }),
      ],
      errors: [],
    };
    const fTf = path.join(dir, 'test-fail.json');
    fs.writeFileSync(fTf, JSON.stringify(expectedFailData), 'utf8');
    const sTf = analyzeReport(fTf, expectedFailData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sTf.softFindingItems.length, 0);
    assert.equal(sTf.expectedFailItems.length, 1);
    assert.equal(
      spawnSync(process.execPath, [PARSER_PATH, '--file', fTf, '--fail-on-flaky', '--now', '2026-12-13'], { encoding: 'utf8' }).status,
      0,
    );

    const unexpPassData = {
      suites: [
        makePwSpec('TF-02 unexpected pass', {
          tags: ['@smoke'],
          status: 'unexpected',
          expectedStatus: 'failed',
          results: [{ status: 'passed', duration: 40 }],
        }),
      ],
      errors: [],
    };
    const fUnexp = path.join(dir, 'test-fail-unexp.json');
    fs.writeFileSync(fUnexp, JSON.stringify(unexpPassData), 'utf8');
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fUnexp, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R2 Cucumber: [passed, pending, skipped] and empty/missing-status steps fail closed; [passed] passes', () => {
  const dir = makeTmpDir('qa-r2-cuke-');
  try {
    const pendingData = [
      {
        name: 'Checkout',
        uri: 'features/checkout.feature',
        elements: [
          {
            type: 'scenario',
            name: 'CHK-01 partial',
            line: 5,
            tags: [{ name: '@smoke' }],
            steps: [
              { result: { status: 'passed', duration: 1000000 } },
              { result: { status: 'pending', duration: 0 } },
              { result: { status: 'skipped', duration: 0 } },
            ],
          },
        ],
      },
    ];
    const fPending = path.join(dir, 'cuke-pending.json');
    fs.writeFileSync(fPending, JSON.stringify(pendingData), 'utf8');
    const sPending = analyzeCucumberReport(fPending, pendingData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sPending.canonicalStatus, 'Fail');
    assert.ok(sPending.counts.pending > 0);
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fPending, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 1);

    const emptyStepsData = [
      {
        name: 'Checkout',
        uri: 'features/checkout.feature',
        elements: [
          { type: 'scenario', name: 'CHK-02 empty', line: 10, steps: [] },
          { type: 'scenario', name: 'CHK-03 nostatus', line: 15, steps: [{ name: 'no result' }] },
        ],
      },
    ];
    const sEmpty = analyzeCucumberReport('cuke-empty.json', emptyStepsData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sEmpty.canonicalStatus, 'Fail');

    const passData = [
      {
        name: 'Checkout',
        uri: 'features/checkout.feature',
        elements: [
          {
            type: 'scenario',
            name: 'CHK-04 ok',
            line: 20,
            tags: [{ name: '@smoke' }],
            steps: [{ result: { status: 'passed', duration: 1000000 } }],
          },
        ],
      },
    ];
    const fPass = path.join(dir, 'cuke-pass.json');
    fs.writeFileSync(fPass, JSON.stringify(passData), 'utf8');
    const sPass = analyzeCucumberReport(fPass, passData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sPass.canonicalStatus, 'Clean Pass');
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fPass, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R4 UAT HTML Parity & Defect Status: all-skipped + Ready to Ship shows Fail + CONFLICT; Closed S2 is 0 blockers', () => {
  const dir = makeTmpDir('qa-r4-html-');
  try {
    const skippedData = {
      suites: [
        makePwSpec('CHK-01 skipped', {
          tags: ['@smoke'],
          status: 'skipped',
          expectedStatus: 'skipped',
          results: [{ status: 'skipped', duration: 0 }],
        }),
      ],
      errors: [],
    };
    const metaFile = path.join(dir, 'meta.json');
    const jsonFile = path.join(dir, 'results.json');
    const htmlFile = path.join(dir, 'uat.html');
    fs.writeFileSync(jsonFile, JSON.stringify(skippedData), 'utf8');
    fs.writeFileSync(
      metaFile,
      JSON.stringify({
        reportTitle: 'UAT',
        releaseRecommendation: 'Ready to Ship',
        defects: [
          { id: 'DEF-1', classification: 'Confirmed Defect', severity: 'S2', status: 'Closed' },
        ],
      }),
      'utf8',
    );

    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', jsonFile, '--html', htmlFile, '--meta', metaFile, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 1);
    const html = fs.readFileSync(htmlFile, 'utf8');
    assert.match(html, /class="pill-fail">Fail<\/span>/);
    assert.match(html, /CONFLICT/);
    assert.match(html, /Human Review Required/);

    const passSummary = analyzeReport(jsonFile, { suites: [makePwSpec('CHK-01')], errors: [] }, '2026-12-13T00:00:00Z', '2026-12-13');
    const evalClosed = evaluateReleaseGate(passSummary, {
      meta: { defects: [{ id: 'D1', classification: 'Confirmed Defect', severity: 'S2', status: 'Closed' }] },
    });
    assert.equal(evalClosed.openBlockers, 0);
    assert.equal(evalClosed.canonicalStatus, 'Clean Pass');

    const evalOpen = evaluateReleaseGate(passSummary, {
      meta: { defects: [{ id: 'D2', classification: 'Confirmed Defect', severity: 'S2', status: 'Open' }] },
    });
    assert.equal(evalOpen.openBlockers, 1);
    assert.equal(evalOpen.canonicalStatus, 'Fail');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R5 Multi-file Merge & Evidence Origin: relative proof.png resolves regardless of order, no overwrite, rejects dupes & foreign JSON', () => {
  const dir = makeTmpDir('qa-r5-merge-');
  try {
    const pngBytes = Buffer.from('89504e470d0a1a0a', 'hex');
    const oneDir = path.join(dir, 'one');
    const twoDir = path.join(dir, 'two');
    fs.mkdirSync(oneDir, { recursive: true });
    fs.mkdirSync(twoDir, { recursive: true });
    fs.writeFileSync(path.join(oneDir, 'proof.png'), pngBytes);
    fs.writeFileSync(path.join(twoDir, 'proof.png'), pngBytes);

    const rOne = {
      suites: [
        makePwSpec('ONE-01', {
          tags: ['@smoke'],
          results: [{ status: 'passed', duration: 50, attachments: [{ name: 'proof', contentType: 'image/png', path: 'proof.png' }] }],
        }),
      ],
      errors: [],
    };
    const rTwo = {
      suites: [
        makePwSpec('TWO-01', {
          tags: ['@critical'],
          results: [{ status: 'passed', duration: 50, attachments: [{ name: 'proof', contentType: 'image/png', path: 'proof.png' }] }],
        }),
      ],
      errors: [],
    };
    const fOne = path.join(oneDir, 'report.json');
    const fTwo = path.join(twoDir, 'report.json');
    fs.writeFileSync(fOne, JSON.stringify(rOne), 'utf8');
    fs.writeFileSync(fTwo, JSON.stringify(rTwo), 'utf8');

    const htmlA = path.join(dir, 'out-a', 'uat.html');
    const evA = path.join(dir, 'out-a', 'evidence');
    const resA = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', fOne, '--file', fTwo, '--html', htmlA, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(resA.status, 0);
    assert.equal(fs.readdirSync(evA).length, 2);

    const htmlB = path.join(dir, 'out-b', 'uat.html');
    const evB = path.join(dir, 'out-b', 'evidence');
    const resB = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', fTwo, '--file', fOne, '--html', htmlB, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(resB.status, 0);
    assert.equal(fs.readdirSync(evB).length, 2);

    const resDup = spawnSync(process.execPath, [PARSER_PATH, '--file', fOne, '--file', fOne], { encoding: 'utf8' });
    assert.equal(resDup.status, 1);
    assert.match(resDup.stderr, /DUPLICATE_INPUT_FILE/);

    const fForeign = path.join(dir, 'foreign.json');
    fs.writeFileSync(fForeign, JSON.stringify({ other: 123 }), 'utf8');
    const resForeign = spawnSync(process.execPath, [PARSER_PATH, '--file', fForeign], { encoding: 'utf8' });
    assert.equal(resForeign.status, 1);
    assert.match(resForeign.stderr, /INVALID_REPORT_FORMAT/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


const CAPTURE_FLOW_PATH = path.resolve(__dirname, '../capture-flow.mjs');

test('P1-02 Scope & Assertion Isolation: missing scope throws SCOPE_NOT_FOUND, excludes page title/outside text, supports getByRole', async () => {
  const mockMissingPage = {
    locator: () => {
      const l = {
        first: () => l,
        waitFor: async () => {
          throw new Error('Timeout');
        },
        count: async () => 0,
      };
      return l;
    },
  };
  await assert.rejects(
    () => resolveScopeLocator(mockMissingPage, '#missing-box', 50),
    /SCOPE_NOT_FOUND/,
  );

  const boxLocator = {
    first: () => boxLocator,
    waitFor: async () => {},
    count: async () => 1,
    ariaSnapshot: async () => '- text "INSIDE_BOX"',
    evaluate: async (fn, arg) => {
      if (arg !== undefined) return { totalMatched: 1, shown: 1, items: ['button "INSIDE_BOX"'] };
      return 'INSIDE_BOX';
    },
  };
  const mockScopedPage = {
    url: () => 'https://example.test/page',
    title: async () => 'ONLY_TITLE',
    getByRole: (role) => (role === 'main' ? boxLocator : { first: () => ({ count: async () => 0 }) }),
    locator: (sel) => (sel === '#box' ? boxLocator : { first: () => ({ count: async () => 0 }) }),
  };

  const resolvedRole = await resolveScopeLocator(mockScopedPage, "getByRole('main')", 50);
  assert.equal(resolvedRole, boxLocator);

  const snap = await buildCompactSnapshot(mockScopedPage, '#box', 50);
  assert.equal(snap.includes('ONLY_TITLE'), false);
  assert.equal(snap.includes('SAVED_OUTSIDE'), false);
  assert.match(snap, /INSIDE_BOX/);

  assertScopedContent(snap, ['INSIDE_BOX'], ['ONLY_TITLE', 'SAVED_OUTSIDE'], 'dumpSnapshot');
  assert.throws(
    () => assertScopedContent(snap, ['ONLY_TITLE'], [], 'dumpSnapshot'),
    /expectContains failed/,
  );
});

test('P1-03 Auth Mode Isolation: none ignores existing state file; storage-state fails fast if missing and passes when valid', () => {
  const dir = makeTmpDir('qa-p103-auth-');
  try {
    const existingState = path.join(dir, 'state.json');
    fs.writeFileSync(existingState, JSON.stringify({ cookies: [], origins: [] }), 'utf8');

    const anonOpts = resolveAuthContextOptions({ mode: 'none', storageState: existingState });
    assert.equal(anonOpts.mode, 'none');
    assert.equal(anonOpts.storageState, undefined);

    const missingState = path.join(dir, 'missing-state.json');
    assert.throws(
      () => resolveAuthContextOptions({ mode: 'storage-state', storageState: missingState }),
      /AUTH_STORAGE_STATE_MISSING/,
    );

    const validOpts = resolveAuthContextOptions({ mode: 'storage-state', storageState: existingState });
    assert.equal(validOpts.mode, 'storage-state');
    assert.equal(validOpts.storageState, path.resolve(existingState));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-04 Deep PII Redaction: redactArtifactDeep redacts demo@example.test across all 5 disk artifacts including loc and nested probe', () => {
  const pii = 'demo@example.test';
  const artifacts = {
    map: {
      meta: { url: `https://app.test/?email=${pii}`, title: `User ${pii}` },
      ui: {
        interactive: [{ role: 'button', name: `Edit ${pii}`, loc: `getByRole('button', { name: 'Edit ${pii}' })` }],
      },
    },
    failureMap: {
      ui: { feedback: [{ kind: 'alert', loc: `[aria-label="${pii}"]`, text: `Failed for ${pii}` }] },
    },
    probe: {
      selector: `getByText('${pii}')`,
      dom: { text: pii, parent: { id: pii } },
    },
    failureProbe: {
      selector: `getByLabel('${pii}')`,
      error: `Click failed for ${pii}`,
      probe: { selector: `[data-user="${pii}"]`, dom: { text: `Logged in: ${pii}` } },
    },
    summary: {
      status: 'FAILED',
      failedStep: { selector: `text=${pii}`, error: `Error for ${pii}` },
    },
  };

  for (const [key, payload] of Object.entries(artifacts)) {
    const redacted = redactArtifactDeep(payload, true);
    const json = JSON.stringify(redacted, null, 2);
    assert.equal(json.includes(pii), false, `PII leaked in ${key}`);
    assert.match(json, /\[REDACTED_EMAIL\]/);
  }
});

test('R6 UTF-8 Indented Byte Cap: enforceMapBudget keeps JSON.stringify(..., null, 2) <= 16384 bytes for ASCII and Unicode', () => {
  const longAscii = 'x'.repeat(62);
  const asciiMap = {
    meta: { url: 'https://example.test/items', title: 'Items' },
    ui: {
      interactive: Array.from({ length: 70 }, (_, i) => ({
        role: 'button',
        name: `btn-${i}-${longAscii}`,
        loc: `getByRole('button', { name: 'btn-${i}-${longAscii}' })`,
      })),
    },
  };
  const outAscii = enforceMapBudget(asciiMap, 16384);
  const asciiBytes = Buffer.byteLength(JSON.stringify(outAscii, null, 2), 'utf8');
  assert.ok(asciiBytes <= 16384, `Expected <= 16384, got ${asciiBytes}`);
  assert.equal(outAscii.meta.truncated, true);

  const unicodeLabel = '日本語テスト🚀'.repeat(8);
  const unicodeMap = {
    meta: { url: 'https://example.test/unicode', title: 'Unicode' },
    ui: {
      interactive: Array.from({ length: 65 }, (_, i) => ({
        role: 'button',
        name: `${i}-${unicodeLabel}`,
        loc: `getByRole('button', { name: '${i}-${unicodeLabel}' })`,
      })),
    },
  };
  const outUnicode = enforceMapBudget(unicodeMap, 16384);
  const unicodeBytes = Buffer.byteLength(JSON.stringify(outUnicode, null, 2), 'utf8');
  assert.ok(unicodeBytes <= 16384, `Expected <= 16384, got ${unicodeBytes}`);
  assert.equal(outUnicode.meta.truncated, true);

  // Boundary check near 16383/16384
  const exactMap = { meta: { url: 'https://example.test' }, ui: { interactive: [{ role: 'button', name: 'a'.repeat(16200), loc: '#a' }] } };
  const outExact = enforceMapBudget(exactMap, 16384);
  assert.ok(Buffer.byteLength(JSON.stringify(outExact, null, 2), 'utf8') <= 16384);
});

test('P2-01 Empty Flow Guard: capture-flow --flow with empty steps[] exits 1 with EMPTY_FLOW_STEPS without launching browser', () => {
  const dir = makeTmpDir('qa-p201-empty-flow-');
  try {
    const flowFile = path.join(dir, 'empty-flow.json');
    fs.writeFileSync(flowFile, JSON.stringify({ auth: { mode: 'none' }, steps: [] }), 'utf8');

    const res = spawnSync(process.execPath, [CAPTURE_FLOW_PATH, '--flow', flowFile], { encoding: 'utf8' });
    assert.equal(res.status, 1);
    assert.match(res.stderr, /EMPTY_FLOW_STEPS/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
