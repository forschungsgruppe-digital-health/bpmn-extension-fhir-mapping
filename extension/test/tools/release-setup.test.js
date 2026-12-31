// What a release would publish, checked with the release tools themselves
// (tools/check-versions.mjs, tools/check-publish.mjs: unchanged copies from
// bpmn-extension-template, which has their full tests). One case for each thing
// this repository relies on:
//   - every file that carries the release version is compared, and a file that
//     differs fails the check; the nine places are fixed here, because the tool
//     compares only what `extra-files` lists;
//   - after a release candidate, a version that nobody asked for fails it, by
//     extension/CHANGELOG.md and not by the root one, which is written by hand;
//   - the publish check accepts the package for npmjs.com (staged) and GitHub
//     Packages, and packs exactly one tarball with the dist-tag of its version;
//   - the tarball holds the licence texts and the source, and nothing else;
//   - the rules of this repository that the template's conventions check does
//     not have: the licence text of the repository, the third-party notices
//     and a "types" condition for every JavaScript entry point.
//
// Run: npx --workspace extension vitest run test/tools/release-setup.test.js
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { runNpm } from '../../../tools/lib/npm.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = file => readFileSync(join(root, file), 'utf8');
const pkg = JSON.parse(read('extension/package.json'));
const REPOSITORY = 'forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
const scratch = mkdtempSync(join(tmpdir(), 'release-setup-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** Runs a tool of tools/ with Node; the publish variables of a CI run do not reach it. */
function tool(name, args, cwd = root) {
  const { NPM_PUBLISH, GH_PACKAGES_PUBLISH, REPO_PRIVATE, GITHUB_ACTIONS, GITHUB_OUTPUT, ...env } = process.env;
  const result = spawnSync(process.execPath, [join(root, 'tools', name), ...args], { cwd, env, encoding: 'utf8' });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

describe('npm run versions', () => {
  // The files that carry the release version, as release-please-config.json lists them.
  const carriers = [
    '.release-please-manifest.json', 'extension/package.json', 'extension/lint/bpmnlint-plugin-fhir-mapping/package.json',
    'extension/src/moddle/fhir-mapping.json', 'schema/fhir-mapping.xsd', 'CITATION.cff', 'codemeta.json',
    'package-lock.json'
  ];

  it('compares every file that carries the release version', () => {
    const { status, out } = tool('check-versions.mjs', []);
    expect(out).toContain(`OK   versions: ${pkg.version} in all 9 places`);
    for (const file of carriers) expect(out).toContain(`     ${file}`);
    expect(out).toContain('packages["extension"].version');
    expect(out).toContain('packages["extension/lint/bpmnlint-plugin-fhir-mapping"].version');
    expect(out).toContain('the released package is extension/');
    expect(status).toBe(0);
  });

  /** A copy of the files the check reads, in the scratch directory `name`. */
  function copyOf(name) {
    const copy = join(scratch, name);
    for (const file of [...carriers, 'release-please-config.json', 'package.json', '.bpmnlintrc']) {
      mkdirSync(dirname(join(copy, file)), { recursive: true });
      cpSync(join(root, file), join(copy, file));
    }
    return copy;
  }

  it('fails when one of them differs, and names it', () => {
    const copy = copyOf('versions');
    expect(tool('check-versions.mjs', ['--root', copy]).status).toBe(0);
    const codemeta = JSON.parse(read('codemeta.json'));
    writeFileSync(join(copy, 'codemeta.json'), `${JSON.stringify({ ...codemeta, version: '0.0.1' }, null, 2)}\n`);
    const { status, out } = tool('check-versions.mjs', ['--root', copy]);
    expect(status).toBe(1);
    expect(out).toMatch(/0\.0\.1\s+codemeta\.json "version"\s+<- differs/);
  });

  it('fails on a version that nobody asked for after a release candidate', () => {
    const copy = copyOf('candidate');
    // The headings as Release Please writes them here, with the component in the tags.
    const compare = `https://github.com/${REPOSITORY}/compare/fhir-mapping-v`;
    const changelog = (...lines) => [
      '# Changelog', `## [${pkg.version}](${compare}0.0.9-rc.1...fhir-mapping-v${pkg.version}) (2026-12-30)`,
      '### Bug Fixes', '* a fix (abc1234)', ...lines, '## 0.0.9-rc.1 (2026-12-29)', '* release 0.0.9-rc.1 (abc1234)', ''
    ].join('\n\n');
    const asked = `* release ${pkg.version} (abc1234)`;

    writeFileSync(join(copy, 'CHANGELOG.md'), changelog(asked));
    writeFileSync(join(copy, 'extension/CHANGELOG.md'), changelog());
    const { status, out } = tool('check-versions.mjs', ['--root', copy]);
    expect(out).toContain(`FAIL versions: nobody asked for ${pkg.version}: its entry in extension/CHANGELOG.md has no line`);
    expect(out).toContain('Release-As: 0.0.9-rc.2');
    expect(status).toBe(1);
    // The message is the one of the template: the headings it names have to exist here too.
    const headings = read('docs/releasing.md').match(/^#+ .+$/gm)
      .map(heading => heading.replace(/^#+ /, '').toLowerCase().replaceAll(' ', '-'));
    const named = [...out.matchAll(/docs\/releasing\.md#([\w-]+)/g)].map(match => match[1]);
    expect(named.length).toBeGreaterThan(0);
    expect(headings).toEqual(expect.arrayContaining(named));

    writeFileSync(join(copy, 'extension/CHANGELOG.md'), changelog(asked));
    expect(tool('check-versions.mjs', ['--root', copy]).status).toBe(0);
  });

  it('has one version in CITATION.cff', () => {
    // The version check reads the first one; a second would keep an old version unseen.
    expect(read('CITATION.cff').match(/^version\s*:.*$/gm)).toEqual([`version: ${pkg.version}`]);
  });

  it('leaves the demo its own version, which its lock entry follows', () => {
    // The version check does not read the private demo.
    expect(JSON.parse(read('package-lock.json')).packages.demo.version).toBe(JSON.parse(read('demo/package.json')).version);
  });
});

describe('npm run publish:check', () => {
  const registries = ['--npm', 'stage', '--github-packages', 'true', '--repository', REPOSITORY, '--private', 'false'];
  const tag = /^\d+\.\d+\.\d+$/.test(pkg.version) ? 'latest' : /-([a-z]+)/.exec(pkg.version)[1];

  it('passes while publishing is off', () => {
    const { status, out } = tool('check-publish.mjs', []);
    expect(out).toContain('publishing is off');
    expect(status).toBe(0);
  });

  it('accepts the package for npmjs.com (staged) and GitHub Packages, and leaves the private lint plugin out', () => {
    const { status, out } = tool('check-publish.mjs', registries);
    expect(out).toContain(`OK   publish: release ${pkg.version} with the dist-tag "${tag}"; npmjs.com: stage`);
    expect(out).toContain(`${pkg.name}@${pkg.version} -> npmjs.com and GitHub Packages`);
    expect(out).toContain('bpmnlint-plugin-fhir-mapping is private, so it is not published');
    expect(out).not.toContain('FAIL');
    expect(status).toBe(0);
  });

  it('rejects another repository, which npm provenance would refuse', () => {
    const { status, out } = tool('check-publish.mjs', [...registries.slice(0, 5), 'someone/else', '--private', 'false']);
    expect(out).toContain('FAIL publish: extension/package.json: repository.url');
    expect(status).toBe(1);
  });

  it('packs one tarball and the plan the publish jobs read', () => {
    const destination = join(scratch, 'packages');
    const { status, out } = tool('check-publish.mjs', [...registries, '--pack', destination]);
    expect(status, out).toBe(0);
    const file = `forschungsgruppe-digital-health-bpmn-extension-fhir-mapping-${pkg.version}.tgz`;
    expect(readdirSync(destination).sort()).toEqual([file, 'publish-plan.json']);
    const plan = JSON.parse(readFileSync(join(destination, 'publish-plan.json'), 'utf8'));
    expect(plan).toMatchObject({ version: pkg.version, tag, npm: 'stage', githubPackages: true, repository: REPOSITORY });
    expect(plan.packages).toHaveLength(1);
    expect(plan.packages[0]).toMatchObject({ name: pkg.name, version: pkg.version, file, registries: ['npm', 'github-packages'] });
    expect(plan.packages[0].integrity).toMatch(/^sha512-/);
  });
});

describe('the tarball', () => {
  // What `npm publish` would upload: the list the release packs from.
  const packed = runNpm(['pack', '--dry-run', '--json', '--ignore-scripts', '--loglevel=error', '--workspace', 'extension'], { cwd: root });
  const paths = packed.status === 0 ? JSON.parse(packed.stdout)[0].files.map(file => file.path).sort() : [];

  it('holds the licence texts, the README and the source, and nothing else', () => {
    expect(packed.status, packed.stderr).toBe(0);
    expect(paths.filter(path => !path.startsWith('src/'))).toEqual(['LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md', 'package.json']);
    expect(paths.filter(path => /(?:^|\/)(?:test|tests|coverage|node_modules)\/|\.test\.|\.env|\.npmrc|\.pem$|\.key$/i.test(path))).toEqual([]);
    expect(paths.length).toBeGreaterThan(20);
    expect(read('extension/LICENSE')).toBe(read('LICENSE'));
  });

  it('holds every entry point the manifest names', () => {
    const targets = [pkg.main, pkg.types, ...Object.values(pkg.bin), ...Object.values(pkg.exports)
      .flatMap(target => (typeof target === 'string' ? [target] : Object.values(target)))];
    for (const target of targets) expect(paths, target).toContain(target.replace(/^\.\//, ''));
  });

  it('is published as committed: raw ESM, no lifecycle script, no registry of its own', () => {
    expect(pkg.type).toBe('module');
    expect(pkg.private).toBeUndefined();
    expect(pkg.publishConfig).toEqual({ access: 'public' });
    expect(Object.keys(pkg.scripts).sort()).toEqual(['test', 'test:coverage', 'test:panel']);
    expect(pkg.repository).toEqual({ type: 'git', url: `git+https://github.com/${REPOSITORY}.git`, directory: 'extension' });
  });

  it('lists the licence text and the third-party notices in "files"', () => {
    for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
      expect(pkg.files, file).toContain(file);
      expect(existsSync(join(root, 'extension', file)), file).toBe(true);
    }
  });

  it('gives every JavaScript entry point a "types" condition', () => {
    const untyped = Object.entries(pkg.exports)
      .filter(([, target]) => (typeof target === 'string' ? target : target.default ?? '').endsWith('.js'))
      .filter(([, target]) => typeof target === 'string' || !target.types)
      .map(([subpath]) => subpath);
    expect(untyped).toEqual([]);
  });
});
