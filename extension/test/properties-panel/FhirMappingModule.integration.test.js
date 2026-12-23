// @vitest-environment jsdom

// The whole extension in a real bpmn-js modeler with the real properties
// panel: nothing is mocked except the browser APIs jsdom lacks.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROCESS_DIAGRAM } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import FhirMappingPropertiesPanelModule, {
  FHIR_MAPPING_ERROR_EVENT,
  createFhirMappingModule,
  createFhirMappingPropertiesPanelModule,
  createFhirMappingServices
} from '../../src/properties-panel/index.js';
import FhirMappingDiagramModule, { isGeneratedComment } from '../../src/diagram/index.js';
import { DEFAULT_MAPPING_CONFIG } from '../../src/config/mapping-config.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import FhirMappingModdleDescriptor from '../../src/moddle/fhir-mapping.json' with { type: 'json' };
import { createStubCatalog } from '../helpers/stub-catalog.js';

let modeler;
let panel;

async function createModeler(modules, { withPanel = true } = {}) {
  const container = document.createElement('div');
  panel = document.createElement('div');
  document.body.append(container, panel);
  modeler = new BpmnModeler({
    container,
    ...(withPanel ? { propertiesPanel: { parent: panel } } : {}),
    additionalModules: [
      ...(withPanel ? [ BpmnPropertiesPanelModule, BpmnPropertiesProviderModule ] : []),
      ...modules
    ],
    moddleExtensions: { fm: FhirMappingModdleDescriptor }
  });
  await modeler.importXML(PROCESS_DIAGRAM);
  return modeler;
}

async function select(id) {
  modeler.get('selection').select(modeler.get('elementRegistry').get(id));
  await vi.waitFor(() => expect(group()).not.toBeNull());
}

const group = () => panel.querySelector('[data-group-id="group-fhir-mapping"]');
const entry = (id) => group().querySelector(`[data-entry-id="${id}"]`);
const button = (name) => [ ...group().querySelectorAll('button') ]
  .find(candidate => (candidate.getAttribute('aria-label') || candidate.textContent.trim()) === name);
const results = () => [ ...group().querySelectorAll('.fm-result') ];

async function openGroup() {
  const header = group().querySelector('.bio-properties-panel-group-header');
  if (!group().querySelector('.bio-properties-panel-group-entries.open')) {
    header.click();
  }
  await vi.waitFor(() => expect(group().querySelector('.bio-properties-panel-group-entries.open')).not.toBeNull());
}

afterEach(() => {
  modeler?.destroy();
  modeler = undefined;
  document.body.innerHTML = '';
});

