/**
 * Where the catalog gets a package from.
 *
 * A source is a function that looks at a package reference and either
 * answers for it or passes. The catalog asks its sources in order — pre-built
 * indexes, the bundled offline indexes, the registry — and the first one that
 * answers decides everything the loading policy needs to know: whether the
 * index is at hand right away, how to load it, and whether loading it needs
 * the network. The decision is made here once, so the initial packages and
 * `loadPackage()` cannot disagree about it.
 *
 * @module fhir/package-sources
 */

import { getBundledFhirIndexSync, hasBundledFhirIndex, loadBundledFhirIndex } from './bundled-index.js';
import { loadFhirPackage } from './registry.js';

/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */

/**
 * A package reference as the sources see it: the version may be missing when
 * `loadPackage()` is called with a bare name.
 *
 * @typedef {object} PackageReference
 * @property {string} name - Package name.
 * @property {string} [version] - Package version, `latest` or a wildcard; any version when omitted.
 */

/** The version that asks for the newest stable release of a package. */
const LATEST = 'latest';

/**
 * The answer of a source for one package reference.
 *
 * @typedef {object} ResolvedPackageSource
 * @property {'provided'|'bundled'|'registry'} kind - The source that answers.
 * @property {'added'|'bundled'|'registry'} origin - What `listPackages()` reports as the `source` of the package.
 * @property {boolean} remote - `true` when loading needs the network. Only a
 *   remote load is held back by `autoLoad: false` and bounded by `loadTimeout`.
 * @property {() => FhirPackageIndex | undefined} immediate - The index when it
 *   is at hand without waiting, otherwise `undefined`.
 * @property {(signal?: AbortSignal) => Promise<FhirPackageIndex>} load - Loads the index.
 */

/**
 * A package source: answers for a reference, or returns `undefined` to pass.
 *
 * @callback PackageSource
 * @param {PackageReference} reference - The package asked for.
 * @param {ReadonlyArray<FhirCatalogKind>} kinds - Kinds the caller needs.
 * @returns {ResolvedPackageSource | undefined}
 */

/**
 * The pre-built indexes handed to the catalog. An index answers for a
 * reference of the same name and, when the reference states one, the same
 * version; an index of another version does not stand in for it.
 *
 * @param {ReadonlyArray<FhirPackageIndex>} indexes - Pre-built package indexes.
 * @returns {PackageSource} The source.
 */
export function providedSource(indexes) {
  return reference => {
    const index = indexes.find(candidate => candidate?.name === reference.name
      && (reference.version === undefined || candidate.version === reference.version));
    return index && {
      kind: 'provided',
      origin: 'added',
      remote: false,
      immediate: () => index,
      load: async () => index
    };
  };
}

/**
 * The offline indexes of the FHIR core packages that ship with the package.
 * The R4 resource types and profiles are at hand immediately; the other
 * indexes are loaded as separate modules, without a registry request.
 *
 * A reference without a version, or with the version `latest`, names the
 * bundled version: every FHIR release has a core package of its own, and its
 * newest stable version is the one that ships here. `latest` is what a caller
 * sends for "no particular version" (the properties panel does, when the user
 * enters none) and what a registry resolves an omitted version to, so the two
 * must not part ways here — otherwise a core package that is in the bundle
 * would be requested from the registry and fail offline. A pre-built index is
 * different: only the registry knows whether it is the newest version of its
 * package, so {@link providedSource} does not answer for `latest`.
 *
 * @returns {PackageSource} The source.
 */
export function bundledSource() {
  return (reference, kinds) => {
    const wanted = reference.version === LATEST ? { name: reference.name } : reference;
    return hasBundledFhirIndex(wanted)
      ? {
        kind: 'bundled',
        origin: 'bundled',
        remote: false,
        immediate: () => getBundledFhirIndexSync(wanted, kinds),
        load: async () => /** @type {FhirPackageIndex} */ (await loadBundledFhirIndex(wanted, { kinds }))
      }
      : undefined;
  };
}

/**
 * A FHIR package registry. Answers for every reference, so it belongs at the
 * end of the list.
 *
 * @param {object} [options] - Options.
 * @param {string} [options.registry] - Registry base URL; the default registry when omitted.
 * @param {typeof fetch} [options.fetch] - Fetch implementation; the global `fetch` when omitted.
 * @param {typeof loadFhirPackage} [options.load] - Loader for a registry package; `loadFhirPackage` when omitted.
 * @returns {PackageSource} The source.
 */
export function registrySource({ registry, fetch, load = loadFhirPackage } = {}) {
  return reference => ({
    kind: 'registry',
    origin: 'registry',
    remote: true,
    immediate: () => undefined,
    load: async signal => load({ name: reference.name, version: reference.version, registry, fetch, signal })
  });
}

/**
 * Combine sources into one resolver: the first source that answers for a
 * reference wins.
 *
 * @param {ReadonlyArray<PackageSource>} sources - Sources, most preferred first.
 * @returns {(reference: PackageReference, kinds: ReadonlyArray<FhirCatalogKind>) => ResolvedPackageSource | undefined}
 *   The resolver; `undefined` when no source answers.
 */
export function createSourceResolver(sources) {
  return (reference, kinds) => {
    for (const source of sources) {
      const resolved = source(reference, kinds);
      if (resolved) return resolved;
    }
    return undefined;
  };
}
