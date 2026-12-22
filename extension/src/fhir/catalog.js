/**
 * The searchable FHIR catalog.
 *
 * @module fhir/catalog
 */

import { DEFAULT_MAPPING_CONFIG, createMappingConfig } from '../config/mapping-config.js';
import { FhirPackageError } from './FhirPackageError.js';
import { CATALOG_KINDS, createCatalogStore } from './catalog-store.js';
import { isFhirPackageIndex } from './package.js';
import { bundledSource, createSourceResolver, providedSource, registrySource } from './package-sources.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../core/types.js').FhirPackageRef} FhirPackageRef */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirDefinition} FhirDefinition */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */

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
 * @property {'module'|'category-fallback'} [levelSource] - How `level` was
 *   determined: from the entry's specification module, or — for resource types
 *   that no module lists — from the resource-list category.
 * @property {string} [moduleId] - Identifier of `module`, for example `workflow`.
 * @property {string} [category] - Resource-list category of the resource type, for example `Clinical.Diagnostics`.
 * @property {Array<'definition'|'request'|'event'>} [workflowPatterns] - All
 *   workflow patterns; `workflowPattern` is the first. `Task` has `['request', 'event']`.
 * @property {string} [standardsStatus] - Standards status, for example `normative` or `trial-use`.
 * @property {string[]} [contexts] - For an extension: the element paths it may be used on.
 * @category FHIR catalog
 */

/**
 * A package of a catalog.
 *
 * @typedef {object} FhirCatalogPackage - Entry of `listPackages()`.
 * @property {string} name - Package name.
 * @property {string} version - Package version.
 * @property {string} fhirVersion - FHIR version of the package.
 * @property {number} [entries] - Number of catalog entries the package contributes.
 * @property {'bundled'|'registry'|'added'} [source] - Where the package came from.
 * @category FHIR catalog
 */

/**
 * The catalog returned by {@link createFhirCatalog}: the `FhirCatalog`
 * contract plus package management.
 *
 * @typedef {object} FhirPackageCatalog - A `FhirCatalog` whose packages can change at runtime.
 * @property {string} fhirVersion - FHIR version the catalog was created for.
 * @property {ReadonlyArray<FhirCatalogKind>} kinds - Entry kinds the catalog holds.
 * @property {(query?: FhirCatalogQuery, options?: { signal?: AbortSignal }) => Promise<{ entries: FhirCatalogEntryWithDetails[], total: number }>} search
 *   Finds entries; waits for the initial packages, at most until `signal` aborts
 *   (the promise then rejects with a `FhirPackageError` of kind `aborted`).
 *   `total` counts the matches before `limit`.
 * @property {(url: string, options?: { signal?: AbortSignal }) => Promise<FhirCatalogEntryWithDetails | undefined>} get
 *   Looks up one entry by canonical URL; a `|version` suffix is ignored. When
 *   packages of several FHIR releases define the URL, the definition of the
 *   catalog's own release is preferred.
 * @property {() => FhirCatalogPackage[]} listPackages
 *   Lists the packages loaded so far, in loading order.
 * @property {() => Promise<void>} ready
 *   Resolves when the initial packages are loaded or have failed; never rejects.
 * @property {(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[] }) => FhirCatalogPackage} addPackage
 *   Adds an already loaded package index, replacing a package of the same name.
 * @property {(reference: FhirPackageRef | string, options?: { kinds?: FhirCatalogKind[], signal?: AbortSignal }) => Promise<FhirCatalogPackage>} loadPackage
 *   Loads a package from the bundled indexes or the registry and adds it.
 * @property {(name: string) => boolean} removePackage
 *   Removes a package; `true` when it was present.
 * @property {() => Array<{ package: FhirPackageRef, error: Error }>} getLoadErrors
 *   The initial packages that could not be loaded.
 * @category FHIR catalog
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

/** Default time limit for one initial package load from the registry. */
const DEFAULT_LOAD_TIMEOUT = 60000;

