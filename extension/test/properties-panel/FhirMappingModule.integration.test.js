// @vitest-environment jsdom

// The whole extension in a real bpmn-js modeler with the real properties
// panel: nothing is mocked except the browser APIs jsdom lacks.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROCESS_DIAGRAM } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import * as propertiesPanel from '@bpmn-io/properties-panel';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import FhirMappingPropertiesPanelModule, {
  FHIR_MAPPING_ERROR_EVENT,
  createFhirMappingModule,
  createFhirMappingPropertiesPanelModule,
  createFhirMappingServices
} from '../../src/properties-panel/index.js';
import { createArrivalCheck } from '../../src/properties-panel/entries/PackagesEntry.js';
import FhirMappingDiagramModule, { isGeneratedComment } from '../../src/diagram/index.js';
import { DEFAULT_MAPPING_CONFIG } from '../../src/config/mapping-config.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import FhirMappingModdleDescriptor from '../../src/moddle/fhir-mapping.json' with { type: 'json' };
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';
import { createFindingsStub } from '../helpers/findings-stub.js';
import { createStubCatalog } from '../helpers/stub-catalog.js';
import { selectInPanel } from '../helpers/select-in-panel.js';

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
  await selectInPanel(modeler, id);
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

  it('searches with the display options of the module', async () => {
    const catalog = createStubCatalog();
    await createModeler([ createFhirMappingModule({ catalog, searchDebounceMs: 0, searchLimit: 3 }) ]);
    await select('A');
    await openGroup();
    button('+ Add mapping').click();
    await vi.waitFor(() => expect(results()).toHaveLength(3));
    expect(catalog.search.mock.lastCall[0].limit).toBe(3);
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

  it('passes the options of the diagram to the diagram module, and lets a host override the others', async () => {
    const hide = { fhirMappingPropertiesConfig: [ 'value', { showBadges: false, showComments: true } ] };
    await createModeler([ createFhirMappingModule({ catalog: createStubCatalog(), showComments: false }), hide ]);
    expect(modeler.get('fhirMappingDiagramConfig')).toEqual({ showComments: false });
    expect(modeler.get('fhirMappingBadgeRenderer').isVisible()).toBe(false); // not given, so the fallback counts
  });

  it('reports the state of the catalog in use when that was replaced while the form loaded a package', async () => {
    const catalog = createFixtureCatalog();
    let finish;
    vi.spyOn(catalog, 'loadPackage').mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await createModeler([ createFhirMappingModule({ catalog }) ]);
    await select('A');
    await openGroup();
    const input = entry('fhir-mapping-packages').querySelector('input');
    input.value = 'synthetic.second.ig';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      button('Load package')?.click();
      expect(catalog.loadPackage).toHaveBeenCalledOnce();
    });

    const config = { fhirVersions: [ 'R5' ] };
    const services = modeler.get('fhirMappingServices');
    await services.setConfig(config, { catalog: createFixtureCatalog({ config }) });
    const events = [];
    modeler.get('eventBus').on('fhirMapping.packages.changed', event => { events.push(event); });
    finish({ name: 'synthetic.second.ig', version: '2.0.0', entries: 1 });
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0].fhirVersions).toEqual([ '5.0.0' ]);
    expect(events[0].loadState).toBe(services.catalog.getLoadState());
  });

  it('loads in a modeler without a properties panel', async () => {
    await createModeler([ createFhirMappingModule({ catalog: createStubCatalog() }) ], { withPanel: false });
    expect(modeler.get('fhirMappingServices').catalog).toBeDefined();
    expect(modeler.get('fhirMappingBadgeRenderer')).toBeDefined();
    expect(modeler.get('propertiesPanel', false)).toBeFalsy();
  });
});

