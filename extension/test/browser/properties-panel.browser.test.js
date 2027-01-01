// The properties panel, used the way a person uses it: a real bpmn-js modeler
// with the real properties panel in a real browser, wired like the README and
// demo/src/main.js. The catalog is the real one, filled from the index of the
// FHIR R4 core package in test/fixtures/fhir/; a request to the network fails
// the test.
//
// Never replace bpmn-js, the panel packages or a part of this extension with
// a mock or a stub here. A mock still passes when the real panel no longer
// shows the group. The jsdom suites in test/properties-panel/ cover the many
// single cases; this file proves that the whole works in a browser.
//
// Run it with `npm run test:panel` (vitest.browser.config.js).
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
import '../../src/properties-panel/properties-panel.css';

import * as propertiesPanel from '@bpmn-io/properties-panel';
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import diagramXML from '../../../examples/valid/minimal-valid.bpmn?raw';
import { isGeneratedComment } from '../../src/diagram/index.js';
import { createDefaultFhirMappingModule, FhirMappingModdleDescriptor } from '../../src/modeler/index.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { addMapping } from '../../src/services/MappingModeling.js';
import r4CoreIndex from '../fixtures/fhir/hl7.fhir.r4.core-4.0.1.json';
import { selectInPanel } from '../helpers/select-in-panel.js';

// In the diagram: Task_1 is mapped to Observation, End_1 has no mapping.
const OBSERVATION = '<code value="Observation" />';
const SERVICE_REQUEST = '<code value="ServiceRequest" />';

let modeler;
let container;

async function noNetwork(url) {
  throw new Error(`unexpected network request: ${url}`);
}

beforeEach(async () => {
  container = document.createElement('div');
  container.innerHTML = '<div style="height: 400px"></div><div></div>';
  document.body.append(container);
  const [ canvas, panel ] = container.children;

  modeler = new BpmnModeler({
    container: canvas,
    propertiesPanel: { parent: panel },
    additionalModules: [
      BpmnPropertiesPanelModule,
      BpmnPropertiesProviderModule,
      createDefaultFhirMappingModule({}, { indexes: [ r4CoreIndex ], fetch: noNetwork })
    ],
    moddleExtensions: { fm: FhirMappingModdleDescriptor }
  });
  // A warning means that the modeler did not understand some of the data.
  const { warnings } = await modeler.importXML(diagramXML);
  expect(warnings).toEqual([]);
  await modeler.get('fhirMappingServices').ready();
});

afterEach(() => {
  // Closes the context pad. If it is open, it fails after destroy().
  modeler.get('selection').select(null);
  modeler.destroy();
  container.remove();
});

const exportXML = async () => (await modeler.saveXML({ format: true })).xml;
const shape = (id) => modeler.get('elementRegistry').get(id);
const mappings = () => [ ...container.querySelectorAll('[data-group-id="group-fhir-mapping"] .fm-mapping') ];

/** The panel renders with a delay, so wait for the element. */
async function find(selector) {
  await expect.poll(() => container.querySelector(selector), { message: `${selector} is not in the panel` }).not.toBeNull();
  return container.querySelector(selector);
}

