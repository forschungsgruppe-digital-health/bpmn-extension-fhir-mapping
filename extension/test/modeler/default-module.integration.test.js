// @vitest-environment jsdom

// The composition root in a real bpmn-js modeler with the real properties
// panel and the REAL catalog built from the core packages (test/fixtures/fhir).
// Nothing here touches the network: registry requests go to a fake `fetch`.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROCESS_DIAGRAM } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import { createDefaultFhirMappingModule, FhirMappingModdleDescriptor } from '../../src/modeler/index.js';
import { isGeneratedComment } from '../../src/diagram/index.js';
import { exportFhir, exportFhirXml } from '../../src/export/index.js';
import { clearFhirPackageCache, createFhirCatalog } from '../../src/fhir/index.js';
import { DEFAULT_MAPPING_CONFIG, createMappingConfig } from '../../src/config/mapping-config.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { fakeIndexedDb } from '../fhir/helpers/indexed-db.js';
import { fakeRegistry, isListingUrl, syntheticIgTarball } from '../fhir/helpers/packages.js';
import { noNetwork, readCoreIndexes } from '../helpers/fhir-fixtures.js';
import { selectInPanel } from '../helpers/select-in-panel.js';

/** The core packages of all releases are supplied, so no request is needed. */
const OFFLINE = { fetch: noNetwork, indexes: readCoreIndexes() };

/** Wrap a `fetch` for package requests: the registry has no version listing and states no checksum. */
const withoutListing = (download) => (url, init) => (isListingUrl(url)
  ? Promise.resolve(new Response('', { status: 404 }))
  : download(url, init));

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
    moddleExtensions: { fm: FhirMappingModdleDescriptor }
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

const versionChips = () => [ ...entry('fhir-mapping-packages').querySelectorAll('.fm-versions button') ]
  .map(candidate => [ candidate.textContent, candidate.getAttribute('aria-pressed') ]);
const loadResult = () => entry('fhir-mapping-packages').querySelector('.fm-packages__result').textContent;

