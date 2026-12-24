#!/usr/bin/env node
//
// Publish check: can the next release reach the registries that are turned on, and
// where does each package go? The gate runs it once NPM_PUBLISH or
// GH_PACKAGES_PUBLISH is set (tools/lib/publish.mjs says what their values
// mean). It fails on
//   - an unknown value of a setting;
//   - a placeholder or text of the template, or a broken packaging rule
//     (check-package-conventions.mjs --publish);
//   - a version that is no SemVer, has build metadata, or is a prerelease without a
//     usable dist-tag ("latest" for a stable version, "rc" for 1.0.0-rc.1);
//   - packages with different versions;
//   - a repository.url other than this repository: npm would refuse the package;
//   - npmjs.com in a private repository;
//   - GitHub Packages with a main package outside the owner's scope, or a lint
//     plugin that would reach no registry;
//   - capital letters in a name, or "private": true;
//   - a script that npm would run when it packs or publishes: the release packs
//     with --ignore-scripts;
//   - a publishConfig other than "access": "public";
//   - a host other than github.com.
//
// It cannot see the settings on npmjs.com or of the organization. The publish jobs
// report those (docs/publishing.md).
//
// The main package is the one Release Please releases: the root, or the workspace
// that release-please-config.json names, such as extension/ under a private root.
// A private lint plugin is not published and not checked.
//
// With --pack, the release workflow also writes one tarball per package and
// publish-plan.json. Both registries get exactly these files. It passes the tag
// of the release with --release-tag: the check fails unless that tag is
// v<version> or ends with -v<version>, so a run never packs another version
// than the one that was tagged.
//
// Usage:
//   node tools/check-publish.mjs [--npm true|stage|false] [--github-packages true|false]
//                                [--repository <owner>/<repo>] [--private true|false]
//                                [--pack <empty dir>] [--release-tag <tag>] [--root <dir>]
// Each option overrides its environment variable: NPM_PUBLISH,
// GH_PACKAGES_PUBLISH, GITHUB_REPOSITORY, REPO_PRIVATE. GITHUB_SERVER_URL names
// the host. --root is the current directory by default. A check that needs a missing
// value is skipped and named.
// Exit 0 = can be published, or publishing is off; 1 = cannot; 2 = usage. With --pack
// in GitHub Actions, it also sets the output plan-sha256, the hash of the plan.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintPluginWorkspaces } from './lib/lint-plugins.mjs';
import { runNpm } from './lib/npm.mjs';
import { publishPlan, readSettings, REGISTRIES, tagFitsVersion } from './lib/publish.mjs';
import { releasePackagePath } from './lib/versions.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const USAGE = 'usage: node tools/check-publish.mjs [--npm true|stage|false] [--github-packages true|false] ' +
  '[--repository <owner>/<repo>] [--private true|false] [--pack <empty dir>] [--release-tag <tag>] [--root <dir>]';
const PLAN_FILE = 'publish-plan.json';

const options = {};
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const m = /^--(npm|github-packages|repository|private|pack|release-tag|root)(?:=(.*))?$/.exec(args[i]);
  const value = m && (m[2] ?? args[++i]);
  if (!m || value === undefined || (value.trim() === '' && ['pack', 'root', 'repository'].includes(m[1]))) {
    console.error(`error: ${m ? `--${m[1]} needs a value` : `unexpected argument "${args[i]}"`}\n${USAGE}`);
    process.exit(2);
  }
  options[m[1]] = value;
}

const root = resolve(options.root ?? process.cwd());
const inActions = process.env.GITHUB_ACTIONS === 'true';
// The data of a workflow command: %, CR and LF escaped, as the runner reads it.
const escapeData = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const fail = (message) => {
  console.error(`FAIL publish: ${message}`);
  if (inActions) console.log(`::error title=Publish check::${escapeData(message)}`);
};
const notice = (message) => {
  console.log(`note publish: ${message}`);
  if (inActions) console.log(`::notice title=Publish check::${escapeData(message)}`);
};

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

const settings = readSettings({
  npm: options.npm ?? process.env.NPM_PUBLISH,
  githubPackages: options['github-packages'] ?? process.env.GH_PACKAGES_PUBLISH
});
// A typo must not pass for "off": fix the variables before anything else.
if (settings.errors.length) {
  for (const message of settings.errors) fail(message);
  process.exit(1);
}
const visibility = options.private ?? process.env.REPO_PRIVATE ?? '';
if (!['true', 'false', ''].includes(visibility)) {
  fail(`--private (REPO_PRIVATE) is "${visibility}", but it must be "true", "false" or unset`);
  process.exit(1);
}
const isPrivate = visibility === 'true';
const repository = (options.repository ?? process.env.GITHUB_REPOSITORY ?? '').trim() || undefined;

const main = releasePackagePath({ root });
if (main.problem) {
  fail(main.problem);
  process.exit(1);
}
const label = (dir) => (dir === '.' ? 'package.json' : `${dir}/package.json`);
const pkg = readJson(join(root, label(main.path)));
const plugins = lintPluginWorkspaces({ root });
const packages = [
  { label: label(main.path), dir: main.path, manifest: pkg },
  ...plugins.filter(({ manifest }) => !manifest.private)
    .map(({ dir, manifest }) => ({ label: label(dir), dir, manifest }))
];

