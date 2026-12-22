/**
 * The searchable FHIR catalog.
 *
 * @module fhir/catalog
 */

import { DEFAULT_MAPPING_CONFIG, createMappingConfig } from '../config/mapping-config.js';
import { untilAborted } from './abort.js';
import { sameRelease } from './catalog-entries.js';
import { CATALOG_KINDS, createCatalogStore } from './catalog-store.js';
import { FhirPackageError } from './FhirPackageError.js';
import { assertFhirPackageIndex } from './package.js';
import { createSourceResolver, isIndexReference, registrySource, suppliedSource } from './package-sources.js';
import { createFhirReleaseFacts, describesFhirRelease } from './release-facts.js';
import { FHIR_RELEASES, getFhirVersionOfCorePackage, normalizeFhirVersion } from './versions.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogLoadState} FhirCatalogLoadState */
/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../core/types.js').FhirPackageCache} FhirPackageCache */
/** @typedef {import('../core/types.js').FhirPackageRef} FhirPackageRef */
/** @typedef {import('../core/types.js').FhirReleaseFacts} FhirReleaseFacts */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./package-sources.js').FhirPackageIndexReference} FhirPackageIndexReference */
/** @typedef {import('./package-sources.js').ResolvedPackageSource} ResolvedPackageSource */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('./catalog-store.js').FhirCatalogPackage} FhirCatalogPackage */

/**
 * A catalog entry as this implementation produces it: the `FhirCatalogEntry`
 * contract plus optional detail fields.
 *
 * @typedef {import('../core/types.js').FhirCatalogEntry & FhirCatalogEntryDetails} FhirCatalogEntryWithDetails
 * @category FHIR catalog
 */

/**
 * Optional fields a catalog entry carries beyond the `FhirCatalogEntry` contract.
 *
 * @typedef {object} FhirCatalogEntryDetails - Additional facts about a catalog entry.
 * @property {string} [category] - Resource-list category of the resource type, for example `Clinical.Diagnostics`.
 * @property {ReadonlyArray<'definition'|'request'|'event'>} [workflowPatterns] - All
 *   workflow patterns; `workflowPattern` is the first. `Task` has `['request', 'event']`.
 * @property {string} [standardsStatus] - Standards status, for example `normative` or `trial-use`.
 * @property {ReadonlyArray<string>} [contexts] - For an extension: the element paths it may be used on.
 * @category FHIR catalog
 */

/**
 * The catalog returned by {@link createFhirCatalog}: every member of the
 * `FhirCatalog` contract plus package management.
 *
 * @typedef {object} FhirPackageCatalog - A `FhirCatalog` whose packages can change at runtime.
 * @property {string} fhirVersion - FHIR version the catalog was created for.
 * @property {ReadonlyArray<FhirCatalogKind>} kinds - Entry kinds the catalog holds.
 * @property {(query?: FhirCatalogQuery, options?: { signal?: AbortSignal, wait?: boolean }) => Promise<{ entries: FhirCatalogEntryWithDetails[], total: number }>} search
 *   Finds entries. Waits while packages are loading, at most until `signal`
 *   aborts (the promise then rejects with a `FhirPackageError` of kind
 *   `aborted`); `wait: false` answers at once from the packages that are there.
 *   `total` counts the matches before `limit`.
 * @property {(url: string, options?: { signal?: AbortSignal, wait?: boolean }) => Promise<FhirCatalogEntryWithDetails | undefined>} get
 *   Looks up one entry by canonical URL; a `|version` suffix is ignored. When
 *   packages of several FHIR releases define the URL, the definition of the
 *   catalog's own release is preferred. `options` as for `search`.
 * @property {() => FhirCatalogPackage[]} listPackages
 *   Lists the packages the catalog holds, in precedence order.
 * @property {() => Promise<void>} ready
 *   Resolves when no package is loading any more; never rejects.
 * @property {() => FhirCatalogLoadState} getLoadState
 *   The current load state; the same frozen object until it changes.
 * @property {(listener: (state: FhirCatalogLoadState) => void) => () => void} subscribe
 *   Reports every change of the load state or of the package list. Returns the
 *   function that ends the subscription.
 * @property {() => Promise<FhirCatalogLoadState>} retry
 *   Loads the packages that failed or were not requested yet. Never rejects;
 *   resolves with the load state after the attempt.
 * @property {(fhirVersion?: string, options?: { signal?: AbortSignal }) => Promise<FhirReleaseFacts>} getReleaseFacts
 *   What the core package of a FHIR release says about its types; see
 *   {@link createFhirReleaseFacts}. Rejects with kind `missing-package` when
 *   neither the catalog nor the supplied indexes hold that core package.
 * @property {(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[] }) => FhirCatalogPackage} addPackage
 *   Adds a package index that is at hand, replacing a package of the same name.
 * @property {(reference: { name: string, version?: string } | string, options?: { kinds?: FhirCatalogKind[], signal?: AbortSignal }) => Promise<FhirCatalogPackage>} loadPackage
 *   Loads a package from the supplied indexes, the cache or the registry and adds it.
 * @property {(name: string) => boolean} removePackage
 *   Removes a package; `true` when it was present.
 * @property {() => Array<{ package: FhirPackageRef, error: Error }>} getLoadErrors
 *   The packages with the status `failed`, with their errors.
 * @category FHIR catalog
 */

