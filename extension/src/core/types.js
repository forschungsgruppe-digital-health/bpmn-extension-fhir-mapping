/**
 * Core type definitions for the FHIR mapping package.
 *
 * These typedefs are the contracts the building blocks of the package code
 * against: the plain-data form of a mapping, the FHIR catalog and its query,
 * and the configuration. The module has no runtime content.
 *
 * @module types
 */

// ─── bpmn-js / moddle ───────────────────────────────────────

/**
 * A moddle element as produced by bpmn-moddle. bpmn-js publishes this type as
 * `any`, so the package declares its own minimal shape.
 *
 * @typedef {object} ModdleElement - Minimal shape shared by BPMN and FHIR mapping moddle elements.
 * @property {string} $type - Namespaced type name, for example `fm:Mapping`.
 * @property {ModdleElement} [$parent] - Owning element, maintained by the model.
 * @category Core types
 */

/**
 * The moddle factory injected by bpmn-js as the `moddle` service.
 *
 * @typedef {object} Moddle - Factory used to create BPMN and FHIR mapping moddle elements.
 * @property {(type: string, properties?: object) => ModdleElement} create
 *   Creates a new element of the given namespaced type.
 * @category Core types
 */

/**
 * A bpmn-js diagram element (shape, connection or root).
 *
 * @typedef {object} DiagramElement - Minimal shape of a bpmn-js element.
 * @property {string} [id] - Element id.
 * @property {ModdleElement} businessObject - The BPMN business object.
 * @category Core types
 */

/**
 * The part of the bpmn-js `modeling` service the package uses. Every edit goes
 * through `updateModdleProperties`, so it lands on the command stack and can
 * be undone and redone.
 *
 * @typedef {object} Modeling - Subset of the bpmn-js `modeling` service.
 * @property {(element: DiagramElement, moddleElement: ModdleElement, properties: object) => void} updateModdleProperties
 *   Updates properties of a moddle element through the command stack.
 * @category Core types
 */

/**
 * Services needed to edit mappings.
 *
 * @typedef {object} MappingContext - bpmn-js services passed to the editing functions.
 * @property {Moddle} moddle - The `moddle` service (`modeler.get('moddle')`).
 * @property {Modeling} modeling - The `modeling` service (`modeler.get('modeling')`).
 * @category Core types
 */

// ─── Mapping data ───────────────────────────────────────────

/**
 * A FHIR extension that applies to a mapping target, including cross-version
 * extensions (for example an R5 element made available in R4).
 *
 * @typedef {object} FhirExtensionData - Plain-data form of `fm:FhirExtension`.
 * @property {string} url - Canonical URL of the extension's StructureDefinition.
 * @property {string} [label] - Display text.
 * @property {string} [packageName] - FHIR package the extension comes from.
 * @property {string} [packageVersion] - Version of that package.
 * @category Core types
 */

/**
 * A statement about one element of a mapping target.
 *
 * @typedef {object} ElementMappingData - Plain-data form of `fm:ElementMapping`.
 * @property {string} path - FHIR element path, for example `Observation.code`.
 * @property {string} [value] - Fixed value, as text.
 * @property {string} [valueType] - FHIR datatype name of `value`, for example `code`.
 * @property {string} [annotationRef] - Id of an `mt:Annotation` (from
 *   bpmn-extension-medical-terminology) on the same BPMN element whose codings
 *   bind this path.
 * @category Core types
 */

/**
 * One FHIR mapping target of a BPMN element.
 *
 * At least one of `resourceType` and `profile` must be set.
 *
 * @typedef {object} FhirMappingData - Plain-data form of `fm:Mapping`.
 * @property {string} [id] - Identifier, unique among the mappings of one BPMN element.
 * @property {string} [resourceType] - FHIR type name, for example `Observation`.
 *   Optional when `profile` is set.
 * @property {string} [profile] - Canonical URL of a StructureDefinition.
 *   Optional when `resourceType` is set.
 * @property {'resource'|'profile'} [kind] - Whether the target is a base resource type or a profile.
 * @property {string} [fhirVersion] - FHIR version of the target, for example `4.0.1`.
 * @property {string} [packageName] - FHIR package the target was selected from.
 * @property {string} [packageVersion] - Version of that package.
 * @property {string} [label] - Display text.
 * @property {string} [role] - How the BPMN element relates to the resource,
 *   for example `input`, `output` or `performs`. Free token.
 * @property {FhirExtensionData[]} [extensions] - FHIR extensions that apply to the target.
 * @property {ElementMappingData[]} [elements] - Element-level statements.
 * @category Core types
 */

// ─── FHIR catalog ───────────────────────────────────────────

