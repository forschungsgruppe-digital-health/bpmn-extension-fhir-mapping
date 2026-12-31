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
 * @property {string} $type - Namespaced type name, for example `bpmn:Task`.
 * @property {ModdleElement} [$parent] - Owning element, maintained by the model.
 * @property {(type: string) => boolean} [$instanceOf] - Tests the type, including what it
 *   inherits from. Every element of bpmn-moddle has it, a copy made with JSON or
 *   `structuredClone()` does not. The export and `isMappingTarget()` need it.
 * @category Core types
 */

/**
 * The moddle factory injected by bpmn-js as the `moddle` service.
 *
 * @typedef {object} Moddle - Factory used to create BPMN and FHIR mapping moddle elements.
 * @property {(type: string, properties?: Record<string, unknown>) => ModdleElement} create
 *   Creates a new element of the given namespaced type.
 * @property {(name: string, namespace: string, properties?: Record<string, unknown>) => ModdleElement} createAny
 *   Creates a generic element of a namespace without descriptor; FHIR XML is stored this way.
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
 * @property {(element: DiagramElement, moddleElement: ModdleElement, properties: Record<string, unknown>) => void} updateModdleProperties
 *   Updates properties of a moddle element through the command stack.
 * @category Core types
 */

/**
 * Services needed to edit mappings.
 *
 * @typedef {object} MappingContext - bpmn-js services passed to the editing functions.
 * @property {Moddle} moddle - The `moddle` service (`modeler.get('moddle')`).
 * @property {Modeling} modeling - The `modeling` service (`modeler.get('modeling')`).
 * @property {ModdleElement} [target] - The moddle element that carries the
 *   mappings, when it is not the business object of the diagram element: the
 *   process of a pool (`pool.businessObject.processRef`).
 * @category Core types
 */

// ─── Mapping data ───────────────────────────────────────────

/**
 * A FHIR extension that applies to a mapping target, including cross-version
 * extensions (for example an R5 element made available in R4).
 *
 * @typedef {object} FhirExtensionData - FHIR extension of a mapping target.
 * @property {string} url - Canonical URL of the extension's StructureDefinition,
 *   once per mapping.
 * @property {string} [label] - Display text.
 * @property {string} [packageName] - FHIR package the extension comes from.
 * @property {string} [packageVersion] - Version of that package.
 * @category Core types
 */

/**
 * A statement about one element of a mapping target: its value, or where the
 * value comes from. Without both it says that the element matters.
 *
 * @typedef {object} ElementMappingData - Statement about one FHIR element.
 * @property {string} path - FHIR element path, for example `Observation.code`.
 *   An element with a choice of types has its name without `[x]`: `Observation.value`.
 *   Spaces, square brackets and `%` are not possible, and a colon only before the name
 *   of a slice: it has no index and no URL. It does not end with a dot.
 * @property {string} [system] - Code system of `value`, for an element that holds a coding.
 * @property {string} [value] - Fixed value, as text.
 * @property {string} [valueType] - FHIR data type of the value. Needed only for an
 *   element with a choice of types; for every other one the FHIR package states it.
 * @property {string} [annotationRef] - Id of an `mt:Annotation` (from
 *   bpmn-extension-medical-terminology) on the same BPMN element whose codings
 *   are the value.
 * @category Core types
 */

