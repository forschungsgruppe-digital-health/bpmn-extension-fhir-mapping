import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MissingBpmnFileError, namedBpmnFiles, resolveBpmnFiles } from '../../../tools/bpmn-files.mjs';
import { readExample } from '../helpers/moddle.js';
import { withGeneratedComment } from './helpers/generated-comment.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const tool = name => join(repoRoot, 'tools', name);
const run = (name, args, cwd) => spawnSync(process.execPath, [tool(name), ...args], { cwd, encoding: 'utf8' });
// The shell validator calls `node` from PATH; make sure it is the one running the tests.
const runShell = (name, args, cwd) => spawnSync('bash', [tool(name), ...args], {
  cwd, encoding: 'utf8', env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}` }
});
const hasXmllint = spawnSync('xmllint', ['--version']).status === 0;

describe('bpmn file discovery', () => {
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-files-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('discovers the repository fixtures independently of the working directory', () => {
    const fromRoot = resolveBpmnFiles([], { cwd: repoRoot });
    expect(fromRoot).toContain(join('examples', 'valid', 'minimal-valid.bpmn'));
    const fromElsewhere = resolveBpmnFiles([], { cwd: dir });
    expect(fromElsewhere).toHaveLength(fromRoot.length);
  });

  it('walks the roots below a given repository root', () => {
    mkdirSync(join(dir, 'examples/valid/nested'), { recursive: true });
    mkdirSync(join(dir, 'docs/node_modules'), { recursive: true });
    writeFileSync(join(dir, 'examples/valid/nested/a.bpmn'), '');
    writeFileSync(join(dir, 'docs/b.bpmn'), '');
    writeFileSync(join(dir, 'docs/node_modules/ignored.bpmn'), '');
    expect(resolveBpmnFiles([], { root: dir, cwd: dir }))
      .toEqual([join('docs', 'b.bpmn'), join('examples', 'valid', 'nested', 'a.bpmn')]);
    expect(resolveBpmnFiles([], { root: join(dir, 'empty'), cwd: dir })).toEqual([]);
  });

  it('returns explicit files and rejects one that does not exist', () => {
    writeFileSync(join(dir, 'a.bpmn'), '');
    expect(resolveBpmnFiles(['--strict', 'a.bpmn'], { cwd: dir })).toEqual(['a.bpmn']);
    // the one rule for what counts as a named file, shared with the tools that report on it
    expect(namedBpmnFiles(['--strict', 'b.bpmn', 'README.md', 'a.bpmn'])).toEqual(['b.bpmn', 'a.bpmn']);
    expect(namedBpmnFiles(['--strict'])).toEqual([]);
    expect(namedBpmnFiles()).toEqual([]);
    expect(() => resolveBpmnFiles(['a.bpmn', 'nope.bpmn'], { cwd: dir })).toThrow(MissingBpmnFileError);
    expect(() => resolveBpmnFiles(['nope.bpmn'], { cwd: dir })).toThrow(/nope\.bpmn/);
  });

  it.each(['lint-bpmn.mjs', 'moddle-roundtrip.mjs', 'validate-xsd-ext.mjs'])(
    '%s fails for a named file that does not exist instead of passing vacuously',
    (name) => {
      const result = run(name, ['nope.bpmn'], dir);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('nope.bpmn');
    }
  );

  it.each([[[]], [['--strict']]])(
    'validate-xsd.sh %j fails for a named file that does not exist instead of reporting nothing to validate',
    (flags) => {
      const result = runShell('validate-xsd.sh', [...flags, 'nope.bpmn'], dir);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('nope.bpmn');
      expect(result.stdout).not.toContain('nothing to validate');
    }
  );

  it('validate-xsd.sh reads a named path against the working directory, like the other checks', () => {
    // a path below the repository root does not exist from elsewhere …
    const repositoryRelative = runShell('validate-xsd.sh', ['examples/valid/minimal-valid.bpmn'], dir);
    expect(repositoryRelative.status).toBe(1);
    expect(repositoryRelative.stderr).toContain('not found: examples/valid/minimal-valid.bpmn');

    // … and a file of the working directory is found, with or without xmllint
    writeFileSync(join(dir, 'named.bpmn'), readFileSync(join(repoRoot, 'examples/valid/minimal-valid.bpmn'), 'utf8'));
    const local = runShell('validate-xsd.sh', ['--strict', 'named.bpmn'], dir);
    expect(local.stderr).not.toContain('not found');
    expect(local.status).toBe(0);
    // the same call, as the Node.js validators read it
    expect(resolveBpmnFiles(['named.bpmn'], { cwd: dir })).toEqual(['named.bpmn']);
  });

  it.skipIf(!hasXmllint)('validate-xsd.sh validates the named file only', () => {
    writeFileSync(join(dir, 'named.bpmn'), readFileSync(join(repoRoot, 'examples/valid/minimal-valid.bpmn'), 'utf8'));
    const result = runShell('validate-xsd.sh', ['--strict', 'named.bpmn'], dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('validating 1 file(s)');
    expect(result.stdout).toContain('✓ named.bpmn');
  });

  it.skipIf(!hasXmllint)('validate-xsd.sh validates the repository fixtures from any working directory', () => {
    const result = runShell('validate-xsd.sh', ['--strict'], dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('minimal-valid.bpmn');
    expect(result.stdout).toContain('validate-xsd: OK (BPMN core is schema-valid).');
  });

  it.skipIf(!hasXmllint)('validate-xsd-ext.mjs validates the named files and nothing else', () => {
    const valid = withGeneratedComment(readExample('minimal-valid.bpmn'));
    writeFileSync(join(dir, 'named.bpmn'), valid);
    const passed = run('validate-xsd-ext.mjs', ['named.bpmn'], dir);
    expect(passed.status).toBe(0);
    expect(passed.stdout).toContain('self-check OK: <fm:generatedComment> is accepted');
    expect(passed.stdout.match(/^OK {3}.*$/gm)).toEqual(['OK   named.bpmn (BPMN core + 1 fm: element(s))']);

    // a structural error in the named file is found, so the file was read
    writeFileSync(join(dir, 'broken.bpmn'), valid.replace('<fm:generatedComment ', '<fm:generatedComment undeclared="1" '));
    const failed = run('validate-xsd-ext.mjs', ['named.bpmn', 'broken.bpmn'], dir);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('FAIL broken.bpmn');
    expect(failed.stderr).toContain('undeclared');
    expect(failed.stdout).toContain('named.bpmn');
  });

  it('the roundtrip gate checks the repository fixtures from any working directory', () => {
    const result = run('moddle-roundtrip.mjs', [], dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('minimal-valid.bpmn');
    expect(result.stdout).toContain('roundtrip: OK.');
  });
});
