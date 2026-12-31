/**
 * Persistent caches for package indexes.
 *
 * A core package is a download of 4.5 to 17 MB; its compact index has about
 * 640 KB. A cache keeps the index, so that the package is fetched and scanned
 * once per browser (or build machine) instead of once per page load.
 *
 * What a cache returns is checked like any other index from outside, and a
 * cache that fails in any way is ignored: loading then works as if there were
 * no cache.
 *
 * @module fhir/package-cache
 */

import { FHIR_PACKAGE_INDEX_FORMAT, freezePackageIndex, isFhirPackageIndex } from './package.js';

/** @typedef {import('../core/types.js').FhirPackageCache} FhirPackageCache */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */

/** Name of the IndexedDB database when none is given. */
const DATABASE = 'fdh-fhir-packages';
const STORE = 'indexes';
/** Time a cache has to answer, in milliseconds; after that the package is loaded without it. */
const ANSWER_TIMEOUT = 5000;

/**
 * The key under which a cache holds the index of a package version.
 *
 * @param {object} reference - What is cached.
 * @param {string} reference.registry - Normalised registry base URL.
 * @param {string} reference.name - Package name.
 * @param {string} reference.version - Exact version.
 * @returns {string} The key, for example
 *   `2|https://packages2.fhir.org/packages|hl7.fhir.r4.core|4.0.1`.
 */
export function getPackageCacheKey({ registry, name, version }) {
  return [FHIR_PACKAGE_INDEX_FORMAT, registry, name, version].join('|');
}

/**
 * Test whether a value can be used as a package cache.
 *
 * @param {unknown} value - Value to test.
 * @returns {value is FhirPackageCache} `true` for an object with `get` and `set`.
 */
export function isPackageCache(value) {
  const cache = /** @type {any} */ (value);
  return Boolean(cache) && typeof cache === 'object' && typeof cache.get === 'function' && typeof cache.set === 'function';
}

/** `undefined` when the promise takes too long; a hanging cache must not block loading. */
function withinTime(promise) {
  let timer;
  return Promise.race([
    promise,
    new Promise(resolve => {
      timer = setTimeout(resolve, ANSWER_TIMEOUT);
    })
  ]).finally(() => clearTimeout(timer));
}

/**
 * Read an index from a cache. Never throws.
 *
 * @param {FhirPackageCache} cache - The cache.
 * @param {string} key - Key of the package version.
 * @param {{ name: string, version: string }} expected - The package the index has to describe.
 * @returns {Promise<FhirPackageIndex | undefined>} The frozen index, or
 *   `undefined` when the cache has none that is usable.
 */
export async function readCachedIndex(cache, key, { name, version }) {
  try {
    const index = /** @type {any} */ (await withinTime(Promise.resolve(cache.get(key))));
    return isFhirPackageIndex(index) && index.name.toLowerCase() === name.toLowerCase() && index.version === version
      ? freezePackageIndex(index)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Put an index into a cache without waiting for it. Never throws.
 *
 * @param {FhirPackageCache} cache - The cache.
 * @param {string} key - Key of the package version.
 * @param {FhirPackageIndex} index - The index.
 * @returns {void}
 */
export function writeCachedIndex(cache, key, index) {
  Promise.resolve().then(() => cache.set(key, index)).catch(() => {});
}

function openDatabase(factory, name) {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = factory.open(name, FHIR_PACKAGE_INDEX_FORMAT);
    request.onupgradeneeded = () => {
      const database = request.result;
      // Indexes of another format are of no use; start empty.
      for (const store of [...database.objectStoreNames]) database.deleteObjectStore(store);
      database.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      const database = request.result;
      // Do not stand in the way of a page with a newer version of the extension.
      database.onversionchange = () => database.close();
      if (blocked) database.close(); // nobody waits for it any more
      else resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error(`The database ${name} is in use by an older version of the extension.`));
    };
  });
}

function complete(transaction, request) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error || request.error);
    transaction.onabort = () => reject(transaction.error || request.error);
  });
}

/**
 * What the cache in the browser's IndexedDB has in addition to a package cache.
 *
 * @typedef {object} ClearablePackageCache - A cache that can be emptied.
 * @property {() => Promise<void>} clear - Empties the cache.
 */

/**
 * A package cache in the browser's IndexedDB. `createDefaultFhirMappingModule()`
 * uses one unless it is given another cache, `cache: false` or a `fetch` of its own.
 *
 * The cache holds public package content only: names, descriptions, element
 * structures and codes from FHIR packages, no diagram data. It is shared by
 * all pages of the origin. `clear()` empties it.
 *
 * @param {object} [options] - Options.
 * @param {string} [options.name] - Database name; `fdh-fhir-packages` when omitted.
 * @param {IDBFactory} [options.indexedDB] - IndexedDB implementation; the global one when omitted.
 * @returns {FhirPackageCache & ClearablePackageCache} The cache. Where
 *   IndexedDB is missing or blocked, every call rejects, which the loader ignores.
 * @example
 * ```js
 * const catalog = createFhirCatalog({ cache: createIndexedDbPackageCache() });
 * ```
 * @category FHIR packages
 */
export function createIndexedDbPackageCache({ name = DATABASE, indexedDB } = {}) {
  async function run(mode, action) {
    // Asked for here, not above: in a sandboxed frame reading the global throws.
    const factory = indexedDB || globalThis.indexedDB;
    if (!factory) throw new Error('This runtime has no IndexedDB.');
    const database = /** @type {IDBDatabase} */ (await openDatabase(factory, name));
    try {
      const transaction = database.transaction(STORE, mode);
      return await complete(transaction, action(transaction.objectStore(STORE)));
    } finally {
      database.close();
    }
  }
  return {
    get: key => run('readonly', store => store.get(key)),
    set: (key, index) => run('readwrite', store => store.put(index, key)),
    clear: () => run('readwrite', store => store.clear())
  };
}
