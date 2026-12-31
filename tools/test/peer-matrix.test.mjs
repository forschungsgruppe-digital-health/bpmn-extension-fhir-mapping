// tools/peer-matrix.mjs: the lowest version of each peer range, and the check
// that the tests of extension/ get exactly these versions.
//
// Run: npm run test:tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PACKAGE_DIR, ROOT, checkInstalled, lowestPeers, lowestVersion, nestedCopies, resolvedVersion, specsOf
} from '../peer-matrix.mjs';

const TOOL = join(ROOT, 'tools/peer-matrix.mjs');
const run = (...args) => spawnSync(process.execPath, [ TOOL, ...args ], { cwd: ROOT, encoding: 'utf8' });

/** A scratch tree: path of a package directory to its version. */
function tree(packages) {
  const root = mkdtempSync(join(tmpdir(), 'peer-matrix-'));
  for (const [ path, version ] of Object.entries(packages)) {
    mkdirSync(join(root, path), { recursive: true });
    writeFileSync(join(root, path, 'package.json'), JSON.stringify({ version }));
  }
  return root;
}

test('the lowest version of a range is the one it names', () => {
  assert.equal(lowestVersion('>=15.0.0'), '15.0.0');
  assert.equal(lowestVersion('>= 3.2.0'), '3.2.0');
  assert.equal(lowestVersion('^5.65.4'), '5.65.4');
  assert.equal(lowestVersion('~1.2.3'), '1.2.3');
  assert.equal(lowestVersion('1.2.3'), '1.2.3');
  for (const range of [ '*', '>15.0.0', '>=15', '>=15.0.0 <19', '^17.0.0 || ^18.0.0', '>=1.0.0-rc.1', 'latest', '' ]) {
    assert.throws(() => lowestVersion(range), /cannot read the lowest version/, range);
  }
});

test('every peer of the package has a lowest version, and the tool lists them', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, PACKAGE_DIR, 'package.json'), 'utf8'));
  const peers = lowestPeers(pkg);
  assert.deepEqual(Object.keys(peers), Object.keys(pkg.peerDependencies));
  for (const [ name, version ] of Object.entries(peers)) {
    assert.ok(pkg.peerDependencies[name].endsWith(version), name);
  }
  const listed = run('list');
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(listed.stdout.trim().split('\n'), specsOf(peers));

  assert.throws(() => lowestPeers({}), /no peerDependencies/);
  assert.throws(() => lowestPeers({ peerDependencies: { 'bpmn-js': '*' } }), /^Error: bpmn-js: cannot read/);
});

test('a range is connected with the version the tests get', () => {
  const installed = { 'bpmn-js': '15.0.0', 'bpmn-js-properties-panel': '5.0.0' };
  const lookup = (name) => installed[name] ?? null;
  const none = () => [];
  assert.deepEqual(checkInstalled(installed, lookup, none), []);
  // A range that promises more than was installed.
  assert.deepEqual(
    checkInstalled(lowestPeers({ peerDependencies: { 'bpmn-js': '>=15.0.0', 'bpmn-js-properties-panel': '>=1.0.0' } }), lookup, none),
    [ 'bpmn-js-properties-panel: expected 1.0.0, the tests get 5.0.0' ]
  );
  assert.deepEqual(checkInstalled({ 'diagram-js': '12.0.0' }, lookup, none), [ 'diagram-js: expected 12.0.0, the tests get nothing' ]);
  // A second copy counts only in another version.
  const copies = () => [
    { name: 'bpmn-js', version: '18.33.1', path: 'extension/node_modules/a/node_modules/bpmn-js' },
    { name: 'bpmn-js-properties-panel', version: '5.0.0', path: 'extension/node_modules/b/node_modules/bpmn-js-properties-panel' }
  ];
  assert.deepEqual(checkInstalled(installed, lookup, copies), [
    'bpmn-js: expected 15.0.0 only, found a second copy 18.33.1 in extension/node_modules/a/node_modules/bpmn-js'
  ]);
});

test('the version is the one of the nearest node_modules, and nested copies are found', () => {
  const root = tree({
    'node_modules/bpmn-js': '18.33.1',
    'node_modules/@bpmn-io/properties-panel': '3.62.0',
    'extension/node_modules/bpmn-js': '15.0.0',
    'extension/node_modules/bpmn-js-properties-panel': '5.0.0',
    'extension/node_modules/bpmn-js-properties-panel/node_modules/@bpmn-io/properties-panel': '3.2.0',
    'extension/node_modules/bpmn-js-properties-panel/node_modules/min-dash': '4.0.0',
    'extension/node_modules/@scope/other/node_modules/bpmn-js': '17.0.0',
    'demo': '0.0.0'
  });
  try {
    const extension = join(root, 'extension');
    // A workspace is linked, as npm does it, and is not a copy.
    symlinkSync(join(root, 'demo'), join(extension, 'node_modules/bpmn-js-properties-panel/node_modules/bpmn-js'), 'dir');

    assert.equal(resolvedVersion('bpmn-js', extension), '15.0.0');
    assert.equal(resolvedVersion('bpmn-js', join(extension, 'test/browser')), '15.0.0');
    assert.equal(resolvedVersion('@bpmn-io/properties-panel', extension), '3.62.0');
    assert.equal(resolvedVersion('bpmn-js', root), '18.33.1');
    assert.equal(resolvedVersion('peer-matrix-not-installed', extension), null);

    const names = [ 'bpmn-js', '@bpmn-io/properties-panel' ];
    assert.deepEqual(nestedCopies(names, extension).sort((a, b) => a.path.localeCompare(b.path)), [
      { name: 'bpmn-js', version: '17.0.0', path: 'node_modules/@scope/other/node_modules/bpmn-js' },
      { name: '@bpmn-io/properties-panel', version: '3.2.0', path: 'node_modules/bpmn-js-properties-panel/node_modules/@bpmn-io/properties-panel' }
    ]);
    assert.deepEqual(nestedCopies(names, join(root, 'demo')), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the tool refuses a command it does not know', () => {
  for (const args of [ [], [ 'remove' ] ]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /usage: node tools\/peer-matrix\.mjs/);
  }
});
