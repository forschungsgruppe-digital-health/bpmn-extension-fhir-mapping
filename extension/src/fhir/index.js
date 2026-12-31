/**
 * FHIR package entry point (`…/fhir`): loading FHIR specification and
 * implementation-guide packages, and the searchable catalog of resource
 * types, profiles and extensions built from them.
 *
 * - **Catalog** — {@link createFhirCatalog} implements the `FhirCatalog`
 *   contract. It loads and scans the configured packages (by default the core
 *   package of FHIR R4) on its own and takes further packages at runtime.
 * - **Packages** — {@link loadFhirPackage} fetches a package tarball from an
 *   npm-style FHIR registry and reduces it to a compact
 *   `FhirPackageIndex`; {@link readFhirPackageArchive} does the same for
 *   a tarball that is already at hand. No dependencies, browser and Node.js 22.
 * - **Cache** — {@link createIndexedDbPackageCache} keeps the indexes in the browser.
 * - **Release facts** — {@link createFhirReleaseFacts} tells how a FHIR release
 *   builds its types: elements in order, bindings, reference targets.
 * - **FHIR versions** — {@link normalizeFhirVersion} understands every spelling
 *   of a FHIR version; {@link FHIR_RELEASES} is the table of the supported releases.
 * - **Extensions** — entries of kind `extension`, cross-version extension URLs
 *   and the known extension and backport packages.
 *
 * Node-only build-time helpers live in the `…/fhir/node` entry point and the
 * `fdh-fhir-index` command.
 *
 * @module fhir
 *
 * @categoryDescription FHIR catalog
 * Searching, grouping and filtering resource types, profiles and extensions.
 *
 * @categoryDescription FHIR packages
 * Loading, scanning and caching FHIR packages, and what they say about a FHIR release.
 *
 * @categoryDescription FHIR extensions
 * Extension entries, cross-version extensions and R5 backports.
 */

/**
 * A FHIR release whose core package the extension knows by name.
 *
 * @typedef {import('./versions.js').FhirRelease} FhirRelease
 */

/**
 * The compact, JSON-serialisable content of one FHIR package.
 *
 * @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex
 */

/**
 * A supplied package index that is loaded only when it is needed.
 *
 * @typedef {import('./package-sources.js').FhirPackageIndexReference} FhirPackageIndexReference
 */

/**
 * The facts kept from one StructureDefinition, as a package index stores them.
 *
 * @typedef {import('./definitions.js').FhirDefinition} FhirDefinition
 */

/**
 * One element of a type, as a package index stores it.
 *
 * @typedef {import('./structures.js').FhirElementRow} FhirElementRow
 */

/**
 * The structure of one resource type or complex data type.
 *
 * @typedef {import('./structures.js').FhirTypeStructure} FhirTypeStructure
 */

/**
 * The codes of a value set that a `code` element is bound to.
 *
 * @typedef {import('./structures.js').FhirValueSetCodes} FhirValueSetCodes
 */

/**
 * What went wrong in the FHIR package layer.
 *
 * @typedef {import('./FhirPackageError.js').FhirPackageErrorKind} FhirPackageErrorKind
 */

/**
 * One published version of a FHIR package, as listed by a registry.
 *
 * @typedef {import('./registry.js').FhirPackageVersionInfo} FhirPackageVersionInfo
 */

/**
 * What a package archive (`.tgz`) can be read from.
 *
 * @typedef {import('./tar.js').ArchiveSource} FhirArchiveSource
 */

/**
 * What the cache in the browser's IndexedDB has in addition to a package cache.
 *
 * @typedef {import('./package-cache.js').ClearablePackageCache} ClearablePackageCache
 */

/**
 * A package of a catalog.
 *
 * @typedef {import('./catalog-store.js').FhirCatalogPackage} FhirCatalogPackage
 */

/**
 * The catalog `createFhirCatalog()` returns: the `FhirCatalog` contract plus package management.
 *
 * @typedef {import('./catalog.js').FhirPackageCatalog} FhirPackageCatalog
 */

/**
 * The parts of a cross-version extension or profile URL.
 *
 * @typedef {import('./extensions.js').CrossVersionReference} CrossVersionReference
 */

/**
 * A package that supplies extension definitions or backports.
 *
 * @typedef {import('./extensions.js').FhirExtensionPackage} FhirExtensionPackage
 */

/**
 * Size guards applied while reading a package archive.
 *
 * @typedef {import('./index.d.ts').FhirPackageLimits} FhirPackageLimits
 */

/**
 * Options of `readFhirPackageArchive()`.
 *
 * @typedef {import('./index.d.ts').ReadFhirPackageOptions} ReadFhirPackageOptions
 */

/**
 * A request to a FHIR package registry.
 *
 * @typedef {import('./index.d.ts').FhirRegistryRequest} FhirRegistryRequest
 */

/**
 * Options of `loadFhirPackage()`.
 *
 * @typedef {import('./index.d.ts').LoadFhirPackageOptions} LoadFhirPackageOptions
 */

/**
 * Options of `createFhirCatalog()`.
 *
 * @typedef {import('./index.d.ts').CreateFhirCatalogOptions} CreateFhirCatalogOptions
 */

export { createFhirCatalog, toFhirMappingData } from './catalog.js';
export { createFhirReleaseFacts } from './release-facts.js';
export { createIndexedDbPackageCache } from './package-cache.js';
export {
  FHIR_RELEASES,
  SUPPORTED_FHIR_VERSIONS,
  getFhirRelease,
  getFhirReleaseLabel,
  getFhirVersionOfCorePackage,
  isSameFhirRelease,
  isSupportedFhirVersion,
  normalizeFhirVersion
} from './versions.js';
export { FhirPackageError, isFhirPackageError } from './FhirPackageError.js';
export {
  DEFAULT_FHIR_REGISTRY,
  FHIR_REGISTRIES,
  clearFhirPackageCache,
  compareFhirPackageVersions,
  getFhirPackageUrl,
  listFhirPackageVersions,
  loadFhirPackage,
  resolveFhirPackageVersion
} from './registry.js';
export {
  DEFAULT_PACKAGE_LIMITS,
  FHIR_PACKAGE_INDEX_FORMAT,
  createFhirPackageIndex,
  getPackageFhirVersion,
  isFhirPackageIndex,
  readFhirPackageArchive
} from './package.js';
export {
  DEFAULT_DESCRIPTION_LENGTH,
  getStructureDefinitionKind,
  summarizeStructureDefinition
} from './definitions.js';
export {
  FHIR_EXTENSION_PACKAGES,
  buildCrossVersionExtensionUrl,
  extensionAppliesTo,
  getFhirExtensionPackages,
  isCrossVersionExtensionUrl,
  parseCrossVersionExtensionUrl,
  toFhirExtensionData
} from './extensions.js';