/**
 * A package the catalog starts from.
 *
 * @typedef {object} InitialPackage
 * @property {FhirPackageRef} reference - Package name and version as configured.
 * @property {ResolvedPackageSource} source - Where the package comes from.
 * @property {boolean} loading - Whether an attempt is under way.
 * @property {Error | undefined} error - Why the last attempt failed.
 */

function parseReference(reference) {
  if (typeof reference === 'string') {
    const at = reference.lastIndexOf('@');
    return at > 0
      ? { name: reference.slice(0, at), version: reference.slice(at + 1) }
      : { name: reference, version: undefined };
  }
  return { name: reference?.name, version: reference?.version };
}

/** Default time limit for loading one package: enough for 17 MB at about 1.2 Mbit/s. */
const DEFAULT_LOAD_TIMEOUT = 120000;

/** The configuration as given when it is already resolved, otherwise resolved from overrides. */
function resolveConfig(config) {
  if (config === undefined) return DEFAULT_MAPPING_CONFIG;
  return /** @type {FhirMappingConfig} */ (
    Object.isFrozen(config) && Array.isArray(config.targetTypes) && Array.isArray(config.packages)
      ? config
      : createMappingConfig(/** @type {FhirMappingConfigOverrides} */ (config)));
}

function resolveIndexes(indexes = []) {
  if (!Array.isArray(indexes)) throw new TypeError('indexes must be an array of FHIR package indexes.');
  for (const index of indexes) {
    if (!isIndexReference(index)) assertFhirPackageIndex(index);
  }
  return indexes;
}

/** Decoded facts by package index; decoding is lazy but not free. */
const releaseFacts = /** @type {WeakMap<FhirPackageIndex, FhirReleaseFacts>} */ (new WeakMap());

function toReleaseFacts(index) {
  let facts = releaseFacts.get(index);
  if (!facts) {
    facts = createFhirReleaseFacts(index);
    releaseFacts.set(index, facts);
  }
  return facts;
}

function sameState(a, b) {
  return a.status === b.status && a.packages.length === b.packages.length
    && a.packages.every((state, position) => state.status === b.packages[position].status
      && state.error === b.packages[position].error);
}

