// Guard for what is this repository's own in the release setup. A mistake there
// shows only in a release run, after the release has been tagged.
//
// release-please.yml and its tools are unchanged copies from
// bpmn-extension-template, and the template's tests of them run unchanged too
// (`npm run test:tools`: the jobs of release-please.yml, the contract of
// validate.yml, the Node.js versions). This file checks what those tests leave
// to a repository (docs/continuous-integration.md#what-a-copy-may-change):
//   - no workflow but release-please.yml publishes a package or holds a right to;
//   - validate.yml keeps the job names the ruleset on main requires, and CI runs
//     `npm run validate`, whose parts are fixed here;
//   - release-please-config.json releases the one package in extension/ with
//     the tag fhir-mapping-v<version>, the bump rule of the template and no pin;
//   - the npm scripts that docs/releasing.md and docs/publishing.md name exist.
//
// The workflows are read line by line, without a YAML parser: jobs are the keys
// indented by two spaces under `jobs:`, their fields by four.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const workflowsDir = join(root, '.github/workflows');
const readJson = file => JSON.parse(readFileSync(join(root, file), 'utf8'));

/** The text of a workflow without its comments. */
const code = file => readFileSync(join(workflowsDir, file), 'utf8')
  .split('\n').filter(line => !/^\s*#/.test(line)).map(line => line.replace(/\s+#.*$/, ''));

/** The jobs of a workflow by key: their YAML, name, needs, write scopes and actions. */
function readJobs(file) {
  const lines = code(file);
  const jobs = {};
  let current;
  for (const line of lines.slice(lines.indexOf('jobs:') + 1)) {
    const key = /^ {2}([\w-]+):\s*$/.exec(line)?.[1];
    if (key) current = jobs[key] = [];
    else current?.push(line);
  }
  return Object.fromEntries(Object.entries(jobs).map(([key, body]) => {
    const text = body.join('\n');
    const permissions = /^ {4}permissions:\n((?: {6}.*\n?)+)/m.exec(text)?.[1] ?? '';
    return [key, {
      text,
      name: /^ {4}name:\s*(.+)$/m.exec(text)?.[1] ?? key,
      needs: (/^ {4}needs:\s*(.*)$/m.exec(text)?.[1] ?? '').match(/[\w-]+/g) ?? [],
      environment: /^ {4}environment:\s*(\S+)$/m.exec(text)?.[1],
      write: [...permissions.matchAll(/^ {6}([\w-]+): write/gm)].map(match => match[1]),
      actions: [...text.matchAll(/^\s+(?:- )?uses:\s*([^@\s]+)/gm)].map(match => match[1])
    }];
  }));
}

const files = readdirSync(workflowsDir).filter(file => /\.ya?ml$/.test(file)).sort();
const RELEASE = 'release-please.yml';

describe('the workflows', () => {
  it('are the ones docs/continuous-integration.md lists', () => {
    expect(files).toEqual([
      'docs-preview.yml', 'pages.yml', 'pr-title.yml', 'registry-smoke.yml', RELEASE, 'template-status.yml', 'validate.yml'
    ]);
  });

  it('publish a package only in release-please.yml', () => {
    for (const file of files.filter(name => name !== RELEASE)) {
      expect(code(file).filter(line => /\b(?:npm|pnpm|yarn)\s+(?:stage\s+)?publish\b/.test(line)), file).toEqual([]);
      expect(code(file).join('\n'), file).not.toMatch(/NPM_TOKEN|NODE_AUTH_TOKEN|GH_PACKAGES_TOKEN|registry-url/);
    }
  });

  it('give a token for a registry or for signing only to the jobs known here', () => {
    const holders = files.flatMap(file => Object.entries(readJobs(file))
      .filter(([, job]) => job.write.some(scope => ['id-token', 'packages', 'attestations'].includes(scope)))
      .map(([key]) => `${file}: ${key}`));
    expect(holders).toEqual([
      'docs-preview.yml: deploy',
      'pages.yml: deploy',
      `${RELEASE}: attest`,
      `${RELEASE}: publish-npm`,
      `${RELEASE}: publish-github-packages`
    ]);
    // Outside the release workflow: the Pages deployments, which only deploy.
    for (const file of ['docs-preview.yml', 'pages.yml']) {
      const { deploy } = readJobs(file);
      expect(deploy.actions, file).toEqual(['actions/deploy-pages']);
      expect(deploy.text, file).not.toMatch(/^\s+(?:- )?run:/m);
    }
  });

  it('release in the jobs of the template, each registry in its own environment', () => {
    const release = readJobs(RELEASE);
    expect(Object.keys(release)).toEqual([
      'verify', 'release-please', 'release-pr', 'pack', 'attest', 'publish-npm', 'publish-github-packages', 'publish-disabled'
    ]);
    expect(release.verify.actions).toEqual(['./.github/workflows/validate.yml']);
    expect(release['release-please'].needs).toEqual(['verify']);
    expect(release.pack.needs).toEqual(['verify', 'release-please']);
    expect(release.pack.write).toEqual([]);
    expect(release['publish-npm']).toMatchObject({ name: 'publish (npmjs.com)', environment: 'npm' });
    expect(release['publish-github-packages']).toMatchObject({ name: 'publish (GitHub Packages)', environment: 'github-packages' });
    expect(release.pack.text).toMatch(/^ {8}run: node tools\/check-publish\.mjs --pack /m);
    expect(release.pack.text).not.toMatch(/^\s+run:.*\bnpm (?:ci|install|run)\b/m);
  });

  it('pack with tools that need no installed dependency', () => {
    // The job `pack` runs no `npm ci`, so no tool may import a package from node_modules.
    const seen = new Set();
    const visit = file => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = readFileSync(join(root, file), 'utf8');
      for (const [, specifier] of source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
        if (specifier.startsWith('node:')) continue;
        expect(specifier, `${file} imports ${specifier}`).toMatch(/^\.{1,2}\//);
        visit(join(dirname(file), specifier));
      }
    };
    // check-publish.mjs starts the conventions check as a process of its own.
    for (const entry of ['tools/check-publish.mjs', 'tools/check-package-conventions.mjs']) visit(entry);
    expect([...seen].sort()).toContain('tools/lib/versions.mjs');
  });
});

describe('validate.yml', () => {
  const { validate, ...gate } = readJobs('validate.yml');
  const all = code('validate.yml').join('\n');

  it('keeps the job names the ruleset on main requires', () => {
    // "build-and-test (22)" and "build-and-test (24)": the job key with its matrix values.
    expect(gate['build-and-test'].name).toBe('build-and-test');
    expect(gate['build-and-test'].text).toMatch(/^ {8}node-version: \[22, 24\]$/m);
    expect(gate.conformance.name).toBe('BPMN conformance & conventions');
    expect(Object.keys(gate)).toEqual(['build-and-test', 'conformance', 'lowest-peers']);
    expect(validate.needs.sort()).toEqual(Object.keys(gate).sort());
    expect(validate.text).toMatch(/^ {4}if: \$\{\{ always\(\) \}\}$/m);
    expect(validate.text).toMatch(/^ {4}permissions: \{\}$/m);
  });

  it('runs on every pull request, whatever its base branch, and for the release workflow', () => {
    const on = all.slice(all.indexOf('\non:\n'), all.indexOf('\npermissions:'));
    expect(on).toMatch(/^ {2}pull_request:\n {2}workflow_call:$/m);
    expect(on).toMatch(/^ {2}push:\n {4}branches: \[dev, main\]$/m);
  });

  it('runs `npm run validate` and the audit in one job', () => {
    const { scripts } = readJson('package.json');
    // A fixed list: a part dropped from the script fails here.
    expect(scripts.validate.split('&&').map(part => part.trim())).toEqual([
      'npm run check:packages', 'npm run versions', 'npm run test:tools', 'npm run check:fhir-names',
      'npm run check:conformance', 'npm test', 'npm run test:panel'
    ]);
    expect(scripts.verify).toBe('npm run validate');
    const runs = [...gate.conformance.text.matchAll(/^ {8}run: (npm .+)$/gm)].map(match => match[1]);
    expect(runs).toEqual(['npm ci --legacy-peer-deps', 'npm run validate', 'npm audit --audit-level=high']);
  });

  it('keeps the coverage gate, the demo build, the tool tests and the publish check on every Node.js version', () => {
    // The release packs on the Node.js of .nvmrc and the job above runs on one
    // version only, so the release tools and the publish check run here.
    const job = gate['build-and-test'].text;
    const runs = [...job.matchAll(/^ {8}run: (npm .+)$/gm)].map(match => match[1]);
    expect(runs).toEqual([
      'npm ci --legacy-peer-deps', 'npm run lint:bpmn', 'npm run test:coverage', 'npm run build',
      'npm run test:tools', 'npm run publish:check'
    ]);
    expect(job).toMatch(/^ {10}if npm run lint:invalid; then$/m);
    expect(job).toMatch(/^ {10}node-version: \$\{\{ matrix\.node-version \}\}$/m);
    // The publish check runs only once a variable turns a registry on, and gets both.
    const check = job.slice(job.indexOf('- name: Publish check'));
    expect(check).toMatch(/^ {8}if: .*\(vars\.NPM_PUBLISH != '' \|\| vars\.GH_PACKAGES_PUBLISH != ''\) \}\}$/m);
    expect(check).toMatch(/^ {10}NPM_PUBLISH: \$\{\{ vars\.NPM_PUBLISH \}\}\n {10}GH_PACKAGES_PUBLISH: \$\{\{ vars\.GH_PACKAGES_PUBLISH \}\}$/m);
  });
});

