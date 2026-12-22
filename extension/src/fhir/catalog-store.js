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

import { collectTypeFacts, releaseKey, releaseVersion, sameRelease, sameTypeFacts, toCatalogRecord } from './catalog-entries.js';
import { searchRecords } from './catalog-search.js';
import { isFhirPackageIndex } from './package.js';

/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('./catalog-entries.js').CatalogRecord} CatalogRecord */
/** @typedef {import('./catalog.js').FhirCatalogPackage} FhirCatalogPackage */

/** The kinds of entries a catalog can hold, in the order they rank at equal relevance. */
export const CATALOG_KINDS = /** @type {ReadonlyArray<FhirCatalogKind>} */ (Object.freeze(['resource', 'profile', 'extension']));

/**
 * The synchronous package store behind a catalog.
 *
 * @typedef {object} CatalogStore
 * @property {(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[], source?: 'bundled'|'registry'|'added' }) => FhirCatalogPackage} add
 *   Adds a package index, replacing a package of the same name. The package goes to the end of the precedence order.
 * @property {(name: string) => boolean} remove - Removes a package; `true` when it was present.
 * @property {(name: string) => boolean} has - Tests whether a package of that name is held.
 * @property {(names: ReadonlyArray<string>) => void} prioritize
 *   Moves the named packages to the front, in the given order; the others keep their order behind them.
 * @property {() => FhirCatalogPackage[]} list - The packages held, in precedence order.
 * @property {(query?: FhirCatalogQuery) => { entries: any[], total: number }} search - Finds entries.
 * @property {(url: unknown) => any} get - Looks up one entry by canonical URL; a `|version` suffix is ignored.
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
  /** @type {Map<string, { info: FhirCatalogPackage, index: FhirPackageIndex, kinds: FhirCatalogKind[], records: CatalogRecord[] }>} */
  const packages = new Map();
  /** Facts about the resource types the packages held define, for inheritance. */
  let typeFacts = new Map();
  /** @type {CatalogRecord[] | null} */
  let visible = null;

  function build(stored) {
    stored.records = stored.index.definitions
      .filter(definition => stored.kinds.includes(definition.kind))
      .map(definition => toCatalogRecord(definition, stored.index, { fhirVersion, typeFacts }));
    stored.info.entries = stored.records.length;
  }

  /**
   * Bring the derived state in line with the packages held. Called after
   * every change, so that no caller has to remember what depends on what.
   */
  function refresh(added) {
    const facts = collectTypeFacts([...packages.values()].map(stored => stored.index));
    const changed = !sameTypeFacts(facts, typeFacts);
    typeFacts = facts;
    for (const stored of packages.values()) {
      if (changed || stored === added) build(stored);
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
      if (!isFhirPackageIndex(index)) {
        throw new TypeError('addPackage expects a FHIR package index, as returned by loadFhirPackage().');
      }
      if (kinds !== undefined && (!Array.isArray(kinds) || kinds.some(kind => !CATALOG_KINDS.includes(kind)))) {
        throw new TypeError(`kinds must be an array of ${CATALOG_KINDS.join(', ')}.`);
      }
      const stored = {
        info: /** @type {FhirCatalogPackage} */ ({
          name: index.name,
          version: index.version,
          fhirVersion: releaseVersion(index.fhirVersion || fhirVersion),
          entries: 0,
          source
        }),
        index,
        kinds: CATALOG_KINDS.filter(kind => (kinds || defaultKinds).includes(kind)),
        records: []
      };
      packages.delete(index.name);
      packages.set(index.name, stored);
      refresh(stored);
      return { ...stored.info };
    },

    remove(name) {
      const removed = packages.delete(name);
      if (removed) refresh();
      return removed;
    },

    has(name) {
      return packages.has(name);
    },

    prioritize(names) {
      const reordered = [...packages.entries()].sort(([a], [b]) => {
        const left = names.indexOf(a);
        const right = names.indexOf(b);
        return (left < 0 ? names.length : left) - (right < 0 ? names.length : right);
      });
      packages.clear();
      for (const [name, stored] of reordered) packages.set(name, stored);
      refresh();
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
