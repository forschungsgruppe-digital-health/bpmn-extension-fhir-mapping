import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MissingBpmnFileError, resolveBpmnFiles } from '../../../tools/bpmn-files.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const tool = name => join(repoRoot, 'tools', name);
const run = (name, args, cwd) => spawnSync(process.execPath, [tool(name), ...args], { cwd, encoding: 'utf8' });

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
    expect(() => resolveBpmnFiles(['a.bpmn', 'nope.bpmn'], { cwd: dir })).toThrow(MissingBpmnFileError);
    expect(() => resolveBpmnFiles(['nope.bpmn'], { cwd: dir })).toThrow(/nope\.bpmn/);
  });

  it.each(['lint-bpmn.mjs', 'moddle-roundtrip.mjs'])(
    '%s fails for a named file that does not exist instead of passing vacuously',
    (name) => {
      const result = run(name, ['nope.bpmn'], dir);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('nope.bpmn');
    }
  );

  it('the roundtrip gate checks the repository fixtures from any working directory', () => {
    const result = run('moddle-roundtrip.mjs', [], dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('minimal-valid.bpmn');
    expect(result.stdout).toContain('roundtrip: OK.');
  });
});
