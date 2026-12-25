/**
 * Loading FHIR packages from an npm-style FHIR package registry.
 *
 * The default registry is `https://packages2.fhir.org/packages`. It redirects
 * package downloads to `https://packages-cdn.fhir.org`, so a content security
 * policy has to allow both hosts (`connect-src`). Any registry that answers
 * `GET {registry}/{name}` with an npm-style version listing and
 * `GET {registry}/{name}/{version}` with the package tarball works, for
 * example `https://packages.fhir.org` or a private registry. The public ones
 * send CORS headers that allow a browser `fetch` without a proxy, as long as
 * the request carries no custom headers — which is why this module sends none.
 *
 * @module fhir/registry
 */

import { DEFAULT_MAPPING_CONFIG } from '../config/mapping-config.js';
import { createAbortError, isTimeout, untilAborted } from './abort.js';
import { FhirPackageError, isFhirPackageError } from './FhirPackageError.js';
import { canVerifyChecksum, getPublishedChecksum, readVerifiedArchive } from './integrity.js';
import { getPackageCacheKey, isPackageCache, readCachedIndex, writeCachedIndex } from './package-cache.js';
import { DEFAULT_PACKAGE_LIMITS, readFhirPackageArchive } from './package.js';
import { isPackageName, isPackageVersion, readRegistryUrl } from './package-reference.js';

/** @typedef {import('../core/types.js').FhirPackageCache} FhirPackageCache */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */

/**
 * The registry used when none is configured: `https://packages2.fhir.org/packages`.
 *
 * @type {string}
 * @category FHIR packages
 */
export const DEFAULT_FHIR_REGISTRY = DEFAULT_MAPPING_CONFIG.registry;

/**
 * Well-known FHIR package registries, as values for the `registry` option.
 *
 * @type {Readonly<Record<'fhir'|'simplifier'|'fhir2', string>>}
 * @category FHIR packages
 */
export const FHIR_REGISTRIES = Object.freeze({
  /** The registry operated by Firely; its core package of R4 is 12 MB instead of 4.5 MB. */
  fhir: 'https://packages.fhir.org',
  /** The same service under its Simplifier name. */
  simplifier: 'https://packages.simplifier.net',
  /** HL7's own registry, the default. Package names are case-sensitive here. */
  fhir2: 'https://packages2.fhir.org/packages'
});

const EXACT_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;

/** Pause before the first retry in milliseconds; it doubles with every further one. */
const RETRY_DELAY = 500;

/**
 * A download several callers wait for. It is cancelled when the last of them
 * has given up.
 *
 * @typedef {object} SharedDownload
 * @property {Promise<FhirPackageIndex>} promise - The result.
 * @property {AbortController} controller - Cancels the download.
 * @property {number} waiting - Number of callers that still wait.
 */

/** Indexes loaded with the global `fetch`; shared by all catalogs of the page. */
let memory = /** @type {Map<string, FhirPackageIndex>} */ (new Map());
/** Downloads with the global `fetch` that are under way. */
let downloads = /** @type {Map<string, SharedDownload>} */ (new Map());
/**
 * Downloads with a caller's `fetch` that are under way, by the cache the
 * caller passed: who shares the cache may share the download.
 *
 * @type {WeakMap<FhirPackageCache, Map<string, SharedDownload>>}
 */
const downloadsByCache = new WeakMap();
/** Keys known to be in a cache, so that they are not written again. */
const stored = /** @type {WeakMap<FhirPackageCache, Set<string>>} */ (new WeakMap());

function argumentError(message, details) {
  return new FhirPackageError(message, { kind: 'argument', ...details });
}

function resolveRegistry(registry = DEFAULT_FHIR_REGISTRY) {
  const { url, problem } = readRegistryUrl(registry);
  if (url === undefined) throw argumentError(problem);
  return url;
}