describe('the release configuration', () => {
  const config = readJson('release-please-config.json');
  const manifest = readJson('.release-please-manifest.json');

  it('releases the one package in extension/ as fhir-mapping-v<version>', () => {
    expect(Object.keys(config.packages)).toEqual(['extension']);
    expect(Object.keys(manifest)).toEqual(['extension']);
    expect(config.packages.extension.component).toBe('fhir-mapping');
    expect(config).toMatchObject({
      'release-type': 'node', 'include-component-in-tag': true, 'include-v-in-tag': true, prerelease: true,
      'pull-request-title-pattern': 'chore${scope}: release${component} ${version}'
    });
    // Release Please writes the changelog of the package, not the one at the root.
    expect(config.packages.extension['changelog-path']).toBeUndefined();
    expect(existsSync(join(root, 'extension/CHANGELOG.md'))).toBe(true);
  });

  it('has the bump rule and the changelog sections of the template', () => {
    expect(config).toMatchObject({ 'bump-minor-pre-major': true, 'bump-patch-for-minor-pre-major': false });
    const sections = Object.fromEntries(config['changelog-sections'].map(section => [section.type, !section.hidden]));
    expect(sections).toEqual({ feat: true, fix: true, perf: true, docs: false, refactor: false, chore: false });
  });

  it('pins no version and merges no release pull requests', () => {
    // A version is forced with a Release-As footer (docs/releasing.md#release-candidates).
    // Without `separate-pull-requests`, Release Please separates them by itself
    // while the configuration has one package, so the title of the release
    // pull request follows `pull-request-title-pattern` and names the version.
    const text = JSON.stringify(config);
    for (const key of ['release-as', 'prerelease-type', 'versioning', 'plugins', 'separate-pull-requests', 'draft']) {
      expect(text, key).not.toContain(`"${key}"`);
    }
  });

  it('has the scripts and pages the release guides name', () => {
    const { scripts } = readJson('package.json');
    expect(scripts).toMatchObject({
      versions: 'node tools/check-versions.mjs',
      'publish:check': 'node tools/check-publish.mjs',
      'release:changes': 'node tools/release-changes.mjs',
      'release:sync': 'node tools/release-sync.mjs'
    });
    expect(scripts['test:tools']).toMatch(/^node --test /);
    for (const file of ['.nvmrc', 'docs/releasing.md', 'docs/publishing.md', 'docs/continuous-integration.md']) {
      expect(existsSync(join(root, file)), file).toBe(true);
    }
  });
});
