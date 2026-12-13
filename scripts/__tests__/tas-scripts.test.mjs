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
} from '../parse-playwright-json.mjs';
import { scanForbidden, scanTraceability } from '../run-qa-checks.mjs';
import {
  redactUrl,
  redactText,
  normalizeApiPath,
  computeMapDelta,
  enforceMapBudget,
  parsePlaywrightLocatorExpr,
  resolvePlaywrightLocator,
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
