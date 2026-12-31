// @vitest-environment jsdom

// NFR-06, the network and privacy contract (docs-site/src/content/docs/privacy.md):
// the extension contacts only the configured registry, only to load packages,
// and sends nothing of the diagram and no telemetry.
//
// A whole session in a real bpmn-js modeler with the real properties panel.
// The global `fetch` records every request; every other way a page can reach
// a server is closed and recorded as well.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROCESS_DIAGRAM } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import { createDefaultFhirMappingModule, FhirMappingModdleDescriptor } from '../../src/modeler/index.js';
import { exportFhirXml } from '../../src/export/index.js';
import { clearFhirPackageCache, createFhirCatalog } from '../../src/fhir/index.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { updateMapping } from '../../src/services/MappingModeling.js';
import {
  SYNTHETIC_IG,
  packageEntries,
  resourceDefinition,
  structureDefinition,
  syntheticIgTarball,
  tgz
} from '../fhir/helpers/packages.js';
import { readCoreIndexes } from '../helpers/fhir-fixtures.js';
import { selectInPanel } from '../helpers/select-in-panel.js';

const REGISTRY = 'https://registry.example.invalid/fhir/packages';
const SECOND = { ...SYNTHETIC_IG, name: 'example.second.ig', version: '2.0.0' };
// Texts of the model that must reach nobody.
const SECRET_NAME = 'Confidential-step-4711';
const SECRET_LABEL = 'Confidential-label-0815';
const SEARCH_TEXT = 'SecondSynthetic';
const DIAGRAM = PROCESS_DIAGRAM.replace('Synthetic task A', SECRET_NAME);

const ROUTES = {
  [`${REGISTRY}/example.synthetic.ig/1.2.3`]: () => syntheticIgTarball(),
  [`${REGISTRY}/example.second.ig`]: () => ({ name: SECOND.name, 'dist-tags': { latest: '2.0.0' }, versions: { '2.0.0': {} } }),
  [`${REGISTRY}/example.second.ig/2.0.0`]: () => tgz(packageEntries(SECOND, [
    structureDefinition({ id: 'second-synthetic', name: SEARCH_TEXT, url: 'http://example.org/second/second-synthetic' })
  ])),
  [`${REGISTRY}/hl7.fhir.r4.core/4.0.1`]: () => tgz(packageEntries(
    { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersions: [ '4.0.1' ] },
    [ resourceDefinition('SyntheticEvent', { workflow: 'Event' }) ]
  ))
};

