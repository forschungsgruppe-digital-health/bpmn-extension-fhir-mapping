/**
 * The packages a catalog holds, and the entries they make visible.
 *
 * The store is synchronous and knows nothing about where a package comes
 * from: it is handed package indexes and answers `search()`, `facets()` and
 * `get()` for the FHIR versions the caller names.
 *
 * Everything it answers is derived from the packages it holds at that moment,
 * separately for every FHIR release — in particular what profiles and
 * extensions inherit from their resource type. Two stores with the same
 * packages answer alike, whatever was added and removed before and in whatever
 * order.
 *
 * @module fhir/catalog-store
 */

import { collectTypeFacts, getDefinitionVersion, toCatalogRecord } from './catalog-entries.js';
import { CATALOG_KINDS, countFacets, searchRecords } from './catalog-search.js';
import { assertFhirPackageIndex, getPackageFhirVersion } from './package.js';
import {
  getFhirReleaseKey,
  getFhirVersionOfCorePackage,
  isFhirCorePackageName,
  isPossibleCoreVersion,
  normalizeFhirVersion
} from './versions.js';

/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirCatalogFacets} FhirCatalogFacets */
/** @typedef {import('../core/types.js').FhirCatalogMatch} FhirCatalogMatch */
/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('./catalog-entries.js').CatalogRecord} CatalogRecord */

/**
 * A package of a catalog.
 *
 * @typedef {object} FhirCatalogPackage - Entry of `listPackages()`.
 * @property {string} name - Package name.
 * @property {string} version - Package version.
 * @property {string} fhirVersion - FHIR version of the package; empty when it depends on a core
 *   package whose FHIR version is not known.
 * @property {number} [entries] - Number of catalog entries the package contributes.
 * @property {string} [license] - The licence the package declares; empty when it declares none,
 *   absent when the index does not record it.
 * @property {'registry'|'added'} [source] - Where the package came from:
 *   `registry` for a package loaded from the registry or its cache, `added` for
 *   an index the application supplied.
 * @category FHIR catalog
 */

/**
 * The synchronous package store behind a catalog. `versions` are FHIR versions
 * in any spelling; the first ones take precedence.
 *
 * @typedef {object} CatalogStore
 * @property {(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[], source?: 'registry'|'added' }) => FhirCatalogPackage} add
 *   Adds a package index, replacing a package of the same name. Throws, and
 *   leaves the store as it was, when the index is malformed.
 * @property {(name: string) => boolean} remove - Removes a package; `true` when it was present.
 * @property {(name: string) => FhirCatalogPackage | undefined} find - A package that is held, by name.
 * @property {() => FhirCatalogPackage[]} list - The packages held, by FHIR version and, within one, in precedence order.
 * @property {(accept: (index: FhirPackageIndex) => boolean) => FhirPackageIndex | undefined} findIndex -
 *   The first package index, in precedence order, that `accept` approves of.
 * @property {(type: string, version: string) => FhirPackageIndex | undefined} findDefining -
 *   The first package index, in precedence order, that defines a resource type for a FHIR version.
 * @property {(query: FhirCatalogQuery, versions: ReadonlyArray<string>) => { entries: FhirCatalogMatch[], total: number }} search
 *   Finds entries of these FHIR versions.
 * @property {(query: FhirCatalogQuery, versions: ReadonlyArray<string>) => FhirCatalogFacets} facets
 *   Counts the results per filter value in these FHIR versions.
 * @property {(url: unknown, versions: ReadonlyArray<string>) => FhirCatalogEntry | undefined} get
 *   The definition of a canonical URL in the first of these FHIR versions that has one; a `|version` suffix is ignored.
 */

/**
 * A package as the store holds it.
 *
 * @typedef {object} StoredPackage
 * @property {FhirCatalogPackage} info - What `list()` reports about the package.
 * @property {FhirPackageIndex} index - The package index as it was handed in.
 * @property {FhirCatalogKind[]} kinds - The kinds the package contributes.
 */

/**
 * Create the package store of a catalog.
 *
 * When two packages define the same canonical URL for the same FHIR release,
 * the definition of the first one is visible. The order is: core packages that
 * are not in `order`, the packages of `order`, then the others by name. It does
 * not depend on when a package was added.
 *
 * @param {object} options - Options.
 * @param {string} options.fhirVersion - FHIR version assumed for packages that state none and name
 *   no core package that contradicts it.
 * @param {ReadonlyArray<FhirCatalogKind>} options.kinds - Kinds a package contributes unless `add()` says otherwise.
 * @param {ReadonlyArray<string>} [options.order] - Names of packages in the order of their precedence.
 * @returns {CatalogStore} The store.
 */
