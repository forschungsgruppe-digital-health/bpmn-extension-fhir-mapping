/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir`.
 */
import type {
  FhirCatalog,
  FhirCatalogEntry,
  FhirCatalogFacets,
  FhirCatalogKind,
  FhirCatalogLoadState,
  FhirCatalogLookupOptions,
  FhirCatalogMatch,
  FhirCatalogQuery,
  FhirExtensionData,
  FhirMappingConfig,
  FhirMappingConfigOverrides,
  FhirMappingData,
  FhirPackageCache,
  FhirPackageRef,
  FhirReleaseFacts,
  FhirTypeFacts,
  FhirWorkflowPattern
} from '../types.d.ts';

// ─── Versions ───────────────────────────────────────────────

export interface FhirRelease {
  release: 'R4' | 'R4B' | 'R5';
  fhirVersion: string;
  corePackage: string;
  specUrl: string;
}

export declare const FHIR_RELEASES: ReadonlyArray<Readonly<FhirRelease>>;
/** `['4.0.1', '4.3.0', '5.0.0']` — the versions of the supported FHIR releases. */
export declare const SUPPORTED_FHIR_VERSIONS: ReadonlyArray<string>;
/** Every spelling of a supported release (`R4`, `4.0`, `4.0.1`) gives the version of the release. */
export declare function normalizeFhirVersion(value: unknown): string | undefined;
/** Whether two versions, in any spelling, belong to one FHIR release. */
export declare function isSameFhirRelease(a: string | undefined, b: string | undefined): boolean;
export declare function getFhirReleaseLabel(fhirVersion: string): string | undefined;
export declare function getFhirRelease(fhirVersion: string): Readonly<FhirRelease> | undefined;
export declare function isSupportedFhirVersion(fhirVersion: string): boolean;
export declare function getFhirVersionOfCorePackage(packageName: string): string | undefined;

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

/**
 * One element of a type: path below the type, types, flags (`*` repeats, `@` XML attribute),
 * value set, binding strength. A type with targets is an array that starts with its name; a
 * content reference is a string that starts with `#`.
 */
export type FhirElementRow = readonly [
  path: string,
  types: string | ReadonlyArray<string | ReadonlyArray<string>>,
  flags?: string,
  valueSet?: string,
  strength?: string
];

/** Structure of a resource type or complex data type a package defines. */
export interface FhirTypeStructure {
  type: string;
  kind: 'resource' | 'complex-type';
  abstract?: true;
  elements: ReadonlyArray<FhirElementRow>;
}

/** Codes of a value set a `code` element is bound to, by code system. */
export interface FhirValueSetCodes {
  url: string;
  systems: ReadonlyArray<readonly [system: string, codes: ReadonlyArray<string>]>;
}

/** Version of the index format; an index of another version is rejected. */
export declare const FHIR_PACKAGE_INDEX_FORMAT: 2;

/** Compact, JSON-serialisable content of one FHIR package. */
export interface FhirPackageIndex {
  formatVersion: 2;
  name: string;
  version: string;
  /** Empty when unknown. */
  fhirVersion: string;
  title?: string;
  canonical?: string;
  /**
   * The licence the `package.json` of the package declares, as written there; empty when it
   * declares none. Absent in an index created before the licence was recorded.
   */
  license?: string;
  dependencies?: Record<string, string>;
  kinds: ReadonlyArray<FhirCatalogKind>;
  definitions: ReadonlyArray<FhirDefinition>;
  /** Empty for a package that defines no types. Read it through `createFhirReleaseFacts()`. */
  structures: ReadonlyArray<FhirTypeStructure>;
  valueSets: ReadonlyArray<FhirValueSetCodes>;
}

/** A supplied index that is loaded when it is needed, for example from a chunk of its own. */
export interface FhirPackageIndexReference {
  name: string;
  version: string;
  /** State it when the application supplies packages for several FHIR releases. */
  fhirVersion?: string;
  load(): Promise<FhirPackageIndex | { default: FhirPackageIndex }>;
}

export type FhirPackageErrorKind =
  | 'network' | 'not-found' | 'http' | 'aborted' | 'timeout'
  | 'too-large' | 'integrity' | 'format' | 'argument' | 'unsupported'
  /** A core package is needed; `packageName` and `packageVersion` say which one to load. */
  | 'missing-package';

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

/**
 * Test whether a value is an error of the FHIR package layer, optionally of one kind.
 * Works across duplicated copies of the package, where `instanceof` fails.
 *
 * @param error - Value to test.
 * @param kind - Required kind, for example `not-found` or `missing-package`.
 * @returns `true` for a matching error.
 */
export declare function isFhirPackageError(error: unknown, kind?: FhirPackageErrorKind): error is FhirPackageError;

