/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`.
 *
 * The package is authored in JavaScript with JSDoc; this file mirrors the
 * public surface of `src/index.js` and the typedefs of `src/core/types.js`
 * for TypeScript consumers.
 */

// ─── bpmn-js / moddle ───────────────────────────────────────

/** A moddle element as produced by bpmn-moddle. */
export interface ModdleElement {
  $type: string;
  $parent?: ModdleElement;
  /** Tests the type of the element, including what it inherits from. Every element of bpmn-moddle has it. */
  $instanceOf?: (type: string) => boolean;
  [key: string]: unknown;
}

/** The moddle factory injected by bpmn-js as the `moddle` service. */
export interface Moddle {
  create(type: string, properties?: Record<string, unknown>): ModdleElement;
  createAny(name: string, nsUri: string, properties?: Record<string, unknown>): ModdleElement;
}

/** A bpmn-js diagram element (shape, connection or root). */
export interface DiagramElement {
  id?: string;
  businessObject: ModdleElement;
}

/** The part of the bpmn-js `modeling` service used for edits. */
export interface Modeling {
  updateModdleProperties(
    element: DiagramElement,
    moddleElement: ModdleElement,
    properties: Record<string, unknown>
  ): void;
}

/** bpmn-js services passed to the editing functions. */
export interface MappingContext {
  moddle: Moddle;
  modeling: Modeling;
  /**
   * The moddle element that carries the mappings, when it is not the business object of the
   * diagram element: the process of a pool (`pool.businessObject.processRef`).
   */
  target?: ModdleElement;
}

/** A bpmn-moddle extension descriptor (package definition). */
export interface ModdleDescriptor {
  name: string;
  uri: string;
  prefix: string;
  version?: string;
  xml?: { tagAlias?: string };
  types: Array<Record<string, unknown>>;
}

// ─── Mapping data ───────────────────────────────────────────

/** Whether a BPMN activity or event uses the FHIR resource, or creates or changes it. */
export type MappingRole = 'input' | 'output';

/** A FHIR extension that applies to the mapping target. */
export interface FhirExtensionData {
  /** Canonical URL of the extension's StructureDefinition. */
  url: string;
  label?: string;
  packageName?: string;
  packageVersion?: string;
}

/** A statement about one element of the mapping target. */
export interface ElementMappingData {
  /** FHIR element path without `[x]`, for example `Observation.code`. */
  path: string;
  /** Canonical URL of the code system of `value`, with `|version` where one is meant. */
  system?: string;
  value?: string;
  /** FHIR datatype of `value`; only needed for an element with a choice of types. */
  valueType?: string;
  /** Id of an `mt:Annotation` on the same BPMN element whose codings bind this path. */
  annotationRef?: string;
}

/** One FHIR mapping of a BPMN element. At least one of `resourceType` and `profile` must be set. */
export interface FhirMappingData {
  id?: string;
  /** FHIR type name, for example `Observation`. Optional when `profile` is set. */
  resourceType?: string;
  /** Canonical URL of a StructureDefinition. Optional when `resourceType` is set. */
  profile?: string;
  /** FHIR version of the target, for example `4.0.1` or `5.0.0`. */
  fhirVersion?: string;
  packageName?: string;
  packageVersion?: string;
  label?: string;
  /** Only for activities and events; a role read from a file can have another value. */
  role?: MappingRole | (string & {});
  extensions?: FhirExtensionData[];
  elements?: ElementMappingData[];
}

// ─── FHIR catalog ───────────────────────────────────────────

/** What a catalog entry is. */
export type FhirCatalogKind = 'resource' | 'profile' | 'extension';
/** The patterns of the FHIR Workflow module; a package may state others. */
export type FhirWorkflowPattern = 'definition' | 'request' | 'event' | (string & {});

/** One selectable resource type, profile or extension of a FHIR catalog. */
export interface FhirCatalogEntry {
  name: string;
  type: string;
  url: string;
  kind: FhirCatalogKind;
  title?: string;
  description?: string;
  baseDefinition?: string;
  /** Resource-list category as group and subgroup, for example `Clinical.Diagnostics`. */
  category?: string;
  /** The first of `workflowPatterns`; `null` when there is none. */
  workflowPattern?: FhirWorkflowPattern | null;
  workflowPatterns?: ReadonlyArray<FhirWorkflowPattern>;
  /** FHIR Maturity Model level. */
  maturity?: string;
  /** For example `trial-use` or `normative`. */
  standardsStatus?: string;
  /** For an extension: the element paths it may be used on. */
  contexts?: ReadonlyArray<string>;
  fhirVersion: string;
  package: { name: string; version: string };
}

/**
 * A search result: the definitions of one canonical URL. The fields of the entry are those of
 * the first release that meets the criteria; `releases` has the definition of every release
 * searched, in the order of the FHIR versions.
 */
export interface FhirCatalogMatch extends FhirCatalogEntry {
  releases: ReadonlyArray<FhirCatalogEntry>;
}

/**
 * Search and filter criteria for a FHIR catalog: AND between the criteria, OR within one. An
 * empty array selects nothing; `null` selects entries that do not state a value. `facets()`
 * lists the values there are.
 */
export interface FhirCatalogQuery {
  text?: string;
  kinds?: ReadonlyArray<FhirCatalogKind>;
  /** A group (`Clinical`, with everything in it) or a group and subgroup (`Clinical.Diagnostics`). */
  categories?: ReadonlyArray<string | null>;
  workflowPatterns?: ReadonlyArray<FhirWorkflowPattern | null>;
  maturities?: ReadonlyArray<string | null>;
  standardsStatuses?: ReadonlyArray<string | null>;
  /** For a profile the resource type it constrains. */
  types?: ReadonlyArray<string>;
  /** Package names. */
  packages?: ReadonlyArray<string>;
  /** In any spelling; the active versions when omitted. Reaches versions that are not active. */
  fhirVersions?: ReadonlyArray<string>;
  limit?: number;
}

/** A value of a filter with the number of results it leads to. */
export interface FhirCatalogFacetValue {
  /** Value for the query criterion of the same name; `null` for "not stated". */
  readonly value: string | null;
  /** Number of results when this value alone is chosen for the criterion. */
  readonly count: number;
  /** Subgroup of a category, release of a FHIR version. */
  readonly label?: string;
  /** Subgroups of a category group. */
  readonly values?: ReadonlyArray<FhirCatalogFacetValue>;
}

/** Everything the content can be filtered by; the names are those of `FhirCatalogQuery`. */
export interface FhirCatalogFacets {
  /** Number of results of the query. */
  readonly total: number;
  readonly kinds: ReadonlyArray<FhirCatalogFacetValue>;
  readonly categories: ReadonlyArray<FhirCatalogFacetValue>;
  readonly workflowPatterns: ReadonlyArray<FhirCatalogFacetValue>;
  readonly maturities: ReadonlyArray<FhirCatalogFacetValue>;
  readonly standardsStatuses: ReadonlyArray<FhirCatalogFacetValue>;
  readonly types: ReadonlyArray<FhirCatalogFacetValue>;
  readonly packages: ReadonlyArray<FhirCatalogFacetValue>;
  readonly fhirVersions: ReadonlyArray<FhirCatalogFacetValue>;
}

/** Options of the lookups of a catalog; a catalog may ignore them. */
export interface FhirCatalogLookupOptions {
  /** Aborted by a caller that no longer needs the result. */
  signal?: AbortSignal;
  /** `false` answers from the packages that are there instead of waiting for those still loading. */
  wait?: boolean;
}

/**
 * A searchable collection of FHIR resource types, profiles and extensions.
 *
 * `search`, `get` and `listPackages` are required. A catalog that loads
 * packages has the other members, too. One without `getLoadState` counts as
 * ready; one without `getReleaseFacts` cannot serve the export.
 *
 * A FHIR version may be given in any spelling (`R4`, `4.0`, `4.0.1`). `search`
 * and `get` reject only when the catalog cannot answer, not when nothing is found.
 *
 * The services of the user interface check the members when they are given the
 * catalog, and throw a `TypeError` when a required one is missing or one has another type.
 */
export interface FhirCatalog {
  /**
   * One result per canonical URL, whatever number of FHIR versions defines it; the best match of
   * a `text` first. `total` is the number of results before `limit`.
   */
  search(query: FhirCatalogQuery, options?: FhirCatalogLookupOptions): Promise<{ entries: FhirCatalogMatch[]; total: number }>;
  /**
   * The definition of the first of `fhirVersions` (by default the active versions) that has one,
   * else `undefined`. A `|version` suffix of the URL is ignored.
   */
  get(
    url: string,
    options?: FhirCatalogLookupOptions & { fhirVersions?: ReadonlyArray<string> }
  ): Promise<FhirCatalogEntry | undefined>;
  /** The packages the catalog holds at the moment, each with its FHIR version, empty when it is not known. */
  listPackages(): Array<{ name: string; version: string; fhirVersion: string }>;
  /** The values the content can be filtered by, with counts. */
  facets?(query?: FhirCatalogQuery, options?: FhirCatalogLookupOptions): Promise<FhirCatalogFacets>;
  /** The first active FHIR version: the default for new mappings and the export. */
  readonly fhirVersion?: string;
  /** The active FHIR versions, the default first; the same array until it changes. */
  readonly fhirVersions?: ReadonlyArray<string>;
  /**
   * Activates these FHIR versions and deactivates all others. Takes effect at once, loads what is
   * missing, and resolves when nothing is loading any more. Rejects with a `TypeError` for a
   * version that cannot be activated.
   */
  setFhirVersions?(fhirVersions: ReadonlyArray<string>): Promise<FhirCatalogLoadState>;
  /** Resolves when no package is loading any more; never rejects. */
  ready?(): Promise<void>;
  /** The current load state; the same frozen object until it changes. */
  getLoadState?(): FhirCatalogLoadState;
  /** Reports every change of the load state, the active versions or the package list; returns the function that ends it. */
  subscribe?(listener: (state: FhirCatalogLoadState) => void): () => void;
  /** Loads the packages that are `failed` or `waiting`; never rejects. */
  retry?(): Promise<FhirCatalogLoadState>;
  /**
   * What the core package of a FHIR release says about its types; the default
   * release when `fhirVersion` is omitted. Rejects with a `FhirPackageError` of kind
   * `missing-package` when the catalog has no core package of the release.
   */
  getReleaseFacts?(fhirVersion?: string, options?: { signal?: AbortSignal }): Promise<FhirReleaseFacts>;
  /**
   * What the packages of a FHIR release say about one type: the core package, else another
   * package the catalog holds for the release. `undefined` when none defines the type.
   */
  getTypeFacts?(type: string, options?: { fhirVersion?: string; signal?: AbortSignal }): Promise<FhirTypeFacts | undefined>;
}

// ─── Loading of FHIR packages ───────────────────────────────

/** Load state of one configured or supplied package. */
export interface FhirPackageLoadState {
  readonly name: string;
  /** As configured; may be `latest` or a wildcard. */
  readonly version: string;
  /** Absent as long as it is not known. */
  readonly fhirVersion?: string;
  /** `waiting`: not requested, because automatic loading is off or the package was removed. */
  readonly status: 'waiting' | 'loading' | 'loaded' | 'failed';
  /** Present for `failed`; a `FhirPackageError` as a rule. */
  readonly error?: Error;
}

/** A FHIR version the user can activate. */
export interface FhirVersionLoadState {
  readonly fhirVersion: string;
  /** For example `R4`. */
  readonly release?: string;
  readonly active: boolean;
  /** `idle`: its packages are not loaded; activating the version loads them. */
  readonly status: 'loading' | 'failed' | 'idle' | 'ready';
}

/** Load state of a catalog; the first status that applies counts. */
export interface FhirCatalogLoadState {
  /**
   * `loading`: at least one package is loading; `failed`: at least one failed, the others
   * are usable; `idle`: at least one waits for `retry()`; `ready`: all are loaded.
   */
  readonly status: 'loading' | 'failed' | 'idle' | 'ready';
  /** Every FHIR version that can be activated. */
  readonly versions: ReadonlyArray<FhirVersionLoadState>;
  /** The packages of the active FHIR versions and those whose version is not known yet. */
  readonly packages: ReadonlyArray<FhirPackageLoadState>;
}

/** Asynchronous key-value store for package indexes. A `Map` is one. */
export interface FhirPackageCache {
  get(key: string): unknown;
  set(key: string, index: import('./fhir/index.js').FhirPackageIndex): unknown;
}

// ─── Facts about a FHIR release ─────────────────────────────

/** What the core package of a FHIR release says about the types it defines. */
export interface FhirReleaseFacts {
  readonly fhirVersion: string;
  readonly package: Readonly<FhirPackageRef>;
  /** Names of the resource types, sorted. */
  readonly resourceTypes: ReadonlyArray<string>;
  getType(type: string): FhirTypeFacts | undefined;
  /** By the path of the StructureDefinition, for example `PlanDefinition.action.definition[x]`. */
  getElement(path: string): FhirElementFacts | undefined;
  /**
   * The children of a type or of an element with inline children, in the order FHIR XML requires.
   * Key: element name, a choice expanded to one key per type. Value: `@` for an XML attribute, the
   * lower-case name of a primitive, `Resource` for an inline resource, otherwise the name to pass
   * to `getXmlElements` for the children.
   */
  getXmlElements(parent: string): ReadonlyMap<string, string> | undefined;
}

/** A resource type or complex data type, as a FHIR package defines it. */
export interface FhirTypeFacts {
  readonly name: string;
  readonly kind: 'resource' | 'complex-type';
  readonly abstract: boolean;
  /** Every element below the type, at any depth, in snapshot order; empty when the definition has no snapshot. */
  readonly elements: ReadonlyArray<FhirElementFacts>;
  readonly workflowPattern: FhirWorkflowPattern | null;
  readonly workflowPatterns: ReadonlyArray<FhirWorkflowPattern>;
  readonly category?: string;
}

/** An element of a type, from the snapshot of its StructureDefinition. */
export interface FhirElementFacts {
  /** Full path; a choice keeps its `[x]`. */
  readonly path: string;
  /** Allowed types; empty for a `contentReference`. */
  readonly types: ReadonlyArray<FhirElementType>;
  readonly repeats: boolean;
  /** `true` for an attribute in FHIR XML. */
  readonly attribute: boolean;
  /** Path of the element whose content this one repeats. */
  readonly contentReference?: string;
  readonly binding?: FhirElementBinding;
}

/** A type an element allows. */
export interface FhirElementType {
  /** Type name, for example `canonical` or `Period`. */
  readonly code: string;
  /** What a canonical or reference may point to: core type names or profile URLs. */
  readonly targets: ReadonlyArray<string>;
}

/** Value set of a `code` element. */
export interface FhirElementBinding {
  /** Canonical URL without version. */
  readonly valueSet: string;
  readonly strength: 'required' | 'extensible' | 'preferred' | 'example';
  /** Absent when the package does not enumerate the codes. */
  readonly codes?: ReadonlyArray<string>;
  /** The same codes, by code system. */
  readonly systems?: ReadonlyArray<{ readonly system: string; readonly codes: ReadonlyArray<string> }>;
}

// ─── Configuration ──────────────────────────────────────────

/** A FHIR package by name and version. */
export interface FhirPackageRef {
  name: string;
  version: string;
}

/** Resolved configuration of the extension. */
export interface FhirMappingConfig {
  /** The active FHIR versions, the default first. */
  fhirVersions: readonly string[];
  /** The first of `fhirVersions`. */
  fhirVersion: string;
  packages: readonly FhirPackageRef[];
  registry: string;
  kinds: readonly FhirCatalogKind[];
  targetTypes: readonly string[];
  excludeTypes: readonly string[];
}

/** User-supplied configuration accepted by `createMappingConfig()`. */
export interface FhirMappingConfigOverrides {
  /** The active FHIR versions, the default first; `R4`, `4.0` and `4.0.1` mean the same. */
  fhirVersions?: ReadonlyArray<string>;
  /** Short form of `fhirVersions` for a single version. */
  fhirVersion?: string;
  /** The core packages of the active versions are added when they are not listed. */
  packages?: ReadonlyArray<FhirPackageRef | string>;
  registry?: string;
  kinds?: FhirCatalogKind[];
  targetTypes?: string[];
  includeTypes?: string[];
  excludeTypes?: string[];
}

// ─── bpmn-js UI (types of the `…/properties-panel` and `…/diagram` subpaths) ──

/** Optional package loading a catalog may offer; detected at runtime by the properties panel. */
export interface FhirCatalogLoading {
  /**
   * Loads a package; `version` is `latest` when the user gives none. A result with `name`,
   * `version`, `fhirVersion` and `entries` is reported to the user.
   */
  loadPackage?(ref: { name: string; version?: string }): Promise<unknown>;
  /** Entry kinds the catalog holds; the search offers only these, as far as the configuration includes them. */
  kinds?: ReadonlyArray<FhirCatalogKind>;
}

/** Display options of the properties-panel group. */
export interface FhirMappingPropertiesConfig {
  /** Show the mapping list of the selected element. Default `true`. */
  showMappings: boolean;
  /** Show the FHIR versions and packages of the catalog. Default `true`. */
  showPackages: boolean;
  /**
   * Draw `FM` badges initially. Default `true`. An option of the diagram module, which reads it
   * here for one more minor release when it has none of its own. Give it to
   * `createFhirMappingDiagramModule()` of `…/diagram`.
   */
  showBadges: boolean;
  /**
   * Generate BPMN comments after import when the diagram has none. Default `false`. An option of
   * the diagram module, like `showBadges`.
   */
  showComments: boolean;
  /** Milliseconds the catalog search waits after the last keystroke. Default `200`. */
  searchDebounceMs: number;
  /** Maximum number of search results requested. Default `50`. */
  searchLimit: number;
}

/** Value of the bpmn-js service `fhirMappingServices`. */
export interface FhirMappingServices {
  /** Current configuration; its FHIR versions are always those the catalog offers. */
  readonly config: Readonly<FhirMappingConfig>;
  readonly catalog: (FhirCatalog & FhirCatalogLoading) | undefined;
  /** Resolves with the load state when nothing is loading any more, also when loading failed. */
  ready(): Promise<FhirCatalogLoadState>;
  /**
   * Makes these FHIR versions the active ones, the default first. Takes effect at once, loads
   * what is missing and resolves with the load state. Loaded packages stay; mappings in the
   * diagram do not change. Rejects with a `TypeError` for a version that cannot be activated.
   */
  setFhirVersions(fhirVersions: ReadonlyArray<string>): Promise<FhirCatalogLoadState>;
  /** Short form of `setFhirVersions()` for a single version. */
  setFhirVersion(fhirVersion: string): Promise<FhirCatalogLoadState>;
  /** Replaces the whole configuration, optionally with the catalog for it. */
  setConfig(
    config: FhirMappingConfigOverrides | FhirMappingConfig,
    options?: { catalog?: FhirCatalog & FhirCatalogLoading }
  ): Promise<FhirCatalogLoadState>;
}

/** Options of `createFhirMappingModule()` (exported from `…/properties-panel`). */
export interface FhirMappingModuleOptions extends Partial<FhirMappingPropertiesConfig> {
  /** Used as given: the FHIR versions it offers are the active ones. */
  catalog?: FhirCatalog & FhirCatalogLoading;
  /** Creates the catalog for a configuration; gives every modeler its own. */
  createCatalog?: (config: Readonly<FhirMappingConfig>) => FhirCatalog & FhirCatalogLoading;
  config?: FhirMappingConfigOverrides | FhirMappingConfig;
}

/**
 * The bpmn-js services `fhirMappingBadgeRenderer` and `fhirMappingCommentVisibility`. They have
 * the same methods, but `setVisible()` does not do the same:
 *
 * - `fhirMappingBadgeRenderer` changes the view only. The BPMN XML stays as it is, there is no
 *   undo step, and it works in a viewer as well.
 * - `fhirMappingCommentVisibility` edits the diagram: it adds the comments to the BPMN XML or
 *   removes them, as one undo step. In a viewer it throws an `Error`.
 *
 * Do not write code that treats one like the other. A later breaking release gives each a type
 * of its own.
 */
export interface FhirMappingVisibilityService {
  /** Whether the badges are drawn, or whether the comments are part of the diagram. */
  isVisible(): boolean;
  /**
   * Shows or hides the badges or the comments; does nothing when they already are.
   *
   * @throws {Error} From `fhirMappingCommentVisibility` in a viewer, which cannot edit the diagram.
   */
  setVisible(visible: boolean): void;
}

// ─── Exports of src/index.js ────────────────────────────────

/** The `fm:` moddle descriptor. Register as `moddleExtensions: { fm: FhirMappingModdleDescriptor }`. */
export declare const FhirMappingModdleDescriptor: ModdleDescriptor;

/** Package version. */
export declare const version: string;

/** Namespaced moddle type names of the `fm:` extension. */
export declare const FM_TYPES: Readonly<{
  GENERATED_COMMENT: 'fm:GeneratedComment';
}>;

/** The FHIR ConceptMaps of an element that hold its mappings. */
export declare function getConceptMaps(element: DiagramElement | ModdleElement): ModdleElement[];
/** Reads all FHIR mappings of a BPMN element, in document order. Empty when there are none. */
export declare function getMappings(element: DiagramElement | ModdleElement): FhirMappingData[];
/** Finds one mapping of a BPMN element by its id; `undefined` when there is none. */
export declare function getMapping(element: DiagramElement | ModdleElement, id: string): FhirMappingData | undefined;
/** Tests whether a BPMN element carries at least one mapping. */
export declare function hasMappings(element: DiagramElement | ModdleElement): boolean;
/** Collects the mapping ids used on one BPMN element, in document order. */
export declare function getUsedMappingIds(element: DiagramElement | ModdleElement): string[];
/** Tests whether a value is acceptable as a mapping id: letters, digits, dot, underscore and hyphen. */
export declare function isValidMappingId(id: unknown): boolean;
/** Mints a mapping id `fm-map-<n>` that is not among `existingIds`. */
export declare function createMappingId(existingIds?: Iterable<string>): string;
/** Whether the mappings of an element have a role: activities and events. */
export declare function hasMappingRole(element: DiagramElement | ModdleElement): boolean;

/**
 * Adds a mapping and returns it as stored, with its id.
 *
 * @throws {TypeError} When the data is incomplete, a value cannot be stored, the element cannot
 *   have a role, or an id is malformed or already used on the element.
 */
export declare function addMapping(
  element: DiagramElement,
  data: FhirMappingData,
  ctx: MappingContext
): FhirMappingData & { id: string };
/**
 * Adds a list of mappings, at least one, in one undo step and only as a whole.
 *
 * @throws {TypeError} When one of the mappings is invalid; then nothing is added.
 */
export declare function addMapping(
  element: DiagramElement,
  data: ReadonlyArray<FhirMappingData>,
  ctx: MappingContext
): Array<FhirMappingData & { id: string }>;
/**
 * Changes the given fields and returns the mapping as stored. A field set to `undefined`, `null`
 * or an empty string is removed.
 *
 * @throws {TypeError} When the element does not carry the mapping or the result would be invalid.
 */
export declare function updateMapping(
  element: DiagramElement,
  mappingOrId: FhirMappingData | string,
  data: Partial<FhirMappingData>,
  ctx: MappingContext
): FhirMappingData;
/** Removes a mapping from a BPMN element. `false` when the element does not carry it. */
export declare function removeMapping(
  element: DiagramElement,
  mappingOrId: FhirMappingData | string,
  ctx: MappingContext
): boolean;

/** bpmn-js module that keeps the mappings when an element is copied or changes its type. */
export declare const FhirMappingCopyModule: Record<string, unknown>;

/** The default configuration: FHIR R4 with its core package, resource types and profiles, and the default BPMN element types. Deeply frozen. */
export declare const DEFAULT_MAPPING_CONFIG: Readonly<FhirMappingConfig>;
/** The FHIR core packages by FHIR version. Every active FHIR version loads its core package. */
export declare const FHIR_CORE_PACKAGES: Readonly<Record<string, string>>;
/**
 * Merges user configuration into the defaults, validates the result and returns it frozen.
 *
 * @throws {TypeError} When a value is malformed or a key is unknown.
 */
export declare function createMappingConfig(
  overrides?: FhirMappingConfigOverrides | FhirMappingConfig
): Readonly<FhirMappingConfig>;
/** Tests whether a BPMN element can be annotated under a configuration; the default configuration when omitted. */
export declare function isMappingTarget(
  element: DiagramElement | ModdleElement,
  config?: FhirMappingConfig
): boolean;

// ─── FHIR export (src/export/index.js) ──────────────────────

/** Code of an export warning. `docs/export.md` says what each one means; a new version can add codes. */
export type ExportWarningCode =
  | 'loop-not-exported'
  | 'multi-instance-not-exported'
  | 'unsupported-gateway'
  | 'unstructured-gateway'
  | 'multiple-conditions'
  | 'boundary-event-not-exported'
  | 'boundary-path-unconditional'
  | 'expression-language-not-exported'
  | 'element-without-id'
  | 'unsupported-event-definition'
  | 'timer-without-expression'
  | 'trigger-not-exported'
  | 'unsupported-subprocess'
  | 'compensation-not-exported'
  | 'called-element-not-resolved'
  | 'message-flow-not-exported'
  | 'participant-without-process'
  | 'unsupported-root-element'
  | 'lane-not-exported'
  | 'dangling-sequence-flow'
  | 'mapping-not-exported'
  | 'mapping-partly-exported'
  | 'data-mapping-not-connected'
  | 'mapping-without-type'
  | 'definition-without-canonical'
  | 'definition-not-referenceable'
  | 'multiple-definitions'
  | 'invalid-canonical'
  | 'activity-kind-not-allowed'
  | 'element-value-not-exported'
  | 'element-mapping-not-exported'
  | 'slice-not-exported'
  | 'value-type-ambiguous'
  | 'annotation-not-found'
  | 'annotation-without-coding'
  | 'terminology-annotation-not-exported'
  | 'role-defaulted'
  | 'unknown-role'
  | 'fhir-version-mismatch'
  | 'other-version-not-exported'
  | 'type-not-in-release'
  | 'type-not-in-core-package'
  | 'catalog-lookup-failed'
  | 'canonical-base-defaulted'
  | 'experimental-fhir-release'
  | 'not-a-moddle-element'
  | 'bpmn-parse-warning';

/** A construct the export could not represent, or a decision the user should know about. */
export interface ExportWarning {
  /** Stable machine-readable code, for example `loop-not-exported`. */
  code: ExportWarningCode;
  /** Id of the BPMN element the warning is about. */
  elementId?: string;
  /** Human-readable explanation. */
  message: string;
}

/** A pattern of the FHIR Workflow module; `null` for a type that follows none. */
export type WorkflowPattern = 'definition' | 'request' | 'event' | null;

/** Options of the FHIR export. */
export interface FhirExportOptions {
  /** Catalog that holds the core package of the release to write; the export waits for it. */
  catalog: Pick<FhirCatalog, 'get' | 'getReleaseFacts' | 'getTypeFacts'>;
  /**
   * The release to write in any spelling (`R4`, `4.0.1`), or the full version of a release outside
   * `FHIR_RELEASES`; the default version of the catalog when omitted. Any release but R4 and R4B is
   * experimental.
   */
  fhirVersion?: string;
  /** Workflow pattern lookup; takes precedence over the FHIR packages. `undefined` falls through. */
  getWorkflowPattern?: (
    type: string,
    mapping: FhirMappingData
  ) => WorkflowPattern | undefined | Promise<WorkflowPattern | undefined>;
  /**
   * Base of the canonical URLs of the generated resources. Default: the `targetNamespace` of the
   * BPMN definitions when that is an http(s) URL, else `http://example.org/fhir` with a warning.
   */
  canonicalBase?: string;
  /** `Identifier.system` for identifiers that carry the original BPMN ids. Default: the `targetNamespace`. */
  identifierSystem?: string;
  /** Publication status of the generated resources. Default `draft`. */
  status?: 'draft' | 'active' | 'retired' | 'unknown';
  /** FHIR `dateTime` written to `date`; omitted by default. */
  date?: string;
  /** `Expression.language` for conditions whose BPMN language is not a media type. Default `text/plain`. */
  expressionLanguage?: string;
  /** Also write `mt:` annotations of a flow node to `action.code`. Default `false`. */
  includeTerminology?: boolean;
}

