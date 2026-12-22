/**
 * The packages a catalog holds, and the entries they make visible.
 *
 * The store is synchronous and knows nothing about where a package comes
 * from: it is handed package indexes and answers `search()` and `get()`.
 * Everything it answers is derived from the packages it holds at that moment
 * — in particular the facts about resource types that profiles and extensions
 * inherit from — so two stores holding the same packages in the same order
 * answer alike, whatever was added and removed before.
 *
 * @module fhir/catalog-store
 */

import { changedTypes, collectTypeFacts, releaseKey, releaseVersion, sameRelease, toCatalogRecord } from './catalog-entries.js';
import { searchRecords } from './catalog-search.js';
import { assertFhirPackageIndex } from './package.js';

/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('./catalog-entries.js').CatalogRecord} CatalogRecord */

/** The kinds of entries a catalog can hold, in the order they rank at equal relevance. */
export const CATALOG_KINDS = /** @type {ReadonlyArray<FhirCatalogKind>} */ (Object.freeze(['resource', 'profile', 'extension']));

/**
 * A package of a catalog.
 *
 * @typedef {object} FhirCatalogPackage - Entry of `listPackages()`.
 * @property {string} name - Package name.
 * @property {string} version - Package version.
 * @property {string} fhirVersion - FHIR version of the package.
 * @property {number} [entries] - Number of catalog entries the package contributes.
 * @property {'registry'|'added'} [source] - Where the package came from:
 *   `registry` for a package loaded from the registry or its cache, `added` for
 *   an index the application supplied.
 * @category FHIR catalog
 */

/**
 * The synchronous package store behind a catalog.
 *
 * @typedef {object} CatalogStore
 * @property {(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[], source?: 'registry'|'added' }) => FhirCatalogPackage} add
 *   Adds a package index, replacing a package of the same name. The package goes to the end of the precedence order.
 *   Throws, and leaves the store as it was, when the index or one of its definitions is malformed.
 * @property {(name: string) => boolean} remove - Removes a package; `true` when it was present.
 * @property {(name: string) => boolean} has - Tests whether a package of that name is held.
 * @property {(names: ReadonlyArray<string>) => void} prioritize
 *   Moves the named packages to the front, in the given order; the others keep their order behind them.
 * @property {() => FhirCatalogPackage[]} list - The packages held, in precedence order.
 * @property {(query?: FhirCatalogQuery) => { entries: any[], total: number }} search - Finds entries.
 * @property {(url: unknown) => any} get - Looks up one entry by canonical URL; a `|version` suffix is ignored.
 * @property {(accept: (index: FhirPackageIndex) => boolean) => FhirPackageIndex | undefined} findIndex -
 *   The first package index, in precedence order, that `accept` approves of.
 */

/**
 * A package as the store holds it.
 *
 * @typedef {object} StoredPackage
 * @property {FhirCatalogPackage} info - What `list()` reports about the package.
 * @property {FhirPackageIndex} index - The package index as it was handed in.
 * @property {FhirCatalogKind[]} kinds - The kinds the package contributes.
 * @property {CatalogRecord[]} records - Its entries of those kinds.
 * @property {Set<string>} asked - The resource types whose facts the records
 *   were classified with. The records are built again when one of them changes.
 */

/**
 * Create the package store of a catalog.
 *
 * When two packages of the same FHIR release define the same canonical URL,
 * the definition of the package that comes first is visible.
 *
 * @param {object} options - Options.
 * @param {string} options.fhirVersion - FHIR version of the catalog: assumed for
 *   packages that state none, and preferred by `get()`.
 * @param {ReadonlyArray<FhirCatalogKind>} options.kinds - Kinds a package contributes unless `add()` says otherwise.
 * @returns {CatalogStore} The store.
 */
