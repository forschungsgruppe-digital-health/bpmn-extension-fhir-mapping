// @vitest-environment jsdom

// Copy, paste and change of the element type in a real modeler. Each entry
// point has to bring the module that keeps the mappings.

import { afterEach, describe, expect, it } from 'vitest';
import { MT_NS, PROCESS_DIAGRAM, conceptMapXml } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { BpmnPropertiesPanelModule } from 'bpmn-js-properties-panel';
import FhirMappingDiagramModule from '../../src/diagram/index.js';
import FhirMappingPropertiesPanelModule from '../../src/properties-panel/index.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import FhirMappingModdleDescriptor from '../../src/moddle/fhir-mapping.json' with { type: 'json' };
import medicalTerminologyModdle from '../fixtures/medical-terminology.moddle.json' with { type: 'json' };

const MODULES = {
  'the diagram module': [ FhirMappingDiagramModule ],
  'the properties-panel module': [ BpmnPropertiesPanelModule, FhirMappingPropertiesPanelModule ],
  'both modules': [ BpmnPropertiesPanelModule, FhirMappingPropertiesPanelModule, FhirMappingDiagramModule ]
};

const MAPPED = conceptMapXml(`
  <target id="fm-map-1">
    <code value="Observation" />
    <equivalence value="relatedto" />
    <product><property value="Observation.status" /><value value="final" /></product>
  </target>
  <target id="fm-map-2"><code value="ServiceRequest" /><equivalence value="relatedto" /></target>`);
/** A ConceptMap that maps something else, and an element of another tool; no descriptor is registered for either. */
const FOREIGN = `
  <f:ConceptMap xmlns:f="http://hl7.org/fhir">
    <f:status value="draft" />
    <f:group>
      <f:source value="https://example.invalid/cs" />
      <f:element><f:code value="bpmn:Task" /><f:target><f:code value="SYN-001" /></f:target></f:element>
    </f:group>
  </f:ConceptMap>
  <other:setting xmlns:other="https://example.invalid/other" key="synthetic"><other:entry>bpmn:Task</other:entry></other:setting>`;
const TERMINOLOGY = `<mt:annotations><mt:annotation id="mt-ann-1" text="Synthetic" /></mt:annotations>`;

const modelers = [];

async function open(modules, extensionXml) {
  const modeler = new BpmnModeler({
    container: document.body.appendChild(document.createElement('div')),
    additionalModules: modules,
    moddleExtensions: { fm: FhirMappingModdleDescriptor, mt: medicalTerminologyModdle }
  });
  modelers.push(modeler);
  await modeler.importXML(PROCESS_DIAGRAM
    .replace('xmlns:di=', `xmlns:mt="${MT_NS}" xmlns:di=`)
    .replace('name="Synthetic task A" />', `name="Synthetic task A">
      <bpmn:extensionElements>${extensionXml}</bpmn:extensionElements>
      <bpmn:incoming>F1</bpmn:incoming>
      <bpmn:outgoing>F2</bpmn:outgoing>
    </bpmn:task>`));
  const element = () => modeler.get('elementRegistry').get('A');
  return {
    modeler,
    element,
    commandStack: modeler.get('commandStack'),
    paste() {
      modeler.get('copyPaste').copy([ element() ]);
      return modeler.get('copyPaste').paste({
        element: modeler.get('canvas').getRootElement(), point: { x: 300, y: 400 }
      })[0];
    },
    replace: () => modeler.get('bpmnReplace').replaceElement(element(), { type: 'bpmn:UserTask' }),
    saveXML: async () => (await modeler.saveXML({ format: true })).xml
  };
}

const extensionXmlOf = (xml, id) =>
  new RegExp(`<bpmn:(\\w+) id="${id}"[^>]*>\\s*(<bpmn:extensionElements>[\\s\\S]*?</bpmn:extensionElements>)`).exec(xml)?.[2];