/** A FHIR resource in JSON form. */
export interface FhirResource {
  resourceType: string;
  [key: string]: unknown;
}

/** Result of `exportFhir()`: the bundle, its resources one by one, and the warnings. */
export interface FhirExportResult {
  fhirVersion: string;
  bundle: FhirResource;
  resources: FhirResource[];
  warnings: ExportWarning[];
}

/** Result of `exportFhirXml()`: the bundle as FHIR XML, and the warnings. */
export interface FhirXmlExportResult {
  xml: string;
  warnings: ExportWarning[];
  fhirVersion: string;
}

/** The part of `BpmnModdle` that `exportFhirXmlFromBpmnXml()` uses. */
export interface BpmnXmlReader {
  /** Parses BPMN XML into its root element (`bpmn:Definitions`). */
  fromXML(xml: string): Promise<{ rootElement: ModdleElement; warnings?: Array<{ message?: string }> }>;
}

/**
 * Exports the annotated BPMN model as FHIR resources (plain objects in FHIR JSON form).
 *
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` names no FHIR version.
 * @throws {FhirPackageError} Of kind `missing-package` when the catalog does not hold the core package of the release;
 *   `packageName` and `packageVersion` say which one is needed.
 */
export declare function exportFhir(definitions: ModdleElement, options: FhirExportOptions): Promise<FhirExportResult>;
/**
 * Exports the annotated BPMN model as FHIR XML.
 *
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` names no FHIR version.
 * @throws {FhirPackageError} Of kind `missing-package` when the catalog does not hold the core package of the release.
 */
