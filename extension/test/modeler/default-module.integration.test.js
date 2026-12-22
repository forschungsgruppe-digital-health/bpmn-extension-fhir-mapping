// @vitest-environment jsdom

// The composition root in a real bpmn-js modeler with the real properties
// panel and the REAL catalog built from the core packages (test/fixtures/fhir).
// Nothing here touches the network: registry requests go to a fake `fetch`.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROCESS_DIAGRAM } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import { createDefaultFhirMappingModule, fhirMappingModdle } from '../../src/modeler/index.js';
import { isGeneratedComment } from '../../src/diagram/index.js';
import { exportFhir, exportFhirXml } from '../../src/export/index.js';
import { clearFhirPackageCache, createFhirCatalog } from '../../src/fhir/index.js';
import { DEFAULT_MAPPING_CONFIG, createMappingConfig } from '../../src/config/mapping-config.js';
import { getMappings, toMappingData } from '../../src/services/MappingHelper.js';
import { fakeIndexedDb } from '../fhir/helpers/indexed-db.js';
import { fakeRegistry, syntheticIgTarball } from '../fhir/helpers/packages.js';
import { noNetwork, readCoreIndexes } from '../helpers/fhir-fixtures.js';

/** The core packages of all releases are supplied, so no request is needed. */
const OFFLINE = { fetch: noNetwork, indexes: readCoreIndexes() };

let modeler;
let panel;

async function createModeler(module) {
  const container = document.createElement('div');
  panel = document.createElement('div');
  document.body.append(container, panel);
  modeler = new BpmnModeler({
    container,
    propertiesPanel: { parent: panel },
    additionalModules: [ BpmnPropertiesPanelModule, BpmnPropertiesProviderModule, module ],
    moddleExtensions: { fm: fhirMappingModdle }
  });
  await modeler.importXML(PROCESS_DIAGRAM);
  return modeler;
}

const group = () => panel.querySelector('[data-group-id="group-fhir-mapping"]');
const entry = (id) => group().querySelector(`[data-entry-id="${id}"]`);
const button = (name) => [ ...group().querySelectorAll('button') ]
  .find(candidate => (candidate.getAttribute('aria-label') || candidate.textContent.trim()) === name);
const chip = (title) => [ ...group().querySelectorAll('button.fm-chip') ]
  .find(candidate => candidate.getAttribute('title') === title);
const results = () => [ ...group().querySelectorAll('.fm-result') ];
const resultNames = () => results().map(result => result.querySelector('.fm-code').textContent);
const packageItems = () => [ ...entry('fhir-mapping-packages').querySelectorAll('.fm-packages__item code') ]
  .map(item => item.textContent);

async function select(id) {
  modeler.get('selection').select(modeler.get('elementRegistry').get(id));
  await vi.waitFor(() => expect(group()).not.toBeNull());
  if (!group().querySelector('.bio-properties-panel-group-entries.open')) {
    group().querySelector('.bio-properties-panel-group-header').click();
  }
  await vi.waitFor(() => expect(group().querySelector('.bio-properties-panel-group-entries.open')).not.toBeNull());
}

async function openSearch() {
  button('+ Add mapping').click();
  await vi.waitFor(() => expect(results().length).toBeGreaterThan(0));
}