/** Settle with `promise`, or reject as soon as `signal` aborts. */
function untilAborted(promise, signal, createError) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(createError(signal.reason));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** The configuration as given when it is already resolved, otherwise resolved from overrides. */
function resolveConfig(config) {
  if (config === undefined) return DEFAULT_MAPPING_CONFIG;
  return /** @type {FhirMappingConfig} */ (
    Object.isFrozen(config) && Array.isArray(config.targetTypes) && Array.isArray(config.packages)
      ? config
      : createMappingConfig(/** @type {FhirMappingConfigOverrides} */ (config)));
}

/**
 * Create a FHIR catalog for a configuration.
 *
 * The catalog starts from the packages of the configuration. A FHIR core
 * package of R4, R4B or R5 comes from the bundled offline index, so the
 * default configuration needs no network at all; R4 resource types are even
 * available synchronously. Any other configured package is fetched from the
 * configured registry in the background (disable with `autoLoad: false`);
 * `search()` and `get()` wait for these initial packages, and a package that
 * fails to load — or does not arrive within `loadTimeout` — is reported by
 * `getLoadErrors()` instead of breaking the catalog. Further packages — implementation guides with profiles, extension
 * packs — are added at runtime with `loadPackage()` or `addPackage()`.
 *
 * When two packages of the same FHIR release define the same canonical URL,
 * the catalog shows the definition of the package that comes first:
 * configured packages in configuration order, then the others in the order
 * they were added. Definitions of different FHIR releases stay apart (the core
 * resource types have the same URL in every release); `search()` separates
 * them with `fhirVersion`, and `get()` prefers the catalog's own release.
 *
 * The configuration's `kinds` decide which entries the catalog holds:
 * `['resource']` by default, optionally `profile` and `extension`.
 *
 * To offer another FHIR version, create another catalog:
 * `createFhirCatalog({ config: { fhirVersion: '5.0.0' } })`.
 *
 * @param {object} [options] - Options.
 * @param {FhirMappingConfig | FhirMappingConfigOverrides} [options.config] - Resolved
 *   configuration or overrides for `createMappingConfig()`; the defaults (FHIR R4) when omitted.
 * @param {typeof fetch} [options.fetch] - Fetch implementation for registry requests; the global `fetch` when omitted.
 * @param {boolean} [options.autoLoad] - `false` keeps the catalog from requesting
 *   configured packages that have no bundled index. Default `true`.
 * @param {FhirPackageIndex[]} [options.indexes] - Pre-built package indexes, for example
 *   from the `fdh-fhir-index` CLI or the Vite plugin. A configured package found here in the
 *   configured version is not requested; an index of another version does not stand in for it.
 *   Indexes of packages that are not configured are added as well.
 * @param {(error: Error, reference: FhirPackageRef) => void} [options.onError] - Called
 *   when an initial package fails to load.
 * @param {number} [options.loadTimeout] - Time limit in milliseconds for one initial
 *   package load from the registry; a package that exceeds it is reported as a load
 *   error of kind `timeout`. Default 60000; `0` waits without limit.
 * @returns {FhirPackageCatalog} The catalog.
 * @throws {TypeError} When the configuration is malformed.
 * @example
 * ```js
 * import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';
 *
 * const catalog = createFhirCatalog();                       // FHIR R4, offline
 * const { entries } = await catalog.search({
 *   text: 'request',
 *   workflowPatterns: ['request'],
 *   levels: [4],
 *   limit: 20
 * });
 *
 * // Profiles from an implementation guide
 * const withProfiles = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
 * await withProfiles.loadPackage('de.basisprofil.r4@1.5.0');
 * ```
 * @category FHIR catalog
 */
