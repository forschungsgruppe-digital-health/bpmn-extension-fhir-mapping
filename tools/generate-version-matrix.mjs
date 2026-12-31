#!/usr/bin/env node
/**
 * Generate the version matrix page of the documentation site.
 *
 * One row per published package version, read from the release tag
 * (`fhir-mapping-v<version>`): the namespace URI, the declared peer ranges,
 * the demo dependency versions resolved in the lockfile, and the Node.js majors
 * CI runs on. `docs-site/published-versions.json` records which versions are
 * published and where; `--refresh` rebuilds it from npmjs.com and GitHub
 * Packages (the latter with the gh CLI).
 *
 * As long as nothing is published, the page says so and shows the development
 * state of the checkout instead, clearly labelled as unreleased.
 *
 * The release tags need git. In a copy of the repository without git, such as
 * the build context of the Docker preview, the committed page is the snapshot:
 * it is kept as it is, and `--check` fails because it cannot compare.
 *
 * Usage:
 *   node tools/generate-version-matrix.mjs            write the page
 *   node tools/generate-version-matrix.mjs --check    fail when the page is stale
 *   node tools/generate-version-matrix.mjs --refresh  re-read the registries, then write
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = join(repoRoot, 'docs-site/src/content/docs/version-matrix.md');
const releasesPath = join(repoRoot, 'docs-site/published-versions.json');
const NPM = 'npmjs.com';
const GH_PACKAGES = 'GitHub Packages';
const tagPrefix = 'fhir-mapping-v';
const descriptorPath = 'extension/src/moddle/fhir-mapping.json';
const WORKING_TREE = 'working tree';
const peers = [
  'bpmn-js',
  'bpmn-js-properties-panel',
  '@bpmn-io/properties-panel'
];
const demoPackages = [
  'bpmn-js',
  'bpmn-js-properties-panel',
  '@bpmn-io/properties-panel',
  'vite'
];

function readText(source, path) {
  return source === WORKING_TREE
    ? readFileSync(join(repoRoot, path), 'utf8')
    : execFileSync('git', [ 'show', `${source}:${path}` ], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: [ 'ignore', 'pipe', 'ignore' ]
    });
}

/**
 * Whether the release tags can be read: git is installed and `root` is inside
 * a repository.
 *
 * @param {string} [root] - Directory to look at.
 * @param {typeof execFileSync} [run]
 * @returns {boolean}
 */
