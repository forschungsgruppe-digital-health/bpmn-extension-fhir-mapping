// @vitest-environment jsdom

// Mappings next to the data of Camunda 7 (`camunda:`) and Camunda 8 (`zeebe:`), in bpmn-js with
// Camunda's moddle descriptors. This is not Camunda Modeler, which adds behaviors of its own.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import camunda from 'camunda-bpmn-moddle/resources/camunda.json' with { type: 'json' };
import zeebe from 'zeebe-bpmn-moddle/resources/zeebe.json' with { type: 'json' };
import { FhirMappingCopyModule } from '../../src/concept-map/copy-module.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { addMapping, removeMapping, updateMapping } from '../../src/services/MappingModeling.js';

const PLATFORMS = {
  'Camunda 7': {
    file: 'camunda-7.bpmn',
    moddleExtensions: { camunda },
    types: [ 'camunda:Properties', 'camunda:InputOutput' ],
    attributes: { 'camunda:asyncBefore': 'true', 'camunda:type': 'external', 'camunda:topic': 'synthetic-topic' }
  },
  'Camunda 8': {
    file: 'camunda-8.bpmn',
    moddleExtensions: { zeebe },
    types: [ 'zeebe:TaskDefinition', 'zeebe:IoMapping', 'zeebe:TaskHeaders', 'zeebe:Properties' ],
    attributes: {}
  }
};

const modelers = [];

async function open({ file, moddleExtensions }, additionalModules = []) {
  // Not `new URL(…, import.meta.url)`: in a jsdom test Vite rewrites that expression.
  const source = readFileSync(join(import.meta.dirname, '../fixtures/camunda', file), 'utf8');
  const modeler = new BpmnModeler({
    container: document.body.appendChild(document.createElement('div')), additionalModules, moddleExtensions
  });
  modelers.push(modeler);
  const { warnings } = await modeler.importXML(source);
  const element = () => modeler.get('elementRegistry').get('Task_1');
  return {
    source,
    warnings,
    element,
    context: { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') },
    commandStack: modeler.get('commandStack'),
    saveXML: async () => (await modeler.saveXML({ format: true })).xml,
    paste() {
      modeler.get('copyPaste').copy([ element() ]);
      return modeler.get('copyPaste').paste({
        element: modeler.get('canvas').getRootElement(), point: { x: 300, y: 400 }
      })[0];
    },
    replace: () => modeler.get('bpmnReplace').replaceElement(element(), { type: 'bpmn:SendTask' })
  };
}

/** A task as it is written to the file: the attributes and the extension elements, one per entry. */
function readTask(xml, id = 'Task_1') {
  const task = [ ...new DOMParser().parseFromString(xml, 'text/xml').querySelectorAll('*') ]
    .find(node => node.getAttribute('id') === id);
  const extensions = [ ...task.children ].find(({ localName }) => localName === 'extensionElements');
  const all = [ ...extensions?.children ?? [] ].map(node => node.outerHTML.replace(/>\s+</g, '><').replace(/\s*\/>/g, '/>'));
  const isConceptMap = text => /^<\w*:?ConceptMap/.test(text);
  return {
    attributes: Object.fromEntries([ ...task.attributes ].filter(({ prefix }) => prefix).map(({ name, value }) => [ name, value ])),
    camunda: all.filter(text => !isConceptMap(text)),
    conceptMaps: all.filter(isConceptMap)
  };
}

const typesOf = element => (element.businessObject.extensionElements?.values || []).map(({ $type }) => $type);

afterEach(() => {
  modelers.splice(0).forEach(modeler => modeler.destroy());
  document.body.innerHTML = '';
});

describe.each(Object.entries(PLATFORMS))('mappings next to the data of %s', (_name, platform) => {
  const { attributes, types } = platform;

  it('are kept by bpmn-js alone when a diagram is opened and saved, as is the data of Camunda', async () => {
    const { source, warnings, element, saveXML } = await open(platform);
    expect(warnings).toEqual([]);
    expect(typesOf(element()).slice(0, -1)).toEqual(types);
    expect(getMappings(element()).map(({ resourceType }) => resourceType)).toEqual([ 'Observation', 'ServiceRequest' ]);

    const saved = await saveXML();
    expect(readTask(saved)).toEqual(readTask(source));
    expect(readTask(saved)).toMatchObject({ attributes, conceptMaps: [ expect.any(String) ] });
    expect(readTask(saved).camunda).toHaveLength(types.length);
    for (const attribute of [ 'executionPlatform', 'executionPlatformVersion' ]) {
      expect(saved).toContain(source.match(new RegExp(`modeler:${attribute}="[^"]+"`))[0]);
    }
  });

  it.each([ 'paste', 'replace' ])('are lost by bpmn-js alone on %s, the data of Camunda is not', async action => {
    const session = await open(platform);
    const before = readTask(await session.saveXML());
    const { id } = session[action]();
    expect(readTask(await session.saveXML(), id)).toEqual({ ...before, conceptMaps: [] });
  });

  it.each([ 'paste', 'replace' ])('survive %s with FhirMappingCopyModule, together with the data of Camunda', async action => {
    const session = await open(platform, [ FhirMappingCopyModule ]);
    const { saveXML, commandStack } = session;
    const before = await saveXML();
    const mappings = getMappings(session.element());

    const changed = session[action]();
    expect(getMappings(changed)).toEqual(mappings);
    const { conceptMaps: [ conceptMap ], ...task } = readTask(before);
    const type = action === 'replace' ? 'bpmn:SendTask' : 'bpmn:ServiceTask';
    expect(readTask(await saveXML(), changed.id))
      .toEqual({ ...task, conceptMaps: [ conceptMap.replace('value="bpmn:ServiceTask"', `value="${type}"`) ] });

    commandStack.undo();
    expect(readTask(await saveXML())).toEqual(readTask(before));
  });

  it('can be added, changed and removed without a change to the data of Camunda', async () => {
    const { element, context, saveXML, commandStack } = await open(platform);
    const before = await saveXML();
    const { conceptMaps, ...untouched } = readTask(before);
    const expectUntouched = async () => expect(readTask(await saveXML())).toMatchObject(untouched);

    const added = addMapping(element(), { resourceType: 'Task', fhirVersion: '4.0.1' }, context);
    expect(getMappings(element())).toHaveLength(3);
    await expectUntouched();
    updateMapping(element(), added.id, { label: 'Synthetic label' }, context);
    expect(getMappings(element()).at(-1).label).toBe('Synthetic label');
    await expectUntouched();
    for (const { id } of getMappings(element())) removeMapping(element(), id, context);
    expect(getMappings(element())).toEqual([]);
    await expectUntouched();

    while (commandStack.canUndo()) commandStack.undo();
    expect(await saveXML()).toBe(before);
    expect(conceptMaps).toHaveLength(1);
  });
});
