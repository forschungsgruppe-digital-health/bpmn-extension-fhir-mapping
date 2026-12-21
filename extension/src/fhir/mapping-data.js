/**
 * Conversion of a catalog entry to mapping data. Kept apart from the catalog
 * so that the properties panel can use it without pulling in the bundled
 * FHIR index.
 *
 * @module fhir/mapping-data
 */

/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */

/**
 * Convert a catalog entry of kind `resource` or `profile` to the plain-data
 * form of an `fm:Mapping`, ready for `addMapping()`.
 *
 * @param {import('../core/types.js').FhirCatalogEntry} entry - Catalog entry of kind `resource` or `profile`.
 * @returns {FhirMappingData} Mapping data without an id: `resourceType`, for a
 *   profile also `profile`, plus `kind`, `fhirVersion`, package and `label`.
 * @throws {TypeError} When the entry is an extension; use `toFhirExtensionData()` for those.
 * @example
 * ```js
 * const entry = await catalog.get('http://hl7.org/fhir/StructureDefinition/Observation');
 * addMapping(element, toFhirMappingData(entry), { moddle, modeling });
 * ```
 * @category FHIR catalog
 */
export function toFhirMappingData(entry) {
  if (!entry || (entry.kind !== 'resource' && entry.kind !== 'profile')) {
    throw new TypeError('toFhirMappingData expects a catalog entry of kind "resource" or "profile".');
  }
  /** @type {FhirMappingData} */
  const data = { resourceType: entry.type, kind: entry.kind };
  if (entry.kind === 'profile') data.profile = entry.url;
  if (entry.fhirVersion) data.fhirVersion = entry.fhirVersion;
  if (entry.package?.name) data.packageName = entry.package.name;
  if (entry.package?.version) data.packageVersion = entry.package.version;
  data.label = entry.title || entry.name;
  return data;
}