async function select(id) {
  await selectInPanel(modeler, id);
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
    expect(FhirMappingModdleDescriptor.prefix).toBe('fm');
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
    const url = 'https://packages2.fhir.org/packages/example.synthetic.ig/1.2.3';
    const load = async (options) => {
      clearFhirPackageCache();
      const indexedDB = fakeIndexedDb();
      const { fetch, downloads } = fakeRegistry({ [url]: syntheticIgTarball() });
      vi.stubGlobal('indexedDB', indexedDB);
      vi.stubGlobal('fetch', fetch);
      await createModeler(createDefaultFhirMappingModule(config, { indexes: readCoreIndexes(), ...options?.(fetch) }));
      const { catalog } = modeler.get('fhirMappingServices');
      await catalog.ready();
      expect(catalog.getLoadState().status).toBe('ready');
      expect(downloads).toEqual([ url ]);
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
    // The versions the user can switch on, from the release table; R4 is active.
    expect(versionChips()).toEqual([ [ 'R4', 'true' ], [ 'R4B', 'false' ], [ 'R5', 'false' ] ]);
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
    expect(serviceRequest.textContent).toContain('Request');
    expect(serviceRequest.textContent).toContain('hl7.fhir.r4.core@4.0.1');
    // The packages classify their content; the panel only shows it.
    const labels = [ ...group().querySelectorAll('.fm-results__group-label') ].map(node => node.textContent);
    expect(labels).toContain('Clinical · Care Provision');

    await type('');
    chip('Workflow pattern: Definition').click();
    await vi.waitFor(() => expect(resultNames()).toContain('PlanDefinition'));
    expect(resultNames()).not.toContain('ServiceRequest');
    const expected = await services.catalog.search({ kinds: [ 'resource', 'profile' ], workflowPatterns: [ 'definition' ] });
    expect(resultNames().sort()).toEqual(expected.entries.map(found => found.name).sort());
    // The default kinds are resource types and profiles.
    expect(group().querySelector('[role="group"][aria-label="Kind"]')).not.toBeNull();

    // Adding records what the catalog layer says about the entry.
    chip('Workflow pattern: Definition').click();
    await type('servicerequest');
    // the resource type first, then a profile of the core package
    await vi.waitFor(() => expect(resultNames()).toEqual([ 'ServiceRequest', 'ServiceRequest-Genetics' ]));
    results()[0].click();
    const task = modeler.get('elementRegistry').get('A');
    await vi.waitFor(() => expect(getMappings(task)).toHaveLength(1));
    expect(getMappings(task)[0]).toEqual({
      id: 'fm-map-1',
      resourceType: 'ServiceRequest',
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
    expect(getMappings(task)[0]).toMatchObject({
      resourceType: 'Observation',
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
    await vi.waitFor(() => expect(getMappings(task)[0].extensions).toHaveLength(1));
    expect(getMappings(task)[0].extensions[0]).toEqual({
      url: 'http://hl7.org/fhir/StructureDefinition/observation-bodyPosition',
      label: extension.title || extension.name,
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1'
    });
  });

  it('loads a package from the registry through the panel and offers its profiles', async () => {
    const registry = 'https://registry.example.invalid';
    const { fetch, downloads } = fakeRegistry({ [`${registry}/example.synthetic.ig/1.2.3`]: syntheticIgTarball() });
    await createModeler(createDefaultFhirMappingModule(
      { registry, kinds: [ 'resource', 'profile', 'extension' ] },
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
    expect(downloads).toEqual([ `${registry}/example.synthetic.ig/1.2.3` ]);
    await vi.waitFor(() => expect(loadResult())
      .toMatch(/^Loaded example\.synthetic\.ig@1\.2\.3: \d+ definition\(s\)\.$/));

    await addMappingFor('SyntheticLabObservation', 'SyntheticLab');
    const task = modeler.get('elementRegistry').get('A');
    expect(getMappings(task)[0]).toMatchObject({
      resourceType: 'Observation',
      profile: 'http://example.org/fhir/StructureDefinition/synthetic-lab-observation',
      packageName: 'example.synthetic.ig',
      packageVersion: '1.2.3'
    });

    // The package brought extensions as well.
    await vi.waitFor(() => expect(button('+ Add extension from catalog')).toBeDefined());
    button('+ Add extension from catalog').click();
    await vi.waitFor(() => expect(results().length).toBeGreaterThan(0));
    await type('Synthetic Priority');
    await vi.waitFor(() => expect(resultNames()).toEqual([ 'syntheticpriority' ]));
    results()[0].click();
    await vi.waitFor(() => expect(getMappings(task)[0].extensions).toMatchObject([
      { label: 'Synthetic Priority', packageName: 'example.synthetic.ig', packageVersion: '1.2.3' }
    ]));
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
    await vi.waitFor(() => expect(loadResult())
      .toMatch(/^Loaded hl7\.fhir\.r5\.core@5\.0\.0: \d+ definition\(s\)\. Switch on R5 to use them\.$/));
    const { catalog } = modeler.get('fhirMappingServices');
    expect(catalog.listPackages()[1]).toMatchObject({ source: 'added' });
    // Its release can be selected; loading it did not switch it on.
    expect(catalog.fhirVersions).toEqual([ '4.0.1' ]);
    chip('FHIR 5.0.0').click();
    await vi.waitFor(() => expect(versionChips()).toEqual([ [ 'R4', 'true' ], [ 'R4B', 'false' ], [ 'R5', 'true' ] ]));
  });

  it('maps one element for several FHIR versions in one step', async () => {
    await createModeler(createDefaultFhirMappingModule({ fhirVersions: [ 'R4', 'R5' ] }, { ...OFFLINE, searchDebounceMs: 0 }));
    const task = modeler.get('elementRegistry').get('A');
    await select('A');
    expect(versionChips()).toEqual([ [ 'R4', 'true' ], [ 'R4B', 'false' ], [ 'R5', 'true' ] ]);
    expect(packageItems()).toEqual([ 'hl7.fhir.r4.core@4.0.1', 'hl7.fhir.r5.core@5.0.0' ]);

    await openSearch();
    chip('Kind: Resource').click();
    await type('Observation');
    // One result for the type; its tags show the versions.
    await vi.waitFor(() => expect(resultNames().filter(name => name === 'Observation')).toHaveLength(1));
    const tags = () => [ ...results()[0].querySelectorAll('.fm-tag--version') ].map(node => node.textContent);
    expect(tags()).toEqual([ '✓ R4', 'R5' ]);
    chip('Map a result for FHIR 5.0.0, where it is defined').click();
    await vi.waitFor(() => expect(tags()).toEqual([ '✓ R4', '✓ R5' ]));
    results()[0].click();

    await vi.waitFor(() => expect(getMappings(task)).toHaveLength(2));
    expect(getMappings(task)).toMatchObject([
      { id: 'fm-map-1', resourceType: 'Observation', fhirVersion: '4.0.1', packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1' },
      { id: 'fm-map-2', resourceType: 'Observation', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0' }
    ]);
    const { xml } = await modeler.saveXML();
    // One ConceptMap with a group per FHIR version.
    expect(xml.match(/<ConceptMap /g)).toHaveLength(1);
    expect(xml.match(/<targetVersion value="[^"]*"/g)).toEqual([ '<targetVersion value="4.0.1"', '<targetVersion value="5.0.0"' ]);
    expect(xml.match(/<target id="[^"]*"/g)).toEqual([ '<target id="fm-map-1"', '<target id="fm-map-2"' ]);

    await vi.waitFor(() => expect(button('Edit mapping Observation (R5)')).toBeDefined());
    expect(button('Remove mapping Observation (R4)')).toBeDefined();
    const badge = modeler.get('elementRegistry').getGraphics(task).querySelector('.fm-badge');
    expect(badge.getAttribute('aria-label')).toBe('2 FHIR mapping(s) for R4, R5');

    modeler.get('commandStack').undo();
    expect(getMappings(task)).toEqual([]);
    expect(modeler.get('commandStack').canUndo()).toBe(false);
  });

  it('switches the FHIR versions at runtime and keeps the mappings', async () => {
    await createModeler(createDefaultFhirMappingModule({ excludeTypes: [ 'bpmn:StartEvent' ] }, {
      ...OFFLINE, searchDebounceMs: 0
    }));
    const services = modeler.get('fhirMappingServices');
    const { catalog } = services;
    const task = modeler.get('elementRegistry').get('A');
    const events = [];
    modeler.get('eventBus').on('fhirMapping.packages.changed', (event) => events.push(event));

    await select('A');
    await addMappingFor('ServiceRequest');
    await openSearch();
    await type('Transport');
    await vi.waitFor(() => expect(group().querySelector('.fm-search__status').textContent)
      .toBe('No matching FHIR definitions found.'));

    // The open search follows, without another keystroke.
    const state = await services.setFhirVersion('R5');
    expect(state).toBe(catalog.getLoadState());
    expect(state.status).toBe('ready');
    expect(services.catalog).toBe(catalog);
    expect(services.config).toMatchObject({ fhirVersion: '5.0.0', fhirVersions: [ '5.0.0' ], excludeTypes: [ 'bpmn:StartEvent' ] });
    expect(events.at(-1)).toMatchObject({ fhirVersions: [ '5.0.0' ], loadState: { status: 'ready' } });
    await vi.waitFor(() => expect(resultNames()).toEqual([ 'Transport' ]));
    expect(packageItems()).toEqual([ 'hl7.fhir.r4.core@4.0.1', 'hl7.fhir.r5.core@5.0.0' ]);
    expect(entry('fhir-mapping-packages').querySelector('.fm-packages__item').textContent).toContain('version not active');
    results()[0].click();
    await vi.waitFor(() => expect(getMappings(task)).toHaveLength(2));
    expect(getMappings(task)).toMatchObject([
      { resourceType: 'ServiceRequest', fhirVersion: '4.0.1' },
      { resourceType: 'Transport', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0' }
    ]);

    // A refused version changes nothing.
    await expect(services.setFhirVersion('9.9.9')).rejects.toThrow(TypeError);
    await expect(services.setConfig({ fhirVersion: '9.9.9' })).rejects.toThrow(TypeError);
    expect(services.config.fhirVersions).toEqual([ '5.0.0' ]);

    // A whole configuration: with a new catalog, or with one of the caller.
    expect((await services.setConfig({ fhirVersions: [ 'R4B', 'R4' ] })).status).toBe('ready');
    expect(services.catalog).not.toBe(catalog);
    expect(services.config).toMatchObject({ fhirVersions: [ '4.3.0', '4.0.1' ], excludeTypes: [] });
    const config = createMappingConfig({ fhirVersion: '4.3.0' });
    const own = createFhirCatalog({ config, ...OFFLINE });
    await services.setConfig(config, { catalog: own });
    expect(services.catalog).toBe(own);
    expect(getMappings(task)).toHaveLength(2);
  });

  it('shows a slow registry, a failure with Retry, and the result of trying again', async () => {
    const url = 'https://packages2.fhir.org/packages/example.synthetic.ig/1.2.3';
    const tarball = syntheticIgTarball();
    const answers = [];
    const download = vi.fn(() => new Promise((resolve, reject) => answers.push({ resolve, reject })));
    const fetch = withoutListing(download);
    const succeed = async () => answers.at(-1).resolve(await fakeRegistry({ [url]: tarball }).fetch(url));
    await createModeler(createDefaultFhirMappingModule(
      { packages: [ 'example.synthetic.ig@1.2.3' ] }, { ...OFFLINE, fetch, searchDebounceMs: 0 }
    ));
    await select('A');
    const packages = () => entry('fhir-mapping-packages');
    const status = () => packages().querySelector('.fm-packages__status').textContent;
    const search = () => group().querySelector('.fm-search__status').textContent;

    // Loading: what is there can be searched and mapped.
    await vi.waitFor(() => expect(status()).toBe('Loading FHIR packages…'));
    expect(packageItems()).toEqual([ 'hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3' ]);
    expect(packages().querySelector('.fm-packages__item--loading').textContent).toContain('loading…');
    await addMappingFor('ServiceRequest');
    await openSearch();
    await type('SyntheticLab');
    await vi.waitFor(() => expect(search()).toBe('FHIR packages are still loading…'));

    // Failed: the reason and Retry, in the list and in the open search.
    answers[0].reject(new TypeError('synthetic outage'));
    await vi.waitFor(() => expect(group().querySelectorAll('.fm-load-problem')).toHaveLength(2));
    expect(status()).toBe('');
    expect(packages().querySelector('.fm-load-problem [role="alert"]').textContent)
      .toMatch(/^Could not load example\.synthetic\.ig@1\.2\.3: .+/);
    // The open search runs again when the packages change.
    await vi.waitFor(() => expect(search()).toBe('No matching FHIR definitions found in the loaded packages.'));
    expect(getMappings(modeler.get('elementRegistry').get('A'))).toHaveLength(1);

    // Recovered: the search finds the new content by itself, the focus is not lost.
    const retry = packages().querySelector('.fm-load-problem button');
    retry.focus();
    retry.click();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    await vi.waitFor(() => expect(retry.getAttribute('aria-disabled')).toBe('true'));
    retry.click();
    await succeed();
    await vi.waitFor(() => expect(resultNames()).toContain('SyntheticLabObservation'));
    await vi.waitFor(() => expect(status()).toBe('FHIR packages loaded.'));
    expect(group().querySelectorAll('.fm-load-problem')).toHaveLength(0);
    expect(document.activeElement.textContent).toBe('R4');
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('keeps the last choice when the version is switched twice quickly', async () => {
    await createModeler(createDefaultFhirMappingModule({}, { ...OFFLINE, searchDebounceMs: 0 }));
    const services = modeler.get('fhirMappingServices');
    const [ first, second ] = await Promise.all([ services.setFhirVersion('R4B'), services.setFhirVersion('R5') ]);
    expect(first).toBe(second);
    expect(services.config.fhirVersions).toEqual([ '5.0.0' ]);

    // Two clicks before the panel renders again do not undo each other.
    await select('A');
    chip('FHIR 4.0.1').click();
    chip('FHIR 4.3.0').click();
    await vi.waitFor(() => expect(versionChips()).toEqual([ [ 'R4', 'true' ], [ 'R4B', 'true' ], [ 'R5', 'true' ] ]));
    expect(services.config.fhirVersions).toEqual([ '5.0.0', '4.0.1', '4.3.0' ]);
    expect(chip('FHIR 5.0.0, the default for new mappings')).toBeDefined();
  });

  it('loads nothing before it is asked to when autoLoad is off', async () => {
    const url = 'https://packages2.fhir.org/packages/hl7.fhir.r4.core/4.0.1';
    const { fetch, downloads } = fakeRegistry({ [url]: syntheticIgTarball() });
    await createModeler(createDefaultFhirMappingModule({}, { fetch, autoLoad: false, searchDebounceMs: 0 }));
    await select('A');
    button('+ Add mapping').click();
    await vi.waitFor(() => expect(group().querySelectorAll('.fm-load-problem')).toHaveLength(2));
    expect(downloads).toEqual([]);
    expect(entry('fhir-mapping-packages').querySelector('.fm-packages__item').textContent).toContain('not loaded');
    expect(entry('fhir-mapping-packages').querySelector('.fm-load-problem').textContent)
      .toBe('The FHIR packages are not loaded yet.Load FHIR packages');
    button('Load FHIR packages').click();
    await vi.waitFor(() => expect(downloads).toEqual([ url ]));
  });

  it('is silent after the modeler was destroyed while packages load', async () => {
    const errors = vi.spyOn(console, 'error');
    let answer;
    const fetch = withoutListing(() => new Promise(resolve => { answer = resolve; }));
    const url = 'https://packages2.fhir.org/packages/example.synthetic.ig/1.2.3';
    await createModeler(createDefaultFhirMappingModule(
      { packages: [ 'example.synthetic.ig@1.2.3' ] }, { ...OFFLINE, fetch, searchDebounceMs: 0 }
    ));
    await select('A');
    await openSearch();
    const services = modeler.get('fhirMappingServices');
    const { catalog } = services;
    const search = vi.spyOn(catalog, 'search');
    const events = [];
    modeler.get('eventBus').on([ 'fhirMapping.packages.changed', 'fhirMapping.error' ], (event) => events.push(event.type));

    modeler.destroy();
    answer(await fakeRegistry({ [url]: syntheticIgTarball() }).fetch(url));
    expect((await services.ready()).status).toBe('ready');
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(events).toEqual([]);
    expect(search).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    // The catalog itself is complete, for another modeler for example.
    expect((await catalog.search({ text: 'SyntheticLab', kinds: [ 'profile' ] })).total).toBeGreaterThan(0);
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