export function createFhirCatalog(options = {}) {
  const { fetch: fetchImpl, autoLoad = true, indexes = [], onError } = options;
  const loadTimeout = Number.isFinite(options.loadTimeout) && options.loadTimeout >= 0
    ? options.loadTimeout
    : DEFAULT_LOAD_TIMEOUT;
  const config = resolveConfig(options.config);
  const catalogKinds = CATALOG_KINDS.filter(kind => config.kinds.includes(kind));

  const store = createCatalogStore({ fhirVersion: config.fhirVersion, kinds: catalogKinds });
  // The one place that decides where a package comes from.
  const resolveSource = createSourceResolver([
    providedSource(indexes),
    bundledSource(),
    registrySource({ registry: config.registry, fetch: fetchImpl })
  ]);
  /** @type {Array<{ package: FhirPackageRef, error: Error }>} */
  const loadErrors = [];

  // ─── Initial packages ─────────────────────────────────────
  const deferred = [];
  for (const reference of config.packages) {
    const source = resolveSource(reference, catalogKinds);
    const immediate = source.immediate();
    if (immediate) {
      store.add(immediate, { source: source.origin });
    } else if (autoLoad || !source.remote) {
      deferred.push({ reference, source });
    } else {
      loadErrors.push({
        package: { ...reference },
        error: new FhirPackageError(
          `${reference.name}@${reference.version} has no bundled index and autoLoad is disabled.`,
          { kind: 'unsupported', packageName: reference.name, packageVersion: reference.version }
        )
      });
    }
  }
  for (const index of indexes) {
    if (isFhirPackageIndex(index) && !config.packages.some(reference => reference.name === index.name)) store.add(index);
  }

  /** A load that needs the network gets a time limit; everything else is at hand. */
  function loadInitial({ reference, source }) {
    if (!loadTimeout || !source.remote) return source.load();
    const signal = AbortSignal.timeout(loadTimeout);
    return untilAborted(source.load(signal), signal, cause => new FhirPackageError(
      `${reference.name}@${reference.version}: the FHIR package was not loaded within ${loadTimeout} ms.`,
      { kind: 'timeout', packageName: reference.name, packageVersion: reference.version, cause }
    ));
  }

  const initial = deferred.length
    ? Promise.all(deferred.map(pending => loadInitial(pending).then(
      index => ({ ...pending, index }),
      error => ({ ...pending, error })
    ))).then(outcomes => {
      // Add in configuration order, whatever order the loads finished in.
      for (const { reference, source, index, error } of outcomes) {
        if (index && !store.has(index.name)) {
          store.add(index, { source: source.origin });
        } else if (error) {
          loadErrors.push({ package: { ...reference }, error });
          try {
            onError?.(error, { ...reference });
          } catch {
            // a failing error handler must not break the catalog
          }
        }
      }
      // Configured packages keep precedence over packages added meanwhile.
      store.prioritize(config.packages.map(reference => reference.name));
    })
    : Promise.resolve();

  /** Wait for the initial packages, but no longer than the caller does. */
  function waitForInitial(signal) {
    return untilAborted(initial, signal, cause => new FhirPackageError(
      'The FHIR catalog query was cancelled.', { kind: 'aborted', cause }
    ));
  }

  return {
    fhirVersion: config.fhirVersion,
    kinds: Object.freeze([...catalogKinds]),

    async ready() {
      await initial;
    },

    async search(query = {}, { signal } = {}) {
      await waitForInitial(signal);
      return store.search(query);
    },

    async get(url, { signal } = {}) {
      await waitForInitial(signal);
      return store.get(url);
    },

    listPackages() {
      return store.list();
    },

    addPackage(index, addOptions = {}) {
      return store.add(index, { kinds: addOptions.kinds, source: 'added' });
    },

    async loadPackage(reference, loadOptions = {}) {
      const parsed = parseReference(reference);
      if (typeof parsed.name !== 'string' || !parsed.name) {
        throw new FhirPackageError('loadPackage expects { name, version } or "name@version".', { kind: 'argument' });
      }
      await initial;
      const { kinds, signal } = loadOptions;
      const source = resolveSource(parsed, kinds || catalogKinds);
      const index = await source.load(signal);
      return store.add(index, { kinds, source: source.origin });
    },

    removePackage(name) {
      return store.remove(name);
    },

    getLoadErrors() {
      return loadErrors.map(issue => ({ package: { ...issue.package }, error: issue.error }));
    }
  };
}

export { toFhirMappingData } from './mapping-data.js';