/** Records every request and answers as the registry would. */
function recordNetwork() {
  const requests = [];
  const other = [];
  vi.stubGlobal('fetch', async (url, init = {}) => {
    requests.push({ url: String(url), init });
    const route = ROUTES[String(url)];
    if (!route) return new Response('', { status: 404 });
    const body = route();
    return body instanceof Uint8Array
      ? new Response(body, { status: 200 })
      : new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  // No other way out: each of these would be a request `fetch` does not see.
  for (const name of [ 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'Image' ]) {
    vi.stubGlobal(name, class {
      constructor(...args) { other.push([ name, ...args.map(String) ]); }
      open() {}
      send() {}
      close() {}
      addEventListener() {}
    });
  }
  navigator.sendBeacon = (...args) => { other.push([ 'sendBeacon', ...args.map(String) ]); return true; };
  return { requests, other };
}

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
  await modeler.importXML(DIAGRAM);
  return modeler;
}

const group = () => panel.querySelector('[data-group-id="group-fhir-mapping"]');
const entry = (id) => group().querySelector(`[data-entry-id="${id}"]`);
const button = (name) => [ ...group().querySelectorAll('button') ]
  .find(candidate => (candidate.getAttribute('aria-label') || candidate.textContent.trim()) === name);
const results = () => [ ...group().querySelectorAll('.fm-result') ];
const setValue = (input, value) => {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

afterEach(() => {
  modeler?.destroy();
  modeler = undefined;
  document.body.innerHTML = '';
  delete navigator.sendBeacon;
  vi.unstubAllGlobals();
  clearFhirPackageCache();
});

describe('network and privacy contract', () => {
  it('requests packages from the configured registry and nothing else in a whole session', async () => {
    const { requests, other } = recordNetwork();
    await createModeler(createDefaultFhirMappingModule(
      { registry: REGISTRY, packages: [ 'example.synthetic.ig@1.2.3' ], kinds: [ 'resource', 'profile', 'extension' ] },
      // The core packages are part of the application; `cache: false` keeps IndexedDB out of the test.
      { indexes: readCoreIndexes(), cache: false, searchDebounceMs: 0 }
    ));
    const services = modeler.get('fhirMappingServices');
    await services.ready();

    // Select the element and open the group.
    const task = modeler.get('elementRegistry').get('A');
    await selectInPanel(modeler, 'A');
    await vi.waitFor(() => expect(group()).not.toBeNull());
    group().querySelector('.bio-properties-panel-group-header').click();
    await vi.waitFor(() => expect(group().querySelector('.bio-properties-panel-group-entries.open')).not.toBeNull());

    // Load a package by name; the registry is asked for its newest version.
    const field = (label) => [ ...entry('fhir-mapping-packages').querySelectorAll('label') ]
      .find(candidate => candidate.textContent === label).control;
    setValue(field('Package name'), SECOND.name);
    await vi.waitFor(() => expect(field('Package name').value).toBe(SECOND.name));
    button('Load package').click();
    await vi.waitFor(() => expect(entry('fhir-mapping-packages').textContent).toContain('example.second.ig@2.0.0'));

    // Search and add a mapping.
    button('+ Add mapping').click();
    await vi.waitFor(() => expect(results().length).toBeGreaterThan(0));
    setValue(group().querySelector('input[role="combobox"]'), SEARCH_TEXT);
    await vi.waitFor(() => expect(results().map(result => result.querySelector('.fm-code').textContent)).toEqual([ SEARCH_TEXT ]));
    results()[0].click();
    await vi.waitFor(() => expect(getMappings(task)).toHaveLength(1));

    // Edit it, show badges and comments, export.
    const context = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
    updateMapping(task, getMappings(task)[0].id, { label: SECRET_LABEL, role: 'output' }, context);
    modeler.get('fhirMappingCommentVisibility').setVisible(true);
    const { xml: bpmnXml } = await modeler.saveXML();
    await modeler.saveSVG();
    const { xml } = await exportFhirXml(modeler.getDefinitions(), { catalog: services.catalog });
    expect(bpmnXml).toContain(SECRET_NAME);
    expect(bpmnXml).toContain(SECRET_LABEL);
    expect(xml).toContain(SECRET_NAME);
    // Let late effects of the panel run before the requests are counted.
    await new Promise(resolve => { setTimeout(resolve, 50); });

    // To whom: the configured registry. What for: a package or its list of versions.
    // A configured exact version needs the list too: it states the checksum of the package.
    expect(requests.map(request => request.url)).toEqual([
      `${REGISTRY}/example.synthetic.ig`,
      `${REGISTRY}/example.synthetic.ig/1.2.3`,
      `${REGISTRY}/example.second.ig`,
      `${REGISTRY}/example.second.ig/2.0.0`
    ]);
    for (const { url, init } of requests) {
      expect(url.startsWith(`${REGISTRY}/`)).toBe(true);
      expect(new URL(url).search).toBe('');
      expect(new URL(url).hash).toBe('');
      // What is sent: nothing but the address. No body, no header, no cookie.
      expect(init.method ?? 'GET').toBe('GET');
      expect(init.body).toBeUndefined();
      expect(init.headers).toBeUndefined();
      expect(init.credentials).toBe('omit');
      expect(Object.keys(init).filter(key => ![ 'credentials', 'signal', 'redirect', 'cache' ].includes(key))).toEqual([]);
    }
    // What is never sent: anything of the diagram, or what the user typed into the search.
    const sent = JSON.stringify(requests.map(({ url, init }) => [ url, { ...init, signal: undefined } ]));
    for (const text of [ SECRET_NAME, SECRET_LABEL, SEARCH_TEXT, 'Synthetic task B', 'bpmn', 'Defs' ]) {
      expect(sent).not.toContain(text);
    }
    // No telemetry and no request by another channel.
    expect(other).toEqual([]);
  });

  it('requests a core package from the configured registry, too', async () => {
    const { requests, other } = recordNetwork();
    const catalog = createFhirCatalog({ config: { registry: REGISTRY }, cache: false });
    await catalog.ready();
    expect(catalog.getLoadState().status).toBe('ready');
    expect(requests.map(request => request.url)).toEqual([ `${REGISTRY}/hl7.fhir.r4.core`, `${REGISTRY}/hl7.fhir.r4.core/4.0.1` ]);
    for (const { init } of requests) expect(init.credentials).toBe('omit');
    expect(other).toEqual([]);
  });

  it('makes no request when the packages are supplied and automatic loading is off', async () => {
    const { requests, other } = recordNetwork();
    await createModeler(createDefaultFhirMappingModule(
      { registry: REGISTRY },
      { indexes: readCoreIndexes(), autoLoad: false, showPackages: false, cache: false, searchDebounceMs: 0 }
    ));
    await modeler.get('fhirMappingServices').ready();
    await selectInPanel(modeler, 'A');
    await vi.waitFor(() => expect(group()).not.toBeNull());
    group().querySelector('.bio-properties-panel-group-header').click();
    await vi.waitFor(() => expect(button('+ Add mapping')).toBeDefined());
    button('+ Add mapping').click();
    await vi.waitFor(() => expect(results().length).toBeGreaterThan(0));
    results()[0].click();
    await vi.waitFor(() => expect(getMappings(modeler.get('elementRegistry').get('A'))).toHaveLength(1));
    await exportFhirXml(modeler.getDefinitions(), { catalog: modeler.get('fhirMappingServices').catalog });
    await new Promise(resolve => { setTimeout(resolve, 50); });

    expect(requests).toEqual([]);
    expect(other).toEqual([]);
  });

  it('has one place in the browser code that makes a request', () => {
    const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
    const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
      .filter(file => file.isFile() && /\.(js|json)$/.test(file.name) && !file.name.endsWith('.d.ts'))
      .map(file => join(file.parentPath, file.name));
    // Comments may name anything: they send nothing.
    const code = (file) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
    const relative = (file) => file.slice(SRC.length + 1).split('\\').join('/');

    // The browser code reaches the network through `fetch` in fhir/registry.js only.
    const CHANNEL = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\bnew\s+Image\b|importScripts|\bnew\s+(Shared)?Worker\b/;
    const NODE_ONLY = [ 'cli/', 'vite/', 'fhir/node.js' ];
    expect(files.filter(file => !NODE_ONLY.some(prefix => relative(file).startsWith(prefix)) && CHANNEL.test(code(file)))
      .map(relative)).toEqual([ 'fhir/registry.js' ]);
  });
});
