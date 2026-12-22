import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  expectedRules,
  findFixtures,
  judgeFixture
} from '../../../tools/check-invalid-fixtures.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const invalidDir = join(repoRoot, 'examples/invalid');
const tool = join(repoRoot, 'tools/check-invalid-fixtures.mjs');

const output = rule => `\n/x/a.bpmn\n  Task_1  error  some message  ${rule}\n\n✖ 1 problem (1 error, 0 warnings)\n`;
const annotated = '<!-- expect-lint: fhir-mapping/mapping-requires-id -->';

describe('negative fixture gate', () => {
  it('accepts a fixture rejected by the rule it names', () => {
    expect(judgeFixture({ xml: annotated, status: 1, output: output('fhir-mapping/mapping-requires-id') }))
      .toEqual({ ok: true, rules: ['fhir-mapping/mapping-requires-id'] });
  });

  it('requires the expect-lint annotation', () => {
    for (const xml of ['<a/>', '<!-- expect lint: fhir-mapping/mapping-requires-id -->']) {
      const verdict = judgeFixture({ xml, status: 1, output: output('fhir-mapping/mapping-requires-id') });
      expect(verdict.ok).toBe(false);
      expect(verdict.reason).toContain('expect-lint');
    }
  });

  it('does not count a rejection for another reason', () => {
    const importWarning = '\n/x/a.bpmn\n  Task_1  error  Import warning: unknown attribute <foo>\n\n✖ 1 problem (1 error, 0 warnings)\n';
    expect(judgeFixture({ xml: annotated, status: 1, output: importWarning }).ok).toBe(false);
    expect(judgeFixture({ xml: annotated, status: 1, output: output('start-event-required') }).reason)
      .toContain('but not by fhir-mapping/mapping-requires-id');
    expect(judgeFixture({ xml: annotated, status: 0, output: '' }).reason).toContain('NOT rejected');
    expect(judgeFixture({ xml: annotated, status: 2, output: 'error: crash' }).ok).toBe(false);
  });

  it('every repository fixture names a rule of the plugin', () => {
    const files = readdirSync(invalidDir).filter(name => name.endsWith('.bpmn'));
    expect(files).toContain('mapping-outside-container.bpmn');
    for (const name of files) {
      const rules = expectedRules(readFileSync(join(invalidDir, name), 'utf8'));
      expect(rules.length, name).toBeGreaterThan(0);
      for (const rule of rules) expect(rule, name).toMatch(/^fhir-mapping\/[a-z-]+$/);
    }
  });

  describe('command line', () => {
    let dir;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-invalid-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('finds fixtures recursively', () => {
      mkdirSync(join(dir, 'sub/deeper'), { recursive: true });
      writeFileSync(join(dir, 'a.bpmn'), '');
      writeFileSync(join(dir, 'sub/deeper/b.bpmn'), '');
      writeFileSync(join(dir, 'sub/readme.md'), '');
      expect(findFixtures(dir)).toEqual([join(dir, 'a.bpmn'), join(dir, 'sub/deeper/b.bpmn')]);
      expect(findFixtures(join(dir, 'missing'))).toEqual([]);
    });

    it('fails a nested fixture whose annotation is missing, although bpmnlint rejects it', () => {
      mkdirSync(join(dir, 'sub'));
      const fixture = readFileSync(join(invalidDir, 'missing-id.bpmn'), 'utf8');
      writeFileSync(join(dir, 'annotated.bpmn'), fixture);
      writeFileSync(join(dir, 'sub/unannotated.bpmn'), fixture.replace('expect-lint:', 'expect lint:'));
      const result = spawnSync(process.execPath, [tool, dir], { encoding: 'utf8' });
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('annotated.bpmn rejected (fhir-mapping/mapping-requires-id)');
      expect(result.stderr).toMatch(/unannotated\.bpmn has no "expect-lint/);
    });
  });
});
