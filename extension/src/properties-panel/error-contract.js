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
 * bpmn-js EventBus event fired when what the catalog offers changes: a package
 * is loading, was loaded, failed or was removed, the active FHIR versions were
 * switched, or the catalog was replaced. Payload:
 * `{ fhirVersions, loadState }`.
 *
 * It is fired once more after the user loaded a package in the properties
 * panel, then with the payload `{ package: { name, version } }`. A host whose
 * catalog has no `subscribe()` may fire it to refresh the panel.
 *
 * @category Properties panel
 */
export const FHIR_MAPPING_PACKAGES_CHANGED_EVENT = 'fhirMapping.packages.changed';
