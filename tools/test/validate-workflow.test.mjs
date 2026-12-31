// The contract of validate.yml (tools/lib/repository-baseline.mjs, gateGaps).
//
// The ruleset on `main` requires one check, `validate`, and the release
// workflow calls validate.yml before it tags a release. Both rely on a few
// properties of the file, not on its gate jobs: a repository created from the
// template may run other jobs, more of them, under other names
// (docs/continuous-integration.md#what-a-copy-may-change). So this test checks
// the properties, and passes for any gate that has them.
//
// Pinned actions and `persist-credentials: false` are checked for every
// workflow by action-pins.test.mjs and by fileGaps(), which this test runs too.
//
// Run: npm run test:tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/config.mjs';
import { GATE, fileGaps, gateGaps } from '../lib/repository-baseline.mjs';

const WORKFLOWS = '.github/workflows';
const SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1';

test(`${GATE} keeps the contract the ruleset and the release workflow rely on`, () => {
  assert.deepEqual(gateGaps(readFileSync(join(ROOT, GATE), 'utf8')), []);
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['publish:check'], 'node tools/check-publish.mjs');
});

// A job of this repository, not of the contract. If it went missing, nothing
// would connect the peer ranges with versions that were tested.
test('the job lowest-peers tests the lowest peer versions, and validate needs it', () => {
  const text = readFileSync(join(ROOT, GATE), 'utf8');
  const job = /^  lowest-peers:\n((?: {4}.*\n|\n)+)/m.exec(text)?.[1] ?? '';
  const commands = [...job.matchAll(/^ {8}run: (.+)$/gm)].map(([, command]) => command);
  const wanted = [
    /^npm ci --legacy-peer-deps$/,
    /^node tools\/peer-matrix\.mjs install$/,
    /^npm test --workspace=extension /,
    /^npm run test:panel --workspace=extension /
  ];
  // In this order, and nothing after `install` may bring other versions back.
  assert.equal(commands.length, wanted.length, commands.join('\n'));
  wanted.forEach((command, index) => assert.match(commands[index], command));
  assert.doesNotMatch(job, /^\s+(?:- )?(?:if|continue-on-error):/m);
  assert.match(text, /^    needs: \[.*\blowest-peers\b.*\]$/m);
});

test('the workflows pin their actions, leave no token on disk, and only validate.yml has a job named validate', () => {
  const files = new Map(readdirSync(join(ROOT, WORKFLOWS)).map((name) => [`${WORKFLOWS}/${name}`, {}]));
  const text = (path) => (files.has(path) ? readFileSync(join(ROOT, path), 'utf8') : null);
  assert.deepEqual(fileGaps({ files, text }).filter((gap) => gap.startsWith(`\`${WORKFLOWS}/`)), []);
});

// A gate as a repository created from the template may write it: other jobs,
// a browser matrix, block lists, quotes.
const gate = (change = (text) => text) => change(`name: validate

on:
  push:
    branches:
      - main
      - dev
  pull_request:
  workflow_call:

permissions:
  contents: read

jobs:
  unit:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node-version: [22, 24]
    steps:
      - uses: actions/checkout@${SHA} # v7.0.1
        with:
          persist-credentials: false
      - id: install
        run: npm ci
      - run: npm test
      - name: Publish check
        if: \${{ !cancelled() && (vars.NPM_PUBLISH != '' || vars.GH_PACKAGES_PUBLISH != '') }}
        env:
          NPM_PUBLISH: \${{ vars.NPM_PUBLISH }}
          GH_PACKAGES_PUBLISH: \${{ vars.GH_PACKAGES_PUBLISH }}
          REPO_PRIVATE: \${{ github.event.repository.private }}
        run: npm run publish:check

  browser:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - run: npx playwright test

  "audit":
    runs-on: ubuntu-latest
    steps:
      - run: |
          npm audit --omit=dev --audit-level=high

  validate:
    # The required check.
    needs:
      - unit
      - browser
      - audit
    if: always()
    runs-on: ubuntu-latest
    permissions: {}
    steps:
      - env:
          RESULTS: \${{ toJSON(needs) }}
        run: node -e 'process.exit(Object.values(JSON.parse(process.env.RESULTS)).every((n) => n.result === "success") ? 0 : 1)'
`);

