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
 * - **Classification** — level (1–5) and workflow pattern (definition, request,
 *   event) are read from the package; {@link getLevelOfCategory} derives the level.
 * - **Extensions** — entries of kind `extension`, cross-version extension URLs
 *   and the known extension and backport packages.
 *
 * Node-only build-time helpers live in the `…/fhir/node` entry point and the
 * `fdh-fhir-index` command.
 *
 * @module fhir
 *
 * @categoryDescription FHIR catalog
 * Searching resource types, profiles and extensions; levels and workflow patterns.
 *
 * @categoryDescription FHIR packages
 * Loading, scanning and caching FHIR packages, and what they say about a FHIR release.
 *
 * @categoryDescription FHIR extensions
 * Extension entries, cross-version extensions and R5 backports.
 */

export { createFhirCatalog, toFhirMappingData } from './catalog.js';
export { FHIR_LEVELS, getLevelOfCategory } from './classification.js';
export { createFhirReleaseFacts } from './release-facts.js';
export { createIndexedDbPackageCache } from './package-cache.js';
export {
  FHIR_RELEASES,
  SUPPORTED_FHIR_VERSIONS,
  getFhirRelease,
  getFhirReleaseLabel,
  getFhirVersionOfCorePackage,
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