function assertName(name) {
  if (!isPackageName(name)) {
    throw argumentError('name must be a FHIR package name such as "hl7.fhir.r4.core".');
  }
}

/** Whether a caller brings a `fetch` of its own, which may send credentials. */
function isOwnFetch(fetchImpl) {
  return Boolean(fetchImpl) && fetchImpl !== globalThis.fetch;
}

/**
 * The function that performs a request. The global `fetch` is told to send no
 * credentials: what it loads is shared between catalogs and kept in the cache,
 * so it must not depend on who is signed in.
 */
function resolveFetch(fetchImpl) {
  if (isOwnFetch(fetchImpl)) {
    if (typeof fetchImpl !== 'function') throw argumentError('fetch must be a function.');
    return (url, init) => fetchImpl(url, init);
  }
  if (typeof globalThis.fetch !== 'function') {
    throw new FhirPackageError('No fetch implementation is available; pass one as "fetch".', { kind: 'unsupported' });
  }
  return (url, init) => globalThis.fetch(url, { ...init, credentials: 'omit' });
}

function cancelled(reason, details) {
  return createAbortError('The FHIR package request', reason, details);
}

/**
 * The error of a request that was ended by the caller's signal, or by a time
 * limit or signal of the caller's own `fetch`.
 *
 * @param {any} cause - What the request, or reading its answer, was rejected with.
 * @param {AbortSignal | undefined} signal - Signal of the caller.
 * @param {{ url: string, packageName: string, packageVersion?: string }} details - The request.
 * @returns {FhirPackageError | undefined} The error; `undefined` when the request failed for another reason.
 */
function findAbortError(cause, signal, details) {
  const own = isTimeout(cause) || (!signal?.aborted && cause?.name === 'AbortError');
  if (!own && !signal?.aborted) return undefined;
  return createAbortError(
    `The request to the FHIR package registry ${new URL(details.url).host}`, own ? cause : signal?.reason, details
  );
}

async function request(url, { fetchImpl, signal, packageName, packageVersion }) {
  const details = { packageName, packageVersion, url };
  if (signal?.aborted) throw cancelled(signal.reason, details);
  let response;
  try {
    response = await fetchImpl(url, { signal, redirect: 'follow' });
  } catch (cause) {
    throw findAbortError(cause, signal, details)
      || new FhirPackageError(`The FHIR package registry ${new URL(url).host} could not be reached.`, { kind: 'network', ...details, cause });
  }
  if (!response.ok) {
    const label = packageVersion ? `${packageName}@${packageVersion}` : packageName;
    const host = new URL(url).host;
    throw response.status === 404
      ? new FhirPackageError(`The FHIR package registry ${host} does not know ${label}.`, { kind: 'not-found', status: 404, ...details })
      : new FhirPackageError(`The FHIR package registry ${host} returned HTTP ${response.status} for ${label}.`, { kind: 'http', status: response.status, ...details });
  }
  return response;
}

/** Numeric parts and pre-release tag; `2.0` and `2` count as `2.0.0`. */
function parseVersion(version) {
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/.exec(version);
  if (!match) return null;
  return { numbers: [Number(match[1]), Number(match[2] || 0), Number(match[3] || 0)], pre: match[4] };
}

/**
 * Compare two package versions by semantic-version precedence. Missing minor
 * and patch numbers count as `0`; versions that do not start with a number
 * (`current`) sort before all others.
 *
 * @param {string} a - First version.
 * @param {string} b - Second version.
 * @returns {number} Negative when `a` is older, positive when newer, `0` when equal.
 * @category FHIR packages
 */
export function compareFhirPackageVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return left ? 1 : right ? -1 : (a < b ? -1 : a > b ? 1 : 0);
  for (let index = 0; index < 3; index += 1) {
    if (left.numbers[index] !== right.numbers[index]) return left.numbers[index] - right.numbers[index];
  }
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  const leftParts = left.pre.split('.');
  const rightParts = right.pre.split('.');
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const x = leftParts[index];
    const y = rightParts[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const numeric = /^\d+$/.test(x) && /^\d+$/.test(y);
    return numeric ? Number(x) - Number(y) : (x < y ? -1 : 1);
  }
  return 0;
}