test('a gate with jobs of its own keeps the contract', () => {
  assert.deepEqual(gateGaps(gate()), []);
  // The forms of the template: one line, and each result by name.
  const named = gate((text) => text
    .replace(/    needs:\n(?: {6}- \w+\n)+/, '    needs: [unit, browser, audit]\n')
    .replace('if: always()', 'if: ${{ always() }}')
    .replace('${{ toJSON(needs) }}', '${{ needs.unit.result }} ${{ needs.browser.result }} ${{ needs.audit.result }}'));
  assert.deepEqual(gateGaps(named), []);
  // The publish check in a block, behind other conditions that hold in a
  // release run, and steps that may fail where nothing relies on them.
  const written = gate((text) => text
    .replace('        run: npm run publish:check', '        continue-on-error: false\n        run: |\n          npm run publish:check')
    .replace("if: ${{ !cancelled() && (vars.NPM_PUBLISH != '' || vars.GH_PACKAGES_PUBLISH != '') }}",
      "if: ${{ always() && steps.install.outcome == 'success' && (vars.GH_PACKAGES_PUBLISH != '' || vars.NPM_PUBLISH != '') }}")
    .replace('      - run: npm test\n', '      - run: npm test\n      - run: npx codecov\n        continue-on-error: true\n'));
  assert.notEqual(written, gate());
  assert.deepEqual(gateGaps(written), []);
  // A push without a filter runs for every branch.
  assert.deepEqual(gateGaps(gate((text) => text.replace(/  push:\n(?: {4,}.*\n)+/, '  push:\n'))), []);
});

