/**
 * What the user interface may assume about a FHIR catalog. Only `search`,
 * `get` and `listPackages` are required of a catalog; these functions answer
 * for the members one may leave out.
 *
 * @module services/catalog-state
 */

import { normalizeFhirVersion } from '../fhir/versions.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogLoadState} FhirCatalogLoadState */

/** @type {FhirCatalogLoadState} */
const READY = Object.freeze({ status: 'ready', versions: Object.freeze([]), packages: Object.freeze([]) });

/**
 * Check a catalog supplied by the host.
 *
 * @template {FhirCatalog} Catalog
 * @param {Catalog | null | undefined} catalog - The value given as catalog.
 * @returns {Catalog | undefined} The catalog, or `undefined` when none was given.
 * @throws {TypeError} When the value cannot be searched.
 */
export function assertCatalog(catalog) {
  if (catalog === undefined || catalog === null) return undefined;
  if (typeof catalog.search !== 'function') {
    throw new TypeError('catalog must implement the FhirCatalog contract: search(query) is missing.');
  }
  return catalog;
}

/**
 * The load state of a catalog. A catalog that does not report one is ready.
 *
 * @param {FhirCatalog | undefined} catalog - FHIR catalog.
 * @returns {FhirCatalogLoadState} The same object until the state changes.
 */
export function getLoadState(catalog) {
  return typeof catalog?.getLoadState === 'function' ? catalog.getLoadState() : READY;
}

/**
 * The packages a catalog holds.
 *
 * @param {FhirCatalog | undefined} catalog - FHIR catalog.
 * @returns {Array<{ name: string, version: string, fhirVersion?: string, entries?: number, license?: string }>} The packages.
 */
export function listPackages(catalog) {
  return typeof catalog?.listPackages === 'function' ? catalog.listPackages() : [];
}

/**
 * The FHIR versions a catalog offers, the default for new mappings first. A
 * catalog that does not name them offers those of its packages.
 *
 * @param {FhirCatalog | undefined} catalog - FHIR catalog.
 * @returns {string[]} Full versions; empty when the catalog says nothing.
 */
export function getActiveFhirVersions(catalog) {
  const versions = catalog?.fhirVersions ?? listPackages(catalog).map(pkg => pkg.fhirVersion);
  return [...new Set(versions.map(version => normalizeFhirVersion(version) ?? version).filter(Boolean))];
}
