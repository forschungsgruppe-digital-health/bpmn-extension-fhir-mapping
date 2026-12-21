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
  [key: string]: unknown;
}

/** The moddle factory injected by bpmn-js as the `moddle` service. */
export interface Moddle {
  create(type: string, properties?: Record<string, unknown>): ModdleElement;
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

export type FhirMappingKind = 'resource' | 'profile';

/** Plain-data form of `fm:FhirExtension`. */
export interface FhirExtensionData {
  /** Canonical URL of the extension's StructureDefinition. */
  url: string;
  label?: string;
  packageName?: string;
  packageVersion?: string;
}

/** Plain-data form of `fm:ElementMapping`. */
export interface ElementMappingData {
  /** FHIR element path, for example `Observation.code`. */
  path: string;
  value?: string;
  /** FHIR datatype name of `value`. */
  valueType?: string;
  /** Id of an `mt:Annotation` on the same BPMN element whose codings bind this path. */
  annotationRef?: string;
}

/** Plain-data form of `fm:Mapping`. At least one of `resourceType` and `profile` must be set. */
export interface FhirMappingData {
  id?: string;
  /** FHIR type name, for example `Observation`. Optional when `profile` is set. */
  resourceType?: string;
  /** Canonical URL of a StructureDefinition. Optional when `resourceType` is set. */
  profile?: string;
  kind?: FhirMappingKind;
  fhirVersion?: string;
  packageName?: string;
  packageVersion?: string;
  label?: string;
  /** How the BPMN element relates to the resource, for example `input`, `output`, `performs`. */
  role?: string;
  extensions?: FhirExtensionData[];
  elements?: ElementMappingData[];
}

// ─── FHIR catalog ───────────────────────────────────────────

export type FhirCatalogKind = 'resource' | 'profile' | 'extension';
export type FhirWorkflowPattern = 'definition' | 'request' | 'event';

/** One selectable resource type, profile or extension of a FHIR catalog. */
export interface FhirCatalogEntry {
  name: string;
  type: string;
  url: string;
  kind: FhirCatalogKind;
  title?: string;
  description?: string;
  baseDefinition?: string;
  level?: 1 | 2 | 3 | 4 | 5;
  module?: string;
  workflowPattern?: FhirWorkflowPattern | null;
  maturity?: string;
  fhirVersion: string;
  package: { name: string; version: string };
}

/** Search and filter criteria for a FHIR catalog. */
export interface FhirCatalogQuery {
  text?: string;
  kinds?: FhirCatalogKind[];
  levels?: number[];
  workflowPatterns?: Array<FhirWorkflowPattern | 'other'>;
  fhirVersion?: string;
  packages?: string[];
  limit?: number;
}

/** A searchable collection of FHIR resource types, profiles and extensions. */
export interface FhirCatalog {
  /** A caller that no longer needs the result aborts `options.signal`; a catalog may ignore it. */
  search(query: FhirCatalogQuery, options?: { signal?: AbortSignal }): Promise<{ entries: FhirCatalogEntry[]; total: number }>;
  get(url: string, options?: { signal?: AbortSignal }): Promise<FhirCatalogEntry | undefined>;
  listPackages(): Array<{ name: string; version: string; fhirVersion: string }>;
}

// ─── Configuration ──────────────────────────────────────────

export interface FhirPackageRef {
  name: string;
  version: string;
}

/** Resolved configuration of the extension. */
export interface FhirMappingConfig {
  fhirVersion: string;
  packages: readonly FhirPackageRef[];
  registry: string;
  kinds: readonly FhirCatalogKind[];
  targetTypes: readonly string[];
  excludeTypes: readonly string[];
}

/** User-supplied configuration accepted by `createMappingConfig()`. */
export interface FhirMappingConfigOverrides {
  fhirVersion?: string;
  packages?: Array<FhirPackageRef | string>;
  registry?: string;
  kinds?: FhirCatalogKind[];
  targetTypes?: string[];
  includeTypes?: string[];
  excludeTypes?: string[];
}

// ─── bpmn-js UI (types of the `…/properties-panel` and `…/diagram` subpaths) ──

/** Optional package loading a catalog may offer; detected at runtime by the properties panel. */
export interface FhirCatalogLoading {
  /** Loads a package; `version` is `latest` when the user gives none. */
  loadPackage?(ref: { name: string; version?: string }): Promise<unknown>;
  /** Entry kinds the catalog holds; the search offers only these. */
  kinds?: ReadonlyArray<FhirCatalogKind>;
  /** Resolves when the configured packages are loaded. */
  ready?(): Promise<void>;
  /** Configured packages that could not be loaded. */
  getLoadErrors?(): Array<{ package: { name: string; version?: string }; error: Error }>;
}

/** Display options of the properties-panel group and the diagram module. */
export interface FhirMappingPropertiesConfig {
  showMappings: boolean;
  showPackages: boolean;
  showBadges: boolean;
  showComments: boolean;
  searchDebounceMs: number;
  searchLimit: number;
}

/** Value of the bpmn-js service `fhirMappingServices`. */
export interface FhirMappingServices {
  config: Readonly<FhirMappingConfig>;
  catalog: (FhirCatalog & FhirCatalogLoading) | undefined;
}

/** Options of `createFhirMappingModule()` (exported from `…/properties-panel`). */
export interface FhirMappingModuleOptions extends Partial<FhirMappingPropertiesConfig> {
  catalog?: FhirCatalog & FhirCatalogLoading;
  config?: FhirMappingConfigOverrides | FhirMappingConfig;
}

/** bpmn-js services `fhirMappingBadgeRenderer` and `fhirMappingCommentVisibility`. */
export interface FhirMappingVisibilityService {
  isVisible(): boolean;
  setVisible(visible: boolean): void;
}

// ─── Exports of src/index.js ────────────────────────────────

/** The `fm:` moddle descriptor. Register as `moddleExtensions: { fm: fhirMappingModdle }`. */
export declare const fhirMappingModdle: ModdleDescriptor;

/** Package version. */
export declare const version: string;

export declare const FM_TYPES: Readonly<{
  MAPPINGS: 'fm:Mappings';
  MAPPING: 'fm:Mapping';
  FHIR_EXTENSION: 'fm:FhirExtension';
  ELEMENT_MAPPING: 'fm:ElementMapping';
  GENERATED_COMMENT: 'fm:GeneratedComment';
}>;

export declare function getMappingsContainer(element: DiagramElement | ModdleElement): ModdleElement | undefined;
export declare function getMappingsContainers(element: DiagramElement | ModdleElement): ModdleElement[];
export declare function getMappings(element: DiagramElement | ModdleElement): ModdleElement[];
export declare function getMapping(element: DiagramElement | ModdleElement, id: string): ModdleElement | undefined;
export declare function hasMappings(element: DiagramElement | ModdleElement): boolean;
export declare function getUsedMappingIds(element: DiagramElement | ModdleElement): string[];
export declare function isValidMappingId(id: unknown): boolean;
export declare function createMappingId(existingIds?: Iterable<string>): string;
export declare function toMappingData(mapping: ModdleElement): FhirMappingData;

export declare function addMapping(
  element: DiagramElement,
  data: FhirMappingData,
  ctx: MappingContext
): ModdleElement;
export declare function updateMapping(
  element: DiagramElement,
  mappingOrId: ModdleElement | string,
  data: Partial<FhirMappingData>,
  ctx: MappingContext
): ModdleElement;
export declare function removeMapping(
  element: DiagramElement,
  mappingOrId: ModdleElement | string,
  ctx: Pick<MappingContext, 'modeling'>
): boolean;

export declare const DEFAULT_MAPPING_CONFIG: Readonly<FhirMappingConfig>;
export declare const FHIR_CORE_PACKAGES: Readonly<Record<string, string>>;
export declare function createMappingConfig(overrides?: FhirMappingConfigOverrides): Readonly<FhirMappingConfig>;
export declare function isMappingTarget(
  element: DiagramElement | ModdleElement,
  config?: FhirMappingConfig
): boolean;

// ─── FHIR export (src/export/index.js) ──────────────────────

/** A construct the export could not represent, or a decision the user should know about. */
export interface ExportWarning {
  /** Stable machine-readable code, for example `loop-not-exported`. */
  code: string;
  /** Id of the BPMN element the warning is about. */
  elementId?: string;
  /** Human-readable explanation. */
  message: string;
}

export type WorkflowPattern = 'definition' | 'request' | 'event' | null;

/** Options of the FHIR export. */
export interface FhirExportOptions {
  /** `4.0.1` (default), `4.3.0`, `5.0.0`, or `R4`, `R4B`, `R5`. R5 is experimental. */
  fhirVersion?: string;
  /** Catalog used to look up workflow pattern and type of a mapping target. */
  catalog?: Pick<FhirCatalog, 'get'>;
  /** Workflow pattern lookup; takes precedence over `catalog`. `undefined` falls through. */
  getWorkflowPattern?: (
    type: string,
    mapping: FhirMappingData
  ) => WorkflowPattern | undefined | Promise<WorkflowPattern | undefined>;
  /** Base of the canonical URLs of the generated resources. */
  canonicalBase?: string;
  /** `Identifier.system` for identifiers that carry the original BPMN ids. */
  identifierSystem?: string;
  status?: 'draft' | 'active' | 'retired' | 'unknown';
  /** FHIR `dateTime` written to `date`; omitted by default. */
  date?: string;
  /** `Expression.language` for conditions whose BPMN language is not a media type. */
  expressionLanguage?: string;
  /** Also write `mt:` annotations of a flow node to `action.code`. */
  includeTerminology?: boolean;
}

/** A FHIR resource in JSON form. */
export interface FhirResource {
  resourceType: string;
  [key: string]: unknown;
}

export interface FhirExportResult {
  fhirVersion: string;
  bundle: FhirResource;
  resources: FhirResource[];
  warnings: ExportWarning[];
}

export interface FhirXmlExportResult {
  xml: string;
  warnings: ExportWarning[];
  fhirVersion: string;
}

/** The part of `BpmnModdle` that `exportFhirXmlFromBpmnXml()` uses. */
export interface BpmnXmlReader {
  fromXML(xml: string): Promise<{ rootElement: ModdleElement; warnings?: Array<{ message?: string }> }>;
}

export declare function exportFhir(definitions: ModdleElement, options?: FhirExportOptions): Promise<FhirExportResult>;
export declare function exportFhirXml(
  definitions: ModdleElement,
  options?: FhirExportOptions
): Promise<FhirXmlExportResult>;
export declare function exportFhirXmlFromBpmnXml(
  bpmnXml: string,
  options: FhirExportOptions & { moddle: BpmnXmlReader }
): Promise<FhirXmlExportResult>;
/** Experimental. */
export declare function exportConceptMap(
  definitions: ModdleElement,
  options?: FhirExportOptions
): Promise<{ conceptMap: FhirResource; warnings: ExportWarning[]; fhirVersion: string }>;
export declare function toFhirXml(
  resource: FhirResource,
  options?: { fhirVersion?: string; xmlDeclaration?: boolean; indent?: string }
): string;
// ─── FHIR catalog and packages (full API: the `…/fhir` entry point) ──

export declare const SUPPORTED_FHIR_VERSIONS: ReadonlyArray<string>;
export declare function createFhirCatalog(
  options?: import('./fhir/index.js').CreateFhirCatalogOptions
): import('./fhir/index.js').FhirPackageCatalog;
export declare function loadFhirPackage(
  options: import('./fhir/index.js').LoadFhirPackageOptions
): Promise<import('./fhir/index.js').FhirPackageIndex>;
export declare function isFhirPackageError(
  error: unknown,
  kind?: import('./fhir/index.js').FhirPackageErrorKind
): error is import('./fhir/index.js').FhirPackageError;
