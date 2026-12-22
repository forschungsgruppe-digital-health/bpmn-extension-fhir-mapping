/**
 * Where the catalog gets a package from.
 *
 * A source looks at a package reference and either answers for it or passes.
 * The catalog asks its sources in order — the indexes the application
 * supplies, then the registry — and the first one that answers decides
 * everything the loading policy needs to know: whether the index is at hand
 * right away, how to load it, and whether loading it needs a request to the
 * registry. The decision is made here once, so the configured packages and
 * `loadPackage()` cannot disagree about it.
 *
 * @module fhir/package-sources
 */

import { FhirPackageError } from './FhirPackageError.js';
import { assertFhirPackageIndex } from './package.js';
import { loadFhirPackage } from './registry.js';
import { FHIR_RELEASES } from './versions.js';

/** @typedef {import('../core/types.js').FhirPackageCache} FhirPackageCache */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */

/**
 * A supplied package index that is loaded only when it is needed, for example
 * from a chunk of its own. The Vite plugin and `fdh-fhir-index --out-dir`
 * create such references.
 *
 * @typedef {object} FhirPackageIndexReference - Lazily loaded package index.
 * @property {string} name - Package name.
 * @property {string} version - Package version.
 * @property {string} [fhirVersion] - FHIR version of the package. State it when the application
 *   supplies packages for several releases: a catalog adds only those for its active FHIR versions.
 * @property {() => Promise<FhirPackageIndex | { default: FhirPackageIndex }>} load - Loads the
 *   index; may return a module with the index as default export, as `import()` does.
 * @category FHIR packages
 */

/**
 * A package reference as the sources see it: the version may be missing when
 * `loadPackage()` is called with a bare name.
 *
 * @typedef {object} PackageReference
 * @property {string} name - Package name.
 * @property {string} [version] - Package version, `latest` or a wildcard; any version when omitted.
 */

/**
 * The answer of a source for one package reference.
 *
 * @typedef {object} ResolvedPackageSource
 * @property {'added'|'registry'} origin - What `listPackages()` reports as the `source` of the package.
 * @property {boolean} remote - `true` when loading may need a request to the
 *   registry. Such a load is held back by `autoLoad: false`.
 * @property {() => FhirPackageIndex | undefined} immediate - The index when it
 *   is at hand without waiting, otherwise `undefined`.
 * @property {(signal?: AbortSignal) => Promise<FhirPackageIndex>} load - Loads the index.
 */

/**
 * A package source: answers for a reference, or returns `undefined` to pass.
 *
 * @callback PackageSource
 * @param {PackageReference} reference - The package asked for.
 * @returns {ResolvedPackageSource | undefined}
 */

/** The version that asks for the newest stable release of a package. */
const LATEST = 'latest';

/**
 * Whether a package version satisfies a version request: the same version,
 * `latest`, no version, or a wildcard such as `1.5.x`.
 */
function satisfies(version, requested) {
  if (requested === undefined || requested === LATEST || requested === version) return true;
  const wildcard = /^(.*?)(?:\.[xX*])+$/.exec(requested);
  return wildcard ? version.startsWith(`${wildcard[1]}.`) : /^[xX*]$/.test(requested);
}

/**
 * Give `latest` of a FHIR core package its version. Every FHIR release has a
 * core package of its own, so the newest version of the package is the version
 * of the release — known without asking the registry, and an exact version can
 * be answered from a cache.
 *
 * @param {PackageReference} reference - The package asked for.
 * @returns {PackageReference} The reference, with an exact version for a core package of a known release.
 */
export function pinCorePackage(reference) {
  if (reference.version !== undefined && reference.version !== LATEST) return reference;
  const release = FHIR_RELEASES.find(candidate => candidate.corePackage === reference.name);
  return release ? { name: reference.name, version: release.fhirVersion } : reference;
}

/** Whether a supplied value is loaded on demand. */
export function isIndexReference(value) {
  return Boolean(value) && typeof value === 'object'
    && typeof value.name === 'string' && typeof value.version === 'string' && typeof value.load === 'function';
}

/** Load a supplied reference and make sure it delivers what it announces. */
async function loadReference(supplied) {
  let loaded;
  try {
    loaded = /** @type {any} */ (await supplied.load());
  } catch (cause) {
    throw new FhirPackageError(
      `The supplied index of ${supplied.name}@${supplied.version} could not be loaded.`,
      { kind: 'network', packageName: supplied.name, packageVersion: supplied.version, cause }
    );
  }
  const index = loaded?.default ?? loaded;
  assertFhirPackageIndex(index);
  if (index.name !== supplied.name || index.version !== supplied.version) {
    throw new FhirPackageError(
      `The supplied index is one of ${index.name}@${index.version}, not of ${supplied.name}@${supplied.version}.`,
      { kind: 'format', packageName: supplied.name, packageVersion: supplied.version }
    );
  }
  return index;
}

/**
 * The indexes the application supplies, each as an index or as a
 * {@link FhirPackageIndexReference}. One answers for a reference of the same
 * name whose version request it satisfies: the application decided which
 * version of a package it ships, so `latest` needs no request. An index of
 * another exact version does not stand in.
 *
 * @param {ReadonlyArray<FhirPackageIndex | FhirPackageIndexReference>} indexes - Supplied indexes.
 * @returns {PackageSource} The source.
 */
export function suppliedSource(indexes) {
  return reference => {
    const supplied = indexes.find(candidate => candidate.name === reference.name
      && satisfies(candidate.version, reference.version));
    if (!supplied) return undefined;
    return isIndexReference(supplied)
      ? { origin: 'added', remote: false, immediate: () => undefined, load: () => loadReference(supplied) }
      : {
        origin: 'added',
        remote: false,
        immediate: () => /** @type {FhirPackageIndex} */ (supplied),
        load: async () => /** @type {FhirPackageIndex} */ (supplied)
      };
  };
}

/**
 * A FHIR package registry. Answers for every reference, so it belongs at the
 * end of the list.
 *
 * @param {object} [options] - Options.
 * @param {string} [options.registry] - Registry base URL; the default registry when omitted.
 * @param {typeof fetch} [options.fetch] - Fetch implementation; the global `fetch` when omitted.
 * @param {FhirPackageCache | false} [options.cache] - Cache, see {@link loadFhirPackage}.
 * @param {typeof loadFhirPackage} [options.load] - Loader for a registry package; `loadFhirPackage` when omitted.
 * @returns {PackageSource} The source.
 */
export function registrySource({ registry, fetch, cache, load = loadFhirPackage } = {}) {
  return reference => ({
    origin: 'registry',
    remote: true,
    immediate: () => undefined,
    load: async signal => load({ ...pinCorePackage(reference), registry, fetch, cache, signal })
  });
}

/**
 * Combine sources into one resolver: the first source that answers for a
 * reference wins. The callers rely on an answer, so the list has to end with
 * a source that answers for every reference, as {@link registrySource} does.
 *
 * @param {ReadonlyArray<PackageSource>} sources - Sources, most preferred first.
 * @returns {(reference: PackageReference) => ResolvedPackageSource}
 *   The resolver. It throws a `FhirPackageError` of kind `unsupported` when
 *   every source passes.
 */
export function createSourceResolver(sources) {
  return reference => {
    for (const source of sources) {
      const resolved = source(reference);
      if (resolved) return resolved;
    }
    throw new FhirPackageError(
      `No package source answers for ${reference.name}@${reference.version}.`,
      { kind: 'unsupported', packageName: reference.name, packageVersion: reference.version }
    );
  };
}
