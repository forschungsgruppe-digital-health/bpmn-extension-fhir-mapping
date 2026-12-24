/**
 * The properties-panel module factory. Kept apart from the entry point so
 * that `services/FhirMappingServices.js` can depend on it without a cycle.
 *
 * @module properties-panel-module
 */

import { FhirMappingCopyModule } from '../concept-map/copy-module.js';
import FhirMappingFindings from './FhirMappingFindings.js';
import FhirMappingPropertiesProvider from './FhirMappingPropertiesProvider.js';
import { resolveFhirMappingPropertiesConfig } from './config.js';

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
 * @param {boolean} [config.showBadges=true] - Draw `FM` badges initially.
 * @param {boolean} [config.showComments=false] - Generate BPMN comments after
 *   import when the diagram has none.
 * @param {number} [config.searchDebounceMs=200] - Milliseconds the catalog
 *   search waits after the last keystroke; `0` searches on every keystroke.
 * @param {number} [config.searchLimit=50] - Maximum number of search results requested.
 * @returns {FhirMappingPropertiesPanelModuleDefinition} A bpmn-js module for `additionalModules`.
 * @throws {TypeError} When an option is malformed.
 * @example
 * ```js
 * createFhirMappingPropertiesPanelModule({ showBadges: false, searchLimit: 25 });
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
