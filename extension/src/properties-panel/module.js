/**
 * The module factories: `createFhirMappingModule()` for the whole extension
 * (services, properties panel and diagram), and the one for the properties
 * panel alone.
 *
 * @module properties-panel-module
 */

import { FhirMappingCopyModule } from '../concept-map/copy-module.js';
import { createMappingConfig } from '../config/mapping-config.js';
import { createFhirMappingDiagramModule } from '../diagram/index.js';
import { assertCatalog } from '../services/catalog-state.js';
import { createFhirMappingServices } from '../services/FhirMappingServices.js';
import FhirMappingFindings from './FhirMappingFindings.js';
import FhirMappingPropertiesProvider from './FhirMappingPropertiesProvider.js';
import { resolveFhirMappingPropertiesConfig } from './config.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../services/FhirMappingServices.js').FhirCatalogLoading} FhirCatalogLoading */
/** @typedef {import('./config.js').FhirMappingPropertiesConfig} FhirMappingPropertiesConfig */

/**
 * @typedef {object} FhirMappingPropertiesPanelModuleDefinition - bpmn-js module for the "FHIR mapping" properties group.
 * @property {object[]} __depends__ - Modules it needs: the one that keeps mappings on copy and paste.
 * @property {string[]} __init__ - Services initialized when the modeler starts.
 * @property {[string, Function]} fhirMappingPropertiesProvider - Provider registration.
 * @property {[string, Function]} fhirMappingFindings - Reports package problems to a findings layer, when the editor has one.
 * @property {[string, FhirMappingPropertiesConfig]} fhirMappingPropertiesConfig - Resolved display options.
 */

/**
 * Build the properties-panel module with display options.
 *
 * @param {Partial<FhirMappingPropertiesConfig>} [config] - Display options.
 * @param {boolean} [config.showMappings=true] - Show the mapping list.
 * @param {boolean} [config.showPackages=true] - Show the FHIR versions and the package list.
 * @param {boolean} [config.showBadges=true] - For the diagram module, which reads it for one more
 *   minor release. Give it to `createFhirMappingDiagramModule()` of `…/diagram` instead.
 * @param {boolean} [config.showComments=false] - The same.
 * @param {number} [config.searchDebounceMs=200] - Milliseconds the catalog
 *   search waits after the last keystroke; `0` searches on every keystroke.
 * @param {number} [config.searchLimit=50] - Maximum number of search results requested.
 * @returns {FhirMappingPropertiesPanelModuleDefinition} A bpmn-js module for `additionalModules`.
 * @throws {TypeError} When an option is malformed.
 * @example
 * ```js
 * createFhirMappingPropertiesPanelModule({ showPackages: false, searchLimit: 25 });
 * ```
 * @category Properties panel
 */
export function createFhirMappingPropertiesPanelModule(config = {}) {
  return {
    __depends__: [ FhirMappingCopyModule ],
    __init__: [ 'fhirMappingPropertiesProvider', 'fhirMappingFindings' ],
    fhirMappingPropertiesProvider: [ 'type', FhirMappingPropertiesProvider ],
    fhirMappingFindings: [ 'type', FhirMappingFindings ],
    fhirMappingPropertiesConfig: [ 'value', resolveFhirMappingPropertiesConfig(config) ]
  };
}

/**
 * Properties-panel module with the default display options.
 *
 * @type {FhirMappingPropertiesPanelModuleDefinition}
 * @category Properties panel
 */
const FhirMappingPropertiesPanelModule = createFhirMappingPropertiesPanelModule();

export default FhirMappingPropertiesPanelModule;

/**
 * Options of {@link createFhirMappingModule}.
 *
 * @typedef {object} FhirMappingModuleOptions - Catalog, configuration and display options.
 * @property {FhirCatalog & FhirCatalogLoading} [catalog] - FHIR catalog to
 *   search. Used as given: the FHIR versions it offers are the active ones.
 * @property {(config: Readonly<FhirMappingConfig>) => FhirCatalog & FhirCatalogLoading} [createCatalog]
 *   Creates the catalog for a configuration, when a modeler starts without
 *   `catalog` and in `setConfig()`. Gives every modeler its own catalog.
 * @property {FhirMappingConfigOverrides | FhirMappingConfig} [config] - Mapping
 *   configuration: user overrides or a configuration from `createMappingConfig()`.
 * @property {boolean} [showBadges=true] - Draw `FM` badges initially.
 * @property {boolean} [showComments=false] - Generate BPMN comments after import when the diagram has none.
 * @property {boolean} [showMappings=true] - Show the mapping list in the properties panel.
 * @property {boolean} [showPackages=true] - Show the FHIR versions and the package list.
 * @property {number} [searchDebounceMs=200] - Search delay after the last keystroke.
 * @property {number} [searchLimit=50] - Maximum number of search results requested.
 */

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
 * import { FhirMappingModdleDescriptor } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 * import { createFhirMappingModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';
 *
 * const modeler = new BpmnModeler({
 *   container: '#canvas',
 *   propertiesPanel: { parent: '#properties' },
 *   additionalModules: [
 *     BpmnPropertiesPanelModule,
 *     BpmnPropertiesProviderModule,
 *     createFhirMappingModule({ catalog })
 *   ],
 *   moddleExtensions: { fm: FhirMappingModdleDescriptor }
 * });
 * ```
 * @category Services
 */
export function createFhirMappingModule(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('The FHIR mapping module options must be an object.');
  }
  const { catalog, createCatalog, config, ...display } = options;
  if (createCatalog !== undefined && typeof createCatalog !== 'function') {
    throw new TypeError('createCatalog must be a function that returns a FhirCatalog.');
  }
  assertCatalog(catalog);
  const resolved = createMappingConfig(config ?? {});

  /** Each modeler has its own services, also when several use the same module. */
  function fhirMappingServices(eventBus) {
    return createFhirMappingServices({ catalog, createCatalog, config: resolved, eventBus });
  }
  fhirMappingServices.$inject = [ 'eventBus' ];

  return {
    __depends__: [
      createFhirMappingPropertiesPanelModule(display),
      createFhirMappingDiagramModule({ showBadges: display.showBadges, showComments: display.showComments })
    ],
    fhirMappingServices: [ 'factory', fhirMappingServices ]
  };
}
