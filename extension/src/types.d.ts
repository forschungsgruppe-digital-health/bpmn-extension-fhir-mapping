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
  search(query: FhirCatalogQuery): Promise<{ entries: FhirCatalogEntry[]; total: number }>;
  get(url: string): Promise<FhirCatalogEntry | undefined>;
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