// A package that could not be loaded belongs to no BPMN element. The service
// `bpmPlusDiagnostics` is looked up by name; the extension does not depend on it.
describe('a problem of the package form', () => {
  const message = () => entry('fhir-mapping-packages')?.querySelector('.bio-properties-panel-error')?.textContent;
  const TEXT = 'Could not load synthetic.missing.ig@latest: Synthetic registry failure';
  const ARRIVED = { name: 'synthetic.missing.ig', version: '1.0.0', fhirVersion: '4.0.1' };
  let sentErrors;
  let catalog;

  /** Fail to load a package for the task A. The start event S has no package form. */
  async function failToLoad(modules = []) {
    catalog = createStubCatalog({ loadable: true });
    catalog.loadPackage.mockRejectedValue(new Error('Synthetic registry failure'));
    await createModeler([
      createFhirMappingModule({ catalog, config: { excludeTypes: [ 'bpmn:StartEvent' ] } }), ...modules
    ]);
    sentErrors = [];
    modeler.get('eventBus').on('propertiesPanel.setErrors', 5000, ({ errors }) => { sentErrors.push(errors); });
    // What a panel from 3.56.0 on is told.
    modeler.get('eventBus').on('propertiesPanel.setDiagnostics', 5000, ({ diagnostics }) => {
      sentErrors.push(Object.fromEntries(Object.entries(diagnostics).map(([ id, [ { message } ] ]) => [ id, message ])));
    });
    await select('A');
    await openGroup();
    const input = entry('fhir-mapping-packages').querySelector('input');
    input.value = 'synthetic.missing.ig';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      if (message() !== TEXT) button('Load package').click();
      expect(message()).toBe(TEXT);
    });
  }

  const leave = async () => {
    await select('S');
    await vi.waitFor(() => expect(entry('fhir-mapping-packages')).toBeNull());
  };

  it('is an error of the entry, and ends with it', async () => {
    await failToLoad();
    await vi.waitFor(() => expect(sentErrors.at(-1)).toEqual({ 'fhir-mapping-packages': TEXT }));
    expect(group().querySelector('.bio-properties-panel-dot--error')).not.toBeNull();

    await leave();
    expect(sentErrors.at(-1)).toEqual({});
    await select('A');
    await vi.waitFor(() => expect(entry('fhir-mapping-packages')).not.toBeNull());
    expect(message()).toBeUndefined();
  });

  describe('next to another extension', () => {
    const isMarked = (groupId, severity) =>
      Boolean(panel.querySelector(`[data-group-id="group-${groupId}"] .bio-properties-panel-dot--${severity}`));
    const settle = () => new Promise(resolve => { setTimeout(resolve, 200); });
    const warnings = { name: [ { severity: 'warning', message: 'Of another extension' } ] };
    const send = (event, payload) => modeler.get('eventBus').fire(`propertiesPanel.${event}`, payload);

    it('keeps its mark when the other one replaces the list', async () => {
      await failToLoad();
      await vi.waitFor(() => expect(isMarked('fhir-mapping', 'error')).toBe(true));
      for (const message of [ 'First', 'Second' ]) {
        send('setErrors', { errors: { name: message } });
        await settle();
        expect([ isMarked('general', 'error'), isMarked('fhir-mapping', 'error') ]).toEqual([ true, true ]);
      }
    });

    // Older panels know errors only.
    it.runIf('useAllDiagnostics' in propertiesPanel)('keeps the warnings of the other one', async () => {
      await failToLoad();
      await vi.waitFor(() => expect(isMarked('fhir-mapping', 'error')).toBe(true));
      send('setDiagnostics', { diagnostics: warnings });
      await settle();
      expect([ isMarked('general', 'warning'), isMarked('fhir-mapping', 'error') ]).toEqual([ true, true ]);

      catalog.loadPackage.mockResolvedValueOnce(ARRIVED);
      button('Load package').click();
      await vi.waitFor(() => expect(isMarked('fhir-mapping', 'error')).toBe(false));
      expect(isMarked('general', 'warning')).toBe(true);

      button('Load package').click();
      await vi.waitFor(() => expect(isMarked('fhir-mapping', 'error')).toBe(true));
      expect(isMarked('general', 'warning')).toBe(true);
    });

    it('does not answer without end when the other one removes the error each time', async () => {
      await failToLoad();
      let lists = 0;
      modeler.get('eventBus').on([ 'propertiesPanel.setErrors', 'propertiesPanel.setDiagnostics' ], 500, event => {
        lists += 1;
        if (!event.isAnswer) send('setErrors', { errors: { name: 'Answer' }, isAnswer: true });
      });
      send('setErrors', { errors: {} });
      await settle();
      const before = lists;
      await settle();
      expect(lists).toBe(before);
      expect(lists).toBeLessThan(10);
    });
  });

  it('is a finding of the application when the editor has a findings layer', async () => {
    const diagnostics = createFindingsStub();
    const reported = () => diagnostics.getBySource('fhir-mapping').map(finding => finding.message);
    await failToLoad([ { bpmPlusDiagnostics: [ 'value', diagnostics ] } ]);
    expect(reported()).toEqual([ TEXT ]);
    expect(diagnostics.getBySource('fhir-mapping')[0].scope).toEqual({ type: 'application' });

    // It outlives the selection, and so does the message in the form.
    await leave();
    expect(reported()).toEqual([ TEXT ]);
    await select('A');
    await vi.waitFor(() => expect(message()).toBe(TEXT));

    // An error that somebody else has for the entry does not hide it.
    modeler.get('eventBus').fire('propertiesPanel.setErrors', { errors: { 'fhir-mapping-packages': 'Of the host' } });
    await vi.waitFor(() => expect(group().querySelector('.bio-properties-panel-dot--error')).not.toBeNull());
    expect(message()).toBe(TEXT);

    diagnostics.getBySource('fhir-mapping')[0].action.onClick();
    await vi.waitFor(() => expect(message()).toBe('Of the host'));
    expect(reported()).toEqual([]);
    expect(sentErrors).toEqual([ { 'fhir-mapping-packages': 'Of the host' } ]);
  });

  it('is over when the package arrives in another way, whatever version was asked for', async () => {
    const diagnostics = createFindingsStub();
    const reported = () => diagnostics.getBySource('fhir-mapping');
    await failToLoad([ { bpmPlusDiagnostics: [ 'value', diagnostics ] } ]);
    expect(reported().map(({ key }) => key)).toEqual([ 'fhir-mapping:package:synthetic.missing.ig@latest' ]);

    // An attempt that is still running when the package is there has nothing to report.
    let fail;
    catalog.loadPackage.mockReturnValueOnce(new Promise((resolve, reject) => { fail = reject; }));
    button('Load package').click();
    expect(reported()).toEqual([]);
    await vi.waitFor(() => expect(button('Loading…')).toBeDefined());
    catalog.listPackages.mockReturnValue([ ARRIVED ]);
    fail(new Error('Too late'));
    await vi.waitFor(() => expect(button('Load package')).toBeDefined());
    expect(reported()).toEqual([]);

    // With the package in the catalog, a failure is about a newer version.
    button('Load package').click();
    await vi.waitFor(() => expect(message()).toBe(TEXT));
    modeler.get('eventBus').fire('fhirMapping.packages.changed', {});
    expect(reported()).toHaveLength(1);
    catalog.listPackages.mockReturnValue([ { ...ARRIVED, version: '2.0.0' } ]);
    modeler.get('eventBus').fire('fhirMapping.packages.changed', {});
    expect(reported()).toEqual([]);
    await vi.waitFor(() => expect(message()).toBeUndefined());
  });

  it.each([
    [ '1.2.3', [ '1.2.3' ], [ '1.2.4', '1.2.3-beta' ] ],
    [ '1.2.x', [ '1.2.0', '1.2.13' ], [ '1.20.0', '2.0.0' ] ],
    [ '1.x.x', [ '1.0.0' ], [ '10.0.0' ] ],
    [ 'latest', [ '0.1.0', '2.0.0-ballot' ], [] ]
  ])('knows what arrived for the version %s', (version, matching, others) => {
    const holding = (...versions) => ({ listPackages: () => versions.map(held => ({ name: 'a.b', version: held })) });
    const isSolved = createArrivalCheck({ name: 'a.b', version }, holding('0.0.1'));
    for (const match of matching) expect(isSolved(holding('0.0.1', match))).toBe(true);
    for (const other of others) expect(isSolved(holding('0.0.1', other))).toBe(false);
    expect(isSolved(holding('0.0.1'))).toBe(false);
    expect(createArrivalCheck({ name: 'c.d', version }, holding())(holding(...matching))).toBe(false);
  });

  it('of switching a FHIR version ends when the versions are switched', async () => {
    const diagnostics = createFindingsStub();
    const reported = () => diagnostics.getBySource('fhir-mapping').map(finding => finding.message);
    const TEXT_SWITCH = 'Could not switch the FHIR version: Synthetic switch failure';
    const real = createFixtureCatalog();
    const refuse = vi.spyOn(real, 'setFhirVersions').mockRejectedValue(new Error('Synthetic switch failure'));
    await createModeler([
      createFhirMappingModule({ catalog: real }), { bpmPlusDiagnostics: [ 'value', diagnostics ] }
    ]);
    await select('A');
    await openGroup();
    button('R5').click();
    await vi.waitFor(() => expect(reported()).toEqual([ TEXT_SWITCH ]));

    // by the application
    refuse.mockRestore();
    await modeler.get('fhirMappingServices').setFhirVersions([ 'R4', 'R4B' ]);
    expect(reported()).toEqual([]);

    // with the next attempt in the panel
    vi.spyOn(real, 'setFhirVersions').mockRejectedValueOnce(new Error('Synthetic switch failure'));
    button('R5').click();
    await vi.waitFor(() => expect(reported()).toEqual([ TEXT_SWITCH ]));
    vi.spyOn(real, 'setFhirVersions').mockReturnValueOnce(new Promise(() => {}));
    button('R5').click();
    expect(reported()).toEqual([]);
  });
});

