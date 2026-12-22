/**
 * The searchable FHIR catalog.
 *
 * @module fhir/catalog
 */

import { createMappingConfig } from '../config/mapping-config.js';
import { untilAborted } from './abort.js';
import { CATALOG_KINDS } from './catalog-search.js';
import { createCatalogStore } from './catalog-store.js';
import { FhirPackageError } from './FhirPackageError.js';
import { assertFhirPackageIndex } from './package.js';
import { createSourceResolver, isIndexReference, registrySource, suppliedSource } from './package-sources.js';
import { createFhirReleaseFacts, getPackageType, isFhirCoreIndex } from './release-facts.js';
import {
  SUPPORTED_FHIR_VERSIONS,
  getFhirRelease,
  getFhirReleaseLabel,
  getFhirVersionOfCorePackage,
  isSameFhirRelease,
  normalizeFhirVersion,
  normalizeFhirVersions
} from './versions.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirCatalogFacets} FhirCatalogFacets */
/** @typedef {import('../core/types.js').FhirCatalogLoadState} FhirCatalogLoadState */
/** @typedef {import('../core/types.js').FhirCatalogLookupOptions} FhirCatalogLookupOptions */
/** @typedef {import('../core/types.js').FhirCatalogMatch} FhirCatalogMatch */
/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../core/types.js').FhirPackageCache} FhirPackageCache */
/** @typedef {import('../core/types.js').FhirPackageRef} FhirPackageRef */
/** @typedef {import('../core/types.js').FhirReleaseFacts} FhirReleaseFacts */
/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./package-sources.js').FhirPackageIndexReference} FhirPackageIndexReference */
/** @typedef {import('./package-sources.js').ResolvedPackageSource} ResolvedPackageSource */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('./catalog-store.js').FhirCatalogPackage} FhirCatalogPackage */

/**
 * The catalog returned by {@link createFhirCatalog}: every member of the
 * `FhirCatalog` contract plus package management.
 *
 * @typedef {object} FhirPackageCatalog - A `FhirCatalog` whose packages and FHIR versions can change at runtime.
 * @property {string} fhirVersion - The first active FHIR version: the default for new mappings and the export.
 * @property {ReadonlyArray<string>} fhirVersions - The active FHIR versions, normalised.
 * @property {(fhirVersions: ReadonlyArray<string>) => Promise<FhirCatalogLoadState>} setFhirVersions
 *   Activates these FHIR versions and deactivates all others. Takes effect at
 *   once; the promise resolves when the packages of the active versions are
 *   loaded or have failed. A newly activated version loads its core package and
 *   the supplied packages written for it. Packages stay loaded when their
 *   version is deactivated; only their entries are hidden. Rejects with a
 *   `TypeError`, and changes nothing, for a value that names no FHIR version and
 *   for a release the catalog knows no package for.
 * @property {ReadonlyArray<FhirCatalogKind>} kinds - Entry kinds the catalog holds.
 * @property {(query?: FhirCatalogQuery, options?: FhirCatalogLookupOptions) => Promise<{ entries: FhirCatalogMatch[], total: number }>} search
 *   Finds entries, one result per canonical URL whatever number of FHIR
 *   versions defines it. Waits while packages of the versions searched are
 *   loading, at most until `signal` aborts (the promise then rejects with a
 *   `FhirPackageError` of kind `aborted`); `wait: false` answers at once from
 *   the packages that are there. `total` counts the results before `limit`.
 * @property {(query?: FhirCatalogQuery, options?: FhirCatalogLookupOptions) => Promise<FhirCatalogFacets>} facets
 *   The values the content can be filtered by, with the number of results for
 *   each. `query` and `options` as for `search`; `limit` has no effect.
 * @property {(url: string, options?: FhirCatalogLookupOptions & { fhirVersions?: ReadonlyArray<string> }) => Promise<FhirCatalogEntry | undefined>} get
 *   Looks up one entry by canonical URL; a `|version` suffix is ignored. The
 *   first FHIR version that defines the URL answers: of `fhirVersions`, else of
 *   the active ones.
 * @property {() => FhirCatalogPackage[]} listPackages
 *   Lists the packages the catalog holds, including those of FHIR versions
 *   that are not active: by FHIR version and, within one, in precedence order.
 * @property {() => Promise<void>} ready
 *   Resolves when no package of an active FHIR version is loading any more; never rejects.
 * @property {() => FhirCatalogLoadState} getLoadState
 *   The current load state; the same frozen object until it changes.
 * @property {(listener: (state: FhirCatalogLoadState) => void) => () => void} subscribe
 *   Reports every change of the load state, of the active FHIR versions and of
 *   the package list. Returns the function that ends the subscription.
 * @property {() => Promise<FhirCatalogLoadState>} retry
 *   Loads the packages of the active FHIR versions that failed or were not
 *   requested yet. Never rejects; resolves with the load state after the attempt.
 * @property {(fhirVersion?: string, options?: { signal?: AbortSignal }) => Promise<FhirReleaseFacts>} getReleaseFacts
 *   What the core package of a FHIR release says about its types; see
 *   {@link createFhirReleaseFacts}. The release does not have to be active.
 *   Rejects with kind `missing-package` when neither the catalog nor the
 *   supplied indexes hold that core package.
 * @property {(type: string, options?: { fhirVersion?: string, signal?: AbortSignal }) => Promise<FhirTypeFacts | undefined>} getTypeFacts
 *   What the packages of a FHIR release — by default the first active one — say
 *   about a type. The core package answers first, then the other packages the
 *   catalog holds for the release, which can define resource types of their
 *   own. `undefined` when none of them defines the type.
 * @property {(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[] }) => FhirCatalogPackage} addPackage
 *   Adds a package index that is at hand, replacing a package of the same name.
 * @property {(reference: { name: string, version?: string } | string, options?: { kinds?: FhirCatalogKind[], signal?: AbortSignal }) => Promise<FhirCatalogPackage>} loadPackage
 *   Loads a package from the supplied indexes, the cache or the registry and
 *   adds it. When it is written for a FHIR version that is not active, its
 *   entries show once that version is activated.
 * @property {(name: string) => boolean} removePackage
 *   Removes a package; `true` when it was present.
 * @property {() => Array<{ package: FhirPackageRef, error: Error }>} getLoadErrors
 *   The packages with the status `failed`, with their errors.
 * @category FHIR catalog
 */

