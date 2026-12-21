import { describe, expect, it } from 'vitest';
import descriptor from '../../src/moddle/fhir-mapping.json';
import { getMappings, toMappingData } from '../../src/services/MappingHelper.js';
import { FM_NS, MT_NS, createModdle, findById, readExample } from '../helpers/moddle.js';

const count = (xml, pattern) => (xml.match(pattern) || []).length;

async function roundtrip(moddle, xml) {
  const first = await moddle.fromXML(xml);
  const a = (await moddle.toXML(first.rootElement, { format: true })).xml;
  const second = await moddle.fromXML(a);
  const b = (await moddle.toXML(second.rootElement, { format: true })).xml;
  return { first, second, a, b };
}

describe('fm: moddle descriptor', () => {
  it('declares the agreed namespace, prefix and types', () => {
    expect(descriptor.name).toBe('FhirMapping');
    expect(descriptor.prefix).toBe('fm');
    expect(descriptor.uri).toBe(
      'https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1'
    );
    expect(descriptor.xml).toEqual({ tagAlias: 'lowerCase' });
    expect(descriptor.types.map(type => type.name)).toEqual([
      'Mappings', 'GeneratedComment', 'Mapping', 'FhirExtension', 'ElementMapping'
    ]);
    expect(descriptor.types.every(type => type.superClass.join() === 'Element')).toBe(true);
  });

  it('serialises every scalar as an attribute and uses child elements only for lists', () => {
    const properties = type => descriptor.types.find(entry => entry.name === type).properties || [];
    const names = (type, filter) => properties(type).filter(filter).map(property => property.name);

    expect(names('Mapping', property => property.isAttr)).toEqual([
      'id', 'resourceType', 'profile', 'kind', 'fhirVersion', 'packageName', 'packageVersion', 'label', 'role'
    ]);
    expect(properties('Mapping').filter(property => !property.isAttr)).toEqual([
      { name: 'extensions', isMany: true, type: 'FhirExtension' },
      { name: 'elements', isMany: true, type: 'ElementMapping' }
    ]);
    expect(names('FhirExtension', property => property.isAttr)).toEqual(['url', 'label', 'packageName', 'packageVersion']);
    expect(names('ElementMapping', property => property.isAttr)).toEqual(['path', 'value', 'valueType', 'annotationRef']);
    expect(properties('GeneratedComment')).toEqual([]);
    for (const type of descriptor.types) {
      for (const property of type.properties || []) {
        expect(property.isBody, `${type.name}.${property.name}`).toBeUndefined();
        expect(Boolean(property.isAttr) !== Boolean(property.isMany), `${type.name}.${property.name}`).toBe(true);
      }
    }
  });

  it.each(['minimal-valid.bpmn', 'lab-order.bpmn'])('round-trips %s without warnings', async (name) => {
    const xml = readExample(name);
    const { first, a, b } = await roundtrip(createModdle(), xml);
    expect(first.warnings).toEqual([]);
    expect(a).toBe(b);
    expect(count(a, /<fm:[a-zA-Z]/g)).toBe(count(xml, /<fm:[a-zA-Z]/g));
  });

  it('marks a generated text annotation with fm:GeneratedComment', async () => {
    const moddle = createModdle();
    const marker = moddle.create('fm:GeneratedComment');
    const annotation = moddle.create('bpmn:TextAnnotation', {
      id: 'TextAnnotation_Generated',
      text: 'FHIR: Observation',
      extensionElements: moddle.create('bpmn:ExtensionElements', { values: [marker] })
    });
    const { xml } = await moddle.toXML(annotation);
    expect(xml).toContain('<fm:generatedComment />');

    const { rootElement, warnings } = await moddle.fromXML(xml, 'bpmn:TextAnnotation');
    expect(warnings).toEqual([]);
    expect(rootElement.extensionElements.values[0].$type).toBe('fm:GeneratedComment');
  });
});

describe('coexistence with bpmn-extension-medical-terminology (mt:)', () => {
  const xml = readExample('terminology-and-fhir-mapping.bpmn');

  it('uses both namespaces on one BPMN element in the fixture', () => {
    expect(xml).toContain(`xmlns:fm="${FM_NS}"`);
    expect(xml).toContain(`xmlns:mt="${MT_NS}"`);
  });

  it('round-trips with both descriptors registered and exposes typed objects', async () => {
    const { first, second, a, b } = await roundtrip(createModdle({ withTerminology: true }), xml);
    expect(first.warnings).toEqual([]);
    expect(a).toBe(b);
    expect(count(a, /<fm:[a-zA-Z]/g)).toBe(4);
    expect(count(a, /<mt:[a-zA-Z]/g)).toBe(3);

    const task = findById(second.rootElement, 'Task_1');
    expect(task.extensionElements.values.map(value => value.$type)).toEqual(['mt:Annotations', 'fm:Mappings']);

    const annotation = task.extensionElements.values[0].values[0];
    const mapping = toMappingData(getMappings(task)[0]);
    const binding = mapping.elements.find(element => element.path === 'Observation.code');
    expect(binding.annotationRef).toBe(annotation.id);
    expect(annotation.codings[0].code).toBe('SYN-001');
  });

  it('keeps the mt: data when only the fm: descriptor is registered', async () => {
    const { first, second, a, b } = await roundtrip(createModdle(), xml);
    expect(first.warnings).toEqual([]);
    expect(a).toBe(b);
    expect(count(a, /<fm:[a-zA-Z]/g)).toBe(4);
    expect(count(a, /<mt:[a-zA-Z]/g)).toBe(3);
    expect(a).toContain('<mt:coding system="https://example.invalid/fhir/CodeSystem/synthetic-codes" code="SYN-001" display="Synthetic vital sign" />');
    expect(getMappings(findById(second.rootElement, 'Task_1'))).toHaveLength(1);
  });

  it('produces the same document whichever descriptors are registered', async () => {
    const fmOnly = await roundtrip(createModdle(), xml);
    const both = await roundtrip(createModdle({ withTerminology: true }), xml);

    // Only the order of the namespace declarations on the root element may
    // differ; everything below the root start tag is identical.
    const split = document => {
      const [, root, body] = document.match(/^([\s\S]*?<bpmn:definitions[^>]*>)([\s\S]*)$/);
      return { namespaces: [...root.matchAll(/xmlns:[\w-]+="[^"]*"/g)].map(match => match[0]).sort(), body };
    };
    expect(split(fmOnly.a).body).toBe(split(both.a).body);
    expect(split(fmOnly.a).namespaces).toEqual(split(both.a).namespaces);
  });
});
