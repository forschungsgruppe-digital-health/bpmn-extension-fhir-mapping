// @vitest-environment jsdom
import '../helpers/bpmn-js-dom.js';
import { afterEach, describe, expect, it } from 'vitest';
import Modeler from 'bpmn-js/lib/Modeler.js';
import { FhirMappingCopyModule, addMapping, FhirMappingModdleDescriptor, getMappings } from '../../src/index.js';
import { PROCESS_DIAGRAM, conceptMapXml } from '../helpers/bpmn-js-dom.js';

const FOREIGN = `<bpmn:extensionElements>
  <f:Basic xmlns:f="http://hl7.org/fhir"><f:id value="foreign" /></f:Basic>
</bpmn:extensionElements>`;

let modeler;
afterEach(() => modeler?.destroy());

async function open({ modules = [FhirMappingCopyModule], xml = PROCESS_DIAGRAM } = {}) {
  modeler?.destroy();
  const container = document.body.appendChild(document.createElement('div'));
  modeler = new Modeler({
    container, additionalModules: modules, moddleExtensions: { fm: FhirMappingModdleDescriptor }
  });
  await modeler.importXML(xml);
  const element = modeler.get('elementRegistry').get('A');
  const ctx = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
  /** bpmn-js puts BPMN elements in another order on undo, so only the ConceptMap is compared. */
  const saveConceptMap = async () => /<ConceptMap[\s\S]*<\/ConceptMap>/.exec((await modeler.saveXML({ format: true })).xml)[0];
  return { element, ctx, saveConceptMap };
}

function pasteCopyOf(element) {
  modeler.get('copyPaste').copy([element]);
  const [copy] = modeler.get('copyPaste').paste({
    element: modeler.get('canvas').getRootElement(), point: { x: 300, y: 300 }
  });
  return copy;
}

/** What an application does that passes the clipboard on as text: elements are created again by their type. */
function pasteFromText(text, { skipUnknownTypes }) {
  const moddle = modeler.get('moddle');
  const tree = JSON.parse(text, (_, value) => {
    if (typeof value?.$type !== 'string') return value;
    if (skipUnknownTypes && !moddle.getTypeDescriptor(value.$type)) return undefined;
    const { $type, ...properties } = value;
    return moddle.create($type, properties);
  });
  modeler.get('clipboard').set(tree);
  return modeler.get('copyPaste').paste({ element: modeler.get('canvas').getRootElement(), point: { x: 300, y: 300 } });
}

const typesIn = bo => bo.extensionElements.values[0].$children
  .filter(({ $type }) => $type.endsWith(':group'))
  .flatMap(group => group.$children.filter(({ $type }) => $type.endsWith(':element')))
  .map(element => element.$children[0].value);