/**
 * A package the catalog loads on its own.
 *
 * @typedef {object} TrackedPackage
 * @property {FhirPackageRef} reference - Package name and version as configured.
 * @property {string | undefined} fhirVersion - FHIR version as far as it is known before the package is loaded.
 * @property {ResolvedPackageSource} source - Where the package comes from.
 * @property {Promise<void> | undefined} run - The attempt under way; does not reject.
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

/**
 * Default time limit for loading one package. The core packages of three
 * releases are 36 MB and load side by side; this is enough at 1 Mbit/s.
 */
const DEFAULT_LOAD_TIMEOUT = 300000;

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

/** The first status that applies to a set of packages. */
function summarize(packages) {
  const some = status => packages.some(candidate => candidate.status === status);
  return some('loading') ? 'loading' : some('failed') ? 'failed' : some('waiting') ? 'idle' : 'ready';
}

/** Whether two lists of plain objects say the same. */
function sameItems(a, b) {
  return a.length === b.length && a.every((item, position) => {
    const other = b[position];
    const keys = Object.keys(item);
    return keys.length === Object.keys(other).length && keys.every(key => item[key] === other[key]);
  });
}

function sameState(a, b) {
  return a.status === b.status && sameItems(a.versions, b.versions) && sameItems(a.packages, b.packages);
}

