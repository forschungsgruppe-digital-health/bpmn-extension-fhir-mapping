import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extCount, foreignCount, roundtrip } from '../../../tools/moddle-roundtrip.mjs';
import { readExample } from '../helpers/moddle.js';

const tool = fileURLToPath(new URL('../../../tools/moddle-roundtrip.mjs', import.meta.url));
const minimal = readExample('minimal-valid.bpmn');
const afterContainer = (xml, insert) => xml.replace('</fm:mappings>', `</fm:mappings>${insert}`);

describe('moddle roundtrip check', () => {
  it('passes the valid examples', async () => {
    for (const name of ['minimal-valid.bpmn', 'lab-order.bpmn', 'terminology-and-fhir-mapping.bpmn']) {
      const result = await roundtrip(readExample(name));
      expect(result, name).toMatchObject({ stable: true, hardFail: false, warnings: [] });
    }
  });

  it('does not count elements inside comments, CDATA sections or processing instructions', async () => {
    const markup = '<!-- <fm:mapping id="old"/> <mt:annotation/> --><?pi <fm:x/> ?>';
    expect(extCount(`<a>${markup}<![CDATA[<fm:mapping/><mt:a/>]]><fm:mappings/></a>`)).toBe(1);
    expect(foreignCount(`<a>${markup}<![CDATA[<mt:a/>]]><mt:annotations/></a>`)).toBe(1);

    const result = await roundtrip(afterContainer(minimal, '<!-- <fm:mapping id="old"/> -->'));
    expect(result.hardFail).toBe(false);
    expect(result.inCount).toBe(result.outCount);
  });

  it('fails when a registered element is dropped, without --strict', async () => {
    const result = await roundtrip(afterContainer(minimal, '<fm:target foo="1"/>'));
    expect(result.droppedKnown).toBe(true);
    expect(result.hardFail).toBe(true);
    expect(result.warnings.join('\n')).toContain('unparsable content <fm:target>');
  });

  it('reports a serialization failure as a result instead of throwing', async () => {
    const result = await roundtrip(minimal.replace(/xmlns:fm="[^"]+"/, 'xmlns:fm="https://example.invalid/typo"'));
    expect(result.hardFail).toBe(true);
    expect(result.error).toMatch(/^(parse|serialize|re-parse|re-serialize) error: /);
  });

  describe('command line', () => {
    let dir;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-roundtrip-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('gives a per-file verdict for a broken file and still checks the others', () => {
      writeFileSync(join(dir, 'a-broken.bpmn'),
        minimal.replace(/xmlns:fm="[^"]+"/, 'xmlns:fm="https://example.invalid/typo"'));
      writeFileSync(join(dir, 'b-good.bpmn'), minimal);
      const result = spawnSync(process.execPath, [tool, 'a-broken.bpmn', 'b-good.bpmn'], { cwd: dir, encoding: 'utf8' });
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('✖ a-broken.bpmn');
      expect(result.stdout).toContain('✓ b-good.bpmn');
      expect(result.stderr).toContain('1 file(s) failed');
      expect(result.stderr).not.toContain('    at ');
    });
  });
});