describe('the event propertiesPanel.showEntry', () => {
  const isOpen = () => group().querySelector('.bio-properties-panel-group-entries.open') !== null;
  const show = id => modeler.get('eventBus').fire('propertiesPanel.showEntry', { id });
  const focused = () => document.activeElement;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('opens the group and moves the focus to the entry', async () => {
    await createModeler([ createFhirMappingModule({ catalog: createStubCatalog({ loadable: true }) }) ]);
    await select('A');
    await vi.waitFor(() => expect(entry('fhir-mapping-packages')).not.toBeNull());
    expect(isOpen()).toBe(false);

    show('fhir-mapping-packages');
    await vi.waitFor(() => expect(focused()).toBe(entry('fhir-mapping-packages').querySelector('input')));
    expect(isOpen()).toBe(true);

    // also when the group is open and nothing else changes
    show('fhir-mapping');
    await vi.waitFor(() => expect(focused()).toBe(button('+ Add mapping')));
    show('fhir-mapping-packages');
    await vi.waitFor(() => expect(focused()).toBe(entry('fhir-mapping-packages').querySelector('input')));
    show('entry-of-somebody-else');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(focused()).toBe(entry('fhir-mapping-packages').querySelector('input'));
  });

  it('leads to the search, and to the message of the entry', async () => {
    const catalog = createStubCatalog();
    catalog.search.mockRejectedValue(new Error('Synthetic search failure'));
    await createModeler([ createFhirMappingModule({ catalog, searchDebounceMs: 0 }) ]);
    await select('A');
    await openGroup();
    button('+ Add mapping').click();
    const message = () => entry('fhir-mapping-search')?.querySelector('.bio-properties-panel-error');
    await vi.waitFor(() => expect(message()).toBeTruthy());
    focused().blur();

    show('fhir-mapping-search');
    await vi.waitFor(() => expect(focused()).toBe(entry('fhir-mapping-search').querySelector('input')));
    expect(Element.prototype.scrollIntoView.mock.contexts).toContain(message());
  });
});

