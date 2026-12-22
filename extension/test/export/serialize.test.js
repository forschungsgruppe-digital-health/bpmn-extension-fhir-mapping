import { describe, expect, it } from 'vitest';
import { toFhirXml as serialize } from '../../src/export/index.js';
import { escapeXmlAttribute } from '../../src/export/xml/serialize.js';
import { readReleaseFacts } from '../helpers/fhir-fixtures.js';

/** The serialiser with the facts of a release, R4 by default. */
const toFhirXml = (resource, { release = 'R4', ...options } = {}) =>
  serialize(resource, { facts: readReleaseFacts(release), ...options });

describe('toFhirXml', () => {
  it('writes the FHIR namespace on the root and primitives as value attributes', () => {
    expect(toFhirXml({ resourceType: 'Bundle', type: 'collection' })).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n'
      + '<Bundle xmlns="http://hl7.org/fhir">\n'
      + '  <type value="collection"/>\n'
      + '</Bundle>\n'
    );
  });

  it('orders elements by the StructureDefinition, not by JSON key order', () => {
    const xml = toFhirXml({
      resourceType: 'PlanDefinition',
      action: [{ title: 'b', id: 'a1', relatedAction: [{ relationship: 'before-start', actionId: 'a2' }] }],
      status: 'draft',
      url: 'https://example.invalid/fhir/PlanDefinition/x',
      id: 'x'
    }, { xmlDeclaration: false });
    expect(xml.split('\n').map(line => line.trim()).filter(Boolean)).toEqual([
      '<PlanDefinition xmlns="http://hl7.org/fhir">',
      '<id value="x"/>',
      '<url value="https://example.invalid/fhir/PlanDefinition/x"/>',
      '<status value="draft"/>',
      '<action id="a1">',
      '<title value="b"/>',
      '<relatedAction>',
      '<actionId value="a2"/>',
      '<relationship value="before-start"/>',
      '</relatedAction>',
      '</action>',
      '</PlanDefinition>'
    ]);
  });

  it('writes Extension.url and element ids as attributes and repeats array items', () => {
    const xml = toFhirXml({
      resourceType: 'ActivityDefinition',
      status: 'draft',
      extension: [
        { url: 'https://example.invalid/ext/a', valueString: 'one' },
        { url: 'https://example.invalid/ext/b', valueBoolean: false }
      ]
    });
    expect(xml).toContain('<extension url="https://example.invalid/ext/a">\n    <valueString value="one"/>');
    expect(xml).toContain('<extension url="https://example.invalid/ext/b">\n    <valueBoolean value="false"/>');
    expect(xml.indexOf('<extension')).toBeLessThan(xml.indexOf('<status'));
  });

  it('wraps inline resources and declares the namespace only once', () => {
    const xml = toFhirXml({
      resourceType: 'Bundle',
      type: 'collection',
      entry: [{
        resource: { resourceType: 'PlanDefinition', status: 'draft' },
        fullUrl: 'https://example.invalid/fhir/PlanDefinition/x'
      }]
    });
    expect(xml).toContain(
      '  <entry>\n'
      + '    <fullUrl value="https://example.invalid/fhir/PlanDefinition/x"/>\n'
      + '    <resource>\n'
      + '      <PlanDefinition>\n'
      + '        <status value="draft"/>\n'
      + '      </PlanDefinition>\n'
      + '    </resource>\n'
      + '  </entry>'
    );
    expect(xml.match(/xmlns=/g)).toHaveLength(1);
  });

  it('escapes attribute values, including line breaks and tabs', () => {
    expect(escapeXmlAttribute('a < b & "c" > d\n\te\r')).toBe('a &lt; b &amp; &quot;c&quot; &gt; d&#10;&#9;e&#13;');
    expect(escapeXmlAttribute('x\u0000y\u0008z')).toBe('xyz');
    const xml = toFhirXml({ resourceType: 'PlanDefinition', status: 'draft', title: 'A & B <"C">' });
    expect(xml).toContain('<title value="A &amp; B &lt;&quot;C&quot;&gt;"/>');
  });

  it('merges primitive extensions (_name) into the element', () => {
    const xml = toFhirXml({
      resourceType: 'PlanDefinition',
      status: 'draft',
      title: 'T',
      _title: { id: 't1', extension: [{ url: 'https://example.invalid/ext/a', valueCode: 'x' }] },
      _name: { extension: [{ url: 'https://example.invalid/ext/b', valueCode: 'y' }] }
    });
    expect(xml).toContain(
      '  <name>\n    <extension url="https://example.invalid/ext/b">\n      <valueCode value="y"/>\n    </extension>\n  </name>'
    );
    expect(xml).toContain('  <title id="t1" value="T">\n    <extension url="https://example.invalid/ext/a">');
  });

  it('aligns repeating primitives with their extensions by index', () => {
    const xml = toFhirXml({
      resourceType: 'ActivityDefinition',
      status: 'draft',
      library: ['https://example.invalid/a', 'https://example.invalid/b'],
      _library: [null, { extension: [{ url: 'https://example.invalid/ext', valueBoolean: true }] }]
    });
    expect(xml).toContain('<library value="https://example.invalid/a"/>\n  <library value="https://example.invalid/b">');
  });

  it('leaves out empty values', () => {
    const xml = toFhirXml({
      resourceType: 'PlanDefinition',
      status: 'draft',
      title: '',
      description: null,
      identifier: [],
      type: {},
      action: [{ title: 'only', input: [{}], condition: [] }]
    });
    expect(xml).not.toMatch(/<(description|identifier|type|input|condition)/);
    expect(xml).toContain('<title value="only"/>');
  });

  it('writes numbers and booleans without changing their text', () => {
    const xml = toFhirXml({ resourceType: 'Bundle', type: 'searchset', total: 0 });
    expect(xml).toContain('<total value="0"/>');
  });

  it('writes the structure of the given release', () => {
    const related = { resourceType: 'PlanDefinition', status: 'draft', action: [{ relatedAction: [{ targetId: 'b', relationship: 'before-start' }] }] };
    expect(toFhirXml(related, { release: 'R5' })).toContain('<targetId value="b"/>');
    expect(() => toFhirXml(related)).toThrow(/unknown element "targetId"/);
    expect(toFhirXml({ resourceType: 'PlanDefinition', status: 'draft', subjectCanonical: 'https://example.invalid/x' }, { release: 'R4B' }))
      .toContain('<subjectCanonical');
  });

  it('throws on what it does not know instead of guessing', () => {
    expect(() => toFhirXml({ resourceType: 'Transport' })).toThrow(/FHIR 4\.0\.1 has no resource type "Transport"/);
    expect(() => toFhirXml({ resourceType: 'Quantity' })).toThrow(/no resource type "Quantity"/);
    expect(() => toFhirXml({ type: 'collection' })).toThrow(/resourceType is missing/);
    expect(() => toFhirXml({ resourceType: 'Bundle', nope: 1 })).toThrow(/unknown element "nope"/);
    expect(() => toFhirXml({ resourceType: 'Bundle', type: { a: 1 } })).toThrow(/must be a string, number or boolean/);
    expect(() => toFhirXml({ resourceType: 'Bundle', _entry: {} })).toThrow(/only allowed for primitive/);
    expect(() => toFhirXml({ resourceType: 'PlanDefinition', text: { status: 'generated', div: '<div/>' } })).toThrow(/XHTML/);
    expect(() => toFhirXml({ resourceType: 'PlanDefinition.action' })).toThrow(/no resource type/);
    expect(() => serialize({ resourceType: 'Bundle' })).toThrow(/options\.facts/);
  });

  it('writes any resource type of the release, also elements that repeat the content of another', () => {
    const xml = toFhirXml({
      resourceType: 'CodeSystem', status: 'draft', content: 'complete',
      concept: [{ code: 'a', concept: [{ display: 'B', code: 'b' }] }]
    }, { xmlDeclaration: false, indent: '' });
    expect(xml).toContain('<concept>\n<code value="a"/>\n<concept>\n<code value="b"/>\n<display value="B"/>\n</concept>\n</concept>');
  });

  it('is deterministic', () => {
    const resource = { resourceType: 'Bundle', type: 'collection', entry: [{ fullUrl: 'urn:uuid:0', resource: { resourceType: 'PlanDefinition', status: 'draft' } }] };
    expect(toFhirXml(resource)).toBe(toFhirXml(structuredClone(resource)));
  });
});