export function createCatalogStore({ fhirVersion: assumed, kinds: defaultKinds, order = [] }) {
  // Registries treat package names without regard to case.
  const keyOf = name => String(name).toLowerCase();
  const ranks = order.map(keyOf);
  /** @type {Map<string, StoredPackage>} */
  const packages = new Map();
  /** Visible records by release key and URL; built on demand. @type {Map<string, Map<string, CatalogRecord>> | undefined} */
  let records;
  /** What was searched last, by the versions searched. @type {Map<string, CatalogRecord[][]>} */
  const groups = new Map();

  function changed() {
    records = undefined;
    groups.clear();
  }

  function rankOf({ index }) {
    const position = ranks.indexOf(keyOf(index.name));
    if (position >= 0) return position;
    return getFhirVersionOfCorePackage(index.name) ? -1 : ranks.length;
  }

  function sorted() {
    return [...packages.values()].sort((a, b) => rankOf(a) - rankOf(b)
      || (keyOf(a.index.name) < keyOf(b.index.name) ? -1 : 1));
  }

  /**
   * The FHIR version of a package whose index states none. An index of an
   * earlier version of this extension may name a core package all the same.
   */
  function findVersion(index) {
    const read = getPackageFhirVersion(index);
    if (read) return read;
    const cores = [index.name, ...Object.keys(index.dependencies ?? {})].filter(isFhirCorePackageName);
    return !cores.length || cores.some(name => isPossibleCoreVersion(name, assumed)) ? assumed : '';
  }

  /** The records of every release. A release takes nothing from another one. */
  function getRecords() {
    if (records) return records;
    const found = new Map();
    for (const { info, index, kinds } of sorted()) {
      for (const definition of index.definitions) {
        const fhirVersion = getDefinitionVersion(definition, index, info.fhirVersion);
        const release = getFhirReleaseKey(fhirVersion);
        if (!found.has(release)) found.set(release, []);
        found.get(release).push({ definition, index, fhirVersion, offered: kinds.includes(definition.kind) });
      }
    }
    records = new Map();
    for (const [release, definitions] of found) {
      // Resource types count whatever kinds the catalog offers of a package.
      const typeFacts = collectTypeFacts(definitions.map(({ definition }) => definition));
      const visible = new Map();
      for (const { definition, index, fhirVersion, offered } of definitions) {
        if (offered && !visible.has(definition.url)) {
          visible.set(definition.url, toCatalogRecord(definition, index, { fhirVersion, typeFacts }));
        }
      }
      records.set(release, visible);
    }
    return records;
  }

  /** The records of the releases, one group per URL. */
  function getGroups(versions) {
    const releases = [...new Set(versions.map(getFhirReleaseKey))];
    const key = releases.join(' ');
    if (!groups.has(key)) {
      const byUrl = new Map();
      for (const release of releases) {
        for (const [url, record] of getRecords().get(release) || []) {
          if (byUrl.has(url)) byUrl.get(url).push(record);
          else byUrl.set(url, [record]);
        }
      }
      groups.set(key, [...byUrl.values()]);
    }
    return /** @type {CatalogRecord[][]} */ (groups.get(key));
  }

  return {
    add(index, { kinds = defaultKinds, source = 'added' } = {}) {
      assertFhirPackageIndex(index);
      if (!Array.isArray(kinds) || kinds.some(kind => !CATALOG_KINDS.includes(kind))) {
        throw new TypeError(`kinds must be an array of ${CATALOG_KINDS.join(', ')}.`);
      }
      const offered = CATALOG_KINDS.filter(kind => kinds.includes(kind));
      const info = {
        name: index.name,
        version: index.version,
        fhirVersion: normalizeFhirVersion(index.fhirVersion) ?? (index.fhirVersion || findVersion(index)),
        entries: index.definitions.filter(definition => offered.includes(definition.kind)).length,
        ...(typeof index.license === 'string' ? { license: index.license } : {}),
        source
      };
      packages.set(keyOf(index.name), { info, index, kinds: offered });
      changed();
      return { ...info };
    },

    remove(name) {
      const removed = packages.delete(keyOf(name));
      if (removed) changed();
      return removed;
    },

    find(name) {
      const held = packages.get(keyOf(name));
      return held && { ...held.info };
    },

    findIndex(accept) {
      return sorted().map(held => held.index).find(accept);
    },

    findDefining(type, version) {
      const release = getFhirReleaseKey(version);
      return sorted().find(({ info, index }) => index.definitions.some(definition =>
        definition.kind === 'resource' && definition.type === type
          && getFhirReleaseKey(getDefinitionVersion(definition, index, info.fhirVersion)) === release))?.index;
    },

    list() {
      const release = ({ fhirVersion }) => getFhirReleaseKey(fhirVersion);
      return sorted().map(held => ({ ...held.info }))
        .sort((a, b) => (release(a) < release(b) ? -1 : release(a) > release(b) ? 1 : 0));
    },

    search(query, versions) {
      return searchRecords(getGroups(versions), query);
    },

    facets(query, versions) {
      return countFacets(getGroups(versions), query, versions);
    },

    get(url, versions) {
      if (typeof url !== 'string') return undefined;
      const canonical = url.split('|')[0].trim();
      for (const version of versions) {
        const record = getRecords().get(getFhirReleaseKey(version))?.get(canonical);
        if (record) return record.entry;
      }
      return undefined;
    }
  };
}
