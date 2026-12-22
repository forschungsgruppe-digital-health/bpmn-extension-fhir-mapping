import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { isMain } from '../../../tools/lib/is-main.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const toolsDir = join(repoRoot, 'tools');

// Set up while the file is collected: `it.skipIf` needs to know whether
// symbolic links can be created before the tests are defined.
const dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-is-main-'));
mkdirSync(join(dir, 'real'));
mkdirSync(join(dir, 'empty'));
writeFileSync(join(dir, 'real', 'tool.mjs'), '');
writeFileSync(join(dir, 'real', 'other.mjs'), '');
let linkedRepo;
try {
  symlinkSync(join(dir, 'real'), join(dir, 'linked'), 'dir');
  symlinkSync(repoRoot, join(dir, 'repo'), 'dir');
  linkedRepo = join(dir, 'repo');
} catch {
  // No permission to create symbolic links (Windows without developer mode).
}

describe('main-module guard of the tools', () => {
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('recognises the script Node.js was started with', () => {
    const url = pathToFileURL(join(dir, 'real', 'tool.mjs')).href;
    expect(isMain(url, join(dir, 'real', 'tool.mjs'))).toBe(true);
    expect(isMain(url, join(dir, 'real', 'other.mjs'))).toBe(false);
  });

  it.skipIf(!linkedRepo)('recognises it when the script is named through a symbolic link', () => {
    // Node.js reports the real path in import.meta.url and the typed one in argv[1].
    const url = pathToFileURL(join(dir, 'real', 'tool.mjs')).href;
    expect(isMain(url, join(dir, 'linked', 'tool.mjs'))).toBe(true);
    expect(isMain(url, join(dir, 'linked', 'other.mjs'))).toBe(false);
  });

  it('is false without a script, for a missing one and for a module that is not a file', () => {
    const url = pathToFileURL(join(dir, 'real', 'tool.mjs')).href;
    expect(isMain(url, undefined)).toBe(false);
    expect(isMain(url, '')).toBe(false);
    expect(isMain(url, join(dir, 'real', 'missing.mjs'))).toBe(false);
    expect(isMain('data:text/javascript,', join(dir, 'real', 'tool.mjs'))).toBe(false);
  });

  it('defaults to the running process and is false for an imported module', () => {
    expect(isMain(pathToFileURL(join(toolsDir, 'lib', 'is-main.mjs')).href)).toBe(false);
  });

  it('is the only guard: no tool compares process.argv[1] on its own', () => {
    const own = readdirSync(toolsDir)
      .filter(name => name.endsWith('.mjs'))
      .filter(name => readFileSync(join(toolsDir, name), 'utf8').includes('process.argv[1]'));
    expect(own).toEqual([]);
  });

  // Each call is side-effect free and has to be rejected. A guard that does
  // not resolve the link is false here, so the tool would do nothing and exit
  // 0: a gate that passes without having checked anything.
  it.skipIf(!linkedRepo).each([
    ['bpmn-files.mjs', ['nope.bpmn'], 1, /not found: nope\.bpmn/],
    ['check-api-docs.mjs', [], 2, /No coverage report/],
    ['check-fhir-resource-names.mjs', ['empty'], 1, /core packages are missing/],
    ['check-invalid-fixtures.mjs', ['empty'], 1, /no fixtures found/],
    ['check-site-links.mjs', ['missing-site'], 2, /\S/],
    ['check-versions.mjs', ['--tag', 'bogus'], 1, /release tag/],
    ['generate-config-defaults.mjs', ['--bogus'], 1, /Usage:/],
    ['generate-fhir-fixtures.mjs', ['--bogus'], 1, /Unknown argument: --bogus/],
    ['generate-namespace-docs.mjs', ['--bogus'], 2, /Usage:/],
    ['generate-version-matrix.mjs', ['--bogus'], 1, /Usage:/],
    ['moddle-roundtrip.mjs', ['nope.bpmn'], 1, /not found: nope\.bpmn/],
    ['moddle-to-xsd.mjs', ['--check', '--output', 'missing.xsd'], 1, /MISSING missing\.xsd/]
  ])('%s runs when called by absolute path through a symlinked checkout', (name, args, status, message) => {
    const result = spawnSync(process.execPath, [join(linkedRepo, 'tools', name), ...args], { cwd: dir, encoding: 'utf8' });
    expect(result.stderr).toMatch(message);
    expect(result.status).toBe(status);
  });

  it.skipIf(!linkedRepo)('check-namespace-consistency.mjs reports its result through a symlinked checkout', () => {
    const result = spawnSync(process.execPath, [join(linkedRepo, 'tools', 'check-namespace-consistency.mjs')], {
      cwd: dir, encoding: 'utf8'
    });
    expect(`${result.stdout}${result.stderr}`).toContain('check-namespace: ');
  });
});