/**
 * One published version of a FHIR package, as listed by a registry.
 *
 * @typedef {object} FhirPackageVersionInfo - Entry of a registry's version listing.
 * @property {string} version - Package version.
 * @property {string} [fhirVersion] - FHIR version as the registry states it (`R4` or `4.0.1`, depending on the registry).
 * @property {string} [description] - Description of that version.
 * @property {boolean} prerelease - `true` for versions with a pre-release tag such as `-ballot`.
 * @category FHIR packages
 */

/**
 * List the published versions of a FHIR package, newest first.
 *
 * @param {object} options - Request.
 * @param {string} options.name - Package name, for example `hl7.fhir.uv.extensions.r4`.
 * @param {string} [options.registry] - Registry base URL; {@link DEFAULT_FHIR_REGISTRY} when omitted.
 * @param {typeof fetch} [options.fetch] - Fetch implementation; the global `fetch` when omitted.
 * @param {AbortSignal} [options.signal] - Cancels the request.
 * @returns {Promise<{ name: string, latest?: string, versions: FhirPackageVersionInfo[] }>}
 *   The versions and the registry's `latest` tag.
 * @throws {FhirPackageError} `not-found`, `network`, `http`, `aborted`, `timeout`, `format` or `argument`.
 * @category FHIR packages
 */
export async function listFhirPackageVersions({ name, registry, fetch: fetchImpl, signal } = {}) {
  return describeListing(name, await fetchListing({ name, registry, fetch: fetchImpl, signal }));
}

/**
 * Whether an answer that is not valid JSON is the beginning of a listing, or
 * nothing at all. A connection that is lost is not always an error: an answer
 * without a stated length ends where the connection ends.
 */
