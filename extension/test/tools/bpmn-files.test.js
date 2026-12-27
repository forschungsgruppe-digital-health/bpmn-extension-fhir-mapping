import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveBpmnFiles } from '../../../tools/bpmn-files.mjs';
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
    mkdirSync(join(dir, 'demo/src'), { recursive: true });
    writeFileSync(join(dir, 'examples/valid/nested/a.bpmn'), '');
    writeFileSync(join(dir, 'docs/b.bpmn'), '');
    writeFileSync(join(dir, 'docs/node_modules/ignored.bpmn'), '');
    expect(resolveBpmnFiles([], { root: dir, cwd: dir }))
      .toEqual([join('docs', 'b.bpmn'), join('examples', 'valid', 'nested', 'a.bpmn')]);
  });

  it('rejects a default set that is empty or lacks one of its roots', () => {
    for (const root of ['examples/valid', 'docs', 'demo/src']) mkdirSync(join(dir, root), { recursive: true });
    expect(() => resolveBpmnFiles([], { root: dir })).toThrow('no diagram (*.bpmn) under examples/valid/, docs/, demo/src/.');
    rmSync(join(dir, 'docs'), { recursive: true });
    expect(() => resolveBpmnFiles([], { root: dir })).toThrow('docs/ does not exist.');
  });

  it('takes a file whatever its name and a directory for its diagrams, and rejects a path that does not exist', () => {
    mkdirSync(join(dir, '-drafts'));
    for (const name of ['a.bpmn', 'export.xml', '-drafts/b.BPMN', '-drafts/notes.txt']) writeFileSync(join(dir, name), '');
    // "-drafts/b.BPMN" would be an option for bpmnlint and xmllint
    expect(resolveBpmnFiles(['export.xml', './-drafts', 'a.bpmn'], { cwd: dir }))
      .toEqual(['export.xml', './-drafts/b.BPMN', 'a.bpmn']);
    expect(() => resolveBpmnFiles(['a.bpmn', 'nope.bpmn', 'nope'], { cwd: dir }))
      .toThrow(/^nope\.bpmn does not exist\.\nnope does not exist\.$/);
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
    'validate-xsd.sh %j fails for a named file that does not exist instead of validating nothing',
    (flags) => {
      const result = runShell('validate-xsd.sh', [...flags, 'nope.bpmn'], dir);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('nope.bpmn');
      expect(result.stdout).toBe('');
    }
  );

  it('validate-xsd.sh reads a named path against the working directory, like the other checks', () => {
    // a path below the repository root does not exist from elsewhere …
    const repositoryRelative = runShell('validate-xsd.sh', ['examples/valid/minimal-valid.bpmn'], dir);
    expect(repositoryRelative.status).toBe(1);
    expect(repositoryRelative.stderr).toContain('examples/valid/minimal-valid.bpmn does not exist');

    // … and a file of the working directory is found, with or without xmllint
    writeFileSync(join(dir, 'named.bpmn'), readFileSync(join(repoRoot, 'examples/valid/minimal-valid.bpmn'), 'utf8'));
    const local = runShell('validate-xsd.sh', ['--strict', 'named.bpmn'], dir);
    expect(local.stderr).not.toContain('does not exist');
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

// Run from the repository root, where bpmnlint finds .bpmnlintrc. Without --strict, validate-xsd.sh
// reports a broken diagram and exits 0.
describe.each([
  ['lint-bpmn.mjs', paths => run('lint-bpmn.mjs', paths, repoRoot), true],
  ['moddle-roundtrip.mjs', paths => run('moddle-roundtrip.mjs', paths, repoRoot), true],
  ['validate-xsd-ext.mjs', paths => run('validate-xsd-ext.mjs', paths, repoRoot), hasXmllint],
  ['validate-xsd.sh', paths => runShell('validate-xsd.sh', ['--strict', ...paths], repoRoot), hasXmllint]
])('paths given to %s', (_, check, canValidate) => {
  const valid = readExample('minimal-valid.bpmn');
  // The round-trip rejects the unknown fm: element, the XSD checks the unknown BPMN element, the lint both.
  const broken = withGeneratedComment(valid, { marker: '<fm:unknown />' }).replace('<bpmn:incoming>', '<bpmn:bogus />$&');

  let dir;
  const write = (path, xml) => {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, xml);
    return file;
  };
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-paths-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.skipIf(!canValidate)('a file stands for itself, a directory for the diagrams in it', () => {
    write('my diagrams/a.bpmn', valid);
    write('my diagrams/sub/B.BPMN', valid);
    write('my diagrams/notes.txt', 'not a diagram');
    const { status, stdout } = check([join(dir, 'my diagrams'), write('export.xml', valid)]);
    expect(stdout).toContain('3 file(s)');
    expect(stdout).not.toContain('examples/valid');
    expect(status).toBe(0);
  });

  it.skipIf(!canValidate).each([
    ['in a directory', 'my diagrams/broken.bpmn', 'my diagrams'],
    ['with another extension', 'my diagrams/export.xml'],
    ['with the extension in capitals', 'my diagrams/BROKEN.BPMN']
  ])('a broken diagram %s fails', (__, file, path = file) => {
    const written = write(file, broken);
    const { status, stdout, stderr } = check([join(dir, path)]);
    expect(stdout + stderr).toContain(written);
    expect(status).toBe(1);
  });

  it.each([
    ['a directory that does not exist', 'missing', /missing does not exist\./],
    ['a directory without a diagram', 'empty', /no diagram \(\*\.bpmn\) under .*empty\/\./],
    ['an empty path', '', /an empty path \(""\) names no file\./],
    ['a file with glob syntax in its name', 'order[1].bpmn', /order\[1\]\.bpmn contains glob syntax/]
  ])('%s fails before anything is checked, also next to a valid diagram', (__, path, message) => {
    write('empty/notes.txt', 'not a diagram');
    write('order[1].bpmn', valid);
    const wrong = path && join(dir, path);
    for (const paths of [[wrong], [write('good.bpmn', valid), wrong]]) {
      const { status, stdout, stderr } = check(paths);
      expect(stderr).toMatch(message);
      expect(stdout).toBe('');
      expect(status).toBe(1);
    }
  });

  it('an unknown option is a usage error', () => {
    const { status, stdout, stderr } = check(['--bogus', write('good.bpmn', valid)]);
    expect(stderr).toMatch(/unknown option --bogus\nUsage: .*\[file or directory \.\.\.\]/);
    expect(stdout).toBe('');
    expect(status).toBe(2);
  });
});
