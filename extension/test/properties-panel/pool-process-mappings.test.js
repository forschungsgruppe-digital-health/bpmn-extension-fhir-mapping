// @vitest-environment jsdom

// A process that is in a pool has no diagram element of its own. Its mappings
// are edited at the pool, in a second list of the FHIR mapping group. Real
// bpmn-js modeler, real properties panel.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROCESS_DIAGRAM } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  FHIR_MAPPING_ENTRY_ID,
  FHIR_MAPPING_PROCESS_ENTRY_ID,
  createFhirMappingModule
} from '../../src/properties-panel/index.js';
import { de } from '../../src/i18n/index.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { addMapping } from '../../src/services/MappingModeling.js';
import FhirMappingModdleDescriptor from '../../src/moddle/fhir-mapping.json' with { type: 'json' };
import { createStubCatalog } from '../helpers/stub-catalog.js';

let modeler;
let panel;

async function createModeler() {
  const container = document.createElement('div');
  panel = document.createElement('div');
  document.body.append(container, panel);
  modeler = new BpmnModeler({
    container,
    propertiesPanel: { parent: panel },
    additionalModules: [
      BpmnPropertiesPanelModule,
      BpmnPropertiesProviderModule,
      createFhirMappingModule({ catalog: createStubCatalog(), searchDebounceMs: 0 })
    ],
    moddleExtensions: { fm: FhirMappingModdleDescriptor }
  });
  await modeler.importXML(PROCESS_DIAGRAM);
  return modeler;
}

/** Drags a pool onto the canvas, as from the palette: bpmn-js moves the process into it. */
function createPool() {
  const root = modeler.get('canvas').getRootElement();
  const shape = modeler.get('elementFactory').createParticipantShape();
  return modeler.get('modeling').createShape(shape, { x: 350, y: 200 }, root);
}

const group = () => panel.querySelector('[data-group-id="group-fhir-mapping"]');
const entry = (id) => group()?.querySelector(`[data-entry-id="${id}"]`);
const listed = (id) => [ ...entry(id).querySelectorAll('.fm-mapping__type') ].map(type => type.textContent);
const button = (id, name) => [ ...entry(id).querySelectorAll('button') ]
  .find(candidate => (candidate.getAttribute('aria-label') || candidate.textContent.trim()) === name);

async function select(element) {
  modeler.get('selection').select(element);
  await vi.waitFor(() => expect(group()).not.toBeNull());
  if (!group().querySelector('.bio-properties-panel-group-entries.open')) {
    group().querySelector('.bio-properties-panel-group-header').click();
  }
  await vi.waitFor(() => expect(group().querySelector('.bio-properties-panel-group-entries.open')).not.toBeNull());
}

afterEach(() => {
  modeler?.destroy();
  modeler = undefined;
  document.body.innerHTML = '';
});