/**
 * Create a FHIR catalog for a configuration.
 *
 * The extension contains no FHIR content. The catalog loads the packages of
 * the configuration — by default the core package of FHIR R4 — as soon as it is
 * created, scans them, and offers every resource type, profile and extension
 * it finds, as far as the configuration's `kinds` include it. Nothing else has
 * to be called: `search()` and `get()` wait for the packages, `getLoadState()`
 * and `subscribe()` tell a user interface how far they are.
 *
 * ## Where packages come from
 *
 * 1. `indexes` — indexes the application supplies, created at build time with
 *    the Vite plugin or `fdh-fhir-index`. A configured package found there is
 *    not requested. Supplied packages that are not configured are added, too,
 *    unless they are written for another FHIR release; those are kept ready
 *    for `loadPackage()` and `getReleaseFacts()`.
 * 2. `cache` — an index stored by an earlier visit.
 * 3. The configured registry.
 *
 * With `autoLoad: false` the catalog requests nothing on its own; packages that
 * are not supplied stay `waiting` until `retry()` or `loadPackage()` is called.
 *
 * ## Failures
 *
 * A package that fails, or does not arrive within `loadTimeout`, does not break
 * the catalog: the other packages are usable, the load state and `onError`
 * report the failure, and `retry()` tries again.
 *
 * ## Several packages
 *
 * When two packages of the same FHIR release define the same canonical URL,
 * the catalog shows the definition of the package that comes first:
 * configured packages in configuration order, then the supplied ones, then
 * those added at runtime. Definitions of different FHIR releases stay apart
 * (the core resource types have the same URL in every release); `search()`
 * separates them with `fhirVersion`, and `get()` prefers the catalog's own release.
 *
 * To offer another FHIR version, create another catalog:
 * `createFhirCatalog({ config: { fhirVersion: '5.0.0' } })`.
 *
 * @param {object} [options] - Options.
 * @param {FhirMappingConfig | FhirMappingConfigOverrides} [options.config] - Resolved
 *   configuration or overrides for `createMappingConfig()`; the defaults (FHIR R4) when omitted.
 * @param {typeof fetch} [options.fetch] - Fetch implementation for registry requests, for example
 *   one that signs in to a private registry; the global `fetch` when omitted. What an own
 *   `fetch` loads is neither shared with other catalogs nor cached, unless `cache` is given.
 * @param {FhirPackageCache | false} [options.cache] - Persistent cache for package indexes, for
 *   example `createIndexedDbPackageCache()`. When omitted, indexes are shared in memory only;
 *   `false` switches that off as well. See {@link loadFhirPackage}.
 * @param {boolean} [options.autoLoad] - `false` keeps the catalog from requesting
 *   packages on its own. Default `true`.
 * @param {Array<FhirPackageIndex | FhirPackageIndexReference>} [options.indexes] - Package
 *   indexes created at build time, complete or as references that are loaded on demand.
 * @param {(error: Error, reference: FhirPackageRef) => void} [options.onError] - Called
 *   when a package of the configuration or of `indexes` fails to load.
 * @param {number} [options.loadTimeout] - Time limit in milliseconds for loading one of these
 *   packages; exceeding it is a failure of kind `timeout`. Default 120000; `0` waits without limit.
 * @returns {FhirPackageCatalog} The catalog.
 * @throws {TypeError} When the configuration is malformed.
 * @throws {FhirPackageError} Of kind `format` when a supplied index is damaged or was created
 *   by another version of this extension.
 * @example
 * ```js
 * import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';
 *
 * const catalog = createFhirCatalog();                       // loads and scans hl7.fhir.r4.core
 * const { entries } = await catalog.search({
 *   text: 'request',
 *   workflowPatterns: ['request'],
 *   levels: [4],
 *   limit: 20
 * });
 *
 * // Profiles of an implementation guide, next to the core package
 * await catalog.loadPackage('de.basisprofil.r4@1.5.0');
 * ```
 * @category FHIR catalog
 */
