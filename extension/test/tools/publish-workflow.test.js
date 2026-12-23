// Guard for the release and publish workflows.
//
// A mistake in them shows only in a release run, after the tag exists. This
// test checks offline what they promise: Release Please waits for the full
// check, only the `publish` job can write packages and it runs no code of the
// repository, and the scripts of its steps, run here with a stand-in for npm,
// tell a published version from a refused one.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/** The jobs of a workflow by name, each as its lines without comments. */
function jobsOf(file) {
  const text = readFileSync(join(repoRoot, '.github/workflows', file), 'utf8');
  const jobs = {};
  let name;
  for (const line of text.slice(text.indexOf('\njobs:\n') + 7).split('\n')) {
    if (/^\s*#/.test(line)) continue;
    const header = /^ {2}([\w-]+):\s*$/.exec(line);
    if (header) jobs[name = header[1]] = '';
    else if (name) jobs[name] += `${line}\n`;
  }
  return jobs;
}

/** The `run: |` block of the step with this name. */
function script(job, step) {
  const text = job.slice(job.indexOf(`- name: ${step}\n`)).split(/\n(?= {6}- )/)[0];
  const lines = text.slice(text.indexOf('run: |\n') + 7).split('\n');
  return lines.map(line => line.slice(10)).join('\n');
}

/** A status function would let a job or a step run although an earlier one failed. */
const STATUS_FUNCTION = /\b(?:always|failure|cancelled)\(\)/;

const release = jobsOf('release-please.yml');
const publish = jobsOf('publish.yml');

describe('release and publish workflows', () => {
  it('starts Release Please only after the full check', () => {
    expect(release.verify).toContain('uses: ./.github/workflows/validate.yml\n');
    expect(release['release-please']).toMatch(/^ {4}needs: verify$/m);
    for (const name of ['publish', 'validate-release-pr']) {
      expect(release[name], name).toMatch(/^ {4}needs: release-please$/m);
    }
    expect(Object.values(release).join('')).not.toMatch(STATUS_FUNCTION);
  });

  it('gives only the publish job the right to write packages, and no code to run', () => {
    expect(Object.keys(publish)).toEqual(['pack', 'publish']);
    expect(publish.pack).toMatch(/^ {4}permissions:\n {6}contents: read\n {4}\w/m);
    expect(publish.pack).not.toMatch(/secrets\.|registry-url/);
    expect(publish.publish).toMatch(/^ {4}needs: pack$/m);
    expect(publish.publish).toMatch(/^ {6}packages: write\b/m);
    // Every step by its first line, so that a new one of any kind fails here.
    expect(publish.publish.match(/^ {6}- .*$/gm).map(line => line.slice(8).replace(/@.*/, ''))).toEqual([
      'uses: actions/setup-node',
      'uses: actions/download-artifact',
      'name: Check that the tarball is the one that was packed',
      'name: Publish the tarball to GitHub Packages'
    ]);
    expect(publish.publish.match(/\buses:/g)).toHaveLength(2);
    expect(publish.publish.match(/\brun:/g)).toHaveLength(2);
    expect(publish.publish.match(/\b(?:npm|npx|node) [a-z.-]+/g)).toEqual(['npm publish']);
    // Neither job may run after an earlier failure.
    expect(Object.values(publish).join('')).not.toMatch(STATUS_FUNCTION);
  });

  describe.skipIf(process.platform === 'win32')('scripts', () => {
    const file = 'the-package-1.2.3.tgz';
    let dir;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-publish-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    // As the runner does: bash -e, with the variables of the step.
    function run(source, env = {}) {
      const { PATH } = process.env;
      const result = spawnSync('bash', ['-e', '-c', source], {
        cwd: dir, encoding: 'utf8', env: { PATH: `${dir}${delimiter}${PATH}`, RUNNER_TEMP: dir, ...env }
      });
      return { status: result.status, out: result.stdout + result.stderr };
    }
    function standIn(name, body) {
      writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(dir, name), 0o755);
    }

    it('packs with a checksum, and `rc` for a prerelease', () => {
      mkdirSync(join(dir, 'extension'));
      standIn('npm', `echo "$@" > npm.log; echo tarball > "$RUNNER_TEMP/package/${file}"`);
      const outputs = version => {
        writeFileSync(join(dir, 'extension/package.json'), JSON.stringify({ name: '@scope/name', version }));
        rmSync(join(dir, 'output'), { force: true });
        const { status, out } = run(script(publish.pack, 'Pack the extension'), { GITHUB_OUTPUT: join(dir, 'output') });
        expect(status, out).toBe(0);
        return Object.fromEntries(readFileSync(join(dir, 'output'), 'utf8').trim().split('\n').map(line => line.split('=')));
      };
      const stable = outputs('1.2.3');
      expect(stable).toEqual({
        file, sha256: expect.stringMatching(/^[0-9a-f]{64}$/), package: '@scope/name@1.2.3', 'dist-tag': 'latest'
      });
      expect(readFileSync(join(dir, 'npm.log'), 'utf8')).toMatch(/^pack --workspace=extension --ignore-scripts /);
      expect(outputs('1.3.0-rc.1')['dist-tag']).toBe('rc');

      const check = SHA256 => run(script(publish.publish, 'Check that the tarball is the one that was packed'), {
        TARBALL: join(dir, 'package', file), SHA256
      }).status;
      expect(check(stable.sha256)).toBe(0);
      expect(check(stable.sha256.replace(/^./, digit => (digit === '0' ? '1' : '0')))).toBe(1);
      expect(check('')).toBe(1);
    });

    it('publishes the tarball, skips a version that is there and fails on anything else', () => {
      const publishWith = body => {
        standIn('npm', `echo "$@" > npm.log; ${body}`);
        return run(script(publish.publish, 'Publish the tarball to GitHub Packages'), {
          TARBALL: join(dir, file), PACKAGE: '@scope/name@1.2.3', DIST_TAG: 'latest'
        });
      };
      expect(publishWith('exit 0')).toEqual({ status: 0, out: 'published @scope/name@1.2.3 (latest)\n' });
      expect(readFileSync(join(dir, 'npm.log'), 'utf8')).toBe(`publish ${join(dir, file)} --tag=latest --ignore-scripts\n`);

      const there = publishWith('echo "npm error code E409" >&2; exit 1');
      expect(there.status).toBe(0);
      expect(there.out).toContain('skip @scope/name@1.2.3');

      const refused = publishWith('echo "npm error 403 Forbidden - PUT" >&2; exit 1');
      expect(refused.status).toBe(1);
      expect(refused.out).toContain('::error::missing package publish permission');

      const broken = publishWith('echo "npm error network" >&2; exit 1');
      expect(broken.status).toBe(1);
      expect(broken.out).toContain('::error::publish failed for @scope/name@1.2.3');
      expect(broken.out).not.toContain('missing package publish permission');
      expect(existsSync(join(dir, 'publish-err.log'))).toBe(true);
    });
  });
});
