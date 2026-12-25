/**
 * What the user interface may assume about a FHIR catalog. Only `search`,
 * `get` and `listPackages` are required of a catalog; these functions answer
 * for the members one may leave out.
 *
 * Which FHIR versions are active and which kinds can be searched depends on the
 * catalog and on the configuration. `getActiveFhirVersions()` and
 * `getAvailableKinds()` decide it; the components of the panel ask them
 * instead of reading the two themselves.
 *
 * @module services/catalog-state
 */

import { normalizeFhirVersion } from '../fhir/versions.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('../core/types.js').FhirCatalogLoadState} FhirCatalogLoadState */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */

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
 * The active FHIR versions, the default for new mappings first. The catalog
 * knows them. One that does not name them offers those of its packages. The
 * configuration answers when there is no catalog, or when it says nothing.
 *
 * @param {FhirCatalog | undefined} catalog - FHIR catalog.
 * @param {Pick<FhirMappingConfig, 'fhirVersions'>} [config] - Mapping configuration; without it, only
 *   the catalog is asked.
 * @returns {string[]} Full versions; empty when nobody says which.
 */
export function getActiveFhirVersions(catalog, config) {
  const stated = catalog?.fhirVersions ?? listPackages(catalog).map(pkg => pkg.fhirVersion);
  const versions = [...new Set(stated.map(version => normalizeFhirVersion(version) ?? version).filter(Boolean))];
  return versions.length ? versions : [...(config?.fhirVersions ?? [])];
}

/**
 * The kinds of catalog entries that can be searched: those the catalog holds,
 * as far as the configuration offers them. A catalog that does not name its
 * kinds is taken to hold all of them.
 *
 * @param {(FhirCatalog & { kinds?: ReadonlyArray<FhirCatalogKind> }) | undefined} catalog - FHIR catalog.
 * @param {Pick<FhirMappingConfig, 'kinds'>} config - Mapping configuration.
 * @returns {FhirCatalogKind[]} The kinds, in the order of the configuration.
 */
export function getAvailableKinds(catalog, config) {
  const held = catalog?.kinds;
  return Array.isArray(held) && held.length ? config.kinds.filter(kind => held.includes(kind)) : [...config.kinds];
}