/**
 * One FHIR mapping target of a BPMN element.
 *
 * At least one of `resourceType` and `profile` must be set. In the BPMN file a
 * mapping is a target of a FHIR ConceptMap; this is its plain-data form.
 *
 * @typedef {object} FhirMappingData - Mapping of a BPMN element to a FHIR resource type or profile.
 * @property {string} [id] - Identifier, unique among the mappings of one BPMN element.
 * @property {string} [resourceType] - FHIR type name, for example `Observation`.
 *   Optional when `profile` is set.
 * @property {string} [profile] - Canonical URL of a StructureDefinition.
 *   Optional when `resourceType` is set.
 * @property {string} [fhirVersion] - FHIR version of the target, for example `4.0.1`.
 * @property {string} [packageName] - FHIR package the target was selected from.
 * @property {string} [packageVersion] - Version of that package.
 * @property {string} [label] - Display text.
 * @property {'input'|'output'|(string & {})} [role] - Whether the BPMN element uses the resource
 *   (`input`) or creates, records or changes it (`output`). Only for activities
 *   and events. A code from a file that stands for neither is returned as it is.
 * @property {FhirExtensionData[]} [extensions] - FHIR extensions that apply to the target.
 * @property {ElementMappingData[]} [elements] - Statements about elements of the target.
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
 * @property {string} [category] - Category in the resource list of the
 *   specification, as group and subgroup (`Clinical.Diagnostics`). A profile or
 *   extension has the category of its resource type. Absent when the packages state none.
 * @property {string|null} [workflowPattern] - The first of `workflowPatterns`;
 *   `null` when there is none.
 * @property {ReadonlyArray<string>} [workflowPatterns] - Patterns of the FHIR Workflow
 *   module the resource type follows, in lower case: `definition`, `request`,
 *   `event`, or whatever else a package states.
 * @property {string} [maturity] - FHIR Maturity Model level, for example `3`.
 * @property {string} [standardsStatus] - Standards status, for example `trial-use`.
 * @property {ReadonlyArray<string>} [contexts] - For an extension: the element paths it may be used on.
 * @property {string} fhirVersion - FHIR version of the definition.
 * @property {{ name: string, version: string }} package - Package the entry was loaded from.
 * @category Core types
 */

/**
 * A search result: the definitions of one canonical URL. A core resource type
 * has the same URL in every FHIR release, so it is one result, whatever number
 * of FHIR versions is searched.
 *
 * The fields of the entry itself are those of the first release that meets the
 * criteria. `releases` has the definition of every release searched, also of
 * those that do not meet them — a resource type may follow a workflow pattern
 * in one release only. To map several versions at once, convert the entries of
 * the chosen releases with `toFhirMappingData()`.
 *
 * @typedef {FhirCatalogEntry & { releases: ReadonlyArray<FhirCatalogEntry> }} FhirCatalogMatch -
 *   Catalog entry with its counterparts; `releases` has at least one item, in the order of the FHIR versions.
 * @category Core types
 */

/**
 * Search and filter criteria for a FHIR catalog. All criteria are optional and
 * are combined with AND; the values within one array criterion with OR. An
 * empty array selects nothing. `null` selects the entries that do not state a
 * value for the criterion.
 *
 * Which values there are depends on the packages; `facets()` of the catalog
 * lists them.
 *
 * @typedef {object} FhirCatalogQuery - Query accepted by {@link FhirCatalog}.
 * @property {string} [text] - Free text matched against name, title, type, URL and description.
 * @property {ReadonlyArray<'resource'|'profile'|'extension'>} [kinds] - Entry kinds.
 * @property {ReadonlyArray<string|null>} [categories] - Categories: a group (`Clinical`,
 *   with everything in it) or a group and subgroup (`Clinical.Diagnostics`).
 * @property {ReadonlyArray<string|null>} [workflowPatterns] - Workflow patterns.
 * @property {ReadonlyArray<string|null>} [maturities] - FHIR Maturity Model levels.
 * @property {ReadonlyArray<string|null>} [standardsStatuses] - Standards statuses.
 * @property {ReadonlyArray<string>} [types] - Types; for a profile the resource type it constrains.
 * @property {ReadonlyArray<string>} [packages] - Package names.
 * @property {ReadonlyArray<string>} [fhirVersions] - FHIR versions in any spelling; the
 *   active ones when omitted. A version named here is searched even when it is not active.
 * @property {number} [limit] - Maximum number of results to return.
 * @category Core types
 */

