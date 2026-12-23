import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BPMN_ELEMENT_TYPE_SYSTEM, EXPORT_EXTENSION_URLS, exportConceptMap, toFhirXml } from '../../src/export/index.js';
import { readReleaseFacts } from '../helpers/fhir-fixtures.js';
import { bpmn, codes, mappings, parse, processXml } from './helpers.js';

const TARGET_PROPERTY = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-ConceptMap.group.element.target.property';
const PROPERTY = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-ConceptMap.property';
const ABSENT = { extension: [{ url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason', valueCode: 'unknown' }] };

const run = async (content, options) => exportConceptMap(await parse(bpmn(processXml(content))), options);
const elementId = id => [{ url: EXPORT_EXTENSION_URLS.elementId, valueString: id }];
/** Id and code of every target, by group. */
const targetsOf = conceptMap => (conceptMap.group || [])
  .map(({ element }) => element.flatMap(({ target }) => target.map(({ id, code }) => [id, code])));

const EXAMPLES = new URL('../../../examples/valid/', import.meta.url);
const files = [
  ...readdirSync(EXAMPLES).filter(name => name.endsWith('.bpmn')).map(name => new URL(name, EXAMPLES)),
  new URL('../../../demo/src/examples/two-fhir-versions.bpmn', import.meta.url)
].map(url => [url.pathname.split('/').at(-1), readFileSync(url, 'utf8')]);

describe('exportConceptMap (experimental)', () => {
  it('writes one element per BPMN element with its id and type', async () => {
    const { conceptMap, warnings, fhirVersion } = await run(`
      <bpmn:userTask id="U2" name="Order">${mappings({
        id: 'm1', resourceType: 'ServiceRequest', profile: 'https://example.invalid/fhir/StructureDefinition/sr', fhirVersion: '4.0.1', role: 'output'
      })}</bpmn:userTask>
      <bpmn:userTask id="U1">${mappings([
        { id: 'm2', resourceType: 'ServiceRequest', fhirVersion: '4.0.1' }, { id: 'm3', resourceType: 'Observation', fhirVersion: '4.0.1' }
      ])}</bpmn:userTask>
      <bpmn:dataObjectReference id="D1" dataObjectRef="DO">${mappings({ id: 'm4', profile: 'https://example.invalid/p', fhirVersion: '4.0.1' })}</bpmn:dataObjectReference>
      <bpmn:dataObject id="DO" />
      <bpmn:task id="NotMapped" />`);
    expect(fhirVersion).toBe('4.0.1');
    expect(warnings).toEqual([]);
    expect(conceptMap).toMatchObject({
      resourceType: 'ConceptMap',
      id: 'Definitions-test-fhir-mapping',
      url: 'https://example.invalid/bpmn/test/ConceptMap/Definitions-test-fhir-mapping',
      identifier: { system: 'https://example.invalid/bpmn/test', value: 'Definitions_test' },
      title: 'BPMN elements to FHIR resource types (Definitions_test)',
      status: 'draft',
      experimental: true
    });
    // only the properties that are used are declared
    expect(conceptMap.extension.map(({ url, extension: [code] }) => [url, code.valueCode])).toEqual([[PROPERTY, 'role']]);
    expect(conceptMap.group).toEqual([{
      source: BPMN_ELEMENT_TYPE_SYSTEM,
      target: 'http://hl7.org/fhir/resource-types',
      targetVersion: '4.0.1',
      element: [
        {
          extension: elementId('U2'),
          code: 'bpmn:UserTask',
          target: [{
            id: 'm1',
            extension: [{
              url: TARGET_PROPERTY,
              extension: [
                { url: 'code', valueCode: 'role' },
                { url: 'value', valueCoding: { system: 'http://hl7.org/fhir/operation-parameter-use', code: 'out' } }
              ]
            }],
            code: 'ServiceRequest',
            equivalence: 'relatedto',
            product: [{ property: 'ServiceRequest.meta.profile', value: 'https://example.invalid/fhir/StructureDefinition/sr' }]
          }]
        },
        {
          extension: elementId('U1'),
          code: 'bpmn:UserTask',
          target: [
            { id: 'm2', code: 'ServiceRequest', equivalence: 'relatedto' },
            { id: 'm3', code: 'Observation', equivalence: 'relatedto' }
          ]
        },
        {
          extension: elementId('D1'),
          code: 'bpmn:DataObjectReference',
          target: [{ id: 'm4', equivalence: 'relatedto', product: [{ property: 'Resource.meta.profile', value: 'https://example.invalid/p' }] }]
        }
      ]
    }]);
  });

  it('has the mappings of all FHIR versions, one group per version', async () => {
    const both = (id, resourceType) => mappings([
      { id: `${id}-r4`, resourceType, fhirVersion: '4.0.1' },
      { id: `${id}-r5`, resourceType, fhirVersion: '5.0.0' },
      { id: `${id}-any`, resourceType }
    ]);
    const { conceptMap, fhirVersion } = await run(
      `<bpmn:task id="A">${both('a', 'Observation')}</bpmn:task><bpmn:task id="B">${both('b', 'Task')}</bpmn:task>`
    );
    expect(fhirVersion).toBe('4.0.1');
    expect(conceptMap.group.map(({ target, targetVersion, element }) => [target, targetVersion, element.map(({ extension: [id] }) => id.valueString)])).toEqual([
      ['http://hl7.org/fhir/resource-types', '4.0.1', ['A', 'B']],
      ['http://hl7.org/fhir/fhir-types', '5.0.0', ['A', 'B']],
      ['http://hl7.org/fhir/resource-types', undefined, ['A', 'B']]
    ]);
    expect(targetsOf(conceptMap)[1]).toEqual([['a-r5', 'Observation'], ['b-r5', 'Task']]);
  });

  it('takes the ways to write one version for the same', async () => {
    const stored = version => mappings({ id: `m${version}`, resourceType: 'Observation', fhirVersion: '4.0.1' }).replaceAll('value="4.0.1"', `value="${version}"`);
    const { conceptMap } = await run(['4.0', '4.0.1', 'R4'].map((version, index) => `<bpmn:task id="T${index}">${stored(version)}</bpmn:task>`).join(''));
    expect(conceptMap.group).toMatchObject([{ targetVersion: '4.0.1', element: [{}, {}, {}] }]);
  });

  it('gives every target an id of its own', async () => {
    const twice = [{ id: 'm1', resourceType: 'Observation' }, { id: 'm1', resourceType: 'Procedure' }];
    const { conceptMap } = await run(`
      <bpmn:task id="A">${mappings(twice)}</bpmn:task>
      <bpmn:task id="B">${mappings([...twice, { resourceType: 'Task' }])}</bpmn:task>
      <bpmn:task>${mappings(twice)}</bpmn:task>`);
    expect(targetsOf(conceptMap).flat()).toEqual([
      ['m1', 'Observation'], ['A.m1', 'Procedure'],
      ['B.m1', 'Observation'], ['B.m1-2', 'Procedure'], [undefined, 'Task'],
      ['m1-2', 'Observation'], ['m1-3', 'Procedure']
    ]);
    expect(conceptMap.group[0].element[2].extension).toBeUndefined();
  });

  it.each([[true], [false]])('writes out the codes of terminology annotations (mt moddle registered: %s)', async withTerminology => {
    const terminology = `<mt:annotations>
      <mt:annotation id="ann-1" text="Sign">
        <mt:coding system="https://example.invalid/cs" version="1" code="S-1" display="Synthetic sign" />
        <mt:coding code="S-2" />
      </mt:annotation>
      <mt:annotation id="ann-empty" text="No coding" />
    </mt:annotations>`;
    const definitions = await parse(bpmn(processXml(`<bpmn:task id="T">${mappings({
      id: 'm1',
      resourceType: 'Observation',
      elements: [
        { path: 'Observation.code', annotationRef: 'ann-1' },
        { path: 'Observation.value', valueType: 'CodeableConcept', annotationRef: 'ann-1', value: 'replaced' },
        { path: 'Observation.category', annotationRef: 'missing' },
        { path: 'Observation.method', annotationRef: 'ann-empty' },
        { path: 'Observation.bodySite', annotationRef: 'missing', value: 'kept' },
        { path: 'Observation.subject' }
      ]
    }, terminology)}</bpmn:task>`)), { withTerminology });
    const { conceptMap, xml, warnings } = await exportConceptMap(definitions);

    const codings = property => [
      { property, system: 'https://example.invalid/cs|1', value: 'S-1', display: 'Synthetic sign' },
      { property, value: 'S-2' }
    ];
    expect(conceptMap.group[0].element[0].target[0].product).toEqual([
      ...codings('Observation.code'),
      ...codings('Observation.value.ofType(CodeableConcept)'),
      { property: 'Observation.category', _value: ABSENT },
      { property: 'Observation.method', _value: ABSENT },
      { property: 'Observation.bodySite', value: 'kept' },
      { property: 'Observation.subject', _value: ABSENT }
    ]);
    expect(warnings.map(({ code, elementId: id, message }) => [code, id, /Observation\.\w+/.exec(message)[0]])).toEqual([
      ['element-value-not-exported', 'T', 'Observation.value'],
      ['annotation-not-found', 'T', 'Observation.category'],
      ['annotation-without-coding', 'T', 'Observation.method'],
      ['annotation-not-found', 'T', 'Observation.bodySite']
    ]);
    expect(xml).not.toContain('elementSource'); // a reference into the BPMN file says nothing here
  });

  it('leaves out the version of a code system that FHIR does not allow there, and says so', async () => {
    const terminology = `<mt:annotations><mt:annotation id="ann-1" text="Diagnosis">
      <mt:coding system="https://example.invalid/cs" version="Version 2024" code="S-1" />
      <mt:coding version="Version 2024" code="S-2" />
    </mt:annotation></mt:annotations>`;
    const { conceptMap, warnings } = await run(`<bpmn:task id="T">${mappings({
      id: 'm1', resourceType: 'Condition', elements: [{ path: 'Condition.code', annotationRef: 'ann-1' }]
    }, terminology)}</bpmn:task>`);
    expect(conceptMap.group[0].element[0].target[0].product).toEqual([
      { property: 'Condition.code', system: 'https://example.invalid/cs', value: 'S-1' }, { property: 'Condition.code', value: 'S-2' }
    ]);
    expect(warnings).toEqual([{
      code: 'element-value-not-exported', elementId: 'T', message: expect.stringContaining('the version "Version 2024" of the code system https://example.invalid/cs')
    }]);
  });

  it('leaves the ConceptMaps of other tools out', async () => {
    const foreign = `<ConceptMap xmlns="http://hl7.org/fhir"><status value="draft"/><group><source value="https://example.invalid/cs"/>
      <element><code value="a"/><target><code value="b"/><equivalence value="equal"/></target></element></group></ConceptMap>`;
    const { conceptMap } = await run(`<bpmn:task id="A">${mappings({ id: 'm1', resourceType: 'Observation' }, foreign)}</bpmn:task>
      <bpmn:task id="B"><bpmn:extensionElements>${foreign}</bpmn:extensionElements></bpmn:task>`);
    expect(targetsOf(conceptMap)).toEqual([[['m1', 'Observation']]]);
  });

  it('returns a ConceptMap without group for a diagram without mappings', async () => {
    const { conceptMap, xml, warnings } = await run('<bpmn:task id="A" />');
    expect(conceptMap).toMatchObject({ resourceType: 'ConceptMap', id: 'Definitions-test-fhir-mapping', status: 'draft' });
    expect(conceptMap).not.toHaveProperty('group');
    expect(conceptMap).not.toHaveProperty('extension');
    expect(warnings).toEqual([]);
    expect(xml).toBe(toFhirXml(conceptMap, { facts: readReleaseFacts('R4') }));
  });

  it('takes the options for URLs, identifiers, status and date and rejects wrong ones', async () => {
    const { conceptMap } = await run('<bpmn:task id="A" />', {
      canonicalBase: 'https://example.invalid/fhir/', identifierSystem: 'https://example.invalid/ids', status: 'active', date: '2026-01-31'
    });
    expect(conceptMap).toMatchObject({
      url: 'https://example.invalid/fhir/ConceptMap/Definitions-test-fhir-mapping',
      identifier: { system: 'https://example.invalid/ids', value: 'Definitions_test' },
      status: 'active',
      date: '2026-01-31'
    });
    await expect(run('<bpmn:task id="A" />', { status: 'final' })).rejects.toThrow(/Invalid status/);
    await expect(run('<bpmn:task id="A" />', { date: 'yesterday' })).rejects.toThrow(/Invalid date/);
    await expect(exportConceptMap(undefined)).rejects.toThrow(/bpmn:Definitions/);
    const { warnings } = await exportConceptMap(await parse(bpmn(processXml(''), { targetNamespace: 'http://bpmn.io/schema/bpmn' })));
    expect(codes(warnings)).toEqual(['canonical-base-defaulted']);
  });
});

describe('XML of the exported ConceptMap', () => {
  // It is written without a FHIR package, so nothing puts its elements in order.
  const facts = readReleaseFacts('R4');

  it.each(files)('has the element order of the R4 core package: %s', async (_, xml) => {
    const result = await exportConceptMap(await parse(xml));
    expect(targetsOf(result.conceptMap).flat()).not.toEqual([]);
    expect(result.xml).toBe(toFhirXml(result.conceptMap, { facts }));
  });

  it('has it for everything a mapping can say, and escapes special characters', async () => {
    const text = 'a < b & "c" > d \'e\'\n\tü 漢 🩺';
    const { conceptMap, xml } = await exportConceptMap(await parse(bpmn(processXml(`<bpmn:task id="T" name="A &amp; &lt;B&gt; &quot;C&quot;&#10;D">${mappings([
      {
        id: 'm1', resourceType: 'Observation', profile: 'https://example.invalid/p?a=1&b=2', fhirVersion: '4.0.1', role: 'input', label: text,
        packageName: 'example.synthetic', packageVersion: '1.0.0',
        extensions: [{ url: 'https://example.invalid/x', label: text, packageName: 'example.x', packageVersion: '2.0.0' }],
        elements: [
          { path: 'Observation.code', system: 'https://example.invalid/cs|1', value: 'A&B' },
          { path: 'Observation.value', value: text, valueType: 'string' },
          { path: 'Observation.subject' }
        ]
      },
      { id: 'm2', resourceType: 'Transport', fhirVersion: '5.0.0' }
    ])}</bpmn:task>`))), { date: '2026-01-31' });
    expect(xml).toBe(toFhirXml(conceptMap, { facts }));
    // The display of a code is that of the BPMN type, not the name of one element.
    expect(conceptMap.group[0].element[0]).not.toHaveProperty('display');
    expect(conceptMap.group[0].element[0].target[0].product.map(({ value }) => value)).toContain(text);
    expect(xml).toContain('<valueString value="a &lt; b &amp; &quot;c&quot; &gt; d \'e\'&#10;&#9;ü 漢 🩺"/>');
  });

  it.each(files)('has the targets as the BPMN file stores them, except for annotations: %s', async (_, stored) => {
    /** The targets by id, without line breaks and indentation. */
    const targetsIn = xml => new Map([...xml.matchAll(/<target id="([^"]+)">.*?<\/target>/gs)]
      .map(([target, id]) => [id, target.replace(/\s*(\/?>)\s*/g, '$1')]));
    const exported = targetsIn((await exportConceptMap(await parse(stored))).xml);
    const expected = targetsIn(stored);
    expect(expected.size).toBeGreaterThan(0);
    expect(exported.size).toBe(expected.size);
    for (const [id, target] of expected) {
      if (target.includes('elementSource')) expect(exported.get(id), id).not.toBe(target);
      else expect(exported.get(id), id).toBe(target);
    }
  });
});
