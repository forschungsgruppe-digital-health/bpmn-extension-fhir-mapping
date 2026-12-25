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
 * After the user loaded a package in the properties panel it is fired once more,
 * because a catalog without `subscribe()` does not report the change. It then has
 * `package`, `{ name, version }`, as well. That member is deprecated: listen to
 * `fhirMapping.package.loaded` instead. A host whose catalog has no
 * `subscribe()` may fire the event to refresh the panel.
 *
 * @category Properties panel
 */
export const FHIR_MAPPING_PACKAGES_CHANGED_EVENT = 'fhirMapping.packages.changed';
