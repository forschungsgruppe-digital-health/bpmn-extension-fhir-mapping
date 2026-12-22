/**
 * Modeler entry point (`…/modeler`): the composition root of the extension.
 *
 * {@link createDefaultFhirMappingModule} returns one bpmn-js module that wires
 * the parts together: the FHIR catalog, which loads and scans the core package
 * of the configured FHIR release (R4 by default), the "FHIR mapping"
 * properties-panel group, the `FM` badges and the generated BPMN comments. Everything is
 * configured through `createMappingConfig()` overrides.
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

import { createMappingConfig } from '../config/mapping-config.js';
import FhirMappingDiagramModule from '../diagram/index.js';
import { createFhirCatalog } from '../fhir/catalog.js';
import { createIndexedDbPackageCache } from '../fhir/package-cache.js';
import { normalizeFhirVersion } from '../fhir/versions.js';
import fhirMappingModdleJson from '../moddle/fhir-mapping.json' with { type: 'json' };
import { FHIR_MAPPING_PACKAGES_CHANGED_EVENT } from '../properties-panel/error-contract.js';
import { createFhirMappingPropertiesPanelModule } from '../properties-panel/module.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../fhir/catalog.js').FhirPackageCatalog} FhirPackageCatalog */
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
 *   instead of the default one. It is used as given until the configuration
 *   is switched at runtime.
 * @property {typeof fetch} [fetch] - Fetch implementation for registry requests of the default
 *   catalog, for example one that signs in to a private registry. What it loads is not cached unless `cache` is given.
 * @property {FhirPackageCache | false} [cache] - Persistent cache for package indexes. When
 *   neither `cache` nor `fetch` is given, the browser's IndexedDB is used; `false` keeps nothing.
 * @property {boolean} [autoLoad=true] - `false` keeps the default catalog from
 *   requesting packages on its own.
 * @property {Array<FhirPackageIndex | FhirPackageIndexReference>} [indexes] - Package indexes created
 *   at build time, for the default catalog. Indexes for several FHIR releases may be given.
 * @property {(error: Error, reference: { name: string, version: string }) => void} [onError]
 *   Called when a configured package fails to load.
 * @property {number} [loadTimeout=300000] - Time limit in milliseconds for
 *   loading one configured package of the default catalog; `0` switches it off.
 * @property {boolean} [showBadges=true] - Draw `FM` badges initially.
 * @property {boolean} [showComments=false] - Generate BPMN comments after import when the diagram has none.
 * @property {boolean} [showMappings=true] - Show the mapping list in the properties panel.
 * @property {boolean} [showPackages=true] - Show the FHIR version and package list.
 * @property {number} [searchDebounceMs=200] - Search delay after the last keystroke.
 * @property {number} [searchLimit=50] - Maximum number of search results requested.
 */

/**
 * The bpmn-js service `fhirMappingServices` as provided by
 * {@link createDefaultFhirMappingModule}: the current configuration and
 * catalog, and the methods that replace them at runtime.
 *
 * @typedef {object} SwitchableFhirMappingServices - Runtime services with FHIR version switching.
 * @property {Readonly<FhirMappingConfig>} config - Current mapping configuration.
 * @property {FhirCatalog & FhirCatalogLoading} catalog - Current FHIR catalog.
 * @property {(fhirVersion: string) => Promise<FhirCatalog & FhirCatalogLoading>} setFhirVersion
 *   Switches to another FHIR release (`5.0.0`, `5.0` or `R5`): a new catalog with that release's core
 *   package replaces the current one. Registry, kinds and annotatable BPMN
 *   types are kept; packages loaded for the previous release are dropped.
 *   Resolves with the new catalog when its packages are loaded.
 * @property {(config: FhirMappingConfigOverrides | FhirMappingConfig, options?: { catalog?: FhirCatalog & FhirCatalogLoading }) => Promise<FhirCatalog & FhirCatalogLoading>} setConfig
 *   Replaces the whole configuration (and optionally supplies the catalog for it).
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

function assertCatalog(catalog) {
  if (catalog === undefined || catalog === null) return undefined;
  if (typeof catalog.search !== 'function') {
    throw new TypeError('catalog must implement the FhirCatalog contract: search(query) is missing.');
  }
  return catalog;
}

/**
 * Create the switchable `fhirMappingServices` value.
 *
 * @param {object} setup - Initial state.
 * @param {Readonly<FhirMappingConfig>} setup.config - Resolved configuration.
 * @param {FhirCatalog & FhirCatalogLoading} [setup.catalog] - Supplied catalog.
 * @param {object} setup.catalogOptions - Options for `createFhirCatalog()`.
 * @param {{ fire: Function }} [setup.eventBus] - bpmn-js event bus.
 * @returns {SwitchableFhirMappingServices} The services.
 */