export function hasGitRepository(root = repoRoot, run = execFileSync) {
  try {
    // A git hook in a linked worktree gets GIT_DIR, which would answer for every
    // directory.
    const env = { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined };
    run('git', [ 'rev-parse', '--git-dir' ], { cwd: root, env, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * What to do with the page.
 *
 * @param {object} state
 * @param {boolean} state.published - `published-versions.json` lists a version.
 * @param {boolean} state.git - The release tags can be read.
 * @param {boolean} state.pageExists - The page is in the tree.
 * @param {boolean} state.check - Called with `--check`.
 * @returns {'render' | 'keep'} `keep`: leave the committed page as it is.
 * @throws {Error} When the page can be neither rendered nor kept.
 */
export function pageAction({ published, git, pageExists, check }) {
  if (!published || git) return 'render';
  if (check) {
    throw new Error('The version matrix is read from the release tags and cannot be checked without git.');
  }
  if (!pageExists) {
    throw new Error('The version matrix is read from the release tags. Without git, the committed page is needed, and it is missing.');
  }
  return 'keep';
}

function readJson(source, path) {
  return JSON.parse(readText(source, path));
}

/**
 * The Node.js majors a workflow names, in its matrix or for a single job.
 *
 * @param {string} workflow - Content of `validate.yml`.
 * @returns {string} For example `Node 22, 24`.
 */
export function nodeVersions(workflow) {
  const values = [ ...workflow.matchAll(/^\s*node-version:\s*(\[[^\]]*\]|["']?\d[^\s#]*)/gm) ]
    .flatMap(([ , value ]) => value.replace(/[[\]"']/g, '').split(','))
    .map(value => Number.parseInt(value, 10))
    .filter(Number.isInteger);
  const majors = [ ...new Set(values) ].sort((a, b) => a - b);
  return majors.length ? `Node ${majors.join(', ')}` : 'Not declared';
}

function getLockedVersion(lock, name) {
  const paths = [
    `demo/node_modules/${name}`,
    `node_modules/${name}`
  ];
  const entry = paths.map(path => lock.packages?.[path]).find(Boolean);
  return entry?.version || 'Not locked';
}

function getRow(source, label) {
  const manifest = readJson(source, 'extension/package.json');
  const lock = readJson(source, 'package-lock.json');
  const descriptor = readJson(source, descriptorPath);
  const peersText = peers
    .map(name => `${name} ${manifest.peerDependencies?.[name] || 'not declared'}`)
    .join('<br>');
  const testedText = demoPackages
    .map(name => `${name} ${getLockedVersion(lock, name)}`)
    .join('<br>');
  return {
    version: manifest.version,
    source: label,
    namespace: `${descriptor.prefix}: ${descriptor.uri}`,
    peers: peersText,
    tested: testedText,
    node: nodeVersions(readText(source, '.github/workflows/validate.yml'))
  };
}

function escapeCell(value) {
  return String(value).replaceAll('|', '\\|');
}

/**
 * Reduce the version lists of the registries to releases and release candidates.
 *
 * @param {{ npm?: string[], github?: string[] }} listed - Versions each registry lists.
 * @returns {Record<string, string[]>} Version → registries it is published to, newest first.
 */
export function publishedVersions({ npm = [], github = [] }) {
  const isRelease = version => /^\d+\.\d+\.\d+(?:-rc(?:[.-]?\d+(?:[.-][0-9A-Za-z-]+)*)?)?$/i.test(version);
  const found = {};
  for (const [ registry, names ] of [ [ NPM, npm ], [ GH_PACKAGES, github ] ]) {
    for (const name of names) {
      if (isRelease(name) && !found[name]?.includes(registry)) (found[name] ??= []).push(registry);
    }
  }
  return Object.fromEntries(Object.keys(found).sort(compareVersionsDescending).map(version => [ version, found[version] ]));
}

/**
 * The versions npmjs.com lists. A version that is staged there and not yet
 * approved is not listed. The registry is named in full, so no `.npmrc` that
 * sends the scope to another registry changes the answer.
 *
 * @param {string} name - Package name, with its scope.
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<string[]>}
 */
export async function npmVersions(name, fetchImpl = fetch) {
  const response = await fetchImpl(`https://registry.npmjs.org/${name.replace('/', '%2F')}`, {
    headers: { accept: 'application/vnd.npm.install-v1+json' }
  });
  // npmjs.com answers 404 for a package that has never been published.
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`npmjs.com answered ${response.status} for ${name}.`);
  return Object.keys((await response.json()).versions ?? {});
}

/**
 * The versions GitHub Packages lists, read with the gh CLI.
 *
 * @param {string} name - Package name, with its scope: the owner on GitHub.
 * @param {typeof execFileSync} [run]
 * @returns {string[]}
 */
export function githubVersions(name, run = execFileSync) {
  const [ scope, unscoped ] = name.replace(/^@/, '').split('/');
  try {
    return run('gh', [
      'api', '--paginate', `orgs/${scope}/packages/npm/${unscoped}/versions?per_page=100`, '--jq', '.[].name'
    ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] }).trim().split('\n').filter(Boolean);
  } catch (error) {
    // GitHub answers 404 for a package that has never been published.
    if (!/HTTP 404/.test(String(error.stderr || error.message))) throw error;
    return [];
  }
}

export function compareVersionsDescending(a, b) {
  const parse = version => {
    const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
    if (!match) throw new Error(`Invalid package version: ${version}`);
    return { core: match.slice(1, 4).map(BigInt), prerelease: match[4]?.split('.') };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    if (left.core[i] !== right.core[i]) return left.core[i] > right.core[i] ? -1 : 1;
  }
  if (!left.prerelease || !right.prerelease) {
    return left.prerelease ? 1 : right.prerelease ? -1 : 0;
  }
  for (let i = 0; i < Math.max(left.prerelease.length, right.prerelease.length); i++) {
    const x = left.prerelease[i];
    const y = right.prerelease[i];
    if (x === undefined || y === undefined) return x === undefined ? 1 : -1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return BigInt(x) > BigInt(y) ? -1 : 1;
    if (xn !== yn) return xn ? 1 : -1;
    return x > y ? -1 : 1;
  }
  return 0;
}

async function refreshPublishedVersions() {
  const { name } = readJson(WORKING_TREE, 'extension/package.json');
  const versions = publishedVersions({ npm: await npmVersions(name), github: githubVersions(name) });
  writeFileSync(releasesPath, `${JSON.stringify(versions, null, 2)}\n`);
}

const tableHead = [
  '| Extension version | Source | Namespace URI | Declared peer ranges | Locked demo versions | CI Node |',
  '| --- | --- | --- | --- | --- | --- |'
];

function tableRow(row) {
  return `| ${escapeCell(row.version)} | ${escapeCell(row.source)} | \`${escapeCell(row.namespace)}\` | ${row.peers} | ${row.tested} | ${escapeCell(row.node)} |`;
}

export function renderMatrix(customReleasesPath = releasesPath, rowResolver = getRow) {
  const published = JSON.parse(readFileSync(customReleasesPath, 'utf8'));
  const versions = Object.keys(published).sort(compareVersionsDescending);

  const lines = [
    '---',
    'title: Version matrix',
    'description: Published packages and the versions declared or resolved by their release tags.',
    'editUrl: false',
    '---',
    ''
  ];

  if (versions.length) {
    const rows = versions.map(version => {
      const tag = `${tagPrefix}${version}`;
      const row = rowResolver(tag, `${tag}<br>${published[version].join(', ')}`);
      if (row.version !== version) {
        throw new Error(`${tag} points to package version ${row.version}.`);
      }
      return row;
    });
    lines.push(
      'This table lists the releases and release candidates of the package, read from their',
      'Git tags. *Source* names the registries that had the version when the snapshot was',
      'taken: installing from npmjs.com needs no login, from GitHub Packages a token. The',
      'snapshot is refreshed explicitly after publishing.',
      '',
      ...tableHead,
      ...rows.map(tableRow)
    );
  } else {
    lines.push(
      ':::caution[No release yet]',
      'No version of the package has been published. The row below describes the',
      'development state this site was built from, not a release.',
      ':::',
      '',
      ...tableHead,
      tableRow(rowResolver(WORKING_TREE, 'unreleased<br>development state'))
    );
  }

  lines.push(
    '',
    'The table separates declared compatibility ranges from the exact demo dependencies',
    'resolved in the committed lockfile. The lockfile versions are the repository\'s exercised',
    'integration stack, not an exhaustive compatibility matrix for every version in the peer',
    'ranges.',
    '',
    'The CI column lists the Node.js majors configured in `validate.yml`; it does not pin the',
    'runner\'s exact Node.js or npm patch version.',
    '',
    'The namespace URI is versioned separately from the package; see',
    '[Namespace v1](/ns/fhir-mapping/v1/). FHIR versions and FHIR package versions are',
    'configuration, not part of this matrix; see',
    '[Default configuration](/configuration/defaults/).',
    '',
    'For how releases are published and how maintainers refresh this snapshot, see',
    '[Contributing](/contributing/#releases).',
    ''
  );
  return lines.join('\n');
}

async function run() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && ![ '--check', '--refresh' ].includes(args[0]))) {
    throw new Error('Usage: node tools/generate-version-matrix.mjs [--check|--refresh]');
  }

  if (args[0] === '--refresh') await refreshPublishedVersions();
  const action = pageAction({
    published: Object.keys(readJson(WORKING_TREE, 'docs-site/published-versions.json')).length > 0,
    git: hasGitRepository(),
    pageExists: existsSync(outputPath),
    check: args[0] === '--check'
  });
  if (action === 'keep') {
    console.log(`Kept ${outputPath}: no git repository to read the release tags from.`);
    return;
  }
  const rendered = renderMatrix();
  if (args[0] === '--check') {
    if (!existsSync(outputPath) || readFileSync(outputPath, 'utf8') !== rendered) {
      console.error(`${outputPath} is out of date.`);
      console.error('Run `npm run docs:versions` and commit the result.');
      process.exitCode = 1;
      return;
    }
    console.log('Version matrix is up to date.');
    return;
  }

  writeFileSync(outputPath, rendered);
  console.log(`Wrote ${outputPath}`);
}

if (isMain(import.meta.url)) {
  run().catch(error => {
    console.error(`generate-version-matrix: ${error.message}`);
    process.exitCode = 1;
  });
}
