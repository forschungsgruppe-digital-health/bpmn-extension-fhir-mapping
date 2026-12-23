import { describe, expect, it } from 'vitest';
import descriptor from '../../src/moddle/fhir-mapping.json';
import { getMappings } from '../../src/services/MappingHelper.js';
import { MT_NS, createModdle, findById, readExample } from '../helpers/moddle.js';

const count = (xml, pattern) => (xml.match(pattern) || []).length;

/** The ConceptMaps of a document, without the white space between the tags. */
const conceptMaps = xml => (xml.match(/<ConceptMap[\s\S]*?<\/ConceptMap>/g) || []).map(map => map.replace(/>\s+</g, '><'));

async function roundtrip(moddle, xml) {
  const first = await moddle.fromXML(xml);
  const a = (await moddle.toXML(first.rootElement, { format: true })).xml;
  const second = await moddle.fromXML(a);
  const b = (await moddle.toXML(second.rootElement, { format: true })).xml;
  return { first, second, a, b };
}

describe('fm: moddle descriptor', () => {
  it('declares the agreed namespace and prefix, and only the marker of generated comments', () => {
    expect(descriptor.name).toBe('FhirMapping');
    expect(descriptor.prefix).toBe('fm');
    expect(descriptor.uri).toBe(
      'https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1'
    );
    expect(descriptor.xml).toEqual({ tagAlias: 'lowerCase' });
    expect(descriptor.types).toEqual([{ name: 'GeneratedComment', superClass: [ 'Element' ] }]);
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

describe('the ConceptMap in a BPMN file', () => {
  it.each([
    'minimal-valid.bpmn', 'lab-order.bpmn', 'referral-pathway.bpmn', 'terminology-and-fhir-mapping.bpmn'
  ])('%s keeps it unchanged when it is loaded and saved', async (name) => {
    const xml = readExample(name);
    const { first, a, b } = await roundtrip(createModdle(), xml);
    expect(first.warnings).toEqual([]);
    expect(a).toBe(b);
    expect(conceptMaps(xml).length).toBeGreaterThan(0);
    expect(conceptMaps(a)).toEqual(conceptMaps(xml));
  });

  it('is kept by a modeler that does not know this extension', async () => {
    const xml = readExample('lab-order.bpmn');
    const { BpmnModdle } = await import('bpmn-moddle');
    const { first, a } = await roundtrip(new BpmnModdle(), xml);
    expect(first.warnings).toEqual([]);
    expect(conceptMaps(a)).toEqual(conceptMaps(xml));
  });
});

describe('coexistence with bpmn-extension-medical-terminology (mt:)', () => {
  const xml = readExample('terminology-and-fhir-mapping.bpmn');

  it('round-trips with the mt: descriptor registered and refers to the annotation', async () => {
    const { first, second, a, b } = await roundtrip(createModdle({ withTerminology: true }), xml);
    expect(first.warnings).toEqual([]);
    expect(xml).toContain(`xmlns:mt="${MT_NS}"`);
    expect(a).toBe(b);
    expect(count(a, /<mt:[a-zA-Z]/g)).toBe(3);

    const task = findById(second.rootElement, 'Task_1');
    expect(task.extensionElements.values.map(value => value.$type)).toEqual(['mt:Annotations', 'ns0:ConceptMap']);

    const annotation = task.extensionElements.values[0].values[0];
    const binding = getMappings(task)[0].elements.find(element => element.path === 'Observation.code');
    expect(binding).toEqual({ path: 'Observation.code', annotationRef: annotation.id });
    expect(annotation.codings[0].code).toBe('SYN-001');
  });

  it('keeps the mt: data when its descriptor is not registered', async () => {
    const { first, second, a, b } = await roundtrip(createModdle(), xml);
    expect(first.warnings).toEqual([]);
    expect(a).toBe(b);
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
