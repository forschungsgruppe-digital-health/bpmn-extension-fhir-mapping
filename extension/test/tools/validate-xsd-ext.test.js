import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readExample } from '../helpers/moddle.js';
import { withGeneratedComment } from './helpers/generated-comment.js';

const tool = fileURLToPath(new URL('../../../tools/validate-xsd-ext.mjs', import.meta.url));
const minimal = readExample('minimal-valid.bpmn');
const hasXmllint = !spawnSync('xmllint', ['--version']).error;

describe.runIf(hasXmllint)('validation against BPMN core and the extension XSD', () => {
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'xsd-ext-test-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function check(xml) {
    const file = join(dir, 'diagram.bpmn');
    writeFileSync(file, xml);
    const { status, stdout, stderr } = spawnSync(process.execPath, [tool, file], { encoding: 'utf8' });
    return { status, output: stdout + stderr };
  }

  it('says how many elements of the extension a file has', () => {
    expect(check(minimal)).toMatchObject({ status: 0, output: expect.stringContaining('BPMN core + 0 fm: element(s)') });
    expect(check(withGeneratedComment(minimal))).toMatchObject({ status: 0, output: expect.stringContaining('BPMN core + 1 fm: element(s)') });
  });

  it('rejects elements the extension does not declare, which the schema skips', () => {
    const { status, output } = check(withGeneratedComment(minimal, { marker: '<fm:mappings><fm:mapping id="m" /></fm:mappings>' }));
    expect(status).toBe(1);
    expect(output).toContain('not declared by the extension: fm:mappings\n');
    expect(output).not.toContain('OK   ');
  });
});
