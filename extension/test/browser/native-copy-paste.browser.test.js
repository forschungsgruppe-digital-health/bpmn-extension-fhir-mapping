// Copying mapped elements from one modeler to another with
// bpmn-js-native-copy-paste, the package that passes the bpmn-js clipboard
// through the clipboard of the system: as it does between two browser tabs or
// two applications. Here the two modelers are in one page; what goes from one
// to the other is the same text in the same system clipboard.
//
// Never replace bpmn-js, the package or the clipboard with a stand-in here:
// test/concept-map/copy-module.test.js already simulates the way through JSON.
// The browser context is allowed to read and write the clipboard
// (vitest.browser.config.js).
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';

import BpmnModeler from 'bpmn-js/lib/Modeler';
import NativeCopyPasteModule from 'bpmn-js-native-copy-paste';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { FhirMappingCopyModule, FhirMappingModdleDescriptor } from '../../src/index.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { addMapping } from '../../src/services/MappingModeling.js';

const DIAGRAM = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Defs" targetNamespace="https://example.invalid/bpmn">
  <bpmn:process id="P" isExecutable="false">
    <bpmn:task id="A" name="Synthetic task A" />
    <bpmn:subProcess id="SUB" name="Synthetic sub-process">
      <bpmn:task id="INNER" name="Synthetic inner task" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="P">
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="100" y="60" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="SUB_di" bpmnElement="SUB" isExpanded="true"><dc:Bounds x="100" y="200" width="300" height="160"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="INNER_di" bpmnElement="INNER"><dc:Bounds x="150" y="240" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
const EMPTY = DIAGRAM.replace(/<bpmn:task id="A"[\s\S]*<\/bpmn:subProcess>/, '').replace(/<bpmndi:BPMNShape[\s\S]*<\/bpmndi:BPMNShape>/, '');

const modelers = [];

async function open(modules, { xml = DIAGRAM, descriptor = true } = {}) {
  const container = document.body.appendChild(document.createElement('div'));
  container.style.height = '400px';
  const modeler = new BpmnModeler({
    container,
    additionalModules: modules,
    moddleExtensions: descriptor ? { fm: FhirMappingModdleDescriptor } : {}
  });
  modelers.push(modeler);
  const errors = [];
  modeler.on('native-copy-paste:error', ({ message, error }) => errors.push(`${message}: ${error}`));
  const { warnings } = await modeler.importXML(xml);
  expect(warnings).toEqual([]);
  return { modeler, errors, get: id => modeler.get('elementRegistry').get(id) };
}

afterEach(() => {
  modelers.splice(0).forEach(modeler => modeler.destroy());
  document.body.innerHTML = '';
});

/** The page has to be focused, or the browser refuses the clipboard. */
async function focus() {
  await userEvent.click(document.querySelector('.djs-container'));
}

const MAPPINGS = {
  A: [
    { resourceType: 'Observation', fhirVersion: '4.0.1', role: 'output', label: 'Synthetic' },
    { resourceType: 'Observation', fhirVersion: '5.0.0', elements: [ { path: 'Observation.status', value: 'final' } ] }
  ],
  INNER: [ { resourceType: 'ServiceRequest', fhirVersion: '4.0.1', role: 'input' } ]
};

/** A modeler with the diagram, whose task and inner task are mapped. */
async function openMapped(modules) {
  const source = await open(modules);
  const ctx = { moddle: source.modeler.get('moddle'), modeling: source.modeler.get('modeling') };
  for (const [ id, mappings ] of Object.entries(MAPPINGS)) addMapping(source.get(id), mappings, ctx);
  return source;
}

