/**
 * What the user interface may assume about a FHIR catalog. `assertCatalog()`
 * checks the members once, where the application hands the catalog over; from
 * there on the user interface relies on them. Only `search`, `get` and
 * `listPackages` are required; the other functions answer for the members a
 * catalog may leave out.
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

const REQUIRED_FUNCTIONS = Object.freeze([ 'search', 'get', 'listPackages' ]);
const OPTIONAL_FUNCTIONS = Object.freeze([
  'facets', 'setFhirVersions', 'ready', 'getLoadState', 'subscribe', 'retry', 'getReleaseFacts', 'getTypeFacts',
  'loadPackage'
]);
const OPTIONAL_LISTS = Object.freeze([ 'fhirVersions', 'kinds' ]);

/**
 * Check a catalog where the application hands it over: the required members
 * are there, and every other member of the contract is what the contract says
 * or is missing (`undefined` or `null`). No member is called, so what they
 * return is not checked.
 *
 * @template {FhirCatalog} Catalog
 * @param {Catalog | null | undefined} catalog - The value given as catalog.
 * @returns {Catalog | undefined} The catalog, or `undefined` when none was given.
 * @throws {TypeError} When the value does not follow the contract; the message names every member concerned.
 */
export function assertCatalog(catalog) {
  if (catalog === undefined || catalog === null) return undefined;
  const members = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (catalog));
  const isMissing = (/** @type {string} */ name) => members[name] === undefined || members[name] === null;
  const isFunction = (/** @type {string} */ name) => typeof members[name] === 'function';
  const problems = [
    ...REQUIRED_FUNCTIONS.filter(isMissing).map(name => `${name}() is missing`),
    ...[ ...REQUIRED_FUNCTIONS, ...OPTIONAL_FUNCTIONS ].filter(name => !isMissing(name) && !isFunction(name))
      .map(name => `${name} is not a function`),
    ...OPTIONAL_LISTS.filter(name => !isMissing(name) && !Array.isArray(members[name]))
      .map(name => `${name} is not an array`)
  ];
  if (problems.length) {
    throw new TypeError(`The catalog does not follow the FhirCatalog contract: ${problems.join(', ')}.`);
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
  return catalog?.getLoadState?.() ?? READY;
}

/**
 * The packages a catalog holds.
 *
 * @param {FhirCatalog | undefined} catalog - FHIR catalog.
 * @returns {Array<{ name: string, version: string, fhirVersion?: string, entries?: number, license?: string }>} The packages.
 */
export function listPackages(catalog) {
  return catalog ? catalog.listPackages() : [];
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
  return held?.length ? config.kinds.filter(kind => held.includes(kind)) : [...config.kinds];
}
