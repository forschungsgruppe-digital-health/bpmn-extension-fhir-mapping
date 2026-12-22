/**
 * HL7 FHIR mapping targets for BPMN process models.
 *
 * This package is a bpmn.io extension. It adds an `fm:` namespace to the BPMN
 * model so that BPMN elements can be annotated with the FHIR resource types
 * and profiles they map to.
 *
 * The public surface of this entry point has three core layers, plus the most
 * used names of the FHIR catalog and the FHIR export:
 *
 * 1. **XML schema** — {@link fhirMappingModdle}, the moddle descriptor that
 *    makes bpmn-js read and write `fm:` data.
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
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css` — stylesheet for the properties panel
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/types` — standalone TypeScript declarations
 *
 * The bpmn-js user interface is not re-exported here: it imports the
 * properties-panel libraries, which resolve only through a bundler, and this
 * entry point stays loadable in plain Node.js (for example for the export).
 * Import `createDefaultFhirMappingModule` from the `modeler` subpath, or
 * `createFhirMappingModule` from the `properties-panel` subpath.
 *
 * @packageDocumentation
 *
 * @categoryDescription XML schema
 * The bpmn-moddle extension descriptor defining the `fm:` namespace.
 *
 * @categoryDescription Mappings
 * Reading and editing `fm:Mappings` on a BPMN element.
 *
 * @categoryDescription Configuration
 * Defaults (FHIR R4, annotatable BPMN element types) and user configuration.
 *
 * @categoryDescription FHIR export
 * Export of the annotated model as FHIR `PlanDefinition` / `ActivityDefinition`
 * resources. The complete export API lives in the `…/export` entry point.
 * @categoryDescription FHIR catalog
 * The searchable catalog of FHIR resource types, profiles and extensions, and
 * loading FHIR packages from a registry. Full API: the `…/fhir` entry point.
 *
 * @categoryDescription Core types
 * Shared data shapes and contracts, including the FHIR catalog contract.
 */

import fhirMappingModdleJson from './moddle/fhir-mapping.json' with { type: 'json' };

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
 * Plain-data form of one FHIR mapping target (`fm:Mapping`).
 *
 * @typedef {import('./core/types.js').FhirMappingData} FhirMappingData
 */

/**
 * Plain-data form of a FHIR extension on a mapping (`fm:FhirExtension`).
 *
 * @typedef {import('./core/types.js').FhirExtensionData} FhirExtensionData
 */

/**
 * Plain-data form of an element-level statement (`fm:ElementMapping`).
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
 * Load state of a catalog, of its FHIR versions and of each package they need.
 *
 * @typedef {import('./core/types.js').FhirCatalogLoadState} FhirCatalogLoadState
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
 * bpmn-moddle extension descriptor defining the `fm:` XML namespace
 * (`fm:Mappings`, `fm:Mapping`, `fm:FhirExtension`, `fm:ElementMapping` and
 * `fm:GeneratedComment`). Register it under
 * `moddleExtensions: { fm: fhirMappingModdle }`.
 *
 * @type {object}
 * @category XML schema
 */
export const fhirMappingModdle = fhirMappingModdleJson;

/**
 * Package version. Release Please keeps the descriptor's `version` field in
 * step with `package.json`, so it is read from there.
 *
 * @type {string}
 * @category XML schema
 */
export const version = fhirMappingModdleJson.version;

/** @category Mappings */
export {
  FM_TYPES,
  getMappingsContainer,
  getMappingsContainers,
  getMappings,
  getMapping,
  hasMappings,
  getUsedMappingIds,
  isValidMappingId,
  createMappingId,
  toMappingData
} from './services/MappingHelper.js';

/** @category Mappings */
export {
  addMapping,
  updateMapping,
  removeMapping
} from './services/MappingModeling.js';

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
/**
 * The most used names of the FHIR package layer; the full API is the
 * `…/fhir` entry point.
 *
 * @category FHIR catalog
 */
export {
  SUPPORTED_FHIR_VERSIONS,
  createFhirCatalog,
  isFhirPackageError,
  loadFhirPackage
} from './fhir/index.js';
