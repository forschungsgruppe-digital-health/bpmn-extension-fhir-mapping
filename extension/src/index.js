/**
 * HL7 FHIR mapping targets for BPMN process models.
 *
 * This package is a bpmn.io extension. It annotates BPMN elements with the FHIR
 * resource types and profiles they map to. The mappings of an element are
 * stored in the BPMN file as a FHIR ConceptMap.
 *
 * The public surface of this entry point has three core layers, plus the most
 * used names of the FHIR catalog and the FHIR export:
 *
 * 1. **XML schema** — {@link FhirMappingModdleDescriptor}, the moddle descriptor of the
 *    `fm:` namespace, which marks generated comments. The ConceptMap needs no
 *    descriptor.
 * 2. **Model access** — {@link getMappings}, {@link addMapping},
 *    {@link updateMapping} and {@link removeMapping} read and edit the
 *    mappings of a BPMN element; edits are undoable.
 * 3. **Configuration** — {@link createMappingConfig} merges user settings
 *    (FHIR version, packages, annotatable BPMN types) into the defaults.
 *
 * Package subpath entry points:
 *
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` — main barrel (this page)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler` — `createDefaultFhirMappingModule()`, the one-call setup of catalog, properties panel, badge and comments
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle` — raw JSON moddle descriptor
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel` — bpmn-js UI: `createFhirMappingModule()` and the properties-panel module
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/diagram` — `FM` badge and generated-comment diagram module
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export` — FHIR export (`PlanDefinition` bundle as objects or FHIR XML)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir` — FHIR package loading and catalog
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir/node` — build-time helpers that scan FHIR packages (Node.js only)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite` — Vite plugin that exposes the scanned FHIR packages as `virtual:fdh-fhir-packages`
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite/client` — types only: declares `virtual:fdh-fhir-packages` for TypeScript
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/i18n` — German texts of the user interface and `createTranslateModule()`
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css` — stylesheet for the properties panel
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/types` — standalone TypeScript declarations
 *
 * The bpmn-js user interface is not re-exported here: it imports the
 * properties-panel libraries, which resolve only through a bundler, and this
 * entry point stays loadable in plain Node.js (for example for the export).
 * Import `createDefaultFhirMappingModule` from the `modeler` subpath, or
 * `createFhirMappingModule` from the `properties-panel` subpath.
 *
 * This reference describes the main entry point. A second one, the reference
 * of the other entry points, describes the subpaths that export code.
 *
 * @packageDocumentation
 *
 * @categoryDescription XML schema
 * The bpmn-moddle extension descriptor defining the `fm:` namespace.
 *
 * @categoryDescription Mappings
 * Reading and editing the FHIR mappings of a BPMN element.
 *
 * @categoryDescription Configuration
 * Defaults (FHIR R4, annotatable BPMN element types) and user configuration.
 *
 * @categoryDescription FHIR export
 * Export of the annotated model as FHIR `PlanDefinition` / `ActivityDefinition`
 * resources. The complete export API lives in the `…/export` entry point.
 *
 * @categoryDescription FHIR catalog
 * The searchable catalog of FHIR resource types, profiles and extensions, and
 * loading FHIR packages from a registry. Full API: the `…/fhir` entry point.
 *
 * @categoryDescription Core types
 * Shared data shapes and contracts, including the FHIR catalog contract.
 */

import fhirMappingModdleDescriptorJson from './moddle/fhir-mapping.json' with { type: 'json' };

/**
 * A moddle element as produced by bpmn-moddle.
 *
 * @typedef {import('./core/types.js').ModdleElement} ModdleElement
 */

/**
 * The moddle factory injected by bpmn-js as the `moddle` service.
 *
 * @typedef {import('./core/types.js').Moddle} Moddle
 */

/**
 * A bpmn-js diagram element.
 *
 * @typedef {import('./core/types.js').DiagramElement} DiagramElement
 */

/**
 * The part of the bpmn-js `modeling` service used for edits.
 *
 * @typedef {import('./core/types.js').Modeling} Modeling
 */

/**
 * bpmn-js services passed to the editing functions.
 *
 * @typedef {import('./core/types.js').MappingContext} MappingContext
 */

/**
 * One FHIR mapping of a BPMN element.
 *
 * @typedef {import('./core/types.js').FhirMappingData} FhirMappingData
 */

/**
 * A FHIR extension that applies to the target of a mapping.
 *
 * @typedef {import('./core/types.js').FhirExtensionData} FhirExtensionData
 */

/**
 * A statement about one element of the target of a mapping.
 *
 * @typedef {import('./core/types.js').ElementMappingData} ElementMappingData
 */

/**
 * One selectable resource type, profile or extension of a FHIR catalog.
 *
 * @typedef {import('./core/types.js').FhirCatalogEntry} FhirCatalogEntry
 */

/**
 * Search and filter criteria for a FHIR catalog.
 *
 * @typedef {import('./core/types.js').FhirCatalogQuery} FhirCatalogQuery
 */

/**
 * A searchable collection of FHIR resource types, profiles and extensions.
 *
 * @typedef {import('./core/types.js').FhirCatalog} FhirCatalog
 */

/**
 * A search result: the definitions of one canonical URL in every FHIR version searched.
 *
 * @typedef {import('./core/types.js').FhirCatalogMatch} FhirCatalogMatch
 */

/**
 * The values the content of a catalog can be filtered by, with counts.
 *
 * @typedef {import('./core/types.js').FhirCatalogFacets} FhirCatalogFacets
 */

