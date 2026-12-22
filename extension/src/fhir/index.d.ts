/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir`.
 */
import type {
  FhirCatalog,
  FhirCatalogEntry,
  FhirCatalogKind,
  FhirCatalogQuery,
  FhirExtensionData,
  FhirMappingConfig,
  FhirMappingConfigOverrides,
  FhirMappingData,
  FhirPackageRef,
  FhirWorkflowPattern
} from '../types.d.ts';

export type FhirLevel = 1 | 2 | 3 | 4 | 5;

// ─── Versions ───────────────────────────────────────────────

export interface FhirRelease {
  release: 'R4' | 'R4B' | 'R5';
  fhirVersion: string;
  corePackage: string;
  specUrl: string;
}

export declare const FHIR_RELEASES: ReadonlyArray<Readonly<FhirRelease>>;
/** `['4.0.1', '4.3.0', '5.0.0']` — the FHIR versions with a bundled offline index. */
export declare const SUPPORTED_FHIR_VERSIONS: ReadonlyArray<string>;
export declare function normalizeFhirVersion(value: string): string | undefined;
export declare function getFhirReleaseLabel(fhirVersion: string): string | undefined;
export declare function getFhirRelease(fhirVersion: string): Readonly<FhirRelease> | undefined;
export declare function isSupportedFhirVersion(fhirVersion: string): boolean;
export declare function getFhirVersionOfCorePackage(packageName: string): string | undefined;

// ─── Classification ─────────────────────────────────────────

export interface FhirResourceClassification {
  /** Module level of the FHIR specification front page. */
  level?: FhirLevel;
  /** Module title, for example `Workflow`. Absent for a fallback result. */
  module?: string;
  moduleId?: string;
  /** `module`: from the resource's module; `category-fallback`: derived from the resource-list category. */
  levelSource?: 'module' | 'category-fallback';
}

export interface FhirModule {
  id: string;
  title: string;
  level: FhirLevel;
  url: string;
}

export declare const FHIR_LEVELS: ReadonlyArray<Readonly<{ level: FhirLevel; description: string }>>;
export declare const WORKFLOW_PATTERN_OVERRIDES: Readonly<Record<string, ReadonlyArray<FhirWorkflowPattern>>>;
export declare function listFhirModules(fhirVersion?: string): FhirModule[];
export declare function getModulesOfResourceType(resourceType: string, fhirVersion?: string): string[];
export declare function classifyResourceType(
  resourceType: string,
  fhirVersion?: string,
  options?: { category?: string }
): FhirResourceClassification;
export declare function resolveWorkflowPatterns(
  resourceType: string,
  patterns?: ReadonlyArray<string>
): FhirWorkflowPattern[];

// ─── Packages ───────────────────────────────────────────────

/** Compact form of one StructureDefinition. */
export interface FhirDefinition {
  kind: FhirCatalogKind;
  name: string;
  type: string;
  url: string;
  title?: string;
  description?: string;
  baseDefinition?: string;
  /** Present only when it differs from the package's FHIR version. */
  fhirVersion?: string;
  category?: string;
  maturity?: string;
  standardsStatus?: string;
  workflowPatterns?: FhirWorkflowPattern[];
  contexts?: string[];
}

/** Compact, JSON-serialisable content of one FHIR package. */
export interface FhirPackageIndex {
  formatVersion: 1;
  name: string;
  version: string;
  /** Empty when unknown. */
  fhirVersion: string;
  title?: string;
  canonical?: string;
  dependencies?: Record<string, string>;
  kinds: FhirCatalogKind[];
  definitions: FhirDefinition[];
}

export type FhirPackageErrorKind =
  | 'network' | 'not-found' | 'http' | 'aborted' | 'timeout'
  | 'too-large' | 'format' | 'argument' | 'unsupported';

export declare class FhirPackageError extends Error {
  constructor(message: string, details?: {
    kind?: FhirPackageErrorKind;
    packageName?: string;
    packageVersion?: string;
    url?: string;
    status?: number;
    cause?: unknown;
  });
  name: 'FhirPackageError';
  kind: FhirPackageErrorKind;
  packageName?: string;
  packageVersion?: string;
  url?: string;
  status?: number;
}

export declare function isFhirPackageError(error: unknown, kind?: FhirPackageErrorKind): error is FhirPackageError;

export interface FhirPackageLimits {
  /** Archive (download) size guard in bytes. */
  maxBytes?: number;
  /** Guard for the sum of all file sizes in the archive. */
  maxUnpackedBytes?: number;
  /** Guard for one file. */
  maxFileBytes?: number;
}

export interface ReadFhirPackageOptions extends FhirPackageLimits {
  kinds?: FhirCatalogKind[];
  /** Used when `package.json` states no name. */
  name?: string;
  /** Used when `package.json` states no version. */
  version?: string;
  descriptionLength?: number;
  signal?: AbortSignal;
}

export interface FhirRegistryRequest {
  name: string;
  registry?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface LoadFhirPackageOptions extends FhirRegistryRequest, FhirPackageLimits {
  /** Exact version, `latest` or a wildcard such as `5.4.x`; `latest` when omitted. */
  version?: string;
  includePrerelease?: boolean;
  kinds?: FhirCatalogKind[];
  /** `false` bypasses the in-memory cache. */
  cache?: boolean;
  descriptionLength?: number;
}

export interface FhirPackageVersionInfo {
  version: string;
  fhirVersion?: string;
  description?: string;
  prerelease: boolean;
}

export type FhirArchiveSource = ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | Blob | Response;

export declare const DEFAULT_FHIR_REGISTRY: string;
export declare const FHIR_REGISTRIES: Readonly<Record<'fhir' | 'simplifier' | 'fhir2', string>>;
export declare const DEFAULT_PACKAGE_LIMITS: Readonly<Required<FhirPackageLimits>>;
export declare const DEFAULT_DESCRIPTION_LENGTH: number;

export declare function loadFhirPackage(options: LoadFhirPackageOptions): Promise<FhirPackageIndex>;
export declare function clearFhirPackageCache(): void;
export declare function listFhirPackageVersions(
  options: FhirRegistryRequest
): Promise<{ name: string; latest?: string; versions: FhirPackageVersionInfo[] }>;
export declare function resolveFhirPackageVersion(
  options: FhirRegistryRequest & { version?: string; includePrerelease?: boolean }
): Promise<string>;
export declare function getFhirPackageUrl(name: string, version: string, registry?: string): string;
export declare function compareFhirPackageVersions(a: string, b: string): number;

export declare function readFhirPackageArchive(
  source: FhirArchiveSource,
  options?: ReadFhirPackageOptions
): Promise<FhirPackageIndex>;
export declare function createFhirPackageIndex(
  manifest: object,
  resources: Iterable<object>,
  options?: { kinds?: FhirCatalogKind[]; descriptionLength?: number; name?: string; version?: string }
): FhirPackageIndex;
export declare function getPackageFhirVersion(manifest: object | undefined): string;
export declare function isFhirPackageIndex(value: unknown): value is FhirPackageIndex;
export declare function getStructureDefinitionKind(resource: object | null | undefined): FhirCatalogKind | undefined;
export declare function summarizeStructureDefinition(
  resource: object,
  options?: { kinds?: ReadonlyArray<FhirCatalogKind>; descriptionLength?: number; packageFhirVersion?: string }
): FhirDefinition | undefined;

// ─── Catalog ────────────────────────────────────────────────

/** A catalog entry as `createFhirCatalog()` produces it: the contract plus optional details. */
export interface FhirCatalogEntryWithDetails extends FhirCatalogEntry {
  level?: FhirLevel;
  /** How `level` was determined. */
  levelSource?: 'module' | 'category-fallback';
  moduleId?: string;
  /** Resource-list category, for example `Clinical.Diagnostics`. */
  category?: string;
  /** All workflow patterns; `workflowPattern` is the first. */
  workflowPatterns?: ReadonlyArray<FhirWorkflowPattern>;
  standardsStatus?: string;
  /** For an extension: the element paths it may be used on. */
  contexts?: ReadonlyArray<string>;
}

export interface FhirCatalogPackage {
  name: string;
  version: string;
  fhirVersion: string;
  entries?: number;
  source?: 'bundled' | 'registry' | 'added';
}

/** The catalog returned by `createFhirCatalog()`: `FhirCatalog` plus package management. */
export interface FhirPackageCatalog extends FhirCatalog {
  readonly fhirVersion: string;
  readonly kinds: ReadonlyArray<FhirCatalogKind>;
  /** Waits for the initial packages, at most until `options.signal` aborts (rejects with kind `aborted`). */
  search(
    query?: FhirCatalogQuery,
    options?: { signal?: AbortSignal }
  ): Promise<{ entries: FhirCatalogEntryWithDetails[]; total: number }>;
  /** Prefers the definition of the catalog's own FHIR release. */
  get(url: string, options?: { signal?: AbortSignal }): Promise<FhirCatalogEntryWithDetails | undefined>;
  listPackages(): FhirCatalogPackage[];
  /** Resolves when the initial packages are loaded or have failed; never rejects. */
  ready(): Promise<void>;
  addPackage(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[] }): FhirCatalogPackage;
  loadPackage(
    reference: { name: string; version?: string } | string,
    options?: { kinds?: FhirCatalogKind[]; signal?: AbortSignal }
  ): Promise<FhirCatalogPackage>;
  removePackage(name: string): boolean;
  getLoadErrors(): Array<{ package: FhirPackageRef; error: Error }>;
}

export interface CreateFhirCatalogOptions {
  config?: FhirMappingConfig | FhirMappingConfigOverrides;
  fetch?: typeof fetch;
  /** `false` keeps the catalog from requesting configured packages without a bundled index. */
  autoLoad?: boolean;
  /** Pre-built package indexes, for example from `fdh-fhir-index` or the Vite plugin. */
  indexes?: FhirPackageIndex[];
  onError?: (error: Error, reference: FhirPackageRef) => void;
  /** Time limit in ms for one initial package load from the registry. Default 60000; `0` waits without limit. */
  loadTimeout?: number;
}

export declare function createFhirCatalog(options?: CreateFhirCatalogOptions): FhirPackageCatalog;
export declare function toFhirMappingData(entry: FhirCatalogEntry): FhirMappingData;
export declare function hasBundledFhirIndex(reference: string | { name: string; version?: string }): boolean;
export declare function loadBundledFhirIndex(
  reference: string | { name: string; version?: string },
  options?: { kinds?: ReadonlyArray<FhirCatalogKind> }
): Promise<FhirPackageIndex | undefined>;

// ─── Extensions ─────────────────────────────────────────────

export interface CrossVersionReference {
  kind: 'extension' | 'profile';
  /** Major.minor of the defining release, for example `5.0`. */
  sourceVersion: string;
  sourceRelease?: string;
  path: string;
  resourceType: string;
}

export interface FhirExtensionPackage {
  name: string;
  version: string;
  purpose: 'extensions-pack' | 'cross-version' | 'backport';
  description: string;
  sourceRelease?: string;
}

export declare const FHIR_EXTENSION_PACKAGES: Readonly<Record<string, ReadonlyArray<Readonly<FhirExtensionPackage>>>>;
export declare function getFhirExtensionPackages(
  fhirVersion: string,
  filter?: { purpose?: FhirExtensionPackage['purpose'] }
): ReadonlyArray<Readonly<FhirExtensionPackage>>;
export declare function parseCrossVersionExtensionUrl(url: string): CrossVersionReference | null;
export declare function isCrossVersionExtensionUrl(url: string): boolean;
export declare function buildCrossVersionExtensionUrl(options: { path: string; sourceVersion: string }): string;
export declare function extensionAppliesTo(
  entry: FhirCatalogEntry & { contexts?: ReadonlyArray<string> },
  resourceType: string
): boolean;
export declare function toFhirExtensionData(entry: FhirCatalogEntry): FhirExtensionData;
