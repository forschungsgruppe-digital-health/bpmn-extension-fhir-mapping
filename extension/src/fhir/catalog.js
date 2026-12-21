/**
 * The searchable FHIR catalog.
 *
 * @module fhir/catalog
 */

import { DEFAULT_MAPPING_CONFIG, createMappingConfig } from '../config/mapping-config.js';
import { FhirPackageError } from './FhirPackageError.js';
import { getBundledFhirIndexSync, hasBundledFhirIndex, loadBundledFhirIndex } from './bundled-index.js';
import { classifyResourceType, getModulesOfResourceType, resolveWorkflowPatterns } from './classification.js';
import { parseCrossVersionExtensionUrl } from './extensions.js';
import { isFhirPackageIndex } from './package.js';
import { loadFhirPackage } from './registry.js';
import { FHIR_RELEASES, getFhirReleaseLabel, normalizeFhirVersion } from './versions.js';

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

const ALL_KINDS = /** @type {FhirCatalogKind[]} */ (['resource', 'profile', 'extension']);
const KIND_ORDER = { resource: 0, profile: 1, extension: 2 };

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

/**
 * The version a package's FHIR version is shown as: the version of the
 * supported release it belongs to (`4.0.0` → `4.0.1`), otherwise unchanged.
 */
function releaseVersion(fhirVersion) {
  const label = getFhirReleaseLabel(fhirVersion);
  return FHIR_RELEASES.find(release => release.release === label)?.fhirVersion || fhirVersion;
}

function releaseKey(fhirVersion) {
  return getFhirReleaseLabel(fhirVersion) || fhirVersion || '';
}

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

function sameRelease(a, b) {
  if (a === b) return true;
  const left = getFhirReleaseLabel(a);
  return Boolean(left) && left === getFhirReleaseLabel(b);
}

function isWordStart(name, index) {
  if (index === 0) return true;
  const current = name[index];
  const previous = name[index - 1];
  return /[^A-Za-z0-9]/.test(previous) || (current !== current.toLowerCase() && previous === previous.toLowerCase());
}