function createSwitchableServices({ config, catalog, catalogOptions, eventBus }) {
  const build = (nextConfig) => /** @type {FhirCatalog & FhirCatalogLoading} */ (createFhirCatalog({
    ...catalogOptions,
    config: nextConfig
  }));

  let state = { config, catalog: catalog || build(config) };

  function notify() {
    if (!eventBus) return;
    // The panel re-reads catalog and configuration on this event; the
    // properties panel re-evaluates which elements show the group.
    eventBus.fire(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, { fhirVersion: state.config.fhirVersion });
    eventBus.fire('propertiesPanel.providersChanged');
  }

  function apply(nextConfig, nextCatalog) {
    const next = { config: nextConfig, catalog: assertCatalog(nextCatalog) || build(nextConfig) };
    state = next;
    notify();
    return Promise.resolve()
      .then(() => next.catalog.ready?.())
      .then(() => {
        if (state === next) notify();
        return next.catalog;
      });
  }

  return {
    get config() {
      return state.config;
    },
    get catalog() {
      return state.catalog;
    },
    setFhirVersion(fhirVersion) {
      const { registry, kinds, targetTypes, excludeTypes } = state.config;
      return apply(createMappingConfig({
        // `R5` and `5.0` are accepted as well as `5.0.0`.
        fhirVersion: (typeof fhirVersion === 'string' && normalizeFhirVersion(fhirVersion)) || fhirVersion,
        registry,
        kinds,
        targetTypes,
        excludeTypes
      }));
    },
    setConfig(nextConfig, options = {}) {
      return apply(createMappingConfig(nextConfig ?? {}), options?.catalog);
    }
  };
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
 * takes the same overrides as `createMappingConfig()`: FHIR version, packages,
 * registry, catalog kinds and annotatable BPMN types.
 *
 * The module provides the service `fhirMappingServices`
 * (`modeler.get('fhirMappingServices')`) with the current `config` and
 * `catalog` and with `setFhirVersion()` / `setConfig()` to switch at runtime.
 * Each modeler gets its own catalog. Switching the FHIR version changes what
 * the search offers and what new mappings record; mappings already in the
 * diagram keep the version they were created with.
 *
 * Register the moddle descriptor next to it: `moddleExtensions: { fm: fhirMappingModdle }`.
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
 *   fhirMappingModdle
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
 *   moddleExtensions: { fm: fhirMappingModdle }
 * });
 *
 * // later: offer FHIR R5 instead
 * await modeler.get('fhirMappingServices').setFhirVersion('5.0.0');
 * ```
 * @category Services
 */
export function createDefaultFhirMappingModule(config = {}, options = {}) {
  assertPlainObject(config, 'The mapping configuration');
  assertPlainObject(options, 'The FHIR mapping module options');

  const resolved = createMappingConfig(config);
  const { catalog, ...rest } = options;
  const catalogOptions = {};
  const display = {};
  for (const [ key, value ] of Object.entries(rest)) {
    (CATALOG_OPTION_KEYS.includes(key) ? catalogOptions : display)[key] = value;
  }
  assertCatalog(catalog);
  if (catalogOptions.indexes !== undefined && !Array.isArray(catalogOptions.indexes)) {
    throw new TypeError('indexes must be an array of FHIR package indexes.');
  }
  // An own `fetch` may load with credentials; what it loads is not put on disk unasked.
  if (catalogOptions.cache === undefined && !catalogOptions.fetch) {
    catalogOptions.cache = createIndexedDbPackageCache();
  }
  // Validates the display options (and rejects unknown keys) before a modeler exists.
  const propertiesPanelModule = createFhirMappingPropertiesPanelModule(display);

  function fhirMappingServices(eventBus) {
    return createSwitchableServices({ config: resolved, catalog, catalogOptions, eventBus });
  }
  fhirMappingServices.$inject = [ 'eventBus' ];

  return {
    __depends__: [ FhirMappingDiagramModule, propertiesPanelModule ],
    fhirMappingServices: [ 'factory', fhirMappingServices ]
  };
}

/**
 * The `fm:` moddle descriptor, re-exported so that a modeler can be set up
 * from this entry point alone.
 *
 * @type {object}
 * @category XML schema
 */
export const fhirMappingModdle = fhirMappingModdleJson;
