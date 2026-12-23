import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FHIR_NAMESPACE } from '../../src/concept-map/vocabulary.js';
import { countExtensionData, roundtrip } from '../../../tools/moddle-roundtrip.mjs';
import { FM_NS, MT_NS, createModdle, readExample } from '../helpers/moddle.js';
import { withGeneratedComment } from './helpers/generated-comment.js';

const tool = fileURLToPath(new URL('../../../tools/moddle-roundtrip.mjs', import.meta.url));
const minimal = readExample('minimal-valid.bpmn');
/** The mapping of the minimal example: 10 elements, 7 of them with a value or an id. */
const MAPPING = 17;

describe('moddle roundtrip check', () => {
  it('passes the valid examples and counts their mappings', async () => {
    for (const name of ['minimal-valid.bpmn', 'lab-order.bpmn', 'terminology-and-fhir-mapping.bpmn']) {
      const result = await roundtrip(readExample(name));
      expect(result, name).toMatchObject({ stable: true, dropped: false, hardFail: false, warnings: [] });
      const { before, after } = result.counts.find(({ namespace }) => namespace === FHIR_NAMESPACE);
      expect(before, name).toBeGreaterThanOrEqual(MAPPING);
      expect(after, name).toBe(before);
    }
  });

  it('counts elements and attributes by namespace, whatever the prefix', () => {
    const xml = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D"
        xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:fm="${FM_NS}" xmlns:f="${FHIR_NAMESPACE}">
      <ConceptMap xmlns="${FHIR_NAMESPACE}"><status value="draft"/></ConceptMap>
      <f:Basic><f:code/></f:Basic>
      <fm:generatedComment/><x:one xmlns:x="${MT_NS}" a="1" b="2"/><dc:Bounds x="1"/><y:two/>
    </bpmn:definitions>`;
    expect([...countExtensionData(xml)]).toEqual([
      [FHIR_NAMESPACE, 5], [FM_NS, 1], [MT_NS, 3], ['undeclared prefix of <y:two>', 1]
    ]);
  });

  it('does not count markup inside comments, CDATA sections or processing instructions', async () => {
    const markup = '<!-- <fm:generatedComment/> <ConceptMap/> --><?pi <fm:x/> ?><![CDATA[<fm:generatedComment/>]]>';
    expect([...countExtensionData(`<a xmlns="${FHIR_NAMESPACE}" xmlns:fm="${FM_NS}">${markup}<fm:generatedComment/></a>`)])
      .toEqual([[FHIR_NAMESPACE, 1], [FM_NS, 1]]);

    const result = await roundtrip(minimal.replace('<ConceptMap', '<!-- <ConceptMap/> --><ConceptMap'));
    expect(result).toMatchObject({ hardFail: false, counts: [{ namespace: FHIR_NAMESPACE, before: MAPPING, after: MAPPING }] });
  });

  it('keeps a generated comment and FHIR XML with another prefix', async () => {
    const prefixed = minimal
      .replace(/<(\/?)(ConceptMap|status|group|source|target|element|code|equivalence)\b/g, '<$1f:$2')
      .replace(`xmlns="${FHIR_NAMESPACE}"`, `xmlns:f="${FHIR_NAMESPACE}"`);
    expect(await roundtrip(withGeneratedComment(prefixed))).toMatchObject({
      hardFail: false,
      warnings: [],
      counts: [
        { namespace: FHIR_NAMESPACE, before: MAPPING, after: MAPPING },
        { namespace: FM_NS, before: 1, after: 1 }
      ]
    });
  });

  it('fails when an fm: element is dropped, without --strict', async () => {
    const result = await roundtrip(withGeneratedComment(minimal, { marker: '<fm:generatedComment/><fm:unknown foo="1"/>' }));
    expect(result).toMatchObject({ dropped: true, hardFail: true });
    expect(result.counts).toContainEqual({ namespace: FM_NS, before: 3, after: 1 });
    expect(result.warnings.join('\n')).toContain('unparsable content <fm:unknown>');
  });

  it.each([
    ['an element', xml => xml.replace(/\s*<equivalence [^>]*>/, ''), 2],
    ['a value', xml => xml.replace(' value="relatedto"', ''), 1]
  ])('fails when %s of a mapping is dropped', async (_, drop, lost) => {
    const prototype = Object.getPrototypeOf(createModdle());
    const { toXML } = prototype;
    const spy = vi.spyOn(prototype, 'toXML').mockImplementation(async function (...args) {
      return { xml: drop((await toXML.apply(this, args)).xml) };
    });
    try {
      expect(await roundtrip(minimal)).toMatchObject({
        stable: true, dropped: true, hardFail: true, counts: [{ before: MAPPING, after: MAPPING - lost }]
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('reports a serialization failure as a result instead of throwing', async () => {
    const result = await roundtrip(withGeneratedComment(minimal, { uri: 'https://example.invalid/typo' }));
    expect(result.hardFail).toBe(true);
    expect(result.error).toMatch(/^(parse|serialize|re-parse|re-serialize) error: /);
  });

  describe('command line', () => {
    let dir;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-roundtrip-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('gives a per-file verdict for a broken file and still checks the others', () => {
      writeFileSync(join(dir, 'a-broken.bpmn'), withGeneratedComment(minimal, { uri: 'https://example.invalid/typo' }));
      writeFileSync(join(dir, 'b-dropped.bpmn'), withGeneratedComment(minimal, { marker: '<fm:unknown/>' }));
      writeFileSync(join(dir, 'c-good.bpmn'), withGeneratedComment(minimal));
      const result = spawnSync(process.execPath, [tool, 'a-broken.bpmn', 'b-dropped.bpmn', 'c-good.bpmn'], { cwd: dir, encoding: 'utf8' });
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('✖ a-broken.bpmn');
      expect(result.stdout).toContain('✖ b-dropped.bpmn');
      expect(result.stdout).toContain(`✓ c-good.bpmn
    stable=true  extension elements and attributes: FHIR ${MAPPING} -> ${MAPPING}, fm: 1 -> 1`);
      expect(result.stderr).toContain('2 file(s) failed');
      expect(result.stderr).not.toContain('    at ');
    });
  });
});