/**
 * A value the content of a catalog can be filtered by.
 *
 * @typedef {object} FhirCatalogFacetValue - Value of a filter with its count.
 * @property {string|null} value - Value for the criterion of the same name in
 *   {@link FhirCatalogQuery}; `null` stands for "not stated" and comes last.
 * @property {number} count - Number of results when this value alone is chosen for the criterion.
 * @property {string} [label] - Short name where it differs from the value: the
 *   subgroup of a category, the release of a FHIR version (`R4`).
 * @property {ReadonlyArray<FhirCatalogFacetValue>} [values] - The subgroups of a category group.
 * @category Core types
 */

/**
 * What the content of a catalog can be filtered by. Every property except
 * `total` is a criterion of {@link FhirCatalogQuery} and lists the values that
 * occur in the packages of the active FHIR versions — also those with the
 * count 0, so that a list of filters does not change its length while the user
 * filters.
 *
 * A count takes every other criterion of the query and its text into account,
 * but not the criterion itself: the numbers next to a filter say what choosing
 * another value would find.
 *
 * @typedef {object} FhirCatalogFacets - Result of `facets()`.
 * @property {number} total - Number of results of the query, as `search()` reports it.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} kinds - Resource, profile, extension.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} categories - Category groups, each with its subgroups in `values`.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} workflowPatterns - Definition, request, event, then others.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} maturities - FHIR Maturity Model levels.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} standardsStatuses - Standards statuses.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} types - Types. With `kinds: ['profile']`
 *   in the query, those with a count are the resource types that have profiles.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} packages - Package names.
 * @property {ReadonlyArray<FhirCatalogFacetValue>} fhirVersions - The active FHIR versions, the default first.
 * @category Core types
 */

/**
 * How a lookup deals with packages that are still loading. A catalog may ignore it.
 *
 * @typedef {object} FhirCatalogLookupOptions - Options of `search()`, `facets()` and `get()`.
 * @property {AbortSignal} [signal] - Aborted by a caller that no longer needs the result.
 * @property {boolean} [wait] - `false` answers from the packages that are there; the
 *   caller asks again when `subscribe` reports a change. By default the catalog
 *   waits for the packages of the FHIR versions concerned.
 * @category Core types
 */