/** Relevance of one search token for one record; 0 means no match. */
function scoreToken(record, token) {
  let score = 0;
  const inName = record.name.indexOf(token);
  if (inName === 0) score = record.name.length === token.length ? 100 : 80;
  else if (inName > 0) score = isWordStart(record.entry.name, inName) ? 65 : 50;

  if (score < 45 && record.type !== record.name) {
    const inType = record.type.indexOf(token);
    if (inType === 0) score = Math.max(score, record.type.length === token.length ? 45 : 40);
    else if (inType > 0) score = Math.max(score, 30);
  }
  if (score < 40 && record.title) {
    const inTitle = record.title.indexOf(token);
    if (inTitle === 0) score = Math.max(score, 40);
    else if (inTitle > 0) score = Math.max(score, 30);
  }
  if (score < 25 && record.url.includes(token)) score = Math.max(score, record.tail.includes(token) ? 25 : 15);
  if (score < 10 && record.description.includes(token)) score = 10;
  return score;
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
 *   from the `fdh-fhir-index` CLI or the Vite plugin. A configured package found here is not requested.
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
  const config = /** @type {FhirMappingConfig} */ (options.config === undefined
    ? DEFAULT_MAPPING_CONFIG
    : (Object.isFrozen(options.config) && Array.isArray(options.config.targetTypes) && Array.isArray(options.config.packages)
      ? options.config
      : createMappingConfig(/** @type {FhirMappingConfigOverrides} */ (options.config))));
  const catalogKinds = ALL_KINDS.filter(kind => config.kinds.includes(kind));

  /** @type {Map<string, { info: FhirCatalogPackage, index: FhirPackageIndex, kinds: FhirCatalogKind[], records: any[] }>} */
  const packages = new Map();
  /** Facts about resource types from every package seen, for inheritance. */
  const typeFacts = new Map();
  /** @type {Array<{ package: FhirPackageRef, error: Error }>} */
  const loadErrors = [];
  let visible = null;

  function isResourceType(type, fhirVersion) {
    return typeFacts.has(type) || getModulesOfResourceType(type, fhirVersion).length > 0;
  }

  /**
   * The resource type an entry is classified by, and the FHIR version to look
   * it up in. A profile inherits from its `type`; an extension from the single
   * resource type its contexts name. Cross-version content that stands in for
   * a resource type the model's release lacks (a profile on `Basic`, or an
   * extension on such a profile) is classified as that type in its own release.
   */
  function classifiedType(definition, fhirVersion) {
    const reference = parseCrossVersionExtensionUrl(definition.url);
    const foreign = reference && !isResourceType(reference.resourceType, fhirVersion)
      && getModulesOfResourceType(reference.resourceType, `${reference.sourceVersion}.0`).length > 0
      ? { type: reference.resourceType, fhirVersion: `${reference.sourceVersion}.0` }
      : undefined;
    if (definition.kind !== 'extension') {
      return definition.type === 'Basic' && foreign ? foreign : { type: definition.type, fhirVersion };
    }
    const roots = [...new Set((definition.contexts || []).map(context => context.split('.')[0]))]
      .filter(root => isResourceType(root, fhirVersion));
    if (foreign && roots.every(root => root === 'Basic')) return foreign;
    if (roots.length === 1) return { type: roots[0], fhirVersion };
    if (roots.length > 1 || !reference) return undefined;
    return isResourceType(reference.resourceType, fhirVersion)
      ? { type: reference.resourceType, fhirVersion }
      : undefined;
  }

  function toRecord(definition, index) {
    const fhirVersion = releaseVersion(definition.fhirVersion || index.fhirVersion || config.fhirVersion);
    const target = classifiedType(definition, fhirVersion);
    const type = target?.type;
    const facts = type && target.fhirVersion === fhirVersion ? typeFacts.get(type) : undefined;
    const classification = type
      ? classifyResourceType(type, target.fhirVersion, { category: definition.category || facts?.category })
      : {};
    const patterns = definition.workflowPatterns?.length
      ? definition.workflowPatterns
      : (definition.kind === 'resource' || !type ? [] : facts?.workflowPatterns || resolveWorkflowPatterns(type));

    /** @type {any} */
    const entry = { name: definition.name, type: definition.type, url: definition.url, kind: definition.kind };
    if (definition.title) entry.title = definition.title;
    if (definition.description) entry.description = definition.description;
    if (definition.baseDefinition) entry.baseDefinition = definition.baseDefinition;
    if (classification.level) {
      entry.level = classification.level;
      entry.levelSource = classification.levelSource;
    }
    if (classification.module) {
      entry.module = classification.module;
      entry.moduleId = classification.moduleId;
    }
    entry.workflowPattern = patterns[0] ?? null;
    if (patterns.length) entry.workflowPatterns = Object.freeze([...patterns]);
    if (definition.maturity) entry.maturity = definition.maturity;
    if (definition.standardsStatus) entry.standardsStatus = definition.standardsStatus;
    if (definition.category) entry.category = definition.category;
    if (definition.contexts) entry.contexts = Object.freeze([...definition.contexts]);
    entry.fhirVersion = fhirVersion;
    entry.package = Object.freeze({ name: index.name, version: index.version });
    Object.freeze(entry);

    return {
      entry,
      name: entry.name.toLowerCase(),
      type: entry.type.toLowerCase(),
      title: (entry.title || '').toLowerCase(),
      url: entry.url.toLowerCase(),
      tail: entry.url.slice(entry.url.lastIndexOf('/') + 1).toLowerCase(),
      description: (entry.description || '').toLowerCase(),
      patterns
    };
  }

  function build(stored) {
    stored.records = stored.index.definitions
      .filter(definition => stored.kinds.includes(definition.kind))
      .map(definition => toRecord(definition, stored.index));
    stored.info.entries = stored.records.length;
  }

  function rebuildInherited(except) {
    for (const stored of packages.values()) {
      if (stored !== except && stored.kinds.some(kind => kind !== 'resource')) build(stored);
    }
  }

  function add(index, { kinds, source = 'added' } = {}) {
    if (!isFhirPackageIndex(index)) {
      throw new TypeError('addPackage expects a FHIR package index, as returned by loadFhirPackage().');
    }
    if (kinds !== undefined && (!Array.isArray(kinds) || kinds.some(kind => !ALL_KINDS.includes(kind)))) {
      throw new TypeError(`kinds must be an array of ${ALL_KINDS.join(', ')}.`);
    }
    let learned = false;
    for (const definition of index.definitions) {
      if (definition.kind === 'resource' && !typeFacts.has(definition.type)) {
        typeFacts.set(definition.type, {
          category: definition.category,
          workflowPatterns: definition.workflowPatterns || []
        });
        learned = true;
      }
    }
    const stored = {
      info: /** @type {FhirCatalogPackage} */ ({
        name: index.name,
        version: index.version,
        fhirVersion: releaseVersion(index.fhirVersion || config.fhirVersion),
        entries: 0,
        source
      }),
      index,
      kinds: ALL_KINDS.filter(kind => (kinds || catalogKinds).includes(kind)),
      records: []
    };
    build(stored);
    packages.delete(index.name);
    packages.set(index.name, stored);
    if (learned) rebuildInherited(stored);
    visible = null;
    return { ...stored.info };
  }

  async function obtain(reference, { kinds, signal } = {}) {
    const wanted = kinds || catalogKinds;
    const provided = indexes.find(index => index?.name === reference.name
      && (reference.version === undefined || index.version === reference.version));
    if (provided) return { index: provided, source: 'added' };
    if (hasBundledFhirIndex(reference)) {
      return { index: await loadBundledFhirIndex(reference, { kinds: wanted }), source: 'bundled' };
    }
    const index = await loadFhirPackage({
      name: reference.name,
      version: reference.version,
      registry: config.registry,
      fetch: fetchImpl,
      signal
    });
    return { index, source: 'registry' };
  }

  // ─── Initial packages ─────────────────────────────────────
  const deferred = [];
  for (const reference of config.packages) {
    const immediate = indexes.find(index => index?.name === reference.name && index.version === reference.version)
      || getBundledFhirIndexSync(reference, catalogKinds);
    if (immediate) {
      add(immediate, { source: indexes.includes(immediate) ? 'added' : 'bundled' });
    } else if (autoLoad || hasBundledFhirIndex(reference)) {
      deferred.push(reference);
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
    if (isFhirPackageIndex(index) && !config.packages.some(reference => reference.name === index.name)) add(index);
  }

  /** A bundled index needs no network; a registry load gets a time limit. */
  function obtainInitial(reference) {
    if (!loadTimeout || hasBundledFhirIndex(reference)
      || indexes.some(index => index?.name === reference.name)) return obtain(reference);
    const signal = AbortSignal.timeout(loadTimeout);
    return untilAborted(obtain(reference, { signal }), signal, cause => new FhirPackageError(
      `${reference.name}@${reference.version}: the FHIR package was not loaded within ${loadTimeout} ms.`,
      { kind: 'timeout', packageName: reference.name, packageVersion: reference.version, cause }
    ));
  }

  const initial = deferred.length
    ? Promise.all(deferred.map(reference => obtainInitial(reference).then(
      result => ({ reference, result }),
      error => ({ reference, error })
    ))).then(outcomes => {
      // Add in configuration order, whatever order the loads finished in.
      for (const { reference, result, error } of outcomes) {
        if (result && !packages.has(result.index.name)) {
          add(result.index, { source: /** @type {any} */ (result.source) });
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
      const order = config.packages.map(reference => reference.name);
      const reordered = [...packages.entries()].sort(([a], [b]) => {
        const left = order.indexOf(a);
        const right = order.indexOf(b);
        return (left < 0 ? order.length : left) - (right < 0 ? order.length : right);
      });
      packages.clear();
      for (const [name, stored] of reordered) packages.set(name, stored);
      visible = null;
    })
    : Promise.resolve();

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
      const kinds = Array.isArray(query.kinds) ? new Set(query.kinds) : null;
      const levels = Array.isArray(query.levels) ? new Set(query.levels.map(Number)) : null;
      const patterns = Array.isArray(query.workflowPatterns) ? new Set(query.workflowPatterns) : null;
      const packageFilter = Array.isArray(query.packages) ? new Set(query.packages) : null;
      const fhirVersion = typeof query.fhirVersion === 'string' && query.fhirVersion.trim()
        ? normalizeFhirVersion(query.fhirVersion) || query.fhirVersion.trim()
        : null;
      const tokens = typeof query.text === 'string'
        ? query.text.toLowerCase().split(/\s+/).filter(Boolean)
        : [];

      const matches = [];
      for (const record of getVisible()) {
        const { entry } = record;
        if (kinds && !kinds.has(entry.kind)) continue;
        if (levels && !levels.has(entry.level)) continue;
        if (patterns && !(record.patterns.length
          ? record.patterns.some(pattern => patterns.has(pattern))
          : patterns.has('other'))) continue;
        if (fhirVersion && !sameRelease(entry.fhirVersion, fhirVersion)) continue;
        if (packageFilter && !packageFilter.has(entry.package.name)
          && !packageFilter.has(`${entry.package.name}@${entry.package.version}`)) continue;

        let score = 0;
        let matched = true;
        for (const token of tokens) {
          const tokenScore = scoreToken(record, token);
          if (!tokenScore) {
            matched = false;
            break;
          }
          score += tokenScore;
        }
        if (matched) matches.push({ record, score });
      }

      matches.sort((a, b) => b.score - a.score
        || KIND_ORDER[a.record.entry.kind] - KIND_ORDER[b.record.entry.kind]
        || (a.record.name < b.record.name ? -1 : a.record.name > b.record.name ? 1 : 0)
        || (a.record.url < b.record.url ? -1 : a.record.url > b.record.url ? 1 : 0));

      const limit = Number.isInteger(query.limit) && query.limit >= 0 ? query.limit : matches.length;
      return {
        entries: matches.slice(0, limit).map(match => match.record.entry),
        total: matches.length
      };
    },

    async get(url, { signal } = {}) {
      await waitForInitial(signal);
      if (typeof url !== 'string') return undefined;
      const canonical = url.split('|')[0].trim();
      const found = getVisible().filter(record => record.entry.url === canonical);
      return (found.find(record => sameRelease(record.entry.fhirVersion, config.fhirVersion)) || found[0])?.entry;
    },

    listPackages() {
      return [...packages.values()].map(stored => ({ ...stored.info }));
    },

    addPackage(index, addOptions = {}) {
      return add(index, { kinds: addOptions.kinds, source: 'added' });
    },

    async loadPackage(reference, loadOptions = {}) {
      const parsed = parseReference(reference);
      if (typeof parsed.name !== 'string' || !parsed.name) {
        throw new FhirPackageError('loadPackage expects { name, version } or "name@version".', { kind: 'argument' });
      }
      await initial;
      const { index, source } = await obtain(parsed, loadOptions);
      return add(index, { kinds: loadOptions.kinds, source: /** @type {any} */ (source) });
    },

    removePackage(name) {
      const removed = packages.delete(name);
      if (removed) visible = null;
      return removed;
    },

    getLoadErrors() {
      return loadErrors.map(issue => ({ package: { ...issue.package }, error: issue.error }));
    }
  };
}

export { toFhirMappingData } from './mapping-data.js';