export function createFhirCatalog(options = {}) {
  const { autoLoad = true, onError } = options;
  const loadTimeout = Number.isFinite(options.loadTimeout) && options.loadTimeout >= 0
    ? options.loadTimeout
    : DEFAULT_LOAD_TIMEOUT;
  const config = resolveConfig(options.config);
  const indexes = resolveIndexes(options.indexes);
  const catalogKinds = CATALOG_KINDS.filter(kind => config.kinds.includes(kind));

  const store = createCatalogStore({ fhirVersion: config.fhirVersion, kinds: catalogKinds });
  const supplied = suppliedSource(indexes);
  // The one place that decides where a package comes from.
  const resolveSource = createSourceResolver([
    supplied,
    registrySource({ registry: config.registry, fetch: options.fetch, cache: options.cache })
  ]);

  // ─── Packages the catalog starts from ─────────────────────
  const isForThisRelease = ({ name, fhirVersion = getFhirVersionOfCorePackage(name) }) => !fhirVersion
    || sameRelease(fhirVersion, config.fhirVersion);
  const references = [
    ...config.packages,
    ...indexes.filter(index => !config.packages.some(reference => reference.name === index.name) && isForThisRelease(index))
  ];
  /** @type {InitialPackage[]} */
  const initial = references.map(reference => ({
    reference: { name: reference.name, version: reference.version },
    source: resolveSource(reference),
    loading: false,
    error: undefined
  }));
  const order = references.map(reference => reference.name);

  // ─── Load state ───────────────────────────────────────────
  /** @type {Set<(state: FhirCatalogLoadState) => void>} */
  const listeners = new Set();
  /** @type {FhirCatalogLoadState} */
  let state;

  /** @returns {FhirCatalogLoadState} */
  function readState() {
    const packages = initial.map(({ reference, loading, error }) => {
      const status = store.has(reference.name) ? 'loaded' : loading ? 'loading' : error ? 'failed' : 'waiting';
      return Object.freeze({ ...reference, status, ...(status === 'failed' ? { error } : {}) });
    });
    const some = status => packages.some(candidate => candidate.status === status);
    return Object.freeze({
      status: some('loading') ? 'loading' : some('failed') ? 'failed' : some('waiting') ? 'idle' : 'ready',
      packages: Object.freeze(packages)
    });
  }

  /** Bring the load state up to date and tell the subscribers. */
  function changed() {
    for (const pending of initial) {
      if (store.has(pending.reference.name)) pending.error = undefined;
    }
    const next = readState();
    if (!sameState(state, next)) state = next;
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch (error) {
        // a failing subscriber must not break the catalog
        console.error('A subscriber of the FHIR catalog failed.', error);
      }
    }
  }

  // ─── Loading ──────────────────────────────────────────────
  /** Attempts under way; none of these promises rejects. */
  const running = /** @type {Set<Promise<void>>} */ (new Set());

  function loadWithinTime({ reference, source }) {
    if (!loadTimeout) return source.load();
    const signal = AbortSignal.timeout(loadTimeout);
    return untilAborted(source.load(signal), signal, cause => new FhirPackageError(
      `${reference.name}@${reference.version}: the FHIR package was not loaded within ${loadTimeout} ms.`,
      { kind: 'timeout', packageName: reference.name, packageVersion: reference.version, cause }
    ));
  }

  /** Put a package into the store. Whatever order packages arrive in, the start list keeps precedence. */
  function add(index, addOptions) {
    const added = store.add(index, addOptions);
    store.prioritize(order);
    return added;
  }

  async function attempt(pending) {
    try {
      const index = await loadWithinTime(pending);
      // the application may have added the package itself meanwhile
      if (!store.has(pending.reference.name)) add(index, { source: pending.source.origin });
    } catch (error) {
      pending.error = error;
      try {
        onError?.(error, { ...pending.reference });
      } catch (failure) {
        console.error('The onError handler of the FHIR catalog failed.', failure);
      }
    }
    pending.loading = false;
    changed();
  }

  function start(packages) {
    for (const pending of packages) {
      pending.loading = true;
      pending.error = undefined;
      const run = attempt(pending).finally(() => running.delete(run));
      running.add(run);
    }
  }

  const cancelled = cause => new FhirPackageError('The FHIR catalog query was cancelled.', { kind: 'aborted', cause });

  /** Wait until no package is loading, but no longer than the caller does. */
  async function settled(signal) {
    if (signal?.aborted) throw cancelled(signal.reason);
    while (running.size) await untilAborted(Promise.all(running), signal, cancelled);
  }

  for (const pending of initial) {
    const index = pending.source.immediate();
    if (index) add(index, { source: pending.source.origin });
  }
  state = readState();
  start(initial.filter(({ reference, source }) => !store.has(reference.name) && (autoLoad || !source.remote)));
  state = readState();

  // ─── Release facts ────────────────────────────────────────
  /** The package held by the catalog that describes a FHIR release. */
  function findHeld(fhirVersion, corePackage) {
    return store.findIndex(index => (corePackage ? index.name === corePackage : describesFhirRelease(index))
      && sameRelease(index.fhirVersion || config.fhirVersion, fhirVersion));
  }

  return {
    fhirVersion: config.fhirVersion,
    kinds: Object.freeze([...catalogKinds]),

    ready: () => settled(),

    async search(query = {}, { signal, wait = true } = {}) {
      if (wait) await settled(signal);
      return store.search(query);
    },

    async get(url, { signal, wait = true } = {}) {
      if (wait) await settled(signal);
      return store.get(url);
    },

    listPackages() {
      return store.list();
    },

    getLoadState() {
      return state;
    },

    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('subscribe expects a function.');
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async retry() {
      const missing = initial.filter(({ reference, loading }) => !loading && !store.has(reference.name));
      if (missing.length) {
        start(missing);
        changed();
      }
      await settled();
      return state;
    },

    async getReleaseFacts(fhirVersion = config.fhirVersion, { signal } = {}) {
      const version = normalizeFhirVersion(fhirVersion);
      if (!version) {
        throw new FhirPackageError('getReleaseFacts expects a FHIR version such as "4.0.1" or "R4".', { kind: 'argument' });
      }
      await settled(signal);
      const release = FHIR_RELEASES.find(candidate => sameRelease(candidate.fhirVersion, version));
      const held = findHeld(version, release?.corePackage);
      if (held) return toReleaseFacts(held);

      let cause = initial.find(pending => pending.reference.name === release?.corePackage)?.error;
      const reserved = release && supplied({ name: release.corePackage });
      if (reserved && !cause) {
        try {
          return toReleaseFacts(await untilAborted(reserved.load(), signal, cancelled));
        } catch (error) {
          if (signal?.aborted) throw error;
          cause = error;
        }
      }
      const name = release && `${release.corePackage}@${release.fhirVersion}`;
      throw new FhirPackageError(
        `${name ? `The FHIR core package ${name}` : `A core package of FHIR ${version}`} is needed, but the catalog does not hold it.`
          + `${cause ? ` Loading it failed: ${cause.message}` : ''}`
          + `${name ? ` Load it with catalog.loadPackage('${name}').` : ''}`,
        { kind: 'missing-package', packageName: release?.corePackage, packageVersion: release?.fhirVersion, cause }
      );
    },

    addPackage(index, addOptions = {}) {
      const added = add(index, { kinds: addOptions.kinds, source: 'added' });
      changed();
      return added;
    },

    async loadPackage(reference, loadOptions = {}) {
      const parsed = parseReference(reference);
      if (typeof parsed.name !== 'string' || !parsed.name) {
        throw new FhirPackageError('loadPackage expects { name, version } or "name@version".', { kind: 'argument' });
      }
      const { kinds, signal } = loadOptions;
      const source = resolveSource(parsed);
      const index = await source.load(signal);
      const added = add(index, { kinds, source: source.origin });
      changed();
      return added;
    },

    removePackage(name) {
      const removed = store.remove(name);
      if (removed) changed();
      return removed;
    },

    getLoadErrors() {
      return state.packages
        .filter(candidate => candidate.status === 'failed')
        .map(({ name, version, error }) => ({ package: { name, version }, error: /** @type {Error} */ (error) }));
    }
  };
}

export { toFhirMappingData } from './mapping-data.js';
