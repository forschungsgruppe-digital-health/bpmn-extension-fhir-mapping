#!/usr/bin/env node
// The lowest supported versions of the peers.
//
// extension/package.json promises a range for each peer, and the lockfile
// holds one new version of it. This tool installs the lowest version of each
// range for the tests of extension/, or checks that these are the versions
// the tests get.
//
// Usage:
//   node tools/peer-matrix.mjs list      print the lowest versions as npm specs
//   node tools/peer-matrix.mjs install   install them without saving, then check
//   node tools/peer-matrix.mjs check     compare what extension/ resolves with them
//
// `install` changes node_modules only: package.json and package-lock.json stay
// as they are, and `npm ci` brings the versions of the lockfile back.
//
// The exit code is the decision: 0 means that the tests of extension/ get the
// lowest versions, 1 that they do not.
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';
import { runNpm } from './lib/npm.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The workspace whose peers are meant, and from where its tests resolve them. */
export const PACKAGE_DIR = 'extension';

const RANGE = /^(?:>=|\^|~)?\s*(\d+\.\d+\.\d+)$/;

/**
 * The lowest version that a range allows. Only the forms that name it are
 * understood: `>=1.2.3`, `^1.2.3`, `~1.2.3` and `1.2.3`.
 *
 * @param {string} range
 * @return {string}
 */
export function lowestVersion(range) {
  const match = RANGE.exec(String(range).trim());
  if (!match) {
    throw new Error(`cannot read the lowest version of the range "${range}": write it as >=1.2.3, ^1.2.3, ~1.2.3 or 1.2.3`);
  }
  return match[1];
}

/**
 * @param {{ peerDependencies?: Record<string, string> }} pkg
 * @return {Record<string, string>} peer name to its lowest version
 */
export function lowestPeers(pkg) {
  const peers = Object.entries(pkg.peerDependencies || {});
  if (!peers.length) throw new Error('the package declares no peerDependencies');
  return Object.fromEntries(peers.map(([ name, range ]) => {
    try {
      return [ name, lowestVersion(range) ];
    } catch (error) {
      throw new Error(`${name}: ${error.message}`, { cause: error });
    }
  }));
}

/** @param {Record<string, string>} peers */
export const specsOf = (peers) => Object.entries(peers).map(([ name, version ]) => `${name}@${version}`);

function versionIn(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

/**
 * The version of a package that a file in `from` gets: the nearest
 * node_modules on the way up, as Node.js and the bundlers look for it.
 *
 * @param {string} name
 * @param {string} from directory
 * @return {string | null} null if the package is not installed
 */
export function resolvedVersion(name, from) {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const version = versionIn(join(dir, 'node_modules', name));
    if (version) return version;
    if (dir === dirname(dir)) return null;
  }
}

/**
 * Copies of the named packages inside the packages of `<dir>/node_modules`,
 * for example node_modules/bpmn-js-properties-panel/node_modules/bpmn-js. npm
 * nests a copy when a dependent does not accept the version above it, and
 * that dependent then runs with the copy.
 *
 * @param {string[]} names
 * @param {string} dir
 * @return {{ name: string, version: string | null, path: string }[]}
 */
export function nestedCopies(names, dir) {
  const found = [];
  const packagesIn = (modules) => {
    let entries;
    try {
      entries = readdirSync(modules);
    } catch {
      return [];
    }
    return entries.filter((entry) => !entry.startsWith('.')).flatMap((entry) => {
      const packages = entry.startsWith('@') ? packagesIn(join(modules, entry)).map((scoped) => `${entry}/${scoped}`) : [ entry ];
      // A link is a workspace, not an installed copy.
      return packages.filter((name) => lstatSync(join(modules, name)).isDirectory());
    });
  };
  const visit = (packageDir, top) => {
    const modules = join(packageDir, 'node_modules');
    for (const name of packagesIn(modules)) {
      const copy = join(modules, name);
      if (!top && names.includes(name)) {
        found.push({ name, version: versionIn(copy), path: relative(dir, copy).split('\\').join('/') });
      }
      visit(copy, false);
    }
  };
  visit(dir, true);
  return found;
}

/**
 * Compares what the tests get with the lowest versions.
 *
 * @param {Record<string, string>} peers peer name to its lowest version
 * @param {(name: string) => string | null} lookup the version the tests resolve
 * @param {(names: string[]) => { name: string, version: string | null, path: string }[]} nested
 * @return {string[]} what differs; empty if the tests get the lowest versions
 */
export function checkInstalled(peers, lookup, nested) {
  const gaps = [];
  for (const [ name, expected ] of Object.entries(peers)) {
    const actual = lookup(name);
    if (actual !== expected) gaps.push(`${name}: expected ${expected}, the tests get ${actual || 'nothing'}`);
  }
  for (const { name, version, path } of nested(Object.keys(peers))) {
    if (version !== peers[name]) {
      gaps.push(`${name}: expected ${peers[name]} only, found a second copy ${version || 'without a version'} in ${path}`);
    }
  }
  return gaps;
}

function main([ command ]) {
  if (![ 'list', 'install', 'check' ].includes(command)) {
    console.error('usage: node tools/peer-matrix.mjs <list|install|check>');
    return 1;
  }

  const packageDir = join(ROOT, PACKAGE_DIR);
  let peers;
  try {
    peers = lowestPeers(JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')));
  } catch (error) {
    console.error(`${PACKAGE_DIR}/package.json: ${error.message}`);
    return 1;
  }
  const specs = specsOf(peers);

  if (command === 'list') {
    console.log(specs.join('\n'));
    return 0;
  }

  if (command === 'install') {
    // For the workspace: its tests must get these versions, while the demo
    // keeps the ones it asks for. --no-save leaves package.json and the
    // lockfile untouched.
    const result = runNpm(
      [ 'install', '--no-save', '--no-audit', '--no-fund', '--workspace', PACKAGE_DIR, ...specs ],
      { cwd: ROOT, stdio: 'inherit' }
    );
    if (result.status !== 0) {
      console.error('npm install failed for the lowest peer versions');
      return 1;
    }
  }

  const gaps = checkInstalled(
    peers,
    (name) => resolvedVersion(name, packageDir),
    (names) => nestedCopies(names, packageDir).map((copy) => ({ ...copy, path: `${PACKAGE_DIR}/${copy.path}` }))
  );
  if (gaps.length) {
    console.error(`The tests of ${PACKAGE_DIR}/ do not get the lowest peer versions:`);
    gaps.forEach((gap) => console.error(` - ${gap}`));
    return 1;
  }
  console.log(`The tests of ${PACKAGE_DIR}/ get the lowest peer versions:`);
  specs.forEach((spec) => console.log(` - ${spec}`));
  return 0;
}

if (isMain(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