export declare function exportFhirXml(
  definitions: ModdleElement,
  options: FhirExportOptions
): Promise<FhirXmlExportResult>;
/**
 * Parses BPMN 2.0 XML and exports it as FHIR XML. `options.moddle` is a `BpmnModdle` instance
 * created with `{ fm: FhirMappingModdleDescriptor }`.
 *
 * @throws {TypeError} When `options.moddle` is missing or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` names no FHIR version.
 * @throws {FhirPackageError} Of kind `missing-package` when the catalog does not hold the core package of the release.
 */
export declare function exportFhirXmlFromBpmnXml(
  bpmnXml: string,
  options: FhirExportOptions & { moddle: BpmnXmlReader }
): Promise<FhirXmlExportResult>;
/**
 * Experimental. All mappings of a diagram, for every FHIR version, as one ConceptMap of FHIR R4.
 *
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element or an option is invalid.
 */
export declare function exportConceptMap(
  definitions: ModdleElement,
  options?: Pick<FhirExportOptions, 'canonicalBase' | 'identifierSystem' | 'status' | 'date'>
): Promise<{ conceptMap: FhirResource; xml: string; warnings: ExportWarning[]; fhirVersion: string }>;
/**
 * Serialises a FHIR resource to FHIR XML. `facts`: `await catalog.getReleaseFacts(version)`.
 *
 * @throws {TypeError} When `options.facts` is missing, the release does not define the resource
 *   type or one of its elements, or a value has the wrong JSON type.
 */