/**
 * Create a FHIR catalog for a configuration.
 *
 * The extension contains no FHIR content. The catalog loads the packages of
 * the configuration — by default the core package of FHIR R4 — as soon as it is
 * created, scans them, and offers every resource type, profile and extension
 * it finds, as far as the configuration's `kinds` include it. Nothing else has
 * to be called: `search()`, `facets()` and `get()` wait for the packages,
 * `getLoadState()` and `subscribe()` tell a user interface how far they are.
 *
 * ## Where packages come from
 *
 * 1. `indexes` — indexes the application supplies, created at build time with
 *    the Vite plugin or `fdh-fhir-index`. A package found there is not
 *    requested. Supplied packages that are not configured are added, too,
 *    unless they are written for a FHIR version that is not active; those are
 *    kept ready for `setFhirVersions()`, `loadPackage()` and `getReleaseFacts()`.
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
 * ## Several FHIR versions
 *
 * A catalog can offer several FHIR versions at once: `fhirVersions` of the
 * configuration names the active ones, `setFhirVersions()` changes them at
 * runtime. Everything derived from the packages is kept apart per release, so
 * it does not depend on which others are loaded, nor on the order. A URL that
 * several releases define is one search result; its `releases` have the
 * definition of each.
 *
 * ## Several packages
 *
 * When two packages define the same canonical URL for the same FHIR release,
 * the catalog shows the definition of the package that comes first: the core
 * package, then the configured packages in configuration order, the supplied
 * ones, and the others by name. A core package that is listed in `packages`
 * keeps the place it has there.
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
 *   packages; exceeding it is a failure of kind `timeout`. Default 300000; `0` waits without limit.
 * @returns {FhirPackageCatalog} The catalog.
 * @throws {TypeError} When the configuration is malformed.
 * @throws {FhirPackageError} Of kind `format` when a supplied index is damaged or was created
 *   by another version of this extension.
 * @example
 * ```js
 * import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';
 *
 * // loads and scans the core packages of R4 and R5
 * const catalog = createFhirCatalog({ config: { fhirVersions: ['R4', 'R5'] } });
 * const { entries } = await catalog.search({
 *   text: 'request',
 *   workflowPatterns: ['request'],
 *   limit: 20
 * });
 * entries[0].releases.map(entry => entry.fhirVersion);       // ['4.0.1', '5.0.0']
 *
 * // what the content can be filtered by
 * const { categories } = await catalog.facets();
 *
 * // profiles of an implementation guide, next to the core packages
 * await catalog.loadPackage('de.basisprofil.r4@1.5.0');
 * ```
 * @category FHIR catalog
 */
