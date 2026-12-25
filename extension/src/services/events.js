/**
 * The event of the `fhirMappingServices` service. It is kept apart so that the
 * properties panel can use the name without loading the service.
 *
 * @module services/events
 */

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
