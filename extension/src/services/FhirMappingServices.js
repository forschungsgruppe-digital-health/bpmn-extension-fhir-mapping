/**
 * Wiring of the FHIR mapping UI into bpmn-js: the `fhirMappingServices`
 * service that holds the FHIR catalog and the mapping configuration, and the
 * module factory that bundles it with the properties-panel and diagram
 * modules.
 *
 * The catalog is injected. This module does not load FHIR packages itself, so
 * any object that implements the `FhirCatalog` contract can be used.
 *
 * @module FhirMappingServices
 */

import { createMappingConfig } from '../config/mapping-config.js';
import FhirMappingDiagramModule from '../diagram/index.js';
import { createFhirMappingPropertiesPanelModule } from '../properties-panel/module.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */

/**
 * Optional capabilities of a catalog that the properties panel detects at
 * runtime in addition to the `FhirCatalog` contract. The catalog of
 * `createFhirCatalog()` has all of them.
 *
 * @typedef {object} FhirCatalogLoading - Optional package loading of a catalog.
 * @property {(ref: { name: string, version?: string }) => Promise<unknown>} [loadPackage]
 *   Loads a FHIR package into the catalog. When present, the panel offers a
 *   "load package" form; `version` is `latest` when the user gives none. A
 *   result with `name`, `version` and `entries` is reported to the user.
 * @property {ReadonlyArray<'resource'|'profile'|'extension'>} [kinds] - Entry
 *   kinds the catalog holds; the search offers only these.
 * @property {() => Promise<void>} [ready] - Resolves when the configured
 *   packages are loaded; the package list is refreshed then.
 * @property {() => Array<{ package: { name: string, version?: string }, error: Error }>} [getLoadErrors]
 *   Configured packages that could not be loaded; shown below the package list.
 */

/**
 * The value of the bpmn-js service `fhirMappingServices`.
 *
 * @typedef {object} FhirMappingServices - Runtime services of the FHIR mapping UI.
 * @property {Readonly<FhirMappingConfig>} config - Resolved mapping configuration.
 * @property {(FhirCatalog & FhirCatalogLoading) | undefined} catalog - FHIR catalog; without
 *   one, existing mappings can be edited but none can be searched.
 */

/**
 * Options of {@link createFhirMappingModule}.
 *
 * @typedef {object} FhirMappingModuleOptions - Catalog, configuration and display options.
 * @property {FhirCatalog & FhirCatalogLoading} [catalog] - FHIR catalog to search.
 * @property {FhirMappingConfigOverrides | FhirMappingConfig} [config] - Mapping
 *   configuration: user overrides or a configuration from `createMappingConfig()`.
 * @property {boolean} [showBadges=true] - Draw `FM` badges initially.
 * @property {boolean} [showComments=false] - Generate BPMN comments after import when the diagram has none.
 * @property {boolean} [showMappings=true] - Show the mapping list in the properties panel.
 * @property {boolean} [showPackages=true] - Show the FHIR version and package list.
 * @property {number} [searchDebounceMs=200] - Search delay after the last keystroke.
 * @property {number} [searchLimit=50] - Maximum number of search results requested.
 */

function assertCatalog(catalog) {
  if (catalog === undefined || catalog === null) return undefined;
  if (typeof catalog.search !== 'function') {
    throw new TypeError('catalog must implement the FhirCatalog contract: search(query) is missing.');
  }
  return catalog;
}

/**
 * Create the services the FHIR mapping UI reads through bpmn-js dependency
 * injection.
 *
 * @param {object} [options] - Catalog and configuration.
 * @param {FhirCatalog & FhirCatalogLoading} [options.catalog] - FHIR catalog.
 * @param {FhirMappingConfigOverrides | FhirMappingConfig} [options.config] - Mapping configuration.
 * @returns {FhirMappingServices} The services object.
 * @throws {TypeError} When the catalog has no `search` function or the configuration is malformed.
 * @category Services
 */
export function createFhirMappingServices({ catalog, config } = {}) {
  return {
    config: createMappingConfig(config ?? {}),
    catalog: assertCatalog(catalog)
  };
}

/**
 * Create the bpmn-js module of the FHIR mapping extension: the
 * `fhirMappingServices` service, the "FHIR mapping" properties-panel group and
 * the diagram module (`FM` badges and generated comments).
 *
 * Pass the result to `additionalModules`, next to the moddle descriptor in
 * `moddleExtensions`. The properties-panel group appears when the host has a
 * bpmn-js properties panel; without one only the diagram features are active.
 *
 * @param {FhirMappingModuleOptions} [options] - Catalog, configuration and display options.
 * @returns {object} A bpmn-js module definition.
 * @throws {TypeError} When an option is malformed.
 * @example
 * ```js
 * import BpmnModeler from 'bpmn-js/lib/Modeler';
 * import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
 * import { fhirMappingModdle } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 * import { createFhirMappingModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';
 *
 * const modeler = new BpmnModeler({
 *   container: '#canvas',
 *   propertiesPanel: { parent: '#properties' },
 *   additionalModules: [
 *     BpmnPropertiesPanelModule,
 *     BpmnPropertiesProviderModule,
 *     createFhirMappingModule({ catalog, config: { fhirVersion: '4.0.1' } })
 *   ],
 *   moddleExtensions: { fm: fhirMappingModdle }
 * });
 * ```
 * @category Services
 */
export function createFhirMappingModule(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('The FHIR mapping module options must be an object.');
  }
  const { catalog, config, ...display } = options;

  return {
    __depends__: [
      FhirMappingDiagramModule,
      createFhirMappingPropertiesPanelModule(display)
    ],
    fhirMappingServices: [ 'value', createFhirMappingServices({ catalog, config }) ]
  };
}
