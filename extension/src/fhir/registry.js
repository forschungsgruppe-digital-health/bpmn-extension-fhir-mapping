/**
 * Loading FHIR packages from an npm-style FHIR package registry.
 *
 * The default registry is `https://packages.fhir.org` (the same service as
 * `https://packages.simplifier.net`). Any registry that answers
 * `GET {registry}/{name}` with an npm-style version listing and
 * `GET {registry}/{name}/{version}` with the package tarball works, for
 * example `https://packages2.fhir.org/packages` or a private registry. All of
 * these send CORS headers that allow a browser `fetch` without a proxy, as
 * long as the request carries no custom headers — which is why this module
 * sends none.
 *
 * @module fhir/registry
 */

import { DEFAULT_MAPPING_CONFIG } from '../config/mapping-config.js';
import { FhirPackageError } from './FhirPackageError.js';
import { readFhirPackageArchive } from './package.js';

/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */

/**
 * The registry used when none is configured: `https://packages.fhir.org`.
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
  /** HL7's primary registry, operated by Firely. */
  fhir: 'https://packages.fhir.org',
  /** The same service under its Simplifier name. */
  simplifier: 'https://packages.simplifier.net',
  /** HL7's secondary registry; smaller R4 core tarball, also serves `latest`. */
  fhir2: 'https://packages2.fhir.org/packages'
});

const PACKAGE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+_-]*$/;
const EXACT_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;

/** @type {Map<string, FhirPackageIndex>} */
const cache = new Map();
/** @type {Map<string, Promise<FhirPackageIndex>>} */
const pending = new Map();

function argumentError(message, details) {
  return new FhirPackageError(message, { kind: 'argument', ...details });
}

function resolveRegistry(registry = DEFAULT_FHIR_REGISTRY) {
  let url;
  try {
    url = new URL(registry);
  } catch {
    url = null;
  }
  if (typeof registry !== 'string' || !url || !['http:', 'https:'].includes(url.protocol)) {
    throw argumentError('registry must be an http(s) URL.');
  }
  // Package paths are appended to the base, so it must end with its path.
  if (url.search || url.hash || url.username || url.password) {
    throw argumentError('registry must be a base URL without query, fragment or credentials.');
  }
  return url.origin + url.pathname.replace(/\/+$/, '');
}

function assertName(name) {
  if (typeof name !== 'string' || !PACKAGE_NAME_PATTERN.test(name)) {
    throw argumentError('name must be a FHIR package name such as "hl7.fhir.r4.core".');
  }
}

function resolveFetch(fetchImpl) {
  const resolved = fetchImpl || globalThis.fetch;
  if (typeof resolved !== 'function') {
    throw new FhirPackageError('No fetch implementation is available; pass one as "fetch".', { kind: 'unsupported' });
  }
  return resolved;
}