/** Selects an element and opens the group of the extension in the panel. */
async function openGroup(elementId) {
  await selectInPanel(modeler, elementId);
  await userEvent.click(await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-header'));
  await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-entries.open');
}

describe('the FHIR mapping group in a real modeler', () => {
  it('shows the mapping of the selected element and its badge', async () => {
    await openGroup('Task_1');

    const header = await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-header-title');
    expect(header.textContent).toBe('FHIR mapping');
    await expect.poll(() => mappings().map(mapping => mapping.querySelector('.fm-mapping__type').textContent))
      .toEqual([ 'Observation' ]);
    expect((await find('[data-entry-id="fhir-mapping-packages"]')).textContent).toContain('hl7.fhir.r4.core');

    // A real browser lays the badge out: it has a size and sits on the task.
    const badge = modeler.get('elementRegistry').getGraphics('Task_1').querySelector('.fm-badge');
    expect(badge).not.toBeNull();
    expect(badge.getBoundingClientRect().width).toBeGreaterThan(0);
  });

  it('adds a mapping from the search, as one undo step', async () => {
    const original = await exportXML();
    expect(original).not.toContain(SERVICE_REQUEST);
    await openGroup('End_1');
    expect(mappings()).toHaveLength(0);

    await userEvent.click(await find('[data-entry-id="fhir-mapping"] .fm-add-button'));
    await userEvent.fill(await find('.fm-search__input'), 'ServiceRequest');
    await expect.poll(() => container.querySelector('.fm-result .fm-code')?.textContent).toBe('ServiceRequest');
    await userEvent.click(container.querySelector('.fm-result'));

    await expect.poll(() => mappings()).toHaveLength(1);
    const xml = await exportXML();
    expect(xml).toContain(SERVICE_REQUEST);
    expect(xml).toContain(OBSERVATION);
    expect(xml).toContain('<code value="bpmn:EndEvent" />');
    expect(modeler.get('elementRegistry').getGraphics('End_1').querySelector('.fm-badge')).not.toBeNull();

    modeler.get('commandStack').undo();
    expect(await exportXML()).toBe(original);
    await expect.poll(() => mappings()).toHaveLength(0);
  });

  it('removes a mapping and keeps the rest of the diagram', async () => {
    const original = await exportXML();
    expect(original).toContain(OBSERVATION);
    await openGroup('Task_1');
    await expect.poll(() => mappings()).toHaveLength(1);

    await userEvent.click(await find('.fm-mapping button[aria-label^="Remove mapping"]'));

    await expect.poll(() => mappings()).toHaveLength(0);
    const xml = await exportXML();
    expect(xml).not.toContain('ConceptMap');
    expect(xml).toContain('<bpmn:task id="Task_1" name="Record synthetic observation">');

    modeler.get('commandStack').undo();
    expect(await exportXML()).toBe(original);
  });

  it('says at the field why an extension URL is refused', async () => {
    const original = await exportXML();
    await openGroup('Task_1');
    await userEvent.click(await find('.fm-mapping__edit'));
    const field = await find('[id$="-extension-url"]');

    await userEvent.fill(field, 'not a url');
    await userEvent.keyboard('{Enter}');
    const alert = await find('.fm-mapping [role="alert"]');
    expect(alert.textContent).toBe('The extension URL "not a url" must not contain spaces.');
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    const distance = alert.getBoundingClientRect().top - field.getBoundingClientRect().bottom;
    expect(distance).toBeGreaterThanOrEqual(0);
    expect(distance).toBeLessThan(10);
    expect(await exportXML()).toBe(original);

    await userEvent.fill(field, 'https://example.invalid/StructureDefinition/x');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => container.querySelector('[role="alert"]')).toBeNull();
    expect(getMappings(shape('Task_1').businessObject)[0].extensions).toEqual([
      { url: 'https://example.invalid/StructureDefinition/x' }
    ]);
  });

  it('says at the field why a profile is refused, and keeps the stored one', async () => {
    const original = await exportXML();
    await openGroup('Task_1');
    await userEvent.click(await find('.fm-mapping__edit'));
    const field = await find('.fm-mapping [id$="-profile"]');

    await userEvent.fill(field, 'not a url');
    await userEvent.keyboard('{Enter}');
    const alert = await find('.fm-mapping [role="alert"]');
    expect(alert.textContent).toBe('The profile URL "not a url" must not contain spaces.');
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    const distance = alert.getBoundingClientRect().top - field.getBoundingClientRect().bottom;
    expect(distance).toBeGreaterThanOrEqual(0);
    expect(distance).toBeLessThan(10);
    expect(await exportXML()).toBe(original);

    await userEvent.fill(field, 'https://example.invalid/StructureDefinition/p');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => container.querySelector('[role="alert"]')).toBeNull();
    expect(getMappings(shape('Task_1').businessObject)[0].profile).toBe('https://example.invalid/StructureDefinition/p');
  });

  it('marks an element path the resource type does not have, and stores it', async () => {
    const end = shape('End_1');
    addMapping(end, {
      resourceType: 'Observation', fhirVersion: '4.0.1', packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1',
      elements: [ { path: 'Observation.status', value: 'final' } ]
    }, { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });
    await openGroup('End_1');
    await userEvent.click(await find('.fm-mapping__edit'));
    await userEvent.click(await find('.fm-mapping [data-fm-focus="add-element"]'));
    await userEvent.fill(await find('[id$="-element-path"]'), 'Observation.statsu');
    await userEvent.fill(await find('[id$="-element-value"]'), 'final');
    await userEvent.keyboard('{Enter}');

    const warning = await find('.fm-row--element .fm-warning');
    expect(warning.textContent).toBe('⚠ This path names no element of Observation.');
    expect(warning.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(warning.closest('.fm-row').querySelector('.fm-code').textContent).toBe('Observation.statsu');
    expect(container.querySelectorAll('.fm-row--warning')).toHaveLength(1);
    expect(getMappings(end.businessObject)[0].elements.map(({ path }) => path))
      .toEqual([ 'Observation.status', 'Observation.statsu' ]);
  });

  it('takes a coded value for an element of a slice and keeps the slice in the stored path', async () => {
    const path = 'Observation.component:systolic.code';
    // The mapping names its FHIR version, so the panel asks the package for the element.
    const end = shape('End_1');
    addMapping(end, {
      resourceType: 'Observation', fhirVersion: '4.0.1', packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1'
    }, { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });
    await openGroup('End_1');
    await userEvent.click(await find('.fm-mapping__edit'));
    await userEvent.click(await find('.fm-mapping [data-fm-focus="add-element"]'));

    await userEvent.fill(await find('[id$="-element-path"]'), path);
    // The package knows the element of the slice: a coded value, and no question for its type.
    await expect.poll(() => container.querySelector('[id$="-element-value"]')?.placeholder).toBe('system|code');
    expect(container.querySelector('[id$="-element-type"]')).toBeNull();

    await userEvent.fill(await find('[id$="-element-value"]'), 'http://loinc.org|8480-6');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => getMappings(end.businessObject)[0].elements.at(-1))
      .toMatchObject({ path, system: 'http://loinc.org', value: '8480-6' });
    expect(container.querySelector('.fm-mapping [role="alert"]')).toBeNull();
    await expect.poll(() => container.querySelector('.fm-row--element:last-child .fm-code')?.textContent).toBe(path);
  });

  it('marks a mapping whose package is not loaded, and still edits it', async () => {
    const end = shape('End_1');
    addMapping(end, {
      resourceType: 'ServiceRequest', fhirVersion: '4.0.1', packageName: 'example.not.loaded', packageVersion: '1.0.0'
    }, { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });
    await openGroup('End_1');

    const mark = await find('.fm-mapping .fm-mapping__unresolved');
    expect(mark.textContent).toBe('Package not loaded');
    // Laid out and visible: the words are there for everybody, not only a colour.
    expect(mark.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(getComputedStyle(mark).visibility).toBe('visible');

    await userEvent.click(await find('.fm-mapping .fm-mapping__edit'));
    await userEvent.selectOptions(await find('.fm-mapping select'), 'output');
    await expect.poll(async () => await exportXML()).toContain('example.not.loaded');
    await expect.poll(() => getMappings(end)[0].role).toBe('output');
    expect(container.querySelector('.fm-mapping .fm-mapping__unresolved')).not.toBeNull();

    // The mapping of Task_1 comes from the loaded core package.
    modeler.get('selection').select(shape('Task_1'));
    await expect.poll(() => mappings().map(mapping => mapping.querySelector('.fm-mapping__type').textContent))
      .toEqual([ 'Observation' ]);
    expect(container.querySelector('.fm-mapping .fm-mapping__unresolved')).toBeNull();
  });

  it('lists the loaded package with the licence it declares', async () => {
    await openGroup('Task_1');

    const item = await find('[data-group-id="group-fhir-mapping"] .fm-packages__item');
    expect(item.querySelector('code').textContent).toBe('hl7.fhir.r4.core@4.0.1');
    const licence = item.querySelector('.fm-packages__licence');
    expect(licence.textContent).toBe(`licence: ${r4CoreIndex.license}`);
    expect(r4CoreIndex.license).toBe('CC0-1.0');
    // on a line of its own below the package, and visible
    expect(licence.getBoundingClientRect().top).toBeGreaterThan(item.querySelector('code').getBoundingClientRect().top);
    expect(licence.getBoundingClientRect().width).toBeGreaterThan(0);
  });

  // A panel before 3.56.0 knows no warnings.
  it.runIf('useAllDiagnostics' in propertiesPanel)('shares the marks of the groups with another extension', async () => {
    const warn = () => modeler.get('eventBus').fire('propertiesPanel.setDiagnostics', {
      diagnostics: { name: [ { severity: 'warning', message: 'Of another extension' } ] }
    });
    const mark = (groupId, severity) => {
      const dot = container.querySelector(`[data-group-id="group-${groupId}"] .bio-properties-panel-dot--${severity}`);
      return Boolean(dot && dot.getBoundingClientRect().width);
    };
    const marks = () => [ mark('general', 'warning'), mark('fhir-mapping', 'error') ];
    const settle = () => new Promise(resolve => { setTimeout(resolve, 100); });

    await openGroup('Task_1');
    warn();
    await expect.poll(marks).toEqual([ true, false ]);

    await userEvent.fill(await find('[data-entry-id="fhir-mapping-packages"] input'), 'synthetic.missing.ig');
    await userEvent.keyboard('{Enter}');
    await find('[data-entry-id="fhir-mapping-packages"] .bio-properties-panel-error');
    // Closed, the group shows the problem only with its mark.
    await userEvent.click(await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-header'));
    await expect.poll(marks).toEqual([ true, true ]);

    warn();
    await settle();
    expect(marks()).toEqual([ true, true ]);
  });

  it('shows the mappings as generated comments and removes them again', async () => {
    const original = await exportXML();
    const comments = () => modeler.get('elementRegistry').getAll()
      .filter(element => isGeneratedComment(element.businessObject));
    await openGroup('Task_1');
    const toggle = await find('[data-entry-id="fhir-mapping-show-as-comment"] .bio-properties-panel-toggle-switch__slider');

    await userEvent.click(toggle);

    await expect.poll(() => comments()).toHaveLength(1);
    const [ comment ] = comments();
    expect(comment.businessObject.text).toContain('FHIR: Observation');
    // Laid out by the browser: the comment has a size and does not cover the task.
    const task = shape('Task_1');
    expect(comment.width).toBeGreaterThan(0);
    expect(comment.height).toBeGreaterThan(0);
    const overlaps = comment.x < task.x + task.width && task.x < comment.x + comment.width
      && comment.y < task.y + task.height && task.y < comment.y + comment.height;
    expect(overlaps).toBe(false);
    expect(await exportXML()).toContain('<fm:generatedComment />');

    await userEvent.click(toggle);

    await expect.poll(() => comments()).toHaveLength(0);
    expect(await exportXML()).toBe(original);
  });

  it('shows the comments when the process itself is mapped, and opens the saved file again', async () => {
    const comments = () => modeler.get('elementRegistry').getAll()
      .filter(element => isGeneratedComment(element.businessObject));
    const process = modeler.get('canvas').getRootElement();
    addMapping(process, { resourceType: 'PlanDefinition', fhirVersion: '4.0.1' },
      { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });
    const mapped = await exportXML();
    await openGroup('Task_1');

    // Only a browser refuses to draw a comment without a position.
    await userEvent.click(await find('[data-entry-id="fhir-mapping-show-as-comment"] .bio-properties-panel-toggle-switch__slider'));

    await expect.poll(() => comments()).toHaveLength(1);
    expect(comments()[0].businessObject.text).toContain('FHIR: Observation');
    const shown = await exportXML();
    expect(shown).not.toMatch(/<dc:Bounds \/>/);

    const { warnings } = await modeler.importXML(shown);
    expect(warnings).toEqual([]);
    expect(comments()).toHaveLength(1);
    modeler.get('fhirMappingCommentVisibility').setVisible(false);
    expect(await exportXML()).toBe(mapped);
  });

  it('edits the mappings of a process at its pool, in a list of their own', async () => {
    const processList = '[data-entry-id="fhir-mapping-process"]';
    const listed = () => [ ...container.querySelectorAll(`${processList} .fm-mapping__type`) ]
      .map(type => type.textContent);
    addMapping(modeler.get('canvas').getRootElement(), { resourceType: 'PlanDefinition', fhirVersion: '4.0.1' },
      { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });

    // A pool from the palette: bpmn-js moves the process into it, and the canvas is the collaboration.
    const pool = modeler.get('modeling').createShape(
      modeler.get('elementFactory').createParticipantShape(), { x: 400, y: 200 }, modeler.get('canvas').getRootElement()
    );
    const process = pool.businessObject.processRef;
    expect(process.id).toBe('Process_1');
    const inPool = await exportXML();
    await openGroup(pool.id);

    expect((await find(`${processList} .fm-section__title`)).textContent).toBe('FHIR mappings of the process');
    await expect.poll(() => listed()).toEqual([ 'PlanDefinition' ]);
    expect(container.querySelectorAll('[data-entry-id="fhir-mapping"] .fm-mapping')).toHaveLength(0);

    await userEvent.click(await find(`${processList} .fm-add-button`));
    await userEvent.fill(await find(`${processList} .fm-search__input`), 'ActivityDefinition');
    await expect.poll(() => container.querySelector(`${processList} .fm-result .fm-code`)?.textContent)
      .toBe('ActivityDefinition');
    await userEvent.click(container.querySelector(`${processList} .fm-result`));
    await expect.poll(() => listed()).toEqual([ 'PlanDefinition', 'ActivityDefinition' ]);
    // In the process, not in the participant.
    expect(getMappings(process).map(mapping => mapping.resourceType)).toEqual([ 'PlanDefinition', 'ActivityDefinition' ]);
    expect(getMappings(pool)).toEqual([]);
    expect(await exportXML()).not.toContain('<code value="bpmn:Participant" />');

    await userEvent.click(await find(`${processList} button[aria-label="Remove mapping PlanDefinition"]`));
    await expect.poll(() => listed()).toEqual([ 'ActivityDefinition' ]);

    modeler.get('commandStack').undo();
    modeler.get('commandStack').undo();
    await expect.poll(() => listed()).toEqual([ 'PlanDefinition' ]);
    expect(await exportXML()).toBe(inPool);
  });
});