describe('the mappings of a process that is in a pool', () => {
  it('are listed at the pool, and can be changed and removed there', async () => {
    await createModeler();
    const ctx = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
    const commandStack = modeler.get('commandStack');
    addMapping(modeler.get('canvas').getRootElement(), { resourceType: 'PlanDefinition', fhirVersion: '4.0.1' }, ctx);

    const pool = createPool();
    const participant = pool.businessObject;
    const process = participant.processRef;
    expect(process.id).toBe('P');

    await select(pool);
    await vi.waitFor(() => expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID)).not.toBeNull());
    expect(FHIR_MAPPING_PROCESS_ENTRY_ID).toBe('fhir-mapping-process');
    expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID).querySelector('.fm-section__title').textContent)
      .toBe('FHIR mappings of the process');
    expect(listed(FHIR_MAPPING_PROCESS_ENTRY_ID)).toEqual([ 'PlanDefinition' ]);
    // The pool itself has no mapping: its own list is empty.
    expect(listed(FHIR_MAPPING_ENTRY_ID)).toEqual([]);
    expect(entry(FHIR_MAPPING_ENTRY_ID).textContent).toContain('No FHIR mapping yet.');

    // change
    button(FHIR_MAPPING_PROCESS_ENTRY_ID, 'Edit mapping PlanDefinition').click();
    const label = await vi.waitFor(() => {
      const input = entry(FHIR_MAPPING_PROCESS_ENTRY_ID).querySelector('.fm-details input');
      expect(input).not.toBeNull();
      return input;
    });
    label.value = 'Synthetic plan';
    label.dispatchEvent(new Event('input', { bubbles: true }));
    label.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    label.dispatchEvent(new Event('change', { bubbles: true }));
    label.dispatchEvent(new FocusEvent('blur'));
    await vi.waitFor(() => expect(getMappings(process)).toMatchObject([ { label: 'Synthetic plan' } ]));
    // A process has no role, so its mappings offer none.
    expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID).querySelector('.fm-details select')).toBeNull();

    // add
    button(FHIR_MAPPING_PROCESS_ENTRY_ID, '+ Add mapping').click();
    await vi.waitFor(() => expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID).querySelectorAll('.fm-result').length)
      .toBeGreaterThan(0));
    [ ...entry(FHIR_MAPPING_PROCESS_ENTRY_ID).querySelectorAll('.fm-result') ]
      .find(result => result.textContent.includes('ActivityDefinition')).click();
    await vi.waitFor(() => expect(listed(FHIR_MAPPING_PROCESS_ENTRY_ID)).toEqual([ 'PlanDefinition', 'ActivityDefinition' ]));
    expect(getMappings(process).map(mapping => mapping.resourceType)).toEqual([ 'PlanDefinition', 'ActivityDefinition' ]);
    // Stored in the process, not in the participant.
    expect(getMappings(participant)).toEqual([]);
    expect(participant.extensionElements).toBeUndefined();
    const { xml } = await modeler.saveXML({ format: true });
    expect(xml).toContain('<code value="bpmn:Process" />');
    expect(xml).not.toContain('<code value="bpmn:Participant" />');

    // undo takes the added mapping away again, in the list as well
    commandStack.undo();
    await vi.waitFor(() => expect(listed(FHIR_MAPPING_PROCESS_ENTRY_ID)).toEqual([ 'PlanDefinition' ]));

    // remove
    button(FHIR_MAPPING_PROCESS_ENTRY_ID, 'Remove mapping PlanDefinition').click();
    await vi.waitFor(() => expect(listed(FHIR_MAPPING_PROCESS_ENTRY_ID)).toEqual([]));
    expect(getMappings(process)).toEqual([]);
    expect(process.extensionElements).toBeUndefined();

    commandStack.undo();
    await vi.waitFor(() => expect(listed(FHIR_MAPPING_PROCESS_ENTRY_ID)).toEqual([ 'PlanDefinition' ]));
    expect(getMappings(process)).toMatchObject([ { resourceType: 'PlanDefinition', label: 'Synthetic plan' } ]);
  });

  it('are added in the list they belong to when the pool has mappings of its own', async () => {
    await createModeler();
    const pool = createPool();
    await select(pool);
    await vi.waitFor(() => expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID)).not.toBeNull());

    button(FHIR_MAPPING_ENTRY_ID, '+ Add mapping').click();
    await vi.waitFor(() => expect(entry(FHIR_MAPPING_ENTRY_ID).querySelectorAll('.fm-result').length).toBeGreaterThan(0));
    // The search of one list does not open the other one.
    expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID).querySelector('.fm-result')).toBeNull();
    [ ...entry(FHIR_MAPPING_ENTRY_ID).querySelectorAll('.fm-result') ]
      .find(result => result.textContent.includes('Patient')).click();

    await vi.waitFor(() => expect(listed(FHIR_MAPPING_ENTRY_ID)).toEqual([ 'Patient' ]));
    expect(listed(FHIR_MAPPING_PROCESS_ENTRY_ID)).toEqual([]);
    expect(getMappings(pool.businessObject).map(mapping => mapping.resourceType)).toEqual([ 'Patient' ]);
    expect(getMappings(pool.businessObject.processRef)).toEqual([]);
  });

  it('have no list at a pool without a process, nor at any other element', async () => {
    await createModeler();
    createPool();
    // A second pool is collapsed and refers to no process.
    const empty = modeler.get('modeling').createShape(
      modeler.get('elementFactory').createParticipantShape({ isExpanded: false }),
      { x: 350, y: 500 },
      modeler.get('canvas').getRootElement()
    );
    expect(empty.businessObject.processRef).toBeUndefined();

    await select(empty);
    await vi.waitFor(() => expect(entry(FHIR_MAPPING_ENTRY_ID)).not.toBeNull());
    expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID)).toBeNull();

    await select(modeler.get('elementRegistry').get('A'));
    await vi.waitFor(() => expect(entry(FHIR_MAPPING_ENTRY_ID)).not.toBeNull());
    expect(entry(FHIR_MAPPING_PROCESS_ENTRY_ID)).toBeNull();
  });

  it('have a German title', () => {
    expect(de['FHIR mappings of the process']).toBe('FHIR-Mappings des Prozesses');
  });
});