async function request(url, { fetchImpl, signal, packageName, packageVersion }) {
  const details = { packageName, packageVersion, url };
  if (signal?.aborted) {
    throw signal.reason?.name === 'TimeoutError'
      ? new FhirPackageError('The FHIR package request timed out.', { kind: 'timeout', ...details, cause: signal.reason })
      : new FhirPackageError('The FHIR package request was cancelled.', { kind: 'aborted', ...details, cause: signal.reason });
  }
  let response;
  try {
    response = await fetchImpl(url, { signal, redirect: 'follow' });
  } catch (cause) {
    const host = new URL(url).host;
    // AbortSignal.timeout() aborts with a TimeoutError as reason.
    const timedOut = cause?.name === 'TimeoutError' || signal?.reason?.name === 'TimeoutError';
    if (!timedOut && (signal?.aborted || cause?.name === 'AbortError')) {
      throw new FhirPackageError('The FHIR package request was cancelled.', { kind: 'aborted', ...details, cause });
    }
    if (timedOut) {
      throw new FhirPackageError(`The FHIR package registry ${host} did not respond in time.`, { kind: 'timeout', ...details, cause });
    }
    throw new FhirPackageError(`The FHIR package registry ${host} could not be reached.`, { kind: 'network', ...details, cause });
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
 * @throws {FhirPackageError} `not-found`, `network`, `http`, `aborted`, `format` or `argument`.
 * @category FHIR packages
 */
export async function listFhirPackageVersions({ name, registry, fetch: fetchImpl, signal } = {}) {
  assertName(name);
  const url = `${resolveRegistry(registry)}/${encodeURIComponent(name)}`;
  const response = await request(url, { fetchImpl: resolveFetch(fetchImpl), signal, packageName: name });
  let listing;
  try {
    listing = await response.json();
  } catch (cause) {
    throw new FhirPackageError(`The registry returned an unreadable version listing for ${name}.`, {
      kind: signal?.aborted ? 'aborted' : 'format', packageName: name, url, cause
    });
  }
  const published = listing?.versions && typeof listing.versions === 'object' ? listing.versions : null;
  if (!published) {
    throw new FhirPackageError(`The registry returned an unreadable version listing for ${name}.`, {
      kind: 'format', packageName: name, url
    });
  }
  const versions = Object.keys(published)
    // a key that cannot be part of a package URL is not a version
    .filter(version => VERSION_PATTERN.test(version))
    .sort((a, b) => compareFhirPackageVersions(b, a))
    .map(version => {
      /** @type {FhirPackageVersionInfo} */
      const info = { version, prerelease: Boolean(parseVersion(version)?.pre) };
      const entry = published[version] || {};
      if (typeof entry.fhirVersion === 'string') info.fhirVersion = entry.fhirVersion;
      if (typeof entry.description === 'string') info.description = entry.description;
      return info;
    });
  const latest = listing['dist-tags']?.latest;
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
  const { name, version = 'latest', includePrerelease = false } = options;
  assertName(name);
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
    throw argumentError('version must be a package version, "latest" or a wildcard such as "5.4.x".', { packageName: name });
  }
  if (EXACT_VERSION_PATTERN.test(version)) return version;

  const { versions } = await listFhirPackageVersions(options);
  if (versions.some(info => info.version === version)) return version;
  const prefix = version === 'latest' ? '' : version.replace(/(?:\.[xX*])+$|^[xX*]$/, '');
  const matches = versions.filter(info => (includePrerelease || !info.prerelease)
    && (!prefix || info.version === prefix || info.version.startsWith(`${prefix}.`)));
  const match = matches[0] || (version === 'latest' ? versions[0] : undefined);
  if (!match) {
    throw new FhirPackageError(`No published version of ${name} matches "${version}".`, {
      kind: 'not-found', packageName: name, packageVersion: version
    });
  }
  return match.version;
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
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
    throw argumentError('version must be a package version such as "4.0.1".', { packageName: name });
  }
  return `${resolveRegistry(registry)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
}

function cacheKey(registry, name, version, kinds, descriptionLength) {
  return [registry, name, version, (kinds || []).join('+'), descriptionLength ?? ''].join('|');
}

/**
 * Load a FHIR package from a registry and return its compact index.
 *
 * The tarball is fetched, unpacked in memory (gzip via `DecompressionStream`,
 * tar in plain JavaScript) and reduced to the resource types, profiles and
 * extensions it defines; see {@link readFhirPackageArchive}. Works in browsers
 * and in Node.js 22 without dependencies. Package content is treated as data:
 * only JSON is parsed.
 *
 * Successful results are cached in memory per registry, package, version and
 * options; {@link clearFhirPackageCache} empties the cache. Concurrent calls
 * for the same package share one download unless a `signal` is passed.
 *
 * @param {object} options - Request.
 * @param {string} options.name - Package name, for example `de.basisprofil.r4`.
 * @param {string} [options.version] - Exact version, `latest` or a wildcard; `latest` when omitted
 *   (see {@link resolveFhirPackageVersion}).
 * @param {string} [options.registry] - Registry base URL; {@link DEFAULT_FHIR_REGISTRY} when omitted.
 * @param {FhirCatalogKind[]} [options.kinds] - Kinds to keep; all three when omitted.
 * @param {typeof fetch} [options.fetch] - Fetch implementation; the global `fetch` when omitted.
 * @param {AbortSignal} [options.signal] - Cancels the download and the unpacking. There is no
 *   built-in timeout, because a package can be many megabytes; pass `AbortSignal.timeout(ms)` to
 *   set one (reported as `kind: 'timeout'`).
 * @param {boolean} [options.cache] - `false` bypasses the in-memory cache.
 * @param {number} [options.maxBytes] - Download size guard (default 64 MiB).
 * @param {number} [options.maxUnpackedBytes] - Unpacked size guard (default 512 MiB).
 * @param {number} [options.maxFileBytes] - Size guard for one file (default 32 MiB).
 * @param {number} [options.descriptionLength] - Maximum length of kept descriptions.
 * @returns {Promise<FhirPackageIndex>} The package index. Treat it as read-only; it may be shared through the cache.
 * @throws {FhirPackageError} With `kind` `not-found`, `network`, `http`, `aborted`,
 *   `timeout`, `too-large`, `format`, `argument` or `unsupported`.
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
  const { name, signal, kinds, descriptionLength } = options;
  assertName(name);
  const registry = resolveRegistry(options.registry);
  const fetchImpl = resolveFetch(options.fetch);
  const version = await resolveFhirPackageVersion({ ...options, registry, fetch: fetchImpl });
  const key = cacheKey(registry, name, version, kinds, descriptionLength);
  const useCache = options.cache !== false;
  if (useCache && cache.has(key)) return /** @type {FhirPackageIndex} */ (cache.get(key));
  if (useCache && !signal && pending.has(key)) return /** @type {Promise<FhirPackageIndex>} */ (pending.get(key));

  const load = (async () => {
    const url = getFhirPackageUrl(name, version, registry);
    const response = await request(url, { fetchImpl, signal, packageName: name, packageVersion: version });
    try {
      const index = await readFhirPackageArchive(response, {
        kinds,
        descriptionLength,
        name,
        version,
        signal,
        maxBytes: options.maxBytes,
        maxUnpackedBytes: options.maxUnpackedBytes,
        maxFileBytes: options.maxFileBytes
      });
      // The registry does not choose the identity of what was asked for: a
      // catalog replaces the package of that name.
      if (index.name.toLowerCase() !== name.toLowerCase() || index.version !== version) {
        throw new FhirPackageError(
          `The archive contains ${index.name}@${index.version}, not the requested package.`,
          { kind: 'format' }
        );
      }
      if (useCache) cache.set(key, index);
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
  })();

  if (!useCache || signal) return load;
  pending.set(key, load);
  try {
    return await load;
  } finally {
    pending.delete(key);
  }
}

/**
 * Empty the in-memory cache of {@link loadFhirPackage}.
 *
 * @returns {void}
 * @category FHIR packages
 */
export function clearFhirPackageCache() {
  cache.clear();
  pending.clear();
}