/**
 * One value a catalog can be filtered by, with its count.
 *
 * @typedef {import('./core/types.js').FhirCatalogFacetValue} FhirCatalogFacetValue
 */

/**
 * Options of the lookups of a catalog: cancelling, and waiting for packages.
 *
 * @typedef {import('./core/types.js').FhirCatalogLookupOptions} FhirCatalogLookupOptions
 */

/**
 * Load state of a catalog, of its FHIR versions and of each package they need.
 *
 * @typedef {import('./core/types.js').FhirCatalogLoadState} FhirCatalogLoadState
 */

/**
 * Load state of one FHIR version of a catalog.
 *
 * @typedef {import('./core/types.js').FhirVersionLoadState} FhirVersionLoadState
 */

/**
 * Load state of one package of a catalog.
 *
 * @typedef {import('./core/types.js').FhirPackageLoadState} FhirPackageLoadState
 */

/**
 * Asynchronous key-value store for package indexes.
 *
 * @typedef {import('./core/types.js').FhirPackageCache} FhirPackageCache
 */

/**
 * What the core package of a FHIR release says about the types it defines.
 *
 * @typedef {import('./core/types.js').FhirReleaseFacts} FhirReleaseFacts
 */

/**
 * What a FHIR release says about one resource type or data type.
 *
 * @typedef {import('./core/types.js').FhirTypeFacts} FhirTypeFacts
 */

/**
 * What a FHIR release says about one element of a type.
 *
 * @typedef {import('./core/types.js').FhirElementFacts} FhirElementFacts
 */

/**
 * One type that an element of a FHIR type allows.
 *
 * @typedef {import('./core/types.js').FhirElementType} FhirElementType
 */

/**
 * The value set an element is bound to, and how strongly.
 *
 * @typedef {import('./core/types.js').FhirElementBinding} FhirElementBinding
 */

/**
 * Name and version of a FHIR package.
 *
 * @typedef {import('./core/types.js').FhirPackageRef} FhirPackageRef
 */

/**
 * Resolved configuration of the extension.
 *
 * @typedef {import('./core/types.js').FhirMappingConfig} FhirMappingConfig
 */

/**
 * User-supplied configuration accepted by {@link createMappingConfig}.
 *
 * @typedef {import('./core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides
 */

/**
 * Options accepted by the export functions.
 *
 * @typedef {import('./export/index.js').FhirExportOptions} FhirExportOptions
 */

/**
 * Result of {@link exportFhir}.
 *
 * @typedef {import('./export/index.js').FhirExportResult} FhirExportResult
 */

/**
 * A FHIR resource in JSON form.
 *
 * @typedef {import('./export/index.js').FhirResource} FhirResource
 */

/**
 * A construct the export could not represent, or a decision it took that the user should know about.
 *
 * @typedef {import('./export/index.js').ExportWarning} ExportWarning
 */

/**
 * Code of an export warning.
 *
 * @typedef {import('./export/warning-codes.js').ExportWarningCode} ExportWarningCode
 */

/**
 * A bpmn-moddle extension descriptor (package definition).
 *
 * @typedef {import('./types.d.ts').ModdleDescriptor} ModdleDescriptor
 */

/**
 * Whether a BPMN activity or event uses the FHIR resource, or creates or changes it.
 *
 * @typedef {import('./types.d.ts').MappingRole} MappingRole
 */

/**
 * What a catalog entry is.
 *
 * @typedef {import('./types.d.ts').FhirCatalogKind} FhirCatalogKind
 */

/**
 * The patterns of the FHIR Workflow module; a package may state others.
 *
 * @typedef {import('./types.d.ts').FhirWorkflowPattern} FhirWorkflowPattern
 */

/**
 * bpmn-moddle extension descriptor of the `fm:` XML namespace. Its only type,
 * `fm:GeneratedComment`, marks the comments that the extension generates.
 * Register it under `moddleExtensions: { fm: FhirMappingModdleDescriptor }`.
 *
 * Do not register a descriptor for the FHIR namespace: the mappings are read
 * and written as generic elements.
 *
 * @type {object}
 * @category XML schema
 */
export const FhirMappingModdleDescriptor = fhirMappingModdleDescriptorJson;

/**
 * Package version. Release Please keeps the descriptor's `version` field in
 * step with `package.json`, so it is read from there.
 *
 * @type {string}
 * @category XML schema
 */
export const version = fhirMappingModdleDescriptorJson.version;

/** @category Mappings */
export {
  FM_TYPES,
  getConceptMaps,
  getMappings,
  getMapping,
  hasMappings,
  getUsedMappingIds,
  isValidMappingId,
  createMappingId
} from './services/MappingHelper.js';

/** @category Mappings */
export {
  addMapping,
  updateMapping,
  removeMapping
} from './services/MappingModeling.js';

/** @category Mappings */
export { FhirMappingCopyModule } from './concept-map/copy-module.js';

/** @category Configuration */
export { hasMappingRole } from './core/roles.js';

/** @category Configuration */
export {
  DEFAULT_MAPPING_CONFIG,
  FHIR_CORE_PACKAGES,
  createMappingConfig,
  isMappingTarget
} from './config/mapping-config.js';

/** @category FHIR export */
export {
  exportFhir,
  exportFhirXml,
  exportFhirXmlFromBpmnXml,
  exportConceptMap,
  toFhirXml
} from './export/index.js';

// The most used names of the FHIR package layer; the full API is the `…/fhir`
// entry point.
/** @category FHIR catalog */
export {
  SUPPORTED_FHIR_VERSIONS,
  createFhirCatalog,
  isFhirPackageError,
  loadFhirPackage
} from './fhir/index.js';