export interface FhirPackageLimits {
  /** Archive (download) size guard in bytes. A download that is compared with the registry's checksum is held in memory up to this size. */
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
  /** Persistent cache; `false` also switches off sharing in memory. An own `fetch` shares nothing without a cache. */
  cache?: FhirPackageCache | false;
  /** How often to try again when the registry cannot be reached or answers with a server error. Default 0. */
  retries?: number;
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

/**
 * Load a FHIR package from a registry and reduce it to a compact index of its
 * resource types, profiles and extensions.
 *
 * @param options - `name` of the package and, optionally, `version`, `registry`, `cache`, `signal` and limits.
 * @returns The package index, deeply frozen.
 * @throws A `FhirPackageError`; its `kind` says what went wrong.
 */
export declare function loadFhirPackage(options: LoadFhirPackageOptions): Promise<FhirPackageIndex>;
export declare function clearFhirPackageCache(): void;
/** Package cache in the browser's IndexedDB. */
export declare function createIndexedDbPackageCache(options?: {
  /** Database name; `fdh-fhir-packages` when omitted. */
  name?: string;
  indexedDB?: IDBFactory;
}): FhirPackageCache & { clear(): Promise<void> };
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
/** What a core package says about the types of its FHIR release. */
export declare function createFhirReleaseFacts(index: FhirPackageIndex): FhirReleaseFacts;
/**
 * From `fhirVersions`, else the core package the manifest describes or depends on, also of a
 * release that is not in `FHIR_RELEASES`; empty when none of them says it.
 */
export declare function getPackageFhirVersion(manifest: object | undefined): string;
export declare function isFhirPackageIndex(value: unknown): value is FhirPackageIndex;
export declare function getStructureDefinitionKind(resource: object | null | undefined): FhirCatalogKind | undefined;
export declare function summarizeStructureDefinition(
  resource: object,
  options?: { kinds?: ReadonlyArray<FhirCatalogKind>; descriptionLength?: number; packageFhirVersion?: string }
): FhirDefinition | undefined;

// ─── Catalog ────────────────────────────────────────────────

export interface FhirCatalogPackage {
  name: string;
  version: string;
  /** Empty when the package depends on a core package whose FHIR version is not known. */
  fhirVersion: string;
  entries?: number;
  /** The licence the package declares; empty when it declares none, absent when not recorded. */
  license?: string;
  /** `registry`: from the registry or its cache; `added`: an index the application supplied. */
  source?: 'registry' | 'added';
}

/** The catalog returned by `createFhirCatalog()`: `FhirCatalog` plus package management. */
export interface FhirPackageCatalog extends FhirCatalog {
  readonly fhirVersion: string;
  readonly fhirVersions: ReadonlyArray<string>;
  setFhirVersions(fhirVersions: ReadonlyArray<string>): Promise<FhirCatalogLoadState>;
  readonly kinds: ReadonlyArray<FhirCatalogKind>;
  /**
   * Waits while packages are loading, at most until `options.signal` aborts
   * (rejects with kind `timeout` for `AbortSignal.timeout()`, otherwise with `aborted`).
   */
  search(
    query?: FhirCatalogQuery,
    options?: FhirCatalogLookupOptions
  ): Promise<{ entries: FhirCatalogMatch[]; total: number }>;
  facets(query?: FhirCatalogQuery, options?: FhirCatalogLookupOptions): Promise<FhirCatalogFacets>;
  listPackages(): FhirCatalogPackage[];
  ready(): Promise<void>;
  getLoadState(): FhirCatalogLoadState;
  subscribe(listener: (state: FhirCatalogLoadState) => void): () => void;
  retry(): Promise<FhirCatalogLoadState>;
  getReleaseFacts(fhirVersion?: string, options?: { signal?: AbortSignal }): Promise<FhirReleaseFacts>;
  getTypeFacts(type: string, options?: { fhirVersion?: string; signal?: AbortSignal }): Promise<FhirTypeFacts | undefined>;
  addPackage(index: FhirPackageIndex, options?: { kinds?: FhirCatalogKind[] }): FhirCatalogPackage;
  loadPackage(
    reference: { name: string; version?: string } | string,
    options?: { kinds?: FhirCatalogKind[]; signal?: AbortSignal }
  ): Promise<FhirCatalogPackage>;
  removePackage(name: string): boolean;
  /** The packages with the status `failed`. */
  getLoadErrors(): Array<{ package: FhirPackageRef; error: Error }>;
}

export interface CreateFhirCatalogOptions {
  config?: FhirMappingConfig | FhirMappingConfigOverrides;
  /** What an own `fetch` loads is neither shared nor cached, unless `cache` is given. */
  fetch?: typeof fetch;
  /** Persistent cache, for example `createIndexedDbPackageCache()`. Omitted: shared in memory only; `false`: not at all. */
  cache?: FhirPackageCache | false;
  /** `false` keeps the catalog from requesting packages on its own. */
  autoLoad?: boolean;
  /** Indexes created by `fdh-fhir-index` or the Vite plugin, complete or loaded on demand. */
  indexes?: Array<FhirPackageIndex | FhirPackageIndexReference>;
  onError?: (error: Error, reference: FhirPackageRef) => void;
  /** Time limit in ms for loading one configured or supplied package. Default 300000; `0` waits without limit. */
  loadTimeout?: number;
}

/**
 * Create the catalog of the FHIR resource types, profiles and extensions a BPMN
 * element can be mapped to. It loads the core packages of the configured FHIR
 * versions and the configured packages, unless `autoLoad` is `false`.
 *
 * @param options - Configuration, `fetch`, cache, supplied package indexes and time limit; the defaults (FHIR R4) when omitted.
 * @returns The catalog, with methods to load and remove packages.
 */
export declare function createFhirCatalog(options?: CreateFhirCatalogOptions): FhirPackageCatalog;
export declare function toFhirMappingData(entry: FhirCatalogEntry): FhirMappingData;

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
  entry: FhirCatalogEntry,
  resourceType: string
): boolean;
export declare function toFhirExtensionData(entry: FhirCatalogEntry): FhirExtensionData;
