/**
 * Modeler entry point (`…/modeler`): the composition root of the extension.
 *
 * {@link createDefaultFhirMappingModule} returns one bpmn-js module that wires
 * the parts together: the FHIR catalog, which loads and scans the core package
 * of every configured FHIR version (R4 by default), the "FHIR mapping"
 * properties-panel group, the `FM` badges and the generated BPMN comments.
 * Everything is configured through `createMappingConfig()` overrides.
 *
 * The parts stay available on their own for hosts that compose differently:
 * `createFhirMappingModule({ catalog, config })` from `…/properties-panel`
 * takes any `FhirCatalog`, `…/diagram` is the diagram module alone, and
 * `…/fhir` is the catalog.
 *
 * Like `…/properties-panel`, this entry point imports the bpmn-js
 * properties-panel libraries and is meant to be bundled. The main entry point
 * of the package stays loadable in plain Node.js and does not re-export it.
 *
 * @module modeler
 */

import { createFhirCatalog } from '../fhir/catalog.js';
import { createIndexedDbPackageCache } from '../fhir/package-cache.js';
import fhirMappingModdleDescriptorJson from '../moddle/fhir-mapping.json' with { type: 'json' };
import { createFhirMappingModule } from '../services/FhirMappingServices.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../core/types.js').FhirPackageCache} FhirPackageCache */
/** @typedef {import('../fhir/package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('../fhir/package-sources.js').FhirPackageIndexReference} FhirPackageIndexReference */
/** @typedef {import('../services/FhirMappingServices.js').FhirCatalogLoading} FhirCatalogLoading */

/**
 * Options of {@link createDefaultFhirMappingModule} beyond the mapping
 * configuration: how the default catalog is built, and the display options of
 * the properties panel and the diagram.
 *
 * @typedef {object} DefaultFhirMappingModuleOptions - Catalog and display options.
 * @property {FhirCatalog & FhirCatalogLoading} [catalog] - Catalog to use
 *   instead of the default one. It is used as given — the FHIR versions it
 *   offers are the active ones — until `setConfig()` is called.
 * @property {typeof fetch} [fetch] - Fetch implementation for registry requests of the default
 *   catalog, for example one that signs in to a private registry. What it loads is not cached unless `cache` is given.
 * @property {FhirPackageCache | false} [cache] - Persistent cache for package indexes. When
 *   neither `cache` nor `fetch` is given, the browser's IndexedDB is used; `false` keeps nothing.
 * @property {boolean} [autoLoad=true] - `false` keeps the default catalog from
 *   requesting packages on its own; the panel then offers a button for it.
 * @property {Array<FhirPackageIndex | FhirPackageIndexReference>} [indexes] - Package indexes created
 *   at build time, for the default catalog. Indexes for several FHIR releases may be given.
 * @property {(error: Error, reference: { name: string, version: string }) => void} [onError]
 *   Called when a configured package fails to load.
 * @property {number} [loadTimeout=300000] - Time limit in milliseconds for
 *   loading one configured package of the default catalog; `0` switches it off.
 * @property {boolean} [showBadges=true] - Draw `FM` badges initially.
 * @property {boolean} [showComments=false] - Generate BPMN comments after import when the diagram has none.
 * @property {boolean} [showMappings=true] - Show the mapping list in the properties panel.
 * @property {boolean} [showPackages=true] - Show the FHIR versions and the package list.
 * @property {number} [searchDebounceMs=200] - Search delay after the last keystroke.
 * @property {number} [searchLimit=50] - Maximum number of search results requested.
 */

/**
 * The options that go to `createFhirCatalog()`; every other key is a display
 * option. `config` is missing because the module supplies it.
 */
const CATALOG_OPTION_KEYS = [ 'fetch', 'cache', 'autoLoad', 'indexes', 'onError', 'loadTimeout' ];