export function createCatalogStore({ fhirVersion, kinds: defaultKinds }) {
  // Registries treat package names without regard to case.
  const keyOf = name => String(name).toLowerCase();
  /** @type {Map<string, StoredPackage>} */
  let packages = new Map();
  /**
   * Facts about the resource types the packages held define, for inheritance.
   *
   * @type {Map<string, import('./catalog-entries.js').ResourceTypeFacts>}
   */
  let typeFacts = new Map();
  /** @type {CatalogRecord[] | null} */
  let visible = null;

  /**
   * The records of a package under a fact table, and the resource types that
   * were looked up in the table to classify them. A change to any other type
   * leaves the records as they are.
   */
  function build(stored, facts) {
    const asked = new Set();
    const lookup = {
      has(type) {
        asked.add(type);
        return facts.has(type);
      },
      get(type) {
        asked.add(type);
        return facts.get(type);
      }
    };
    const records = stored.index.definitions
      .filter(definition => stored.kinds.includes(definition.kind))
      .map(definition => toCatalogRecord(definition, stored.index, { fhirVersion, typeFacts: lookup }));
    return { records, asked };
  }

  /**
   * Hold `next`, in that order, and bring everything derived in line with it.
   * Every change of the store ends here, so that no caller has to remember
   * what depends on what.
   *
   * The derived state is worked out before anything is replaced: when a
   * definition cannot be turned into an entry the call throws and the store
   * is as it was.
   *
   * @param {StoredPackage[]} next - The packages to hold, in precedence order.
   * @param {StoredPackage} [added] - The one among them that has no records yet.
   */
  function hold(next, added) {
    const facts = collectTypeFacts(next.map(stored => stored.index));
    const changed = changedTypes(typeFacts, facts);
    const rebuilt = next
      .filter(stored => stored === added || changed.some(type => stored.asked.has(type)))
      .map(stored => ({ stored, ...build(stored, facts) }));

    packages = new Map(next.map(stored => [keyOf(stored.index.name), stored]));
    typeFacts = facts;
    for (const { stored, records, asked } of rebuilt) {
      stored.records = records;
      stored.asked = asked;
      stored.info.entries = records.length;
    }
    visible = null;
  }

  function getVisible() {
    if (!visible) {
      const seen = new Set();
      visible = [];
      for (const stored of packages.values()) {
        for (const record of stored.records) {
          // the first package wins, within one FHIR release
          const key = `${record.entry.url}\n${releaseKey(record.entry.fhirVersion)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          visible.push(record);
        }
      }
    }
    return visible;
  }

  return {
    add(index, { kinds, source = 'added' } = {}) {
      assertFhirPackageIndex(index);
      if (kinds !== undefined && (!Array.isArray(kinds) || kinds.some(kind => !CATALOG_KINDS.includes(kind)))) {
        throw new TypeError(`kinds must be an array of ${CATALOG_KINDS.join(', ')}.`);
      }
      /** @type {StoredPackage} */
      const stored = {
        info: {
          name: index.name,
          version: index.version,
          fhirVersion: releaseVersion(index.fhirVersion || fhirVersion),
          entries: 0,
          source
        },
        index,
        kinds: CATALOG_KINDS.filter(kind => (kinds || defaultKinds).includes(kind)),
        records: [],
        asked: new Set()
      };
      // a package of the same name is replaced; the new one goes to the end
      hold([...[...packages.values()].filter(held => keyOf(held.index.name) !== keyOf(index.name)), stored], stored);
      return { ...stored.info };
    },

    remove(name) {
      if (!packages.has(keyOf(name))) return false;
      hold([...packages.values()].filter(held => keyOf(held.index.name) !== keyOf(name)));
      return true;
    },

    has(name) {
      return packages.has(keyOf(name));
    },

    prioritize(names) {
      const keys = names.map(keyOf);
      const rank = name => (keys.includes(keyOf(name)) ? keys.indexOf(keyOf(name)) : keys.length);
      // the sort is stable: packages that are not named keep their order
      hold([...packages.values()].sort((a, b) => rank(a.index.name) - rank(b.index.name)));
    },

    findIndex(accept) {
      return [...packages.values()].map(stored => stored.index).find(accept);
    },

    list() {
      return [...packages.values()].map(stored => ({ ...stored.info }));
    },

    search(query) {
      return searchRecords(getVisible(), query);
    },

    get(url) {
      if (typeof url !== 'string') return undefined;
      const canonical = url.split('|')[0].trim();
      const found = getVisible().filter(record => record.entry.url === canonical);
      return (found.find(record => sameRelease(record.entry.fhirVersion, fhirVersion)) || found[0])?.entry;
    }
  };
}