test('each part of the contract that is missing is named', () => {
  const broken = {
    'no pull_request': [(t) => t.replace('  pull_request:\n', ''), /does not run on `pull_request`/],
    'no workflow_call': [(t) => t.replace('  workflow_call:\n', ''), /no `workflow_call` trigger/],
    'no push to dev': [(t) => t.replace('      - dev\n', ''), /does not run on a push to `dev`$/],
    'no push at all': [(t) => t.replace(/  push:\n(?: {4,}.*\n)+/, ''), /does not run on a push to `main`, `dev`$/],
    'no workflow permissions': [(t) => t.replace('permissions:\n  contents: read\n', ''), /no top-level `permissions:`/],
    'a write scope for every job': [(t) => t.replace('permissions:\n  contents: read\n', 'permissions:\n  contents: write\n'), /top-level `permissions:` grant a write scope/],
    'no job validate': [(t) => t.replace('  validate:\n', '  result:\n'), /no job `validate`/],
    'a gate job validate does not need': [(t) => t.replace('      - browser\n', ''), /does not need `browser`/],
    'validate skipped after a failure': [(t) => t.replace('    if: always()\n', ''), /lacks `if: \$\{\{ always\(\) \}\}`/],
    'validate that also runs on a condition': [(t) => t.replace('if: always()', "if: always() && github.ref == 'x'"), /lacks `if: \$\{\{ always\(\) \}\}`/],
    'a result nobody reads': [
      (t) => t.replace('${{ toJSON(needs) }}', '${{ needs.unit.result }}'), /does not read the result of `browser`, `audit`/
    ],
    'no publish check': [(t) => t.replace('npm run publish:check', 'npm run lint'), /no gate job runs `npm run publish:check`/],
    'a publish check only for npm': [
      (t) => t.replace(" || vars.GH_PACKAGES_PUBLISH != ''", ''), /must run whenever a publish variable is set/
    ],
    'a publish check without the variables': [
      (t) => t.replace('          NPM_PUBLISH: ${{ vars.NPM_PUBLISH }}\n', ''), /does not pass `NPM_PUBLISH: \$\{\{ vars\.NPM_PUBLISH \}\}` in its `env:`/
    ],
    'a publish check only in pull requests': [
      (t) => t.replace("if: ${{ !cancelled() && (vars.NPM_PUBLISH", "if: ${{ github.event_name == 'pull_request' && (vars.NPM_PUBLISH"), /must run whenever a publish variable is set/
    ],
    'a publish check only when both variables are set': [
      (t) => t.replace("vars.NPM_PUBLISH != '' ||", "vars.NPM_PUBLISH != '' &&"), /must run whenever a publish variable is set/
    ],
    'a publish check whose result does not count': [
      (t) => t.replace('        run: npm run publish:check', '        run: npm run publish:check || true'), /must run only that/
    ],
    'a publish check in a longer script': [
      (t) => t.replace('        run: npm run publish:check', '        run: |\n          npm run publish:check\n          echo done'), /must run only that/
    ],
    'a publish check that may fail': [
      (t) => t.replace('        run: npm run publish:check', '        continue-on-error: true\n        run: npm run publish:check'), /`npm run publish:check` has `continue-on-error`/
    ],
    'an audit that may fail': [
      (t) => t.replace('      - run: |\n          npm audit', '      - continue-on-error: true\n        run: |\n          npm audit'), /`npm audit --audit-level=high` has `continue-on-error`/
    ],
    'a gate job that may fail': [
      (t) => t.replace('  browser:\n    runs-on: ubuntu-latest\n', '  browser:\n    runs-on: ubuntu-latest\n    continue-on-error: true\n'), /the job `browser` has `continue-on-error`/
    ],
    'a gate job that may fail for some of its matrix': [
      (t) => t.replace('  unit:\n    runs-on: ubuntu-latest\n', '  unit:\n    runs-on: ubuntu-latest\n    continue-on-error: ${{ matrix.experimental }}\n'), /the job `unit` has `continue-on-error`/
    ],
    'a publish check in a comment': [(t) => t.replace('        run: npm run publish:check', '        # run: npm run publish:check\n        run: true'), /no gate job runs `npm run publish:check`/],
    'no audit': [(t) => t.replace('npm audit --omit=dev --audit-level=high', 'npm outdated'), /no gate job runs `npm audit --audit-level=high`/],
    'an audit that fails on nothing': [(t) => t.replace(' --audit-level=high', ' --audit-level=critical'), /no gate job runs `npm audit --audit-level=high`/]
  };
  for (const [why, [change, message]] of Object.entries(broken)) {
    const text = gate(change);
    assert.notEqual(text, gate(), `${why}: the case changes nothing`);
    const gaps = gateGaps(text);
    assert.equal(gaps.length, 1, `${why}: ${JSON.stringify(gaps)}`);
    assert.match(gaps[0], message, why);
  }
  // Only the gate: validate alone checks nothing.
  const alone = gateGaps('on: [push, pull_request, workflow_call]\npermissions: {}\njobs:\n  validate:\n    if: always()\n    steps:\n      - run: npm run publish:check && npm audit --audit-level=high\n');
  assert.match(alone.join('\n'), /the job `validate` is the only one/);
});

test('a job named validate in another workflow is reported', () => {
  const other = `${WORKFLOWS}/checks.yml`;
  const files = new Map([[GATE, {}], [other, {}]]);
  const text = (path) => ({ [GATE]: gate(), [other]: 'permissions:\n  contents: read\njobs:\n  validate:\n    steps:\n      - run: true\n' })[path] ?? null;
  const gaps = fileGaps({ files, text }).filter((gap) => gap.startsWith('`.github/'));
  assert.equal(gaps.length, 1, JSON.stringify(gaps));
  assert.match(gaps[0], /^`\.github\/workflows\/checks\.yml`: a job named `validate`.*only `\.github\/workflows\/validate\.yml` may have one$/);
});