export declare function toFhirXml(
  resource: FhirResource,
  options: { facts: FhirReleaseFacts; xmlDeclaration?: boolean; indent?: string }
): string;
// ─── FHIR catalog and packages (full API: the `…/fhir` entry point) ──

/** `['4.0.1', '4.3.0', '5.0.0']` — the versions of the supported FHIR releases. */
export declare const SUPPORTED_FHIR_VERSIONS: ReadonlyArray<string>;
/**
 * Creates the catalog of the FHIR resource types, profiles and extensions a BPMN element can be
 * mapped to. It loads the core packages of the configured FHIR versions and the configured
 * packages, unless `autoLoad` is `false`. The defaults (FHIR R4) when `options` is omitted.
 *
 * @throws {TypeError} When the configuration is malformed.
 * @throws {FhirPackageError} Of kind `format` when a supplied index is damaged or was created by
 *   another version of this extension.
 */
export declare function createFhirCatalog(
  options?: import('./fhir/index.js').CreateFhirCatalogOptions
): import('./fhir/index.js').FhirPackageCatalog;
/**
 * Loads a FHIR package from a registry and reduces it to a compact index of its resource types,
 * profiles and extensions. The index is deeply frozen.
 *
 * @throws {FhirPackageError} A `FhirPackageError`; its `kind` says what went wrong.
 */
export declare function loadFhirPackage(
  options: import('./fhir/index.js').LoadFhirPackageOptions
): Promise<import('./fhir/index.js').FhirPackageIndex>;
/**
 * Tests whether a value is an error of the FHIR package layer, optionally of one kind such as
 * `not-found`. Works across duplicated copies of the package, where `instanceof` fails.
 */
export declare function isFhirPackageError(
  error: unknown,
  kind?: import('./fhir/index.js').FhirPackageErrorKind
): error is import('./fhir/index.js').FhirPackageError;