describe('the event for an element that is selected at the same time', () => {
  it('does not move the focus into the search of the element before', async () => {
    await createModeler([ createFhirMappingModule({ catalog: createStubCatalog() }) ]);
    await select('A');
    await openGroup();
    await vi.waitFor(() => {
      if (!entry('fhir-mapping-search')) button('+ Add mapping').click();
      expect(document.activeElement).toBe(entry('fhir-mapping-search').querySelector('input'));
    });

    // as a list of findings does it: select, and fire the event in the next task
    modeler.get('selection').select(modeler.get('elementRegistry').get('B'));
    await new Promise(resolve => setTimeout(resolve, 0));
    modeler.get('eventBus').fire('propertiesPanel.showEntry', { id: 'fhir-mapping-search' });
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(entry('fhir-mapping-search')).toBeNull();
    expect(document.activeElement).toBe(button('+ Add mapping'));
  });
});

describe('standalone modules', () => {
  it('ships bpmn-js modules for the properties panel and the diagram', () => {
    expect(FhirMappingPropertiesPanelModule.__init__).toEqual([ 'fhirMappingPropertiesProvider', 'fhirMappingFindings' ]);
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

  it('checks the catalog of an application that provides the services itself', async () => {
    const withCatalog = catalog => [
      FhirMappingPropertiesPanelModule,
      { fhirMappingServices: [ 'value', { catalog, config: DEFAULT_MAPPING_CONFIG } ] }
    ];
    const { search, get, listPackages } = createStubCatalog();
    await expect(createModeler(withCatalog({ search, get }))).rejects.toThrow('listPackages() is missing');

    await createModeler(withCatalog({ search, get, listPackages }));
    await select('A');
    await openGroup();
    expect(button('+ Add mapping').disabled).toBe(false);
    expect(entry('fhir-mapping-packages').textContent).toContain('synthetic.example.ig@0.1.0');
  });
});