const plan = publishPlan({
  packages,
  settings,
  repository,
  isPrivate,
  serverUrl: process.env.GITHUB_SERVER_URL || 'https://github.com'
});

if (settings.npm === 'off' && !settings.githubPackages) {
  if (options.pack !== undefined) {
    fail('--pack, but publishing is off (NPM_PUBLISH and GH_PACKAGES_PUBLISH unset or "false"): nothing to pack');
    process.exit(1);
  }
  console.log('OK   publish: publishing is off (NPM_PUBLISH and GH_PACKAGES_PUBLISH unset or "false"), nothing to check');
  process.exit(0);
}

let failed = plan.errors.length > 0;
for (const message of plan.errors) fail(message);
// The tag Release Please made must be the one of the version packed here. It is
// another one when a re-run of an older run tagged a newer release.
if (options['release-tag'] !== undefined) {
  const tag = options['release-tag'].trim();
  if (!tagFitsVersion(tag, pkg.version)) {
    failed = true;
    fail(tag === ''
      ? `no release tag was given (--release-tag is empty), so nothing says that version ${pkg.version} was released`
      : `the release has the tag ${tag}, but ${label(main.path)} has the version ${pkg.version}: the tag must be ` +
        `v${pkg.version} or end with -v${pkg.version}. Nothing was packed or published. ` +
        'See docs/releasing.md#when-a-release-run-fails.');
  }
}
for (const message of plan.notices) notice(message);
for (const { dir, manifest } of plugins.filter((p) => p.manifest.private)) {
  notice(`${label(dir)}: ${manifest.name} is private, so it is not published`);
}
if (visibility === '' && settings.npm !== 'off') {
  notice('the visibility of the repository is not known (REPO_PRIVATE or --private), so it is not checked; ' +
    'npmjs.com needs a public repository');
}

// The conventions of both packages, plus the template placeholders.
const conventions = spawnSync(process.execPath, [join(HERE, 'check-package-conventions.mjs'), '--publish'], {
  cwd: root,
  stdio: 'inherit'
});
if (conventions.status !== 0) {
  failed = true;
  fail('`check-package-conventions.mjs --publish` failed (see above): a template placeholder or a packaging ' +
    'convention stops the publish');
}

if (failed) process.exit(1);

const mode = { publish: 'publish', stage: 'stage (a maintainer approves each version with 2FA)' }[settings.npm];
console.log(`OK   publish: release ${pkg.version} with the dist-tag "${plan.tag}"` +
  (settings.npm === 'off' ? '' : `; npmjs.com: ${mode}`) +
  (settings.githubPackages ? `; GitHub Packages: publish${plan.scope ? ` (scope ${plan.scope.slice(0, -1)})` : ''}` : ''));
for (const p of plan.packages) {
  const where = p.registries.map((r) => REGISTRIES[r].label).join(' and ');
  console.log(`     ${p.name}@${p.version} -> ${where}`);
}

if (options.pack === undefined) process.exit(0);

// --- pack ---------------------------------------------------------------------
// One tarball per package, from the files as committed: --ignore-scripts, and
// the plan above refuses a package with a lifecycle script npm would run here
// (check-package-conventions.mjs reads the same file list). The destination
// must be empty, so the publish jobs find this run's files and nothing else.
const destination = resolve(options.pack);
let present;
try {
  mkdirSync(destination, { recursive: true });
  present = readdirSync(destination);
} catch (err) {
  fail(`cannot pack into ${destination}: ${err.message}`);
  process.exit(1);
}
if (present.length) {
  fail(`${destination} is not empty (${present.slice(0, 5).join(', ')}${present.length > 5 ? ', ...' : ''}); ` +
    'pack into an empty directory');
  process.exit(1);
}

const written = [];
for (const p of plan.packages) {
  const workspace = p.dir === '.' ? [] : ['--workspace', p.dir];
  const res = runNpm(['pack', '--json', '--ignore-scripts', '--loglevel=error', ...workspace,
    '--pack-destination', destination], { cwd: root });
  let entry;
  try {
    entry = res.status === 0 ? JSON.parse(res.stdout).find((e) => e.name === p.name) : undefined;
  } catch {
    entry = undefined;
  }
  if (!entry || entry.version !== p.version || !existsSync(join(destination, entry.filename))) {
    fail(`npm pack for ${p.name} failed or packed something else (exit ${res.status}): ` +
      `${(res.stderr || res.stdout || '').trim().slice(0, 500)}`);
    process.exit(1);
  }
  written.push({
    name: p.name,
    version: p.version,
    file: entry.filename,
    integrity: entry.integrity,
    shasum: entry.shasum,
    registries: p.registries
  });
  console.log(`     packed ${entry.filename} (${entry.entryCount} files, ${entry.integrity})`);
}

const planText = `${JSON.stringify({
  version: pkg.version,
  tag: plan.tag,
  npm: settings.npm,
  githubPackages: settings.githubPackages,
  repository: repository ?? null,
  packages: written
}, null, 2)}\n`;
writeFileSync(join(destination, PLAN_FILE), planText);
const planSha256 = createHash('sha256').update(planText).digest('hex');
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `plan-sha256=${planSha256}\n`);
console.log(`OK   publish: wrote ${written.length} tarball(s) and ${PLAN_FILE} (sha256 ${planSha256}) to ${destination}`);