/**
 * A searchable collection of FHIR resource types, profiles and extensions from
 * the loaded FHIR packages.
 *
 * `search`, `get` and `listPackages` are required. The other members are what
 * `createFhirCatalog()` adds for catalogs that load packages; a consumer checks
 * for them before it uses them. A catalog without `getLoadState` counts as
 * ready, one without `fhirVersions` offers what it has, one without `facets`
 * has no filters, and one without `getReleaseFacts` cannot serve the export.
 * A member that is there has the type written here: the services of the user
 * interface reject any other catalog with a `TypeError` when they are given it.
 *
 * The properties panel and the export rely on what is written here and on
 * nothing else. A FHIR version may be given in any spelling (`R4`, `4.0`,
 * `4.0.1`), and nothing that is not found is an error: `search` and `get`
 * reject only when the catalog cannot answer, and the user sees the message.
 *
 * @typedef {object} FhirCatalog - Contract between FHIR package loading and its consumers.
 * @property {(query: FhirCatalogQuery, options?: FhirCatalogLookupOptions) => Promise<{ entries: FhirCatalogMatch[], total: number }>} search
 *   Finds entries, one result per canonical URL; everything for a query without
 *   criteria. The best match of a `text` comes first. `total` is the number of
 *   results before `limit` is applied.
 * @property {(url: string, options?: FhirCatalogLookupOptions & { fhirVersions?: ReadonlyArray<string> }) => Promise<FhirCatalogEntry|undefined>} get
 *   Looks up one entry by canonical URL. A `|version` suffix of the URL is
 *   ignored: a mapping keeps the canonical as the user wrote it, and the export
 *   passes it on like that. Several FHIR versions may define the URL: the first
 *   of `options.fhirVersions` that does answers, by default the first active
 *   one. A caller that needs a certain version names it, and gets no other.
 *   Resolves with `undefined` when none has the URL.
 * @property {() => Array<{ name: string, version: string, fhirVersion: string }>} listPackages
 *   Lists the packages the catalog holds at the moment, without waiting for
 *   those that are loading. Each names its FHIR version, empty when it is not
 *   known: the panel compares it with that of a mapping.
 * @property {(query?: FhirCatalogQuery, options?: FhirCatalogLookupOptions) => Promise<FhirCatalogFacets>} [facets]
 *   Lists the values the content can be filtered by, with counts.
 * @property {string} [fhirVersion] - The first active FHIR version: the default
 *   for new mappings and the export.
 * @property {ReadonlyArray<string>} [fhirVersions] - The active FHIR versions,
 *   the default first. The same array until it changes.
 * @property {(fhirVersions: ReadonlyArray<string>) => Promise<FhirCatalogLoadState>} [setFhirVersions]
 *   Activates these FHIR versions, in any spelling, and deactivates all others.
 *   Takes effect at once, loads what is missing, and resolves when nothing is
 *   loading any more. Rejects with a `TypeError` for a version that cannot be activated.
 * @property {() => Promise<void>} [ready]
 *   Resolves when no package is loading any more — loaded or failed. Never rejects.
 * @property {() => FhirCatalogLoadState} [getLoadState]
 *   The current load state. Returns the same frozen object until it changes.
 * @property {(listener: (state: FhirCatalogLoadState) => void) => () => void} [subscribe]
 *   Calls `listener` after every change of the load state, of the active FHIR
 *   versions or of the package list. Returns the function that ends the subscription.
 * @property {() => Promise<FhirCatalogLoadState>} [retry]
 *   Loads the packages of the load state that are `failed` or `waiting`, also
 *   when automatic loading is switched off. Resolves with the state after the
 *   attempt and never rejects.
 * @property {(fhirVersion?: string, options?: { signal?: AbortSignal }) => Promise<FhirReleaseFacts>} [getReleaseFacts]
 *   What the core package of a FHIR release says about its types; the default
 *   release when `fhirVersion` is omitted. Waits while packages are loading and
 *   makes no request of its own. Rejects with a `FhirPackageError` of kind
 *   `missing-package` that names the core package in `packageName` and
 *   `packageVersion` when the catalog has none for the release.
 * @property {(type: string, options?: { fhirVersion?: string, signal?: AbortSignal }) => Promise<FhirTypeFacts | undefined>} [getTypeFacts]
 *   What the packages of a FHIR release say about one type: the core package,
 *   else another package the catalog holds for the release. `undefined` when
 *   none defines the type. Waits like `getReleaseFacts` and makes no request.
 * @category Core types
 */

// ─── Loading of FHIR packages ───────────────────────────────

/**
 * Load state of one package a catalog needs for its active FHIR versions.
 *
 * - `waiting` — not requested: automatic loading is switched off, or the package was removed.
 * - `loading` — being fetched, read from the cache or scanned.
 * - `loaded` — its definitions are in the catalog.
 * - `failed` — the last attempt failed; `error` says why.
 *
 * @typedef {object} FhirPackageLoadState - State of one configured or supplied package.
 * @property {string} name - Package name.
 * @property {string} version - Version as configured; may be `latest` or a wildcard.
 * @property {string} [fhirVersion] - FHIR version of the package; absent as long as it is not known.
 * @property {'waiting'|'loading'|'loaded'|'failed'} status - Where the package is.
 * @property {Error} [error] - Reason of the failure, a `FhirPackageError` as a rule.
 * @category Core types
 */

