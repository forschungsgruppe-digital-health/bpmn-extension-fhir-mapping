// The version matrix of the site names the registries a version is on
// (tools/generate-version-matrix.mjs). The registries are replaced here: no
// test asks npmjs.com or GitHub.
//
// Run: npx --workspace extension vitest run test/tools/generate-version-matrix.test.js
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  githubVersions, hasGitRepository, nodeVersions, npmVersions, pageAction, publishedVersions, renderMatrix
} from '../../../tools/generate-version-matrix.mjs';

const NAME = '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
const scratch = mkdtempSync(join(tmpdir(), 'version-matrix-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('publishedVersions', () => {
  it('names each registry a version is on, newest first', () => {
    const versions = publishedVersions({
      npm: [ '0.1.0-rc.1', '0.1.0' ],
      github: [ '0.1.0-rc.1', '0.1.0-rc.2', '0.1.0' ]
    });
    expect(Object.entries(versions)).toEqual([
      [ '0.1.0', [ 'npmjs.com', 'GitHub Packages' ] ],
      // Staged on npmjs.com, not yet approved: GitHub Packages has it already.
      [ '0.1.0-rc.2', [ 'GitHub Packages' ] ],
      [ '0.1.0-rc.1', [ 'npmjs.com', 'GitHub Packages' ] ]
    ]);
  });

  it('leaves out what is neither a release nor a candidate', () => {
    expect(publishedVersions({ npm: [ '0.0.0-stage', '0.1.0-beta.1' ], github: [ 'latest' ] })).toEqual({});
    expect(publishedVersions({})).toEqual({});
  });
});

describe('npmVersions', () => {
  const answer = (status, body) => async (url, options) => {
    expect(url).toBe('https://registry.npmjs.org/@forschungsgruppe-digital-health%2Fbpmn-extension-fhir-mapping');
    expect(options.headers.accept).toContain('application/');
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  };

  it('reads the versions of the package', async () => {
    expect(await npmVersions(NAME, answer(200, { versions: { '0.1.0-rc.1': {}, '0.1.0': {} } }))).toEqual([ '0.1.0-rc.1', '0.1.0' ]);
  });

  it('takes 404 as a package that was never published, and fails on any other error', async () => {
    expect(await npmVersions(NAME, answer(404, {}))).toEqual([]);
    await expect(npmVersions(NAME, answer(503, {}))).rejects.toThrow(/npmjs\.com answered 503/);
  });
});

describe('githubVersions', () => {
  it('asks for the package of the owner, without the scope', () => {
    const calls = [];
    const run = (command, args) => { calls.push([ command, ...args ]); return '0.1.0\n0.1.0-rc.1\n'; };
    expect(githubVersions(NAME, run)).toEqual([ '0.1.0', '0.1.0-rc.1' ]);
    expect(calls[0]).toContain('orgs/forschungsgruppe-digital-health/packages/npm/bpmn-extension-fhir-mapping/versions?per_page=100');
  });

  it('takes 404 as a package that was never published, and fails on any other error', () => {
    const fail = message => () => { throw Object.assign(new Error('gh failed'), { stderr: message }); };
    expect(githubVersions(NAME, fail('gh: Not Found (HTTP 404)'))).toEqual([]);
    expect(() => githubVersions(NAME, fail('gh: Forbidden (HTTP 403)'))).toThrow('gh failed');
  });
});

describe('nodeVersions', () => {
  it('lists every Node.js major of the workflow once, whether of the matrix or of a single job', () => {
    expect(nodeVersions([
      '        node-version: [24, 22]',
      '      - name: Setup Node.js ${{ matrix.node-version }}',
      '          node-version: ${{ matrix.node-version }}',
      '          node-version: 22',
      "          node-version: '26.1' # exact"
    ].join('\n'))).toBe('Node 22, 24, 26');
  });

  it('says so when a workflow names none', () => {
    expect(nodeVersions('          node-version-file: .nvmrc\n')).toBe('Not declared');
  });
});

describe('renderMatrix', () => {
  const row = (source, label) => ({
    version: source.replace('fhir-mapping-v', ''), source: label, namespace: 'fm: uri', peers: 'p', tested: 't', node: 'Node 22'
  });
  const render = published => {
    const file = join(scratch, 'published.json');
    writeFileSync(file, JSON.stringify(published));
    return renderMatrix(file, row);
  };

  it('names both registries next to a released version', () => {
    const page = render({ '0.1.0-rc.1': [ 'npmjs.com', 'GitHub Packages' ] });
    expect(page).toContain('| 0.1.0-rc.1 | fhir-mapping-v0.1.0-rc.1<br>npmjs.com, GitHub Packages |');
    expect(page).toContain('installing from npmjs.com needs no login, from GitHub Packages a token');
    expect(page).not.toContain('No release yet');
  });

  it('shows the development state while nothing is published', () => {
    expect(render({})).toContain(':::caution[No release yet]');
  });
});

// The build context of the Docker preview has no git directory.
describe('without git', () => {
  it('sees whether the release tags can be read', () => {
    expect(hasGitRepository('.', () => '.git')).toBe(true);
    expect(hasGitRepository('.', () => { throw new Error('not a git repository'); })).toBe(false);
    expect(hasGitRepository(scratch)).toBe(false);
  });

  it('keeps the committed page once a version is published', () => {
    expect(pageAction({ published: true, git: false, pageExists: true, check: false })).toBe('keep');
  });

  it('renders whenever the tags can be read or nothing is published', () => {
    expect(pageAction({ published: true, git: true, pageExists: false, check: true })).toBe('render');
    expect(pageAction({ published: false, git: false, pageExists: false, check: false })).toBe('render');
  });

  it('fails when it can neither compare nor keep the page', () => {
    expect(() => pageAction({ published: true, git: false, pageExists: true, check: true })).toThrow(/cannot be checked without git/);
    expect(() => pageAction({ published: true, git: false, pageExists: false, check: false })).toThrow(/committed page is needed/);
  });
});