/** The order of elements in the process says nothing; bpmn-js changes it when it undoes a replacement. */
const linesOf = (xml) => xml.split('\n').sort();

afterEach(() => {
  modelers.splice(0).forEach(modeler => modeler.destroy());
  document.body.innerHTML = '';
});

describe.each(Object.entries(MODULES))('copy and change of a mapped element with %s', (name, modules) => {
  it('keeps the mappings of a copied task', async () => {
    const { element, paste, saveXML, commandStack } = await open(modules, MAPPED);
    const before = await saveXML();

    const copy = paste();
    expect(getMappings(copy).map(({ resourceType }) => resourceType)).toEqual([ 'Observation', 'ServiceRequest' ]);
    expect(getMappings(copy)).toEqual(getMappings(element()));
    const pasted = await saveXML();
    expect(extensionXmlOf(pasted, copy.id)).toBe(extensionXmlOf(before, 'A'));
    expect(extensionXmlOf(pasted, 'A')).toBe(extensionXmlOf(before, 'A'));

    commandStack.undo();
    expect(await saveXML()).toBe(before);
    commandStack.redo();
    expect(await saveXML()).toBe(pasted);
  });

  it('keeps the mappings when the type of the element changes, and names the new type', async () => {
    const { element, replace, saveXML, commandStack } = await open(modules, MAPPED);
    const before = await saveXML();
    const mappings = getMappings(element());

    expect(replace().type).toBe('bpmn:UserTask');
    expect(getMappings(element())).toEqual(mappings);
    const replaced = await saveXML();
    expect(extensionXmlOf(before, 'A')).toContain('<code value="bpmn:Task" />');
    expect(extensionXmlOf(replaced, 'A'))
      .toBe(extensionXmlOf(before, 'A').replace('<code value="bpmn:Task" />', '<code value="bpmn:UserTask" />'));

    commandStack.undo();
    const undone = await saveXML();
    expect(extensionXmlOf(undone, 'A')).toBe(extensionXmlOf(before, 'A'));
    expect(linesOf(undone)).toEqual(linesOf(before));
    commandStack.redo();
    const redone = await saveXML();
    expect(extensionXmlOf(redone, 'A')).toBe(extensionXmlOf(replaced, 'A'));
    expect(linesOf(redone)).toEqual(linesOf(replaced));
  });

  it('keeps the extension elements of other tools, with and without a descriptor', async () => {
    for (const action of [ 'paste', 'replace' ]) {
      const extended = await open(modules, FOREIGN + TERMINOLOGY + MAPPED);
      const before = extensionXmlOf(await extended.saveXML(), 'A');
      for (const foreign of [ '<f:ConceptMap', 'https://example.invalid/cs', '<other:setting', '<other:entry>bpmn:Task</other:entry>', '<mt:annotation ' ]) {
        expect(before).toContain(foreign);
      }

      const changed = extended[action]();
      expect(getMappings(changed)).toHaveLength(2);
      // Only the ConceptMap of this extension names the type of the new element.
      const expected = action === 'replace'
        ? before.replace('<code value="bpmn:Task" />', '<code value="bpmn:UserTask" />')
        : before;
      expect(extensionXmlOf(await extended.saveXML(), changed.id), action).toBe(expected);

      // Nothing on the element itself changed.
      if (action === 'replace') extended.commandStack.undo();
      expect(extensionXmlOf(await extended.saveXML(), 'A')).toBe(before);
    }
  });

  it('is what keeps them: bpmn-js alone drops those without a descriptor', async () => {
    for (const action of [ 'paste', 'replace' ]) {
      const plain = await open([], FOREIGN + TERMINOLOGY + MAPPED);
      const { id } = plain[action]();
      const xml = extensionXmlOf(await plain.saveXML(), id);
      expect(xml, action).toContain('<mt:annotation ');
      expect(xml, action).not.toMatch(/ConceptMap|other:setting/);
    }
  });
});