function isCutOff(text) {
  return /^\s*(?:\{|$)/.test(text);
}

/**
 * Request the version listing of a package as the registry states it.
 *
 * @param {object} options - Request, as for {@link listFhirPackageVersions}.
 * @returns {Promise<{ published: Record<string, any>, latest: unknown }>} The entries by version and the `latest` tag.
 */
async function fetchListing({ name, registry, fetch: fetchImpl, signal }) {
  assertName(name);
  const url = `${resolveRegistry(registry)}/${encodeURIComponent(name)}`;
  const details = { packageName: name, url };
  const incomplete = cause => new FhirPackageError(
    `The version listing of ${name} could not be read completely from ${new URL(url).host}.`, { kind: 'network', ...details, cause }
  );
  const response = await request(url, { fetchImpl: resolveFetch(fetchImpl), signal, packageName: name });
  let text;
  try {
    text = await response.text();
  } catch (cause) {
    throw findAbortError(cause, signal, details) || incomplete(cause);
  }
  let listing;
  try {
    listing = JSON.parse(text);
  } catch (cause) {
    if (isCutOff(text)) throw incomplete(cause);
    throw new FhirPackageError(`The registry returned an unreadable version listing for ${name}.`, { kind: 'format', ...details, cause });
  }
  const published = listing?.versions && typeof listing.versions === 'object' ? listing.versions : null;
  if (!published) {
    throw new FhirPackageError(`The registry returned an unreadable version listing for ${name}.`, { kind: 'format', ...details });
  }
  return { published, latest: listing['dist-tags']?.latest };
}

/** The versions of a listing, newest first. */
function describeListing(name, { published, latest }) {
  const versions = Object.keys(published)
    // a key that cannot be part of a package URL is not a version
    .filter(isPackageVersion)
    .sort((a, b) => compareFhirPackageVersions(b, a))
    .map(version => {
      /** @type {FhirPackageVersionInfo} */
      const info = { version, prerelease: Boolean(parseVersion(version)?.pre) };
      const entry = published[version] || {};
      if (typeof entry.fhirVersion === 'string') info.fhirVersion = entry.fhirVersion;
      if (typeof entry.description === 'string') info.description = entry.description;
      return info;
    });
  return { name, ...(typeof latest === 'string' ? { latest } : {}), versions };
}

/**
 * Resolve a version request to a published version.
 *
 * - an exact version (`4.0.1`, `1.2.0-ballot`) is returned as is, without a request;
 * - any other text that equals a published version (`2.0`, `current`) selects that version;
 * - `latest` or no version selects the newest stable version — registries
 *   disagree about their `latest` tag and may point it at a ballot;
 * - a wildcard (`5.4.x`, `5.x`) selects the newest matching stable version.
 *
 * With `includePrerelease`, pre-release versions take part.
 *
 * @param {object} options - Request.
 * @param {string} options.name - Package name.
 * @param {string} [options.version] - Version, `latest` or a wildcard such as `5.4.x`.
 * @param {boolean} [options.includePrerelease] - Also consider pre-release versions.
 * @param {string} [options.registry] - Registry base URL.
 * @param {typeof fetch} [options.fetch] - Fetch implementation.
 * @param {AbortSignal} [options.signal] - Cancels the request.
 * @returns {Promise<string>} The resolved version.
 * @throws {FhirPackageError} `not-found` when no published version matches; otherwise as {@link listFhirPackageVersions}.
 * @category FHIR packages
 */
export async function resolveFhirPackageVersion(options = {}) {
  return (await resolveVersion(options)).version;
}

/**
 * Resolve a version request and keep the listing that was needed for it.
 *
 * @param {object} options - Request, as for {@link resolveFhirPackageVersion}.
 * @returns {Promise<{ version: string, published?: Record<string, any> }>} The version, and the
 *   registry's entries by version when the listing was requested.
 */
async function resolveVersion(options) {
  const { name, version = 'latest', includePrerelease = false } = options;
  assertName(name);
  if (!isPackageVersion(version)) {
    throw argumentError('version must be a package version, "latest" or a wildcard such as "5.4.x".', { packageName: name });
  }
  if (EXACT_VERSION_PATTERN.test(version)) return { version };

  const listing = await fetchListing(options);
  const { published } = listing;
  const { versions } = describeListing(name, listing);
  if (versions.some(info => info.version === version)) return { version, published };
  const prefix = version === 'latest' ? '' : version.replace(/(?:\.[xX*])+$|^[xX*]$/, '');
  const matches = versions.filter(info => (includePrerelease || !info.prerelease)
    && (!prefix || info.version === prefix || info.version.startsWith(`${prefix}.`)));
  const match = matches[0] || (version === 'latest' ? versions[0] : undefined);
  if (!match) {
    throw new FhirPackageError(`No published version of ${name} matches "${version}".`, {
      kind: 'not-found', packageName: name, packageVersion: version
    });
  }
  return { version: match.version, published };
}

/**
 * Tarball URL of a package version on a registry.
 *
 * @param {string} name - Package name.
 * @param {string} version - Exact package version.
 * @param {string} [registry] - Registry base URL; {@link DEFAULT_FHIR_REGISTRY} when omitted.
 * @returns {string} The URL `{registry}/{name}/{version}`.
 * @throws {FhirPackageError} `argument` for a malformed name, version or registry.
 * @category FHIR packages
 */
export function getFhirPackageUrl(name, version, registry) {
  assertName(name);
  if (!isPackageVersion(version)) {
    throw argumentError('version must be a package version such as "4.0.1".', { packageName: name });
  }
  return `${resolveRegistry(registry)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
}

/**
 * Whether trying again can help: the registry was unreachable, overloaded or
 * slow. An archive that does not match its checksum is not tried again by
 * itself; the caller decides.
 */
function isTransient(error) {
  return isFhirPackageError(error, 'network')
    || (isFhirPackageError(error, 'http') && (error.status >= 500 || error.status === 408 || error.status === 429));
}

/** Wait before a retry; ends at once, without an error, when `signal` aborts. */
function pause(milliseconds, signal) {
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve(undefined);
    };
    const timer = setTimeout(done, milliseconds);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** Repeat an action that failed for a transient reason. */
async function withRetries(action, retries, signal) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      if (attempt >= retries || signal?.aborted || !isTransient(error)) throw error;
      await pause(RETRY_DELAY * 2 ** attempt, signal);
    }
  }
}

/**
 * The checksum the registry states for a package version, from the listing
 * that resolved the version or from a request of its own.
 *
 * A registry that has no listing, or none that says anything about the
 * version, states no checksum. One that cannot be reached, or whose listing
 * does not arrive completely, may state one, so that failure is not taken for
 * an answer.
 */
async function findChecksum({ name, version, registry, fetch: fetchImpl, published }, signal) {
  // Without `crypto.subtle` (a page served over plain http) nothing could be compared.
  if (!canVerifyChecksum()) return undefined;
  let entries = published;
  if (!entries) {
    try {
      ({ published: entries } = await fetchListing({ name, registry, fetch: fetchImpl, signal }));
    } catch (error) {
      const none = isFhirPackageError(error, 'not-found') || isFhirPackageError(error, 'format')
        || (isFhirPackageError(error, 'http') && !isTransient(error));
      if (!none) throw error;
      return undefined;
    }
  }
  return getPublishedChecksum(Object.hasOwn(entries, version) ? entries[version]?.dist : undefined);
}

/**
 * Fetch, verify and scan one package version.
 *
 * @param {object} options - The package version, the registry, the caller's `fetch`, the size
 *   guards, and `stated`: where the checksum of the registry is kept between attempts.
 * @param {AbortSignal | undefined} signal - Cancels the download.
 */
async function download({ name, version, registry, fetch: ownFetch, published, stated, limits }, signal) {
  const url = getFhirPackageUrl(name, version, registry);
  if (!stated.asked) {
    stated.checksum = await findChecksum({ name, version, registry, fetch: ownFetch, published }, signal);
    stated.asked = true;
  }
  const { checksum } = stated;
  const response = await request(url, { fetchImpl: resolveFetch(ownFetch), signal, packageName: name, packageVersion: version });
  try {
    // With a checksum, nothing of the archive is unpacked before its bytes are known to match.
    const archive = checksum
      ? await readVerifiedArchive(response, checksum, { maxBytes: limits.maxBytes ?? DEFAULT_PACKAGE_LIMITS.maxBytes, signal })
      : response;
    const index = await readFhirPackageArchive(archive, { ...limits, name, version, signal });
    // The registry does not choose the identity of what was asked for: a
    // catalog replaces the package of that name.
    if (index.name.toLowerCase() !== name.toLowerCase() || index.version !== version) {
      throw new FhirPackageError(
        `The archive contains ${index.name}@${index.version}, not the requested package.`,
        { kind: 'format' }
      );
    }
    return index;
  } catch (error) {
    if (error?.name === 'FhirPackageError') {
      error.packageName ??= name;
      error.packageVersion ??= version;
      error.url ??= url;
      if (error.kind !== 'argument') error.message = `${name}@${version}: ${error.message}`;
    }
    throw error;
  }
}

/**
 * Wait for a download that others may wait for, too. Each caller has its own
 * `signal`: aborting it ends the waiting of that caller only.
 *
 * @param {Map<string, SharedDownload>} pending - Downloads under way.
 * @param {string} key - Key of the package version.
 * @param {(signal: AbortSignal) => Promise<FhirPackageIndex>} start - Starts the download when none is under way.
 * @param {AbortSignal | undefined} signal - Signal of this caller.
 * @param {object} details - Package the errors relate to.
 * @returns {Promise<FhirPackageIndex>} The index.
 */
async function joinDownload(pending, key, start, signal, details) {
  if (signal?.aborted) throw cancelled(signal.reason, details);
  let shared = pending.get(key);
  if (!shared) {
    const controller = new AbortController();
    shared = { promise: start(controller.signal), controller, waiting: 0 };
    pending.set(key, shared);
  }
  shared.waiting += 1;
  try {
    return await untilAborted(shared.promise, signal, reason => cancelled(reason, details));
  } finally {
    shared.waiting -= 1;
    if (!shared.waiting) {
      if (pending.get(key) === shared) pending.delete(key);
      shared.controller.abort(); // no effect on a download that is finished
    }
  }
}

function resolveCache(cache) {
  if (cache === undefined || cache === false || isPackageCache(cache)) return cache;
  throw argumentError('cache must be an object with get and set, or false.');
}

/**
 * Load a FHIR package from a registry and return its compact index.
 *
 * The tarball is fetched, unpacked in memory (gzip via `DecompressionStream`,
 * tar in plain JavaScript) and reduced to the resource types, profiles and
 * extensions it defines and the structure of its types; see
 * {@link readFhirPackageArchive}. Works in browsers and in Node.js 22 without
 * dependencies. Package content is treated as data: only JSON is parsed.
 *
 * ## Integrity
 *
 * Before a download, the version listing of the registry is asked for the
 * checksum of the package version (`dist.integrity`, otherwise `dist.shasum`),
 * unless the listing was requested anyway to resolve the version. When the
 * registry states one, the archive is read completely and compared before
 * anything of it is unpacked; an archive that differs is rejected with
 * `kind: 'integrity'`. A registry without a listing, or without a checksum for
 * the version, states none: the archive is then unpacked while it arrives,
 * guarded by the size limits only. A listing that cannot be reached or does not
 * arrive completely fails the load with `kind: 'network'`, because it may state
 * one. The archive is used without the comparison also where the runtime has no
 * `crypto.subtle` (a page served over plain http); the listing is not
 * requested there. The checksum tells a damaged or exchanged download from the
 * file the registry describes. It comes from the same registry as the file, so
 * it does not prove who published the package.
 *
 * ## Sharing and caching
 *
 * | `fetch` | `cache` | Behaviour |
 * |---|---|---|
 * | global | omitted | The index is kept in memory for all callers of the page |
 * | global | a cache | The same, and the cache is read first and filled afterwards |
 * | own | omitted | Nothing is shared or kept: an own `fetch` may load with credentials |
 * | own | a cache | Only this cache is used; callers with the same cache share a download |
 * | any | `false` | Nothing is shared or kept |
 *
 * Callers that share get one download for concurrent calls, each with its own
 * `signal`; the download is cancelled when the last of them has given up. The
 * global `fetch` sends no credentials.
 *
 * @param {object} options - Request.
 * @param {string} options.name - Package name, for example `de.basisprofil.r4`.
 * @param {string} [options.version] - Exact version, `latest` or a wildcard; `latest` when omitted
 *   (see {@link resolveFhirPackageVersion}). Only an exact version can be answered from a cache without a request.
 * @param {boolean} [options.includePrerelease] - Whether `latest` and wildcards also consider pre-release versions.
 * @param {string} [options.registry] - Registry base URL; {@link DEFAULT_FHIR_REGISTRY} when omitted.
 * @param {typeof fetch} [options.fetch] - Fetch implementation; the global `fetch` when omitted.
 * @param {FhirPackageCache | false} [options.cache] - Persistent cache, or `false`; see above.
 * @param {number} [options.retries] - How often to try again when the registry cannot be reached
 *   or answers with a server error; the pauses double from half a second. Default `0`.
 * @param {AbortSignal} [options.signal] - Cancels the download and the unpacking. There is no
 *   built-in timeout, because a package can be many megabytes; pass `AbortSignal.timeout(ms)` to
 *   set one (reported as `kind: 'timeout'`).
 * @param {number} [options.maxBytes] - Download size guard (default 64 MiB). An archive that is
 *   compared with a checksum is held in memory up to this size.
 * @param {number} [options.maxUnpackedBytes] - Unpacked size guard (default 512 MiB).
 * @param {number} [options.maxFileBytes] - Size guard for one file (default 32 MiB).
 * @returns {Promise<FhirPackageIndex>} The package index with all kinds of definitions, deeply frozen.
 * @throws {FhirPackageError} With `kind` `not-found`, `network`, `http`, `aborted`,
 *   `timeout`, `too-large`, `integrity`, `format`, `argument` or `unsupported`.
 * @example
 * ```js
 * import { loadFhirPackage } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';
 *
 * const index = await loadFhirPackage({ name: 'hl7.fhir.uv.extensions.r4', version: '5.4.x' });
 * console.log(index.version, index.definitions.length);
 * ```
 * @category FHIR packages
 */
export async function loadFhirPackage(options = {}) {
  const { name, signal, retries = 0 } = options;
  assertName(name);
  const registry = resolveRegistry(options.registry);
  const cache = resolveCache(options.cache);
  resolveFetch(options.fetch); // fails early without a usable fetch
  const own = isOwnFetch(options.fetch);
  /** What a caller waits for ends with its signal, even when an own `fetch` ignores it. */
  const whileWanted = (promise, details) => untilAborted(promise, signal, reason => cancelled(reason, details));
  const { version, published } = await whileWanted(
    withRetries(() => resolveVersion({ ...options, registry }), retries, signal),
    { packageName: name }
  );
  const details = { packageName: name, packageVersion: version };
  const { maxBytes, maxUnpackedBytes, maxFileBytes } = options;
  const start = downloadSignal => {
    // The registry is asked for its checksum once, however often the download is tried.
    const stated = { asked: false, checksum: undefined };
    return withRetries(
      () => download({
        name, version, registry, fetch: options.fetch, published, stated, limits: { maxBytes, maxUnpackedBytes, maxFileBytes }
      }, downloadSignal),
      retries, downloadSignal
    );
  };
  if (cache === false || (own && !cache)) return whileWanted(start(signal), details);

  const key = getPackageCacheKey({ registry, name, version });
  const held = own ? undefined : memory;
  const keep = index => {
    held?.set(key, index);
    if (cache && !stored.get(cache)?.has(key)) {
      setStored(cache, key, true);
      writeCachedIndex(cache, key, index);
    }
    return index;
  };

  if (!held?.has(key) && cache) {
    const cached = await whileWanted(readCachedIndex(cache, key, { name, version }), details);
    setStored(cache, key, Boolean(cached));
    if (cached) return keep(cached);
  }
  // Asked for after the wait: another caller may have finished meanwhile.
  const found = held?.get(key);
  if (found) return keep(found);

  let pending = downloads;
  if (own) {
    pending = downloadsByCache.get(/** @type {FhirPackageCache} */ (cache)) || new Map();
    downloadsByCache.set(/** @type {FhirPackageCache} */ (cache), pending);
  }
  // The result is kept before the download counts as finished, so that no call falls in between.
  return keep(await joinDownload(pending, key, downloadSignal => start(downloadSignal).then(keep), signal, details));
}

/** Note whether a cache holds a key. */
function setStored(cache, key, value) {
  const keys = stored.get(cache) || new Set();
  stored.set(cache, keys);
  if (value) keys.add(key);
  else keys.delete(key);
}

/**
 * Forget the packages kept in memory by {@link loadFhirPackage}. Persistent
 * caches are not touched. Downloads under way go on, but new calls do not join them.
 *
 * @returns {void}
 * @category FHIR packages
 */
export function clearFhirPackageCache() {
  memory = new Map();
  downloads = new Map();
}
