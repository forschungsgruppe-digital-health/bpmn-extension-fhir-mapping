/**
 * Stable identifiers of the FHIR mapping properties-panel group: entry ids
 * (also the keys of errors published to the properties panel) and EventBus
 * event names. Hosts may rely on them.
 *
 * @module error-contract
 */

/** Id of the properties-panel group. */
export const FHIR_MAPPING_GROUP_ID = 'fhir-mapping';
/** Entry id of the mapping list. */
export const FHIR_MAPPING_ENTRY_ID = 'fhir-mapping';
/** Entry id of the catalog search. */
export const FHIR_MAPPING_SEARCH_ENTRY_ID = 'fhir-mapping-search';
/** Entry id of the FHIR version and package list. */
export const FHIR_MAPPING_PACKAGES_ENTRY_ID = 'fhir-mapping-packages';
/** Entry id of the `FM` badge switch. */
export const SHOW_BADGES_ENTRY_ID = 'fhir-mapping-show-badges';
/** Entry id of the generated-comment switch. */
export const SHOW_AS_COMMENT_ENTRY_ID = 'fhir-mapping-show-as-comment';

/**
 * bpmn-js EventBus event fired when an operation of the FHIR mapping
 * properties panel fails. Payload: `{ element, error, operation }` with
 * `operation` one of `search`, `loadPackage`, `add`, `update`, `remove`.
 *
 * @category Properties panel
 */
export const FHIR_MAPPING_ERROR_EVENT = 'fhirMapping.error';

/**
 * bpmn-js EventBus event fired after the properties panel loaded a FHIR
 * package into the catalog. Payload: `{ package: { name, version } }`. Hosts
 * that load packages themselves may fire it to refresh the panel.
 *
 * @category Properties panel
 */
export const FHIR_MAPPING_PACKAGES_CHANGED_EVENT = 'fhirMapping.packages.changed';
