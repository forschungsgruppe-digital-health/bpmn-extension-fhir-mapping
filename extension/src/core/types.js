/**
 * Core type definitions for the FHIR mapping package.
 *
 * These typedefs are the contracts the building blocks of the package code
 * against: the plain-data form of a mapping, the FHIR catalog with its query,
 * load state, cache and release facts, and the configuration. The module has no
 * runtime content.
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
 * @property {1|2|3|4|5} [level] - Level derived from the resource-list category
 *   of the resource type; absent when the package states no category.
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
 * `search`, `get` and `listPackages` are required. The other members are what
 * `createFhirCatalog()` adds for catalogs that load packages; a consumer checks
 * for them before it uses them. A catalog without `getLoadState` counts as
 * ready; one without `getReleaseFacts` cannot serve the export.
 *
 * @typedef {object} FhirCatalog - Contract between FHIR package loading and its consumers.
 * @property {(query: FhirCatalogQuery, options?: { signal?: AbortSignal, wait?: boolean }) => Promise<{ entries: FhirCatalogEntry[], total: number }>} search
 *   Finds entries; `total` is the number of matches before `limit` is applied.
 *   Waits while packages are loading. With `wait: false` it answers from the
 *   packages that are there; the caller then searches again when `subscribe`
 *   reports a change. A caller that no longer needs the result aborts
 *   `options.signal`; a catalog may ignore both options.
 * @property {(url: string, options?: { signal?: AbortSignal, wait?: boolean }) => Promise<FhirCatalogEntry|undefined>} get
 *   Looks up one entry by canonical URL; `options` as for `search`.
 * @property {() => Array<{ name: string, version: string, fhirVersion: string }>} listPackages
 *   Lists the packages the catalog holds at the moment.
 * @property {() => Promise<void>} [ready]
 *   Resolves when no package is loading any more — loaded or failed. Never rejects.
 * @property {() => FhirCatalogLoadState} [getLoadState]
 *   The current load state. Returns the same frozen object until it changes.
 * @property {(listener: (state: FhirCatalogLoadState) => void) => () => void} [subscribe]
 *   Calls `listener` after every change of the load state or of the package
 *   list. Returns the function that ends the subscription.
 * @property {() => Promise<FhirCatalogLoadState>} [retry]
 *   Loads the packages of the load state that are `failed` or `waiting`, also
 *   when automatic loading is switched off. Resolves with the state after the
 *   attempt and never rejects.
 * @property {(fhirVersion?: string, options?: { signal?: AbortSignal }) => Promise<FhirReleaseFacts>} [getReleaseFacts]
 *   What the core package of a FHIR release says about its types; the
 *   catalog's own release when `fhirVersion` is omitted. Waits while packages
 *   are loading and makes no request of its own. Rejects with a
 *   `FhirPackageError` of kind `missing-package` that names the core package
 *   in `packageName` and `packageVersion` when the catalog has none for the release.
 * @category Core types
 */

// ─── Loading of FHIR packages ───────────────────────────────

/**
 * Load state of one package a catalog starts from.
 *
 * - `waiting` — not requested: automatic loading is switched off, or the package was removed.
 * - `loading` — being fetched, read from the cache or scanned.
 * - `loaded` — its definitions are in the catalog.
 * - `failed` — the last attempt failed; `error` says why.
 *
 * @typedef {object} FhirPackageLoadState - State of one configured or supplied package.
 * @property {string} name - Package name.
 * @property {string} version - Version as configured; may be `latest` or a wildcard.
 * @property {'waiting'|'loading'|'loaded'|'failed'} status - Where the package is.
 * @property {Error} [error] - Reason of the failure, a `FhirPackageError` as a rule.
 * @category Core types
 */

/**
 * Load state of a catalog, summarised over its packages. The first state that
 * applies counts:
 *
 * - `loading` — at least one package is loading.
 * - `failed` — at least one package failed; the others are usable.
 * - `idle` — at least one package waits to be requested with `retry()`.
 * - `ready` — every package is loaded.
 *
 * @typedef {object} FhirCatalogLoadState - Immutable snapshot returned by `getLoadState()`.
 * @property {'loading'|'failed'|'idle'|'ready'} status - Summary.
 * @property {ReadonlyArray<Readonly<FhirPackageLoadState>>} packages - One entry per
 *   package: the configured ones in configuration order, then the supplied ones.
 * @category Core types
 */

/**
 * A place where compact package indexes survive a page load. A `Map` is one;
 * `createIndexedDbPackageCache()` returns one for browsers and
 * `createFilePackageCache()` one for Node.js.
 *
 * The key consists of the format version of the index, the registry, the
 * package name and the exact version. The value is JSON-compatible. A cache
 * that throws, rejects, hangs or returns something else than what was stored
 * is ignored; it never makes loading a package fail.
 *
 * @typedef {object} FhirPackageCache - Asynchronous key-value store for package indexes.
 * @property {(key: string) => unknown} get - Returns the stored index, or a promise of it; `undefined` for an unknown key.
 * @property {(key: string, index: import('../fhir/package.js').FhirPackageIndex) => unknown} set - Stores an index; may return a promise.
 * @category Core types
 */