describe('FhirMappingCopyModule', () => {
  const mappings = [
    { resourceType: 'Observation', fhirVersion: '4.0.1', role: 'output', label: 'Synthetic' },
    { resourceType: 'Observation', fhirVersion: '5.0.0', elements: [{ path: 'Observation.code', annotationRef: 'mt-ann-1' }] }
  ];

  it('copies the mappings with the element', async () => {
    const { element, ctx } = await open();
    addMapping(element, mappings, ctx);
    const copy = pasteCopyOf(element);

    expect(copy.id).not.toBe('A');
    expect(getMappings(copy)).toEqual(getMappings(element));

    // the two are independent
    ctx.modeling.updateModdleProperties(copy, copy.businessObject, { extensionElements: undefined });
    expect(getMappings(element)).toHaveLength(2);
  });

  it('can paste one copy several times', async () => {
    const { element, ctx } = await open();
    addMapping(element, mappings, ctx);
    modeler.get('copyPaste').copy([element]);
    for (const x of [300, 500]) {
      const [copy] = modeler.get('copyPaste').paste({ element: modeler.get('canvas').getRootElement(), point: { x, y: 300 } });
      expect(copy.businessObject.extensionElements.values).toHaveLength(1);
      expect(copy).not.toHaveProperty('fhirConceptMaps');
      expect(getMappings(copy)).toEqual(getMappings(element));
    }
  });

  it.each([[true], [false]])('copies them to another window, where the clipboard arrives as JSON (unknown types skipped: %s)', async skipUnknownTypes => {
    const comment = '<comment value="of another tool"/>';
    const xml = PROCESS_DIAGRAM.replace('<bpmn:task id="A" name="Synthetic task A" />', `<bpmn:task id="A" name="Synthetic task A"><bpmn:extensionElements>
      ${conceptMapXml(`<target id="fm-map-1"><code value="Observation"/><equivalence value="wider"/>${comment}</target>`)}
      <fm:generatedComment xmlns:fm="${FhirMappingModdleDescriptor.uri}" />
    </bpmn:extensionElements></bpmn:task>`);
    const { element, saveConceptMap } = await open({ xml });
    const stored = await saveConceptMap();
    modeler.get('copyPaste').copy([element, modeler.get('elementRegistry').get('B')]);
    const text = JSON.stringify(modeler.get('clipboard').get());

    const target = await open();
    const [copy] = pasteFromText(text, { skipUnknownTypes }).filter(({ businessObject }) => businessObject.name === 'Synthetic task A');
    expect(getMappings(copy)).toEqual([{ id: 'fm-map-1', resourceType: 'Observation', fhirVersion: '4.0.1', extensions: [], elements: [] }]);
    expect(copy.businessObject.extensionElements.values.map(({ $type }) => $type.split(':')[1])).toEqual(['ConceptMap', 'GeneratedComment']);
    expect(await target.saveConceptMap()).toBe(stored);

    // An application without this module pastes the elements without the mappings.
    await open({ modules: [] });
    expect(pasteFromText(text, { skipUnknownTypes }).flatMap(pasted => getMappings(pasted))).toEqual([]);
    expect(modeler.get('elementRegistry').filter(({ type }) => type === 'bpmn:Task')).toHaveLength(4);
    expect((await modeler.saveXML()).xml).not.toContain('ConceptMap');
  });

  it('copies the mapping of a data input with its task', async () => {
    const extension = (type, code) => `<bpmn:extensionElements>${conceptMapXml(`<target id="${code}"><code value="${code}"/><equivalence value="relatedto"/></target>`, type)}</bpmn:extensionElements>`;
    const { element } = await open({ xml: PROCESS_DIAGRAM.replace('<bpmn:task id="A" name="Synthetic task A" />', `<bpmn:task id="A" name="Synthetic task A">
      ${extension('bpmn:Task', 'Task')}
      <bpmn:ioSpecification id="IO"><bpmn:dataInput id="I1" /><bpmn:dataInput id="I2">${extension('bpmn:DataInput', 'Patient')}</bpmn:dataInput>
        <bpmn:inputSet id="IS" /><bpmn:outputSet id="OS" /></bpmn:ioSpecification></bpmn:task>`) });
    const before = (await modeler.saveXML()).xml;
    modeler.get('copyPaste').copy([element]);
    const text = JSON.stringify(modeler.get('clipboard').get());
    expect((await modeler.saveXML()).xml).toBe(before);

    for (const paste of [
      () => pasteCopyOf(element), () => pasteFromText(text, { skipUnknownTypes: true })[0], () => pasteFromText(text, { skipUnknownTypes: false })[0]
    ]) {
      const { businessObject } = paste();
      expect(getMappings(businessObject).map(({ id }) => id)).toEqual(['Task']);
      expect(businessObject.ioSpecification.dataInputs.map(input => getMappings(input).map(({ id }) => id))).toEqual([[], ['Patient']]);
      expect(typesIn(businessObject.ioSpecification.dataInputs[1])).toEqual(['bpmn:DataInput']);
    }
  });

  it('copies the mappings of a participant and of its process', async () => {
    const extension = (type, code) => `<bpmn:extensionElements>${conceptMapXml(`<target id="${code}"><code value="${code}"/><equivalence value="relatedto"/></target>`, type)}</bpmn:extensionElements>`;
    await open({ xml: `<?xml version="1.0" encoding="UTF-8"?>
      <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
        xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Defs" targetNamespace="https://example.invalid/bpmn">
        <bpmn:collaboration id="C"><bpmn:participant id="A" processRef="P">${extension('bpmn:Participant', 'Organization')}</bpmn:participant></bpmn:collaboration>
        <bpmn:process id="P">${extension('bpmn:Process', 'PlanDefinition')}</bpmn:process>
        <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="C">
          <bpmndi:BPMNShape id="A_di" bpmnElement="A" isHorizontal="true"><dc:Bounds x="100" y="100" width="600" height="200"/></bpmndi:BPMNShape>
        </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
      </bpmn:definitions>` });
    const pool = modeler.get('elementRegistry').get('A');
    modeler.get('copyPaste').copy([pool]);
    const text = JSON.stringify(modeler.get('clipboard').get());
    for (const paste of [() => pasteCopyOf(pool), () => pasteFromText(text, { skipUnknownTypes: true })[0]]) {
      const { businessObject } = paste();
      expect(getMappings(businessObject).map(({ id }) => id)).toEqual(['Organization']);
      expect(getMappings(businessObject.processRef).map(({ id }) => id)).toEqual(['PlanDefinition']);
      expect(typesIn(businessObject.processRef)).toEqual(['bpmn:Process']);
    }
    expect(getMappings(pool)).toHaveLength(1);
  });

  it('keeps the mappings when the element gets another type, and names the new type', async () => {
    const { element, ctx, saveConceptMap } = await open();
    addMapping(element, mappings, ctx);
    const before = await saveConceptMap();
    const stored = getMappings(element);

    const replaced = modeler.get('bpmnReplace').replaceElement(element, { type: 'bpmn:UserTask' });
    expect(getMappings(replaced)).toEqual(stored);
    expect(typesIn(replaced.businessObject)).toEqual(['bpmn:UserTask', 'bpmn:UserTask']);

    const after = await saveConceptMap();
    modeler.get('commandStack').undo();
    expect(await saveConceptMap()).toBe(before);
    modeler.get('commandStack').redo();
    expect(await saveConceptMap()).toBe(after);
  });

  it('names the new type for an element without target as well', async () => {
    const xml = PROCESS_DIAGRAM.replace('<bpmn:task id="A" name="Synthetic task A" />', `<bpmn:task id="A" name="Synthetic task A"><bpmn:extensionElements>
      ${conceptMapXml('').replace('<element>', '<element><code value="bpmn:Task"/></element><element>')}</bpmn:extensionElements></bpmn:task>`);
    const { element, saveConceptMap } = await open({ xml });
    modeler.get('bpmnReplace').replaceElement(element, { type: 'bpmn:UserTask' });
    expect((await saveConceptMap()).match(/value="bpmn:\w+"/g)).toEqual(['value="bpmn:UserTask"', 'value="bpmn:UserTask"']);
  });

  it('leaves other generic elements to bpmn-js, which does not copy them', async () => {
    const xml = PROCESS_DIAGRAM.replace(
      '<bpmn:task id="A" name="Synthetic task A" />', `<bpmn:task id="A" name="Synthetic task A">${FOREIGN}</bpmn:task>`
    );
    const values = async (modules) => {
      const { element } = await open({ xml, modules });
      expect(element.businessObject.extensionElements.values).toHaveLength(1);
      return pasteCopyOf(element).businessObject.extensionElements?.values ?? [];
    };
    expect(await values([FhirMappingCopyModule])).toEqual(await values([]));
  });

  it('is what keeps them: bpmn-js alone loses the mappings', async () => {
    const { element, ctx } = await open({ modules: [] });
    addMapping(element, mappings, ctx);
    expect(getMappings(pasteCopyOf(element))).toEqual([]);
  });
});
