#!/usr/bin/env node
//
// Version check (docs/validation.md#version-check): every file that carries the
// release version has the same one, and Release Please is set up to change all of
// them.
//
// What is compared: the manifest, package.json, two places in package-lock.json,
// and every entry of "extra-files" in release-please-config.json. The entries are
// read the way Release Please reads them; one that this check cannot read fails.
//
// The released package is the single entry of "packages" there: the root (".") or
// a workspace such as "extension". For a workspace, package.json is the one in its
// directory, extra-files paths start there unless they begin with "/", and its
// entry in the root package-lock.json must be listed.
//
// Release Please only logs an extra-files path it cannot find. After a rename, the
// file would keep its old version without an error. So the check also fails on a
// path that does not exist, and on a descriptor, the XSD next to it or a published
// lint plugin that is not listed. A repository without .bpmnlintrc has no descriptor.
//
// In a repository made from the template, it fails too while CHANGELOG.md holds
// only the releases of the template: `npm run version:reset` has not run yet.
//
// It only reads. Not compared, on purpose: the version in the namespace `uri`,
// which is that of the data format, and demo/package.json, which is private.
//
// Usage: node tools/check-versions.mjs [--root <dir>]   (default: the repository root)
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHANGELOG, MANIFEST, RELEASE_CONFIG, TEMPLATE_REPOSITORY, UNRELEASED, changelogOwner, releaseVersions, repositoryOf
} from './lib/versions.mjs';

const USAGE = 'usage: node tools/check-versions.mjs [--root <dir>]';
const args = process.argv.slice(2);
let root = fileURLToPath(new URL('..', import.meta.url));
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root' && i + 1 < args.length) root = resolve(args[++i]);
  else {
    console.error(`error: unexpected argument "${args[i]}"\n${USAGE}`);
    process.exit(2);
  }
}

const { problems, found, reference, path } = releaseVersions({ root });

// The package.json of the released package.
let pkg = {};
try {
  pkg = JSON.parse(readFileSync(join(root, path, 'package.json'), 'utf8'));
} catch {
  // Reported by releaseVersions().
}
const changelog = changelogOwner({ root, manifest: pkg, path });
const CHANGELOG_FILE = path === '.' ? CHANGELOG : `${path}/${CHANGELOG}`;
if (changelog === 'template') {
  problems.push(
    `${CHANGELOG_FILE} holds the releases of ${TEMPLATE_REPOSITORY}, the template this repository was created from, ` +
      'and none of its own. Release Please would continue that history: a first release above the template\'s ' +
      'version, with a link to a tag this repository does not have. Run "npm run version:reset" once, before ' +
      'the first release (docs/using-the-template.md#start-your-own-version-history).'
  );
}

const mismatched = reference ? found.filter((f) => f.version !== reference.version) : [];

if (problems.length || mismatched.length) {
  for (const p of problems) console.error(`FAIL versions: ${p}`);
  if (mismatched.length) {
    console.error(
      `FAIL versions: ${mismatched.length} place(s) differ from ${MANIFEST}, ` +
        'the release Release Please tracks (ADR-0001: one version across all artifacts):'
    );
    const width = Math.max(...found.map((f) => f.version.length));
    for (const f of found) {
      const note = f === reference ? '   (reference)' : f.version !== reference.version ? '   <- differs' : '';
      console.error(`     ${f.version.padEnd(width)}  ${f.where}${note}`);
    }
    console.error(
      '     Release Please sets all of these in one release PR. A place that differs was missed by an\n' +
        '     updater (check its extra-files entry in release-please-config.json) or edited by hand.\n' +
        '     Do not edit a version just to make this check pass; see docs/releasing.md#when-a-release-run-fails.'
    );
  }
  process.exit(1);
}

console.log(`OK   versions: ${reference.version} in all ${found.length} places that carry the release version:`);
for (const f of found) console.log(`     ${f.where}`);
console.log(
  `     ${RELEASE_CONFIG}: every extra-files path exists, and the list covers each registered descriptor, ` +
    `its XSD and each published lint plugin${path === '.' ? '' : `; the released package is ${path}/`}`
);

// A copy of the template made before the template's first release has no
// CHANGELOG.md to tell it by, so this is a hint, not a failure.
const repository = repositoryOf(pkg);
if (changelog === 'none' && repository && repository !== TEMPLATE_REPOSITORY && reference.version !== UNRELEASED) {
  console.log(
    `     note: there is no ${CHANGELOG_FILE}, but Release Please takes ${reference.version} for your last release. ` +
      'If you have not released anything yet, run "npm run version:reset" ' +
      '(docs/using-the-template.md#start-your-own-version-history).'
  );
}