/**
 * One selectable entry of a FHIR catalog: a resource type, a profile or an
 * extension, taken from a StructureDefinition of a loaded FHIR package.
 *
 * @typedef {object} FhirCatalogEntry - Catalog entry built from a StructureDefinition.
 * @property {string} name - `StructureDefinition.name`.
 * @property {string} type - `StructureDefinition.type`, for example `Observation`.
 * @property {string} url - Canonical URL of the StructureDefinition.
 * @property {'resource'|'profile'|'extension'} kind - What the entry is.
 * @property {string} [title] - `StructureDefinition.title`.
 * @property {string} [description] - `StructureDefinition.description`.
 * @property {string} [baseDefinition] - Canonical URL of the base definition.
 * @property {1|2|3|4|5} [level] - Level of the FHIR specification the resource belongs to.
 * @property {string} [module] - FHIR module, for example `Workflow`.
 * @property {'definition'|'request'|'event'|null} [workflowPattern] - Pattern of
 *   the FHIR Workflow module the resource follows; `null` when it follows none.
 * @property {string} [maturity] - FHIR Maturity Model level or standards status.
 * @property {string} fhirVersion - FHIR version of the definition.
 * @property {{ name: string, version: string }} package - Package the entry was loaded from.
 * @category Core types
 */

/**
 * Search and filter criteria for a FHIR catalog. All criteria are optional and
 * are combined with AND; the values within one array criterion with OR.
 *
 * @typedef {object} FhirCatalogQuery - Query accepted by {@link FhirCatalog}.
 * @property {string} [text] - Free text matched against name, title, type and URL.
 * @property {Array<'resource'|'profile'|'extension'>} [kinds] - Entry kinds to include.
 * @property {number[]} [levels] - Specification levels (1–5) to include.
 * @property {Array<'definition'|'request'|'event'|'other'>} [workflowPatterns] -
 *   Workflow patterns to include; `other` selects entries without a pattern.
 * @property {string} [fhirVersion] - Restrict to one FHIR version.
 * @property {string[]} [packages] - Restrict to package names.
 * @property {number} [limit] - Maximum number of entries to return.
 * @category Core types
 */

/**
 * A searchable collection of FHIR resource types, profiles and extensions from
 * the loaded FHIR packages.
 *
 * @typedef {object} FhirCatalog - Contract between FHIR package loading and its consumers.
 * @property {(query: FhirCatalogQuery, options?: { signal?: AbortSignal }) => Promise<{ entries: FhirCatalogEntry[], total: number }>} search
 *   Finds entries; `total` is the number of matches before `limit` is applied.
 *   A caller that no longer needs the result aborts `options.signal`; a
 *   catalog may ignore it.
 * @property {(url: string, options?: { signal?: AbortSignal }) => Promise<FhirCatalogEntry|undefined>} get
 *   Looks up one entry by canonical URL.
 * @property {() => Array<{ name: string, version: string, fhirVersion: string }>} listPackages
 *   Lists the packages the catalog was built from.
 * @category Core types
 */

// ─── Configuration ──────────────────────────────────────────

/**
 * A FHIR package reference.
 *
 * @typedef {object} FhirPackageRef - Name and version of a FHIR package.
 * @property {string} name - Package name, for example `hl7.fhir.r4.core`.
 * @property {string} version - Package version, for example `4.0.1`.
 * @category Core types
 */

/**
 * Resolved configuration of the extension.
 *
 * @typedef {object} FhirMappingConfig - Result of `createMappingConfig()`.
 * @property {string} fhirVersion - FHIR version new mappings are created for.
 * @property {FhirPackageRef[]} packages - FHIR packages to load.
 * @property {string} registry - Base URL of the npm-compatible FHIR package registry.
 * @property {Array<'resource'|'profile'|'extension'>} kinds - Catalog entry kinds to load from the packages.
 * @property {string[]} targetTypes - BPMN element types that can be annotated.
 * @property {string[]} excludeTypes - BPMN element types excluded even if a listed type matches by inheritance.
 * @category Core types
 */

/**
 * User-supplied configuration. Everything is optional; omitted values fall
 * back to the defaults.
 *
 * @typedef {object} FhirMappingConfigOverrides - Argument of `createMappingConfig()`.
 * @property {string} [fhirVersion] - FHIR version, for example `5.0.0`.
 * @property {Array<FhirPackageRef|string>} [packages] - Packages to load, as
 *   objects or as `name@version` strings. Replaces the default list.
 * @property {string} [registry] - Registry base URL.
 * @property {Array<'resource'|'profile'|'extension'>} [kinds] - Entry kinds to load.
 * @property {string[]} [targetTypes] - Replaces the default annotatable BPMN types.
 * @property {string[]} [includeTypes] - Adds types to the defaults or to `targetTypes`.
 * @property {string[]} [excludeTypes] - Removes types after `targetTypes` and `includeTypes`.
 * @category Core types
 */

export {};