async function type(text) {
  const input = group().querySelector('input[role="combobox"]');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function addMappingFor(name, text = name) {
  await openSearch();
  await type(text);
  await vi.waitFor(() => expect(resultNames()[0]).toBe(name));
  results()[0].click();
  await vi.waitFor(() => expect(button('+ Add mapping')).toBeDefined());
}

afterEach(() => {
  modeler?.destroy();
  modeler = undefined;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  clearFhirPackageCache();
});

describe('createDefaultFhirMappingModule', () => {
  it('validates configuration and options before a modeler exists', () => {
    expect(() => createDefaultFhirMappingModule(null)).toThrow(TypeError);
    expect(() => createDefaultFhirMappingModule({ fhirVersion: 'four' })).toThrow('fhirVersion');
    expect(() => createDefaultFhirMappingModule({ unknownKey: 1 })).toThrow('Unknown mapping configuration');
    expect(() => createDefaultFhirMappingModule({}, null)).toThrow(TypeError);
    expect(() => createDefaultFhirMappingModule({}, { showBadges: 'no' })).toThrow('showBadges');
    expect(() => createDefaultFhirMappingModule({}, { unknownOption: 1 })).toThrow('Unknown');
    expect(() => createDefaultFhirMappingModule({}, { catalog: {} })).toThrow('FhirCatalog');
    expect(() => createDefaultFhirMappingModule({}, { indexes: 'no' })).toThrow('indexes');

    const module = createDefaultFhirMappingModule();
    expect(module.__depends__).toHaveLength(2);
    expect(module.fhirMappingServices[0]).toBe('factory');
    expect(fhirMappingModdle.prefix).toBe('fm');
  });

  it('hands every catalog option to the default catalog', async () => {
    const onError = vi.fn();
    const stalled = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }));
    await createModeler(createDefaultFhirMappingModule(
      { packages: [ { name: 'hl7.fhir.r4.core', version: '4.0.1' }, { name: 'example.stalled', version: '1.0.0' } ] },
      { fetch: stalled, autoLoad: true, indexes: [], onError, loadTimeout: 5 }
    ));
    await modeler.get('fhirMappingServices').catalog.ready();
    expect(stalled).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'timeout' }),
      expect.objectContaining({ name: 'example.stalled' })
    );
  });

  it('keeps what it loads in IndexedDB, unless told otherwise or given an own fetch', async () => {
    const config = { packages: [ 'example.synthetic.ig@1.2.3' ] };
    const url = 'https://packages.fhir.org/example.synthetic.ig/1.2.3';
    const load = async (options) => {
      clearFhirPackageCache();
      const indexedDB = fakeIndexedDb();
      const { fetch, calls } = fakeRegistry({ [url]: syntheticIgTarball() });
      vi.stubGlobal('indexedDB', indexedDB);
      vi.stubGlobal('fetch', fetch);
      await createModeler(createDefaultFhirMappingModule(config, options?.(fetch)));
      const { catalog } = modeler.get('fhirMappingServices');
      await catalog.ready();
      expect(catalog.getLoadState().status).toBe('ready');
      expect(calls).toEqual([ url ]);
      await new Promise(resolve => setTimeout(resolve, 0));
      return indexedDB.databases.size;
    };
    expect(await load()).toBe(1);
    expect(await load(() => ({ cache: false }))).toBe(0);
    expect(await load(fetch => ({ fetch: (...request) => fetch(...request) }))).toBe(0);
    const cache = new Map();
    expect(await load(() => ({ cache }))).toBe(0);
    expect(cache.size).toBe(1);
  });

  it('wires the R4 catalog, the panel, the badge and the comments without any request', async () => {
    await createModeler(createDefaultFhirMappingModule({}, { ...OFFLINE, searchDebounceMs: 0 }));

    const services = modeler.get('fhirMappingServices');
    expect(services.config).toEqual(DEFAULT_MAPPING_CONFIG);
    expect(services.catalog.listPackages()).toMatchObject([
      { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1', source: 'added' }
    ]);
    expect(modeler.get('fhirMappingBadgeRenderer').isVisible()).toBe(true);
    expect(modeler.get('fhirMappingCommentVisibility').isVisible()).toBe(false);

    await select('A');
    expect(entry('fhir-mapping-packages').querySelector('.fm-packages__version').textContent).toContain('R4 (4.0.1)');
    expect(packageItems()).toEqual([ 'hl7.fhir.r4.core@4.0.1' ]);
    // The real catalog can load packages, so the panel offers the form.
    expect(button('Load package')).toBeDefined();

    // Search and filters against the real index.
    await openSearch();
    expect(results().length).toBe(50);
    expect(group().querySelector('.fm-search__status').textContent).toBe('Showing 50 of 189 results');
    await type('request');
    await vi.waitFor(() => expect(resultNames()).toContain('ServiceRequest'));
    const byText = await services.catalog.search({ text: 'request', kinds: [ 'resource', 'profile' ], limit: 50 });
    expect(resultNames().sort()).toEqual(byText.entries.map(found => found.name).sort());
    const serviceRequest = results().find(result => result.querySelector('.fm-code').textContent === 'ServiceRequest');
    expect(serviceRequest.textContent).toContain('L4');
    expect(serviceRequest.textContent).toContain('Request');
    expect(serviceRequest.textContent).toContain('hl7.fhir.r4.core@4.0.1');

    await type('');
    chip('Level 5: Clinical reasoning').click();
    chip('Workflow pattern: Definition').click();
    await vi.waitFor(() => expect(resultNames()).toContain('PlanDefinition'));
    expect(resultNames()).not.toContain('ServiceRequest');
    const expected = await services.catalog.search({ kinds: [ 'resource', 'profile' ], levels: [ 5 ], workflowPatterns: [ 'definition' ] });
    expect(resultNames().sort()).toEqual(expected.entries.map(found => found.name).sort());
    // The default kinds are resource types and profiles.
    expect(group().querySelector('[role="group"][aria-label="Kind"]')).not.toBeNull();

    // Adding records what the catalog layer says about the entry.
    chip('Level 5: Clinical reasoning').click();
    chip('Workflow pattern: Definition').click();
    await type('servicerequest');
    // the resource type first, then a profile of the core package
    await vi.waitFor(() => expect(resultNames()).toEqual([ 'ServiceRequest', 'ServiceRequest-Genetics' ]));
    results()[0].click();
    const task = modeler.get('elementRegistry').get('A');
    await vi.waitFor(() => expect(getMappings(task)).toHaveLength(1));
    expect(toMappingData(getMappings(task)[0])).toEqual({
      id: 'fm-map-1',
      resourceType: 'ServiceRequest',
      kind: 'resource',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'ServiceRequest',
      extensions: [],
      elements: []
    });

    // Badge and generated comment.
    const graphics = modeler.get('elementRegistry').getGraphics(task);
    expect(graphics.querySelector('.fm-badge')).not.toBeNull();
    modeler.get('fhirMappingCommentVisibility').setVisible(true);
    const comments = modeler.get('elementRegistry').getAll().filter(element => isGeneratedComment(element.businessObject));
    expect(comments).toHaveLength(1);
    expect(comments[0].businessObject.text).toContain('FHIR: ServiceRequest (R4)');
    modeler.get('fhirMappingCommentVisibility').setVisible(false);

    // The exporter takes the same catalog: ServiceRequest follows the Request
    // pattern, so the task gets an ActivityDefinition.
    const { resources, warnings } = await exportFhir(modeler.getDefinitions(), { catalog: services.catalog });
    expect(resources.map(resource => resource.resourceType)).toEqual([ 'PlanDefinition', 'ActivityDefinition' ]);
    expect(resources[1].kind).toBe('ServiceRequest');
    expect(warnings.filter(warning => warning.code === 'catalog-lookup-failed')).toEqual([]);
    const { xml } = await exportFhirXml(modeler.getDefinitions(), { catalog: services.catalog });
    expect(xml).toContain('<kind value="ServiceRequest"/>');
  });

  it('offers extensions as well when the configuration asks for them', async () => {
    await createModeler(createDefaultFhirMappingModule(
      { kinds: [ 'resource', 'profile', 'extension' ] },
      { ...OFFLINE, searchDebounceMs: 0 }
    ));
    const services = modeler.get('fhirMappingServices');
    await select('A');
    await vi.waitFor(() => expect(packageItems()).toEqual([ 'hl7.fhir.r4.core@4.0.1' ]));

    await openSearch();
    expect(group().querySelector('[role="group"][aria-label="Kind"]')).not.toBeNull();
    chip('Kind: Profile').click();
    await type('vitalsigns');
    await vi.waitFor(() => expect(resultNames()[0]).toBe('observation-vitalsigns'));
    results()[0].click();

    const task = modeler.get('elementRegistry').get('A');
    await vi.waitFor(() => expect(getMappings(task)).toHaveLength(1));
    expect(toMappingData(getMappings(task)[0])).toMatchObject({
      resourceType: 'Observation',
      kind: 'profile',
      profile: 'http://hl7.org/fhir/StructureDefinition/vitalsigns',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1'
    });

    // An extension from the catalog, attached in the mapping editor.
    await vi.waitFor(() => expect(button('+ Add extension from catalog')).toBeDefined());
    button('+ Add extension from catalog').click();
    await vi.waitFor(() => expect(results().length).toBeGreaterThan(0));
    expect(results().every(result => result.querySelector('.fm-tag--kind').textContent === 'Extension')).toBe(true);
    await type('observation-bodyPosition');
    await vi.waitFor(() => expect(results()).toHaveLength(1));
    const extension = await services.catalog.get('http://hl7.org/fhir/StructureDefinition/observation-bodyPosition');
    expect(extension.kind).toBe('extension');
    results()[0].click();
    await vi.waitFor(() => expect(toMappingData(getMappings(task)[0]).extensions).toHaveLength(1));
    expect(toMappingData(getMappings(task)[0]).extensions[0]).toEqual({
      url: 'http://hl7.org/fhir/StructureDefinition/observation-bodyPosition',
      label: extension.title || extension.name,
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1'
    });
  });

  it('loads a package from the registry through the panel and offers its profiles', async () => {
    const registry = 'https://registry.example.invalid';
    const { fetch, calls } = fakeRegistry({ [`${registry}/example.synthetic.ig/1.2.3`]: syntheticIgTarball() });
    await createModeler(createDefaultFhirMappingModule(
      { registry, kinds: [ 'resource', 'profile' ] },
      { ...OFFLINE, fetch, searchDebounceMs: 0 }
    ));
    await select('A');

    const field = (label) => [ ...entry('fhir-mapping-packages').querySelectorAll('label') ]
      .find(candidate => candidate.textContent === label).control;
    const setValue = (input, value) => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setValue(field('Package name'), 'example.synthetic.ig');
    setValue(field('Package version'), '1.2.3');
    await vi.waitFor(() => expect(field('Package version').value).toBe('1.2.3'));
    button('Load package').click();

    await vi.waitFor(() => expect(packageItems()).toEqual([ 'hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3' ]));
    expect(calls).toEqual([ `${registry}/example.synthetic.ig/1.2.3` ]);
    expect(entry('fhir-mapping-packages').querySelector('[role="status"]').textContent)
      .toMatch(/^Loaded example\.synthetic\.ig@1\.2\.3: \d+ definition\(s\)\.$/);

    await addMappingFor('SyntheticLabObservation', 'SyntheticLab');
    const task = modeler.get('elementRegistry').get('A');
    expect(toMappingData(getMappings(task)[0])).toMatchObject({
      resourceType: 'Observation',
      kind: 'profile',
      packageName: 'example.synthetic.ig',
      packageVersion: '1.2.3'
    });
  });

  it('loads a supplied core package through the panel without a version and without a request', async () => {
    await createModeler(createDefaultFhirMappingModule({}, { ...OFFLINE, searchDebounceMs: 0 }));
    await select('A');

    const name = [ ...entry('fhir-mapping-packages').querySelectorAll('label') ]
      .find(candidate => candidate.textContent === 'Package name').control;
    name.value = 'hl7.fhir.r5.core';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(name.value).toBe('hl7.fhir.r5.core'));
    button('Load package').click();

    // The form asks for "latest"; the supplied package answers for that.
    await vi.waitFor(() => expect(packageItems()).toEqual([ 'hl7.fhir.r4.core@4.0.1', 'hl7.fhir.r5.core@5.0.0' ]));
    expect(entry('fhir-mapping-packages').querySelector('[role="status"]').textContent)
      .toMatch(/^Loaded hl7\.fhir\.r5\.core@5\.0\.0: \d+ definition\(s\)\.$/);
    expect(modeler.get('fhirMappingServices').catalog.listPackages()[1]).toMatchObject({ source: 'added' });
  });

  it('switches the FHIR version at runtime', async () => {
    await createModeler(createDefaultFhirMappingModule({ excludeTypes: [ 'bpmn:StartEvent' ] }, {
      ...OFFLINE, searchDebounceMs: 0
    }));
    const services = modeler.get('fhirMappingServices');
    const r4 = services.catalog;
    const events = [];
    modeler.get('eventBus').on('fhirMapping.packages.changed', (event) => events.push(event.fhirVersion));

    await select('A');
    await openSearch();
    await type('Transport');
    await vi.waitFor(() => expect(group().querySelector('.fm-search__status').textContent)
      .toBe('No matching FHIR definitions found.'));

    const r5 = await services.setFhirVersion('R5');
    expect(r5).toBe(services.catalog);
    expect(r5).not.toBe(r4);
    expect(services.config.fhirVersion).toBe('5.0.0');
    expect(services.config.packages).toEqual([ { name: 'hl7.fhir.r5.core', version: '5.0.0' } ]);
    // What is not about the FHIR release is kept.
    expect(services.config.excludeTypes).toEqual([ 'bpmn:StartEvent' ]);
    expect(events.at(-1)).toBe('5.0.0');

    // The open panel follows: version, package list and search results.
    await vi.waitFor(() => expect(group()).not.toBeNull());
    if (!group().querySelector('.bio-properties-panel-group-entries.open')) {
      group().querySelector('.bio-properties-panel-group-header').click();
    }
    await vi.waitFor(() => expect(packageItems()).toEqual([ 'hl7.fhir.r5.core@5.0.0' ]));
    expect(entry('fhir-mapping-packages').querySelector('.fm-packages__version').textContent).toContain('R5 (5.0.0)');

    if (!group().querySelector('input[role="combobox"]')) button('+ Add mapping').click();
    await vi.waitFor(() => expect(group().querySelector('input[role="combobox"]')).not.toBeNull());
    await type('Transport');
    await vi.waitFor(() => expect(resultNames()).toEqual([ 'Transport' ]));
    results()[0].click();
    const task = modeler.get('elementRegistry').get('A');
    await vi.waitFor(() => expect(getMappings(task)).toHaveLength(1));
    expect(toMappingData(getMappings(task)[0])).toMatchObject({
      resourceType: 'Transport', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0'
    });

    // A whole configuration, with a catalog of the caller.
    const config = createMappingConfig({ fhirVersion: '4.3.0' });
    const r4b = createFhirCatalog({ config, ...OFFLINE });
    expect(await services.setConfig(config, { catalog: r4b })).toBe(r4b);
    expect(services.catalog).toBe(r4b);
    expect(services.config.fhirVersion).toBe('4.3.0');
    expect(() => services.setFhirVersion('9.9.9')).toThrow(TypeError);
    expect(services.catalog).toBe(r4b);
  });

  it('gives every modeler its own catalog and uses a supplied one as given', async () => {
    const module = createDefaultFhirMappingModule({}, { fetch: noNetwork });
    const first = (await createModeler(module)).get('fhirMappingServices').catalog;
    const firstModeler = modeler;
    const second = (await createModeler(module)).get('fhirMappingServices').catalog;
    expect(second).not.toBe(first);
    firstModeler.destroy();
    modeler.destroy();

    const own = createFhirCatalog({ fetch: noNetwork });
    await createModeler(createDefaultFhirMappingModule({}, { catalog: own }));
    expect(modeler.get('fhirMappingServices').catalog).toBe(own);
  });
});