/**
 * A FHIR version the user can activate: a supported release, or one that a
 * package of the catalog is written for.
 *
 * - `idle` — its packages are not loaded; activating the version loads them.
 * - `loading`, `failed`, `ready` — as in {@link FhirCatalogLoadState}, for the packages of this version.
 *
 * @typedef {object} FhirVersionLoadState - State of one FHIR version.
 * @property {string} fhirVersion - FHIR version, for example `4.0.1`.
 * @property {string} [release] - Release label, for example `R4`.
 * @property {boolean} active - Whether the catalog offers the entries of this version.
 * @property {'loading'|'failed'|'idle'|'ready'} status - Where its packages are.
 * @category Core types
 */

/**
 * Load state of a catalog, summarised over the packages of its active FHIR
 * versions. The first state that applies counts:
 *
 * - `loading` — at least one package is loading.
 * - `failed` — at least one package failed; the others are usable.
 * - `idle` — at least one package waits to be requested with `retry()`.
 * - `ready` — every package is loaded.
 *
 * @typedef {object} FhirCatalogLoadState - Immutable snapshot returned by `getLoadState()`.
 * @property {'loading'|'failed'|'idle'|'ready'} status - Summary.
 * @property {ReadonlyArray<Readonly<FhirVersionLoadState>>} versions - Every FHIR version
 *   that can be activated, oldest supported release first.
 * @property {ReadonlyArray<Readonly<FhirPackageLoadState>>} packages - The packages of the
 *   active FHIR versions and those whose version is not known yet: the
 *   configured ones in configuration order, then the others.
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
 * A resource type or complex data type, as a FHIR package defines it.
 *
 * @typedef {object} FhirTypeFacts - Facts about one type.
 * @property {string} name - Type name.
 * @property {'resource'|'complex-type'} kind - What the type is.
 * @property {boolean} abstract - `true` for a type without instances of its own.
 * @property {ReadonlyArray<FhirElementFacts>} elements - Every element below the
 *   type, at any depth, in the order of the snapshot; empty when the
 *   definition has no snapshot.
 * @property {string|null} workflowPattern - The first of
 *   `workflowPatterns`; `null` when the type follows none.
 * @property {ReadonlyArray<string>} workflowPatterns - Workflow patterns of a
 *   resource type, in the order definition, request, event, others.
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
 * @property {ReadonlyArray<string>} fhirVersions - The active FHIR versions, the default first.
 * @property {string} fhirVersion - The first of `fhirVersions`: the default for new mappings and the export.
 * @property {ReadonlyArray<FhirPackageRef>} packages - FHIR packages to load, including the core packages of the active versions.
 * @property {string} registry - Base URL of the npm-compatible FHIR package registry.
 * @property {ReadonlyArray<'resource'|'profile'|'extension'>} kinds - Definition kinds the packages contribute to the catalog.
 * @property {ReadonlyArray<string>} targetTypes - BPMN element types that can be annotated.
 * @property {ReadonlyArray<string>} excludeTypes - BPMN element types excluded even if a listed type matches by inheritance.
 * @category Core types
 */

/**
 * User-supplied configuration. Everything is optional; omitted values fall
 * back to the defaults.
 *
 * @typedef {object} FhirMappingConfigOverrides - Argument of `createMappingConfig()`.
 * @property {ReadonlyArray<string>} [fhirVersions] - The active FHIR versions, the
 *   default first. `R4`, `4.0` and `4.0.1` mean the same.
 * @property {string} [fhirVersion] - Short form of `fhirVersions` for a single version.
 * @property {ReadonlyArray<FhirPackageRef|string>} [packages] - Packages to load, as
 *   objects or as `name@version` strings. The core packages of the active
 *   versions are added when they are not listed.
 * @property {string} [registry] - Registry base URL.
 * @property {Array<'resource'|'profile'|'extension'>} [kinds] - Definition kinds to offer; resource types and profiles when omitted.
 * @property {string[]} [targetTypes] - Replaces the default annotatable BPMN types.
 * @property {string[]} [includeTypes] - Adds types to the defaults or to `targetTypes`.
 * @property {string[]} [excludeTypes] - Removes types after `targetTypes` and `includeTypes`.
 * @category Core types
 */

export {};