export function createFhirCatalog(options = {}) {
  const { autoLoad = true, onError } = options;
  const loadTimeout = Number.isFinite(options.loadTimeout) && options.loadTimeout >= 0
    ? options.loadTimeout
    : DEFAULT_LOAD_TIMEOUT;
  const config = createMappingConfig(options.config);
  const indexes = resolveIndexes(options.indexes);
  const catalogKinds = Object.freeze(CATALOG_KINDS.filter(kind => config.kinds.includes(kind)));

  /** The active FHIR versions, the default first. */
  let active = config.fhirVersions;

  const suppliedNames = indexes.map(index => index.name).filter(name => !getFhirVersionOfCorePackage(name));
  const store = createCatalogStore({
    fhirVersion: config.fhirVersion,
    kinds: catalogKinds,
    order: [...config.packages.map(reference => reference.name), ...suppliedNames]
  });
  const supplied = suppliedSource(indexes);
  // The one place that decides where a package comes from.
  const resolveSource = createSourceResolver([
    supplied,
    registrySource({ registry: config.registry, fetch: options.fetch, cache: options.cache })
  ]);

  // ─── Packages the catalog loads on its own ────────────────
  /** @type {TrackedPackage[]} */
  const tracked = [];

  const suppliedVersion = index => index?.fhirVersion || getFhirVersionOfCorePackage(index?.name);
  const isOneOf = (fhirVersion, versions) => versions.some(version => isSameFhirRelease(version, fhirVersion));
  /** The FHIR version of a tracked package; `undefined` as long as nobody knows. */
  const versionOf = ({ reference, fhirVersion }) => store.find(reference.name)?.fhirVersion ?? fhirVersion;
  /** Whether a tracked package may contribute to these FHIR versions. */
  const concerns = (pkg, versions) => versionOf(pkg) === undefined || isOneOf(versionOf(pkg), versions);

  /** Track what the active FHIR versions need: configured packages, core packages, supplied packages. */
  function trackPackages() {
    const references = [
      ...config.packages,
      ...active.map(getFhirRelease).filter(Boolean)
        .map(release => ({ name: release.corePackage, version: release.fhirVersion })),
      ...indexes.filter(index => !suppliedVersion(index) || isOneOf(suppliedVersion(index), active))
    ];
    for (const { name, version } of references) {
      if (tracked.some(pkg => pkg.reference.name === name)) continue;
      const known = suppliedVersion(indexes.find(index => index.name === name)) || getFhirVersionOfCorePackage(name);
      tracked.push({
        reference: { name, version },
        fhirVersion: normalizeFhirVersion(known),
        source: resolveSource({ name, version }),
        run: undefined,
        error: undefined
      });
    }
  }

  // ─── Load state ───────────────────────────────────────────
  /** @type {Set<(state: FhirCatalogLoadState) => void>} */
  const listeners = new Set();
  /** @type {FhirCatalogLoadState} */
  let state;

  function readPackageState(pkg) {
    const status = store.find(pkg.reference.name) ? 'loaded' : pkg.run ? 'loading' : pkg.error ? 'failed' : 'waiting';
    const fhirVersion = versionOf(pkg);
    return Object.freeze({
      ...pkg.reference,
      ...(fhirVersion && { fhirVersion }),
      status,
      ...(status === 'failed' && { error: pkg.error })
    });
  }

  /** Every FHIR version that can be active: those of the release table, then what the packages bring. */
  function listVersions() {
    const versions = [
      ...SUPPORTED_FHIR_VERSIONS,
      ...[...active, ...store.list().map(pkg => pkg.fhirVersion), ...indexes.map(suppliedVersion)]
        .map(normalizeFhirVersion).filter(Boolean).sort()
    ];
    return normalizeFhirVersions(versions);
  }

  /** @returns {FhirCatalogLoadState} */
  function readState() {
    const packages = tracked.map(readPackageState);
    const versions = listVersions().map(fhirVersion => {
      const own = packages.filter(pkg => isSameFhirRelease(pkg.fhirVersion, fhirVersion));
      const status = summarize(own);
      const release = getFhirReleaseLabel(fhirVersion);
      const core = getFhirRelease(fhirVersion)?.corePackage;
      return Object.freeze({
        fhirVersion,
        ...(release && { release }),
        active: isOneOf(fhirVersion, active),
        status: status === 'ready' && core && !store.find(core) ? 'idle' : status
      });
    });
    const shown = packages.filter(pkg => !pkg.fhirVersion || isOneOf(pkg.fhirVersion, active));
    return Object.freeze({
      status: summarize(shown),
      versions: Object.freeze(versions),
      packages: Object.freeze(shown)
    });
  }

  /** Bring the load state up to date and tell the subscribers. */
  function changed() {
    for (const pkg of tracked) {
      if (store.find(pkg.reference.name)) pkg.error = undefined;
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
  function loadWithinTime({ reference, source }) {
    if (!loadTimeout) return source.load();
    const signal = AbortSignal.timeout(loadTimeout);
    return untilAborted(source.load(signal), signal, cause => new FhirPackageError(
      `${reference.name}@${reference.version}: the FHIR package was not loaded within ${loadTimeout} ms.`,
      { kind: 'timeout', packageName: reference.name, packageVersion: reference.version, cause }
    ));
  }

  async function attempt(pkg) {
    try {
      const index = await loadWithinTime(pkg);
      // the application may have added the package itself meanwhile
      if (!store.find(pkg.reference.name)) store.add(index, { source: pkg.source.origin });
    } catch (error) {
      pkg.error = error;
      try {
        onError?.(error, { ...pkg.reference });
      } catch (failure) {
        console.error('The onError handler of the FHIR catalog failed.', failure);
      }
    }
    pkg.run = undefined;
    changed();
  }

  /** Bring packages into the store: at once when the index is at hand, otherwise by loading it. */
  function start(packages, { remote }) {
    for (const pkg of packages) {
      if (pkg.run || store.find(pkg.reference.name)) continue;
      const index = pkg.source.immediate();
      if (index) {
        store.add(index, { source: pkg.source.origin });
      } else if (remote || !pkg.source.remote) {
        pkg.error = undefined;
        pkg.run = attempt(pkg);
      }
    }
  }

  const cancelled = cause => new FhirPackageError('The FHIR catalog query was cancelled.', { kind: 'aborted', cause });

  /** Wait until no package of these FHIR versions is loading, but no longer than the caller does. */
  async function settled(signal, versions) {
    if (signal?.aborted) throw cancelled(signal.reason);
    for (;;) {
      const runs = tracked.filter(pkg => pkg.run && concerns(pkg, versions || active)).map(pkg => pkg.run);
      if (!runs.length) return;
      await untilAborted(Promise.all(runs), signal, cancelled);
    }
  }

  trackPackages();
  start(tracked, { remote: autoLoad });
  state = readState();

  // ─── Release facts ────────────────────────────────────────
  /** The package held by the catalog that describes a FHIR release. */
  function findHeld(fhirVersion, corePackage) {
    return store.findIndex(index => (corePackage ? index.name === corePackage : isFhirCoreIndex(index))
      && isSameFhirRelease(index.fhirVersion || config.fhirVersion, fhirVersion));
  }

  function assertVersion(fhirVersion, caller) {
    const version = normalizeFhirVersion(fhirVersion);
    if (!version) {
      throw new FhirPackageError(`${caller} expects a FHIR version such as "4.0.1" or "R4".`, { kind: 'argument' });
    }
    return version;
  }

  async function getReleaseFacts(fhirVersion = active[0], { signal } = {}) {
    const version = assertVersion(fhirVersion, 'getReleaseFacts');
    await settled(signal, [version]);
    const release = getFhirRelease(version);
    const held = findHeld(version, release?.corePackage);
    if (held) return toReleaseFacts(held);

    let cause = tracked.find(pkg => pkg.reference.name === release?.corePackage)?.error;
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
  }

  return {
    get fhirVersion() {
      return active[0];
    },

    get fhirVersions() {
      return active;
    },

    kinds: catalogKinds,

    async setFhirVersions(fhirVersions) {
      const next = normalizeFhirVersions(fhirVersions);
      const known = listVersions();
      const unknown = next.find(version => !isOneOf(version, known));
      if (unknown) {
        throw new TypeError(`No FHIR core package is known for FHIR ${unknown}, and the catalog holds no package for it. Load one first.`);
      }
      const added = next.filter(version => !isOneOf(version, active));
      active = Object.freeze(next);
      trackPackages();
      // Only what the new versions need; a failure elsewhere waits for retry().
      if (added.length) start(tracked.filter(pkg => concerns(pkg, added)), { remote: autoLoad });
      changed();
      await settled();
      return state;
    },

    ready: () => settled(),

    async search(query = {}, { signal, wait = true } = {}) {
      const versions = query.fhirVersions ?? active;
      if (wait) await settled(signal, query.fhirVersions);
      return store.search(query, versions);
    },

    async facets(query = {}, { signal, wait = true } = {}) {
      const named = (query.fhirVersions ?? []).map(normalizeFhirVersion).filter(Boolean);
      const versions = normalizeFhirVersions([...active, ...named]);
      if (wait) await settled(signal, versions);
      return store.facets(query, versions);
    },

    async get(url, { fhirVersions, signal, wait = true } = {}) {
      if (wait) await settled(signal, fhirVersions);
      return store.get(url, fhirVersions ?? active);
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
      start(tracked.filter(pkg => concerns(pkg, active)), { remote: true });
      changed();
      await settled();
      return state;
    },

    getReleaseFacts,

    async getTypeFacts(type, { fhirVersion = active[0], signal } = {}) {
      const version = assertVersion(fhirVersion, 'getTypeFacts');
      const core = await getReleaseFacts(version, { signal }).catch(error => {
        if (error.kind !== 'missing-package') throw error;
        return undefined;
      });
      const known = core?.getType(type);
      if (known) return known;
      const index = store.findDefining(type, version);
      return index && getPackageType(index, type);
    },

    addPackage(index, addOptions = {}) {
      const added = store.add(index, { kinds: addOptions.kinds, source: 'added' });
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
      const added = store.add(index, { kinds, source: source.origin });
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
