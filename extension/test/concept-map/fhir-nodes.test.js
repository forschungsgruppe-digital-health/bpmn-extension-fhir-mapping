import { describe, expect, it } from 'vitest';
import {
  childrenOf, cloneFhirNode, createFhirNode, extensionValueOf, inOrder, isFhirNode, valueOf, writeOrderedFhirXml
} from '../../src/concept-map/fhir-nodes.js';
import { FHIR_NAMESPACE } from '../../src/concept-map/vocabulary.js';
import { createModdle } from '../helpers/moddle.js';

const moddle = createModdle();

async function parse(content, attributes = '') {
  const { rootElement } = await moddle.fromXML(`
    <bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ${attributes} id="Task_1">
      <bpmn:extensionElements>${content}</bpmn:extensionElements>
    </bpmn:task>`, 'bpmn:Task');
  return rootElement.extensionElements.values;
}

describe('isFhirNode', () => {
  it('goes by the namespace, not by the prefix', async () => {
    const nodes = await parse(`
      <ConceptMap xmlns="${FHIR_NAMESPACE}" />
      <f:ConceptMap />
      <x:ConceptMap />
      <f:Patient />`, `xmlns:f="${FHIR_NAMESPACE}" xmlns:x="https://example.invalid/other"`);
    expect(nodes.map(node => isFhirNode(node, 'ConceptMap'))).toEqual([true, true, false, false]);
    expect(isFhirNode(undefined, 'ConceptMap')).toBe(false);
  });

  it('recognises an element whose own prefix bpmn-moddle does not resolve', async () => {
    const nodes = await parse(`
      <ConceptMap xmlns="${FHIR_NAMESPACE}" />
      <f:ConceptMap xmlns:f="${FHIR_NAMESPACE}" />`);
    expect(nodes.map(node => isFhirNode(node, 'ConceptMap'))).toEqual([true, true]);
  });
});

describe('FHIR elements of the model', () => {
  const node = createFhirNode(moddle, 'target', {
    id: 'a',
    extension: [{ url: 'https://example.invalid/e', valueCoding: { code: 'x' } }],
    code: 'Observation',
    skipped: undefined,
    count: 0,
    flag: false,
    value: 'v',
    _value: { extension: [{ url: 'https://example.invalid/v', valueUri: '#1' }] }
  });

  it('are created from the JSON form', () => {
    expect(node.$type).toBe('fhir:target');
    expect(node.id).toBe('a');
    expect(childrenOf(node).map(child => [child.$type, child.value])).toEqual([
      ['fhir:extension', undefined], ['fhir:code', 'Observation'], ['fhir:count', '0'], ['fhir:flag', 'false'], ['fhir:value', 'v']
    ]);
    expect(extensionValueOf(childrenOf(node, 'value')[0], 'https://example.invalid/v').text).toBe('#1');
    expect(valueOf(extensionValueOf(node, 'https://example.invalid/e').node, 'code')).toBe('x');
    expect(extensionValueOf(node, 'https://example.invalid/none')).toBeUndefined();
    expect(valueOf(node, 'none')).toBeUndefined();
    expect(valueOf(undefined, 'none')).toBeUndefined();
  });

  it('are copied with everything in them', async () => {
    const [original] = await parse(`<f:a f:x="1" y="2"><f:b>text</f:b><o:c xmlns:o="https://example.invalid/o" z="3" /></f:a>`, `xmlns:f="${FHIR_NAMESPACE}"`);
    const copy = cloneFhirNode(moddle, original);
    expect(copy).not.toBe(original);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(original));
    expect(childrenOf(copy)[0].$body).toBe('text');
    expect(childrenOf(copy).every(child => child.$parent === copy)).toBe(true);
    expect(childrenOf(copy)[1].$descriptor.ns.uri).toBe('https://example.invalid/o');
  });

  it('are put in order without mixing those with the same name', () => {
    const list = ['c', 'x', 'a', 'c', 'a'].map((name, index) => createFhirNode(moddle, name, index));
    expect(inOrder(list, ['a', 'b', 'c']).map(({ $type, value }) => $type.slice(5) + value)).toEqual(['a2', 'a4', 'c0', 'c3', 'x1']);
  });
});

describe('writeOrderedFhirXml', () => {
  it('writes a resource as an XML document and escapes the values', () => {
    expect(writeOrderedFhirXml({
      resourceType: 'ConceptMap', id: 'a', title: 'a "b" <c> & \n', group: [{ element: [{ id: 'e', code: 'x' }, { code: 'y' }] }]
    })).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<ConceptMap xmlns="http://hl7.org/fhir">
  <id value="a"/>
  <title value="a &quot;b&quot; &lt;c&gt; &amp; &#10;"/>
  <group>
    <element id="e">
      <code value="x"/>
    </element>
    <element>
      <code value="y"/>
    </element>
  </group>
</ConceptMap>
`);
  });
});
