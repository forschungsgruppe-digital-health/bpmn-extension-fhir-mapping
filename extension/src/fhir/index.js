/**
 * FHIR package entry point (`…/fhir`): loading FHIR specification and
 * implementation-guide packages, and the searchable catalog of resource
 * types, profiles and extensions built from them.
 *
 * - **Catalog** — {@link createFhirCatalog} implements the `FhirCatalog`
 *   contract. It starts from a bundled offline index of the configured FHIR
 *   release (R4 by default; R4B and R5 are loaded on demand) and takes further
 *   packages at runtime.
 * - **Packages** — {@link loadFhirPackage} fetches a package tarball from an
 *   npm-style FHIR registry and reduces it to a compact
 *   `FhirPackageIndex`; {@link readFhirPackageArchive} does the same for
 *   a tarball that is already at hand. No dependencies, browser and Node.js 22.
 * - **Classification** — {@link classifyResourceType} assigns the module and
 *   the module level (1–5) of the FHIR specification front page;
 *   the workflow pattern (definition, request, event) is read from the package.
 * - **Extensions** — entries of kind `extension`, cross-version extension URLs
 *   and the known extension and backport packages.
 *
 * Node-only build-time helpers live in the `…/fhir/node` entry point and the
 * `fdh-fhir-index` command.
 *
 * @module fhir
 *
 * @categoryDescription FHIR catalog
 * Searching resource types, profiles and extensions; module levels and workflow patterns.
 *
 * @categoryDescription FHIR packages
 * Loading FHIR packages from a registry and reading package archives.
 *
 * @categoryDescription FHIR extensions
 * Extension entries, cross-version extensions and R5 backports.
 */

export { createFhirCatalog, toFhirMappingData } from './catalog.js';
export { hasBundledFhirIndex, loadBundledFhirIndex } from './bundled-index.js';
export {
  FHIR_LEVELS,
  WORKFLOW_PATTERN_OVERRIDES,
  classifyResourceType,
  getModulesOfResourceType,
  listFhirModules,
  resolveWorkflowPatterns
} from './classification.js';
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