/** Copy the task and the sub-process; resolves when they are in the clipboard of the system. */
async function copy({ modeler, get }) {
  await focus();
  await navigator.clipboard.writeText('nothing');
  modeler.get('copyPaste').copy([ get('A'), get('SUB') ]);
  await expect.poll(() => navigator.clipboard.readText()).toMatch(/^bpmn-js-clip----\{/);
}

/** Paste from the clipboard of the system; resolves with the pasted elements by name. */
async function paste({ modeler }) {
  const registry = modeler.get('elementRegistry');
  const known = new Set(registry.getAll());
  // The package stops this paste, reads the clipboard and pastes again.
  modeler.get('copyPaste').paste({ element: modeler.get('canvas').getRootElement(), point: { x: 400, y: 300 } });
  const pasted = () => registry.filter(element => !known.has(element) && !element.labelTarget);
  await expect.poll(() => pasted().length).toBe(3);
  return Object.fromEntries(pasted().map(element => [ element.businessObject.name, element ]));
}

const conceptMapsIn = async ({ modeler }) => (await modeler.saveXML({ format: true })).xml.match(/<ConceptMap[\s\S]*?<\/ConceptMap>/g) ?? [];
const mappingsOf = element => getMappings(element).map(({ id, ...mapping }) => mapping);

describe('bpmn-js-native-copy-paste and FhirMappingCopyModule', () => {
  // Both listen to the same events of bpmn-js, with different priorities.
  describe.each([
    [ 'the package first', [ NativeCopyPasteModule, FhirMappingCopyModule ] ],
    [ 'this extension first', [ FhirMappingCopyModule, NativeCopyPasteModule ] ]
  ])('registered with %s', (name, modules) => {
    it('copies a task and a sub-process with the mappings of its inner task into another modeler', async () => {
      const source = await openMapped(modules);
      const before = (await source.modeler.saveXML()).xml;
      await copy(source);
      // Copying takes the generic extension elements out of the copies, not out of the diagram.
      expect((await source.modeler.saveXML()).xml).toBe(before);
      const text = await navigator.clipboard.readText();
      expect(text).toContain('"fhirConceptMaps"');
      expect(text).not.toMatch(/"\$type":"[^"]*ConceptMap"/);

      const target = await open(modules, { xml: EMPTY });
      const pasted = await paste(target);
      expect(Object.keys(pasted).sort()).toEqual([ 'Synthetic inner task', 'Synthetic sub-process', 'Synthetic task A' ]);
      expect(pasted['Synthetic inner task'].parent).toBe(pasted['Synthetic sub-process']);

      expect(getMappings(pasted['Synthetic task A'])).toEqual(getMappings(source.get('A')));
      expect(getMappings(pasted['Synthetic inner task'])).toEqual(getMappings(source.get('INNER')));
      expect(mappingsOf(pasted['Synthetic task A'])).toMatchObject(MAPPINGS.A);
      expect(getMappings(pasted['Synthetic sub-process'])).toEqual([]);
      expect(pasted['Synthetic task A']).not.toHaveProperty('fhirConceptMaps');
      expect(await conceptMapsIn(target)).toEqual(await conceptMapsIn(source));
      expect([ ...source.errors, ...target.errors ]).toEqual([]);

      // One step for the user: undo takes the elements and their mappings away again.
      target.modeler.get('commandStack').undo();
      expect(await conceptMapsIn(target)).toEqual([]);
      target.modeler.get('commandStack').redo();
      expect(await conceptMapsIn(target)).toEqual(await conceptMapsIn(source));
    });

    it('copies the extension data of another tool with them', async () => {
      const other = `<other:setting xmlns:other="https://example.invalid/other" key="synthetic">
        <other:entry name="first">Synthetic text</other:entry>
        <other:list><other:item value="1" /><other:item value="2" /></other:list>
      </other:setting>`;
      const source = await open(modules, { xml: DIAGRAM.replace('<bpmn:task id="A" name="Synthetic task A" />',
        `<bpmn:task id="A" name="Synthetic task A"><bpmn:extensionElements>${other}</bpmn:extensionElements></bpmn:task>`) });
      addMapping(source.get('A'), MAPPINGS.A, { moddle: source.modeler.get('moddle'), modeling: source.modeler.get('modeling') });
      const extensionsOf = async ({ modeler }, id) => new RegExp(`<bpmn:task id="${id}"[^>]*>\\s*(<bpmn:extensionElements>[\\s\\S]*?</bpmn:extensionElements>)`)
        .exec((await modeler.saveXML({ format: true })).xml)?.[1];
      const stored = await extensionsOf(source, 'A');
      expect(stored).toContain('<other:entry name="first">Synthetic text</other:entry>');
      expect(stored).toContain('<ConceptMap');
      await copy(source);
      expect(await extensionsOf(source, 'A')).toBe(stored);
      expect(await navigator.clipboard.readText()).not.toContain('"$type":"other:');

      const target = await open(modules, { xml: EMPTY });
      const pasted = await paste(target);
      expect(await extensionsOf(target, pasted['Synthetic task A'].id)).toBe(stored);
      expect([ ...source.errors, ...target.errors ]).toEqual([]);
    });

    it('copies them within one modeler', async () => {
      const source = await openMapped(modules);
      const stored = await conceptMapsIn(source);
      await copy(source);
      const pasted = await paste(source);
      expect(pasted['Synthetic task A'].id).not.toBe('A');
      expect(getMappings(pasted['Synthetic task A'])).toEqual(getMappings(source.get('A')));
      expect(getMappings(pasted['Synthetic inner task'])).toEqual(getMappings(source.get('INNER')));
      expect((await conceptMapsIn(source)).sort()).toEqual([ ...stored, ...stored ].sort());
    });
  });

  it('pastes the elements without the mappings into a modeler that does not have this extension', async () => {
    await copy(await openMapped([ NativeCopyPasteModule, FhirMappingCopyModule ]));

    const target = await open([ NativeCopyPasteModule ], { xml: EMPTY, descriptor: false });
    const pasted = await paste(target);
    expect(Object.keys(pasted)).toHaveLength(3);
    expect(Object.values(pasted).flatMap(element => getMappings(element))).toEqual([]);
    const { xml } = await target.modeler.saveXML({ format: true });
    expect(xml).not.toMatch(/ConceptMap|fhirConceptMaps|hl7\.org/);
    expect(xml).toContain('name="Synthetic inner task"');
    expect(target.errors).toEqual([]);
  });

  // bpmn-js copies only the extension elements it has a descriptor for.
  it('has no mappings to paste when the modeler that copies does not have this extension', async () => {
    const source = await openMapped([ NativeCopyPasteModule ]);
    expect(await conceptMapsIn(source)).toHaveLength(2);
    await copy(source);
    expect(await navigator.clipboard.readText()).not.toMatch(/ConceptMap/);

    const target = await open([ NativeCopyPasteModule, FhirMappingCopyModule ], { xml: EMPTY });
    const pasted = await paste(target);
    expect(Object.values(pasted).flatMap(element => getMappings(element))).toEqual([]);
    expect(await conceptMapsIn(target)).toEqual([]);
    expect(target.errors).toEqual([]);
  });
});