// ─── Facts about a FHIR release ─────────────────────────────

/**
 * What the core package of a FHIR release says about the types it defines.
 * Read from the package; no fact is built into the extension.
 *
 * @typedef {object} FhirReleaseFacts - Result of `getReleaseFacts()`.
 * @property {string} fhirVersion - FHIR version, for example `4.0.1`.
 * @property {FhirPackageRef} package - The core package the facts come from.
 * @property {ReadonlyArray<string>} resourceTypes - Names of the resource types, sorted.
 * @property {(type: string) => FhirTypeFacts | undefined} getType
 *   A resource type or complex data type by name; `undefined` when the release does not define it.
 * @property {(path: string) => FhirElementFacts | undefined} getElement
 *   An element by its path as the StructureDefinition writes it, for example
 *   `PlanDefinition.action.definition[x]`; `undefined` when the release has no such element.
 * @property {(parent: string) => ReadonlyMap<string, string> | undefined} getXmlElements
 *   The children of a type (`Coding`) or of an element with inline children
 *   (`PlanDefinition.action`) in the order FHIR XML requires. The key is the
 *   element name, with a choice expanded to one key per type
 *   (`timingDateTime`). The value says how to write it: `@` for an XML
 *   attribute, the lower-case name of a primitive type, `Resource` for an
 *   inline resource, otherwise the name to pass to `getXmlElements` for the children.
 * @category Core types
 */

/**
 * A resource type or complex data type of a FHIR release.
 *
 * @typedef {object} FhirTypeFacts - Facts about one type.
 * @property {string} name - Type name.
 * @property {'resource'|'complex-type'} kind - What the type is.
 * @property {boolean} abstract - `true` for a type without instances of its own.
 * @property {ReadonlyArray<FhirElementFacts>} elements - Every element below the
 *   type, at any depth, in the order of the snapshot.
 * @property {'definition'|'request'|'event'|null} workflowPattern - The first of
 *   `workflowPatterns`; `null` when the type follows none.
 * @property {ReadonlyArray<'definition'|'request'|'event'>} workflowPatterns - Workflow
 *   patterns of a resource type, in the order definition, request, event.
 * @property {1|2|3|4|5} [level] - Level derived from `category`.
 * @property {string} [category] - Resource-list category, for example `Clinical.Diagnostics`.
 * @category Core types
 */

/**
 * An element of a type, from the snapshot of its StructureDefinition.
 *
 * @typedef {object} FhirElementFacts - Facts about one element.
 * @property {string} path - Full path; a choice keeps its `[x]`.
 * @property {ReadonlyArray<Readonly<FhirElementType>>} types - Allowed types; more
 *   than one for a choice, empty for a `contentReference`.
 * @property {boolean} repeats - `true` when more than one value is allowed.
 * @property {boolean} attribute - `true` for an attribute in FHIR XML.
 * @property {string} [contentReference] - Path of the element whose content this one repeats.
 * @property {Readonly<FhirElementBinding>} [binding] - Value set of a `code` element.
 * @category Core types
 */

/**
 * A type an element allows.
 *
 * @typedef {object} FhirElementType - One allowed type.
 * @property {string} code - Type name, for example `canonical` or `Period`.
 * @property {ReadonlyArray<string>} targets - What a canonical or reference may
 *   point to: the type name for a type of the FHIR core (`Questionnaire`), the
 *   canonical URL for a profile. Empty when the definition states nothing.
 * @category Core types
 */

/**
 * The value set a `code` element is bound to.
 *
 * @typedef {object} FhirElementBinding - Binding of a `code` element.
 * @property {string} valueSet - Canonical URL without version.
 * @property {'required'|'extensible'|'preferred'|'example'} strength - Binding strength.
 * @property {ReadonlyArray<string>} [codes] - The codes of the value set, in its
 *   order. Absent when the package does not enumerate them (for example media types).
 * @property {ReadonlyArray<{ system: string, codes: ReadonlyArray<string> }>} [systems] - The
 *   same codes, by code system.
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
 * @property {Array<'resource'|'profile'|'extension'>} kinds - Definition kinds the packages contribute to the catalog.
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
 * @property {Array<'resource'|'profile'|'extension'>} [kinds] - Definition kinds to offer; resource types and profiles when omitted.
 * @property {string[]} [targetTypes] - Replaces the default annotatable BPMN types.
 * @property {string[]} [includeTypes] - Adds types to the defaults or to `targetTypes`.
 * @property {string[]} [excludeTypes] - Removes types after `targetTypes` and `includeTypes`.
 * @category Core types
 */

export {};