function assertPlainObject(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object.`);
  }
}

/**
 * Create the bpmn-js module of the FHIR mapping extension with everything
 * wired: the default FHIR catalog, the "FHIR mapping" properties-panel group,
 * the `FM` badges and the generated BPMN comments.
 *
 * Without arguments the module offers what it finds in the core package of
 * FHIR R4 (`hl7.fhir.r4.core` 4.0.1), which it loads from
 * `https://packages2.fhir.org/packages` on the first visit and from the
 * browser's IndexedDB afterwards. Pass `indexes` to load nothing from there. The first argument
 * takes the same overrides as `createMappingConfig()`: FHIR versions, packages,
 * registry, catalog kinds and annotatable BPMN types.
 *
 * Loading starts with the modeler and does not hold it up: the diagram and its
 * mappings can be edited meanwhile, and the panel shows how far it is.
 *
 * The module provides the service `fhirMappingServices`
 * (`modeler.get('fhirMappingServices')`) with the current `config` and
 * `catalog`, with `ready()` for what needs the packages, and with
 * `setFhirVersions()` and `setConfig()` to switch at runtime. Each modeler gets
 * its own catalog. The active FHIR versions decide what the search offers;
 * mappings already in the diagram keep the version they were created with.
 *
 * Register the moddle descriptor next to it: `moddleExtensions: { fm: FhirMappingModdleDescriptor }`.
 *
 * @param {FhirMappingConfigOverrides | FhirMappingConfig} [config] - Mapping
 *   configuration: overrides or a configuration from `createMappingConfig()`.
 * @param {DefaultFhirMappingModuleOptions} [options] - Catalog and display options.
 * @returns {object} A bpmn-js module definition for `additionalModules`.
 * @throws {TypeError} When the configuration or an option is malformed.
 * @example
 * ```js
 * import BpmnModeler from 'bpmn-js/lib/Modeler';
 * import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
 * import {
 *   createDefaultFhirMappingModule,
 *   FhirMappingModdleDescriptor
 * } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';
 * import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
 *
 * const modeler = new BpmnModeler({
 *   container: '#canvas',
 *   propertiesPanel: { parent: '#properties' },
 *   additionalModules: [
 *     BpmnPropertiesPanelModule,
 *     BpmnPropertiesProviderModule,
 *     createDefaultFhirMappingModule({ kinds: ['resource', 'profile', 'extension'] })
 *   ],
 *   moddleExtensions: { fm: FhirMappingModdleDescriptor }
 * });
 *
 * // later: offer FHIR R5 as well
 * const { status } = await modeler.get('fhirMappingServices').setFhirVersions(['R4', 'R5']);
 * ```
 * @category Services
 */
export function createDefaultFhirMappingModule(config = {}, options = {}) {
  assertPlainObject(config, 'The mapping configuration');
  assertPlainObject(options, 'The FHIR mapping module options');

  if ('config' in options || 'createCatalog' in options) {
    throw new TypeError('The configuration is the first argument, and the module creates the catalog itself; pass "catalog" for another one.');
  }

  const catalogOptions = {};
  const moduleOptions = {};
  for (const [ key, value ] of Object.entries(options)) {
    (CATALOG_OPTION_KEYS.includes(key) ? catalogOptions : moduleOptions)[key] = value;
  }
  if (catalogOptions.indexes !== undefined && !Array.isArray(catalogOptions.indexes)) {
    throw new TypeError('indexes must be an array of FHIR package indexes.');
  }
  // An own `fetch` may load with credentials; what it loads is not put on disk unasked.
  if (catalogOptions.cache === undefined && !catalogOptions.fetch) {
    catalogOptions.cache = createIndexedDbPackageCache();
  }

  // Validates the configuration and the display options before a modeler exists.
  return createFhirMappingModule({
    ...moduleOptions,
    config,
    createCatalog: resolved => createFhirCatalog({ ...catalogOptions, config: resolved })
  });
}

/**
 * The `fm:` moddle descriptor, re-exported so that a modeler can be set up
 * from this entry point alone.
 *
 * @type {object}
 * @category XML schema
 */
export const FhirMappingModdleDescriptor = fhirMappingModdleDescriptorJson;