describe('createFhirMappingModule', () => {
  it('validates its options', () => {
    expect(() => createFhirMappingModule(null)).toThrow(TypeError);
    expect(() => createFhirMappingModule({ catalog: {} })).toThrow('FhirCatalog');
    expect(() => createFhirMappingModule({ config: { fhirVersion: 'four' } })).toThrow('fhirVersion');
    expect(() => createFhirMappingModule({ showBadges: 'no' })).toThrow('showBadges');
    expect(() => createFhirMappingModule({ unknownOption: 1 })).toThrow('Unknown');

    const services = createFhirMappingServices();
    expect(services.catalog).toBeUndefined();
    expect(services.config).toEqual(DEFAULT_MAPPING_CONFIG);
    // A resolved configuration is accepted as well as overrides.
    expect(createFhirMappingServices({ config: services.config }).config).toEqual(DEFAULT_MAPPING_CONFIG);
    expect(FHIR_MAPPING_ERROR_EVENT).toBe('fhirMapping.error');
  });

  it('provides the services, the properties group and the diagram services', async () => {
    const catalog = createStubCatalog();
    await createModeler([ createFhirMappingModule({ catalog, config: { excludeTypes: [ 'bpmn:StartEvent' ] } }) ]);

    const services = modeler.get('fhirMappingServices');
    expect(services.catalog).toBe(catalog);
    expect(services.config.fhirVersion).toBe('4.0.1');
    expect(modeler.get('fhirMappingBadgeRenderer').isVisible()).toBe(true);
    expect(modeler.get('fhirMappingCommentVisibility').isVisible()).toBe(false);
    expect(modeler.get('fhirMappingPropertiesConfig')).toMatchObject({ showBadges: true, showComments: false });

    await select('A');
    expect(group().querySelector('.bio-properties-panel-group-header-title').textContent).toBe('FHIR mapping');
    await openGroup();
    expect(entry('fhir-mapping-show-badges')).not.toBeNull();
    expect(entry('fhir-mapping-show-as-comment')).not.toBeNull();
    expect(entry('fhir-mapping-packages').textContent).toContain('hl7.fhir.r4.core@4.0.1');
    expect(entry('fhir-mapping')).not.toBeNull();

    // An excluded type keeps the global switches but gets no mapping list.
    await select('S');
    await vi.waitFor(() => expect(entry('fhir-mapping')).toBeNull());
    expect(entry('fhir-mapping-show-badges')).not.toBeNull();
    expect(entry('fhir-mapping-packages')).toBeNull();
  });

  it('adds a mapping from the panel, draws the badge, and undoes it', async () => {
    await createModeler([ createFhirMappingModule({ catalog: createStubCatalog(), searchDebounceMs: 0 }) ]);
    await select('A');
    await openGroup();

    button('+ Add mapping').click();
    await vi.waitFor(() => expect(results().length).toBeGreaterThan(0));
    results().find(result => result.textContent.includes('ServiceRequest')).click();

    const task = modeler.get('elementRegistry').get('A');
    await vi.waitFor(() => expect(group().querySelectorAll('.fm-mapping')).toHaveLength(1));
    expect(getMappings(task)).toMatchObject([ {
      id: 'fm-map-1', resourceType: 'ServiceRequest', fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1'
    } ]);
    expect(modeler.get('elementRegistry').getGraphics(task).querySelector('.fm-badge')).not.toBeNull();
    // The group header shows the "edited" marker of the properties panel.
    await vi.waitFor(() => expect(group().querySelector('.bio-properties-panel-dot')).not.toBeNull());

    const { xml } = await modeler.saveXML({ format: true });
    expect(xml).toContain('<ConceptMap xmlns="http://hl7.org/fhir">');
    expect(xml).toMatch(/<target id="fm-map-1">[\s\S]*<code value="ServiceRequest" \/>[\s\S]*<\/target>/);

    modeler.get('commandStack').undo();
    await vi.waitFor(() => expect(group().querySelectorAll('.fm-mapping')).toHaveLength(0));
    expect(modeler.get('elementRegistry').getGraphics(task).querySelector('.fm-badge')).toBeNull();
    expect((await modeler.saveXML({ format: true })).xml).not.toMatch(/ConceptMap|fm:/);
  });

  it('switches badges and generated comments from the panel', async () => {
    await createModeler([ createFhirMappingModule({ catalog: createStubCatalog(), searchDebounceMs: 0 }) ]);
    await select('A');
    await openGroup();
    button('+ Add mapping').click();
    await vi.waitFor(() => expect(results().length).toBeGreaterThan(0));
    results().find(result => result.textContent.includes('Observation')).click();
    await vi.waitFor(() => expect(group().querySelectorAll('.fm-mapping')).toHaveLength(1));
    const before = (await modeler.saveXML({ format: true })).xml;
    const comments = () => modeler.get('elementRegistry').getAll()
      .filter(element => isGeneratedComment(element.businessObject));
    const toggle = (id) => entry(id).querySelector('input[type="checkbox"]');

    toggle('fhir-mapping-show-as-comment').click();
    await vi.waitFor(() => expect(comments()).toHaveLength(1));
    expect(comments()[0].businessObject.text).toContain('FHIR: Observation (R4)');
    await vi.waitFor(() => expect(toggle('fhir-mapping-show-as-comment').checked).toBe(true));

    toggle('fhir-mapping-show-as-comment').click();
    await vi.waitFor(() => expect(comments()).toHaveLength(0));
    expect((await modeler.saveXML({ format: true })).xml).toBe(before);

    const graphics = modeler.get('elementRegistry').getGraphics('A');
    expect(graphics.querySelector('.fm-badge')).not.toBeNull();
    toggle('fhir-mapping-show-badges').click();
    await vi.waitFor(() => expect(graphics.querySelector('.fm-badge')).toBeNull());
    expect((await modeler.saveXML({ format: true })).xml).toBe(before);
  });

  it('applies the display options', async () => {
    await createModeler([
      createFhirMappingModule({ catalog: createStubCatalog(), showBadges: false, showPackages: false, showMappings: false })
    ]);
    expect(modeler.get('fhirMappingBadgeRenderer').isVisible()).toBe(false);
    await select('A');
    await openGroup();
    expect(entry('fhir-mapping-packages')).toBeNull();
    expect(entry('fhir-mapping')).toBeNull();
    expect(entry('fhir-mapping-show-badges')).not.toBeNull();
  });

  it('loads in a modeler without a properties panel', async () => {
    await createModeler([ createFhirMappingModule({ catalog: createStubCatalog() }) ], { withPanel: false });
    expect(modeler.get('fhirMappingServices').catalog).toBeDefined();
    expect(modeler.get('fhirMappingBadgeRenderer')).toBeDefined();
    expect(modeler.get('propertiesPanel', false)).toBeFalsy();
  });
});

describe('standalone modules', () => {
  it('ships bpmn-js modules for the properties panel and the diagram', () => {
    expect(FhirMappingPropertiesPanelModule.__init__).toEqual([ 'fhirMappingPropertiesProvider' ]);
    expect(FhirMappingPropertiesPanelModule.fhirMappingPropertiesConfig[1].showBadges).toBe(true);
    expect(createFhirMappingPropertiesPanelModule({ searchLimit: 5 }).fhirMappingPropertiesConfig[1].searchLimit).toBe(5);
    expect(FhirMappingDiagramModule.__init__).toEqual([ 'fhirMappingBadgeRenderer', 'fhirMappingCommentVisibility' ]);
  });

  it('works with the default configuration and without a catalog', async () => {
    await createModeler([ FhirMappingPropertiesPanelModule, FhirMappingDiagramModule ]);
    await select('A');
    await openGroup();
    expect(button('+ Add mapping').disabled).toBe(true);
    expect(entry('fhir-mapping').textContent).toContain('No FHIR catalog is configured');
    // Sequence flows are default targets, text annotations are not.
    await select('F2');
    await vi.waitFor(() => expect(entry('fhir-mapping')).not.toBeNull());
  });
});
