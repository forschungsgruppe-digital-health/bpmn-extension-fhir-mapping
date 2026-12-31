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
/**
 * Entry id of the mapping list of the process of a pool. Its catalog search
 * has this id with `-search` at the end.
 */
export const FHIR_MAPPING_PROCESS_ENTRY_ID = 'fhir-mapping-process';
/** Entry id of the FHIR versions and the package list. */
export const FHIR_MAPPING_PACKAGES_ENTRY_ID = 'fhir-mapping-packages';
/** Entry id of the `FM` badge switch. */
export const SHOW_BADGES_ENTRY_ID = 'fhir-mapping-show-badges';
/** Entry id of the generated-comment switch. */
export const SHOW_AS_COMMENT_ENTRY_ID = 'fhir-mapping-show-as-comment';

/**
 * bpmn-js EventBus event fired when an operation of the FHIR mapping
 * properties panel fails. Payload: `{ element, error, operation }` with
 * `operation` one of `search`, `loadPackage`, `setFhirVersions`, `add`,
 * `update`, `remove`. A configured package that fails to load is not reported
 * here but in the load state of the catalog.
 *
 * @category Properties panel
 */
export const FHIR_MAPPING_ERROR_EVENT = 'fhirMapping.error';

/**
 * bpmn-js EventBus event fired after the user loaded a package with the form
 * of the properties panel. Payload: `{ package: { name, version } }` with the
 * version the catalog resolved. The packages of the configuration, and those
 * the host loads itself, are not reported here but in the load state of the
 * catalog.
 *
 * @category Properties panel
 */
export const FHIR_MAPPING_PACKAGE_LOADED_EVENT = 'fhirMapping.package.loaded';

export { FHIR_MAPPING_PACKAGES_CHANGED_EVENT } from '../services/events.js';
