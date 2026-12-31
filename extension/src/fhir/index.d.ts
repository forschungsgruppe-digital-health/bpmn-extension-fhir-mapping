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

/** A supported FHIR release with its version, core package and specification URL. */
export interface FhirRelease {
  release: 'R4' | 'R4B' | 'R5';
  fhirVersion: string;
  corePackage: string;
  specUrl: string;
}

/** The supported FHIR releases, oldest first; `4.0.1` (R4) is the default. */
export declare const FHIR_RELEASES: ReadonlyArray<Readonly<FhirRelease>>;
/** `['4.0.1', '4.3.0', '5.0.0']` — the versions of the supported FHIR releases. */
export declare const SUPPORTED_FHIR_VERSIONS: ReadonlyArray<string>;
/** Every spelling of a supported release (`R4`, `4.0`, `4.0.1`) gives the version of the release; `undefined` when the value names no FHIR version. */
export declare function normalizeFhirVersion(value: unknown): string | undefined;
/** Whether two versions, in any spelling, belong to one FHIR release. */
export declare function isSameFhirRelease(a: string | undefined, b: string | undefined): boolean;
/** Release label of a FHIR version: `R4` for `4.0.1`, `R4B` for `4.3.0`, `R5` for `5.0.0`. */
export declare function getFhirReleaseLabel(fhirVersion: string): string | undefined;
/** Looks up a supported FHIR release; `undefined` when the version is not supported. */
export declare function getFhirRelease(fhirVersion: string): Readonly<FhirRelease> | undefined;
/** Tests whether a FHIR version belongs to a supported release: R4, R4B or R5. */
export declare function isSupportedFhirVersion(fhirVersion: string): boolean;
/** The FHIR version a core package belongs to, by package name; `undefined` for any other package. */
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

/** What went wrong in the FHIR package layer. */
export type FhirPackageErrorKind =
  | 'network' | 'not-found' | 'http' | 'aborted' | 'timeout'
  | 'too-large' | 'integrity' | 'format' | 'argument' | 'unsupported'
  /** A core package is needed; `packageName` and `packageVersion` say which one to load. */
  | 'missing-package';

/** An error of the FHIR package layer; `kind` says what went wrong. */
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

/** Size guards applied while reading a package archive. `DEFAULT_PACKAGE_LIMITS` has the defaults. */
export interface FhirPackageLimits {
  /** Archive (download) size guard in bytes. A download that is compared with the registry's checksum is held in memory up to this size. */
  maxBytes?: number;
  /** Guard for the sum of all file sizes in the archive. */
  maxUnpackedBytes?: number;
  /** Guard for one file. */
  maxFileBytes?: number;
}

/** Options of `readFhirPackageArchive()`. */
export interface ReadFhirPackageOptions extends FhirPackageLimits {
  /** Kinds to keep; all three when omitted. */
  kinds?: FhirCatalogKind[];
  /** Used when `package.json` states no name. */
  name?: string;
  /** Used when `package.json` states no version. */
  version?: string;
  /** Maximum length of a kept description. Default `DEFAULT_DESCRIPTION_LENGTH` (240). */
  descriptionLength?: number;
  signal?: AbortSignal;
}

/** A request to a FHIR package registry. */
export interface FhirRegistryRequest {
  name: string;
  /** Registry base URL. Default `DEFAULT_FHIR_REGISTRY`. */
  registry?: string;
  /** Fetch implementation, for example one that signs in to a private registry. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/** Options of `loadFhirPackage()`. */
export interface LoadFhirPackageOptions extends FhirRegistryRequest, FhirPackageLimits {
  /** Exact version, `latest` or a wildcard such as `5.4.x`; `latest` when omitted. */
  version?: string;
  /** Let `latest` or a wildcard resolve to a pre-release. Default `false`. */
  includePrerelease?: boolean;
  /** Persistent cache; `false` also switches off sharing in memory. An own `fetch` shares nothing without a cache. */
  cache?: FhirPackageCache | false;
  /** How often to try again when the registry cannot be reached or answers with a server error. Default 0. */
  retries?: number;
}

/** One published version of a FHIR package. */
export interface FhirPackageVersionInfo {
  version: string;
  fhirVersion?: string;
  description?: string;
  prerelease: boolean;
}

/** What `readFhirPackageArchive()` reads a `.tgz` archive from. */
export type FhirArchiveSource = ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | Blob | Response;

/** The registry used when none is configured: `https://packages2.fhir.org/packages`. */
export declare const DEFAULT_FHIR_REGISTRY: string;
/** Well-known FHIR package registries, as values for the `registry` option. */
export declare const FHIR_REGISTRIES: Readonly<Record<'fhir' | 'simplifier' | 'fhir2', string>>;
/** The default size guards: 64 MiB for the archive, 512 MiB unpacked, 32 MiB for one file. */
export declare const DEFAULT_PACKAGE_LIMITS: Readonly<Required<FhirPackageLimits>>;
/** Default maximum length of a kept description: 240. */
export declare const DEFAULT_DESCRIPTION_LENGTH: number;

/**
 * Load a FHIR package from a registry and reduce it to a compact index of its
 * resource types, profiles and extensions.
 *
 * @param options - `name` of the package and, optionally, `version`, `registry`, `cache`, `signal` and limits.
 * @returns The package index, deeply frozen.
 * @throws {FhirPackageError} A `FhirPackageError`; its `kind` says what went wrong.
 */
export declare function loadFhirPackage(options: LoadFhirPackageOptions): Promise<FhirPackageIndex>;
/** Forgets the packages `loadFhirPackage()` keeps in memory. Persistent caches are not touched. */
export declare function clearFhirPackageCache(): void;
/** What the cache in the browser's IndexedDB has in addition to a package cache. */
export interface ClearablePackageCache {
  /** Empties the cache. */
  clear(): Promise<void>;
}
/** Package cache in the browser's IndexedDB. */
export declare function createIndexedDbPackageCache(options?: {
  /** Database name; `fdh-fhir-packages` when omitted. */
  name?: string;
  indexedDB?: IDBFactory;
}): FhirPackageCache & ClearablePackageCache;
/**
 * Lists the published versions of a FHIR package, newest first.
 *
 * @throws {FhirPackageError} Of kind `not-found`, `network`, `http`, `aborted`, `timeout`, `format` or `argument`.
 */
export declare function listFhirPackageVersions(
  options: FhirRegistryRequest
): Promise<{ name: string; latest?: string; versions: FhirPackageVersionInfo[] }>;
/**
 * Resolves a version request (an exact version, `latest` or a wildcard such as `5.4.x`) to a
 * published version; `latest` when `version` is omitted.
 *
 * @throws {FhirPackageError} Of kind `not-found` when no published version matches; otherwise as `listFhirPackageVersions()`.
 */
export declare function resolveFhirPackageVersion(
  options: FhirRegistryRequest & { version?: string; includePrerelease?: boolean }
): Promise<string>;
/**
 * The tarball URL of a package version on a registry; `DEFAULT_FHIR_REGISTRY` when `registry` is omitted.
 *
 * @throws {FhirPackageError} Of kind `argument` for a malformed name, version or registry.
 */
export declare function getFhirPackageUrl(name: string, version: string, registry?: string): string;
/** Compares two package versions by semantic-version precedence: negative when `a` is older, positive when newer, `0` when equal. */
export declare function compareFhirPackageVersions(a: string, b: string): number;

/**
 * Reads a FHIR package archive (`.tgz`) into a package index.
 *
 * @throws {FhirPackageError} Of kind `format`, `too-large`, `aborted` or `unsupported`.
 */
export declare function readFhirPackageArchive(
  source: FhirArchiveSource,
  options?: ReadFhirPackageOptions
): Promise<FhirPackageIndex>;
/**
 * Builds a package index from a `package.json` and parsed resources. StructureDefinitions,
 * ValueSets and CodeSystems are read; other resources are ignored.
 *
 * @throws {FhirPackageError} Of kind `format` when neither manifest nor options name the package.
 */
export declare function createFhirPackageIndex(
  manifest: object,
  resources: Iterable<object>,
  options?: { kinds?: FhirCatalogKind[]; descriptionLength?: number; name?: string; version?: string }
): FhirPackageIndex;
/**
 * What a core package says about the types of its FHIR release.
 *
 * @throws {FhirPackageError} Of kind `format` when the value is not a usable index, `missing-package`
 *   when the index does not describe a FHIR release.
 */
export declare function createFhirReleaseFacts(index: FhirPackageIndex): FhirReleaseFacts;
/**
 * From `fhirVersions`, else the core package the manifest describes or depends on, also of a
 * release that is not in `FHIR_RELEASES`; empty when none of them says it.
 */
export declare function getPackageFhirVersion(manifest: object | undefined): string;
/** Tests whether a value is a complete package index of the format this version reads. */
export declare function isFhirPackageIndex(value: unknown): value is FhirPackageIndex;
/** Decides what a StructureDefinition is for the catalog; `undefined` when it is not selectable. */
export declare function getStructureDefinitionKind(resource: object | null | undefined): FhirCatalogKind | undefined;
/** Reduces a StructureDefinition to the facts the catalog needs; `undefined` when it is not selectable or not of the `kinds` asked for. */
export declare function summarizeStructureDefinition(
  resource: object,
  options?: { kinds?: ReadonlyArray<FhirCatalogKind>; descriptionLength?: number; packageFhirVersion?: string }
): FhirDefinition | undefined;

// ─── Catalog ────────────────────────────────────────────────

/** A package a catalog holds. */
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

/** Options of `createFhirCatalog()`. */
export interface CreateFhirCatalogOptions {
  /** FHIR versions, packages and registry; the defaults (FHIR R4) when omitted. */
  config?: FhirMappingConfig | FhirMappingConfigOverrides;
  /** What an own `fetch` loads is neither shared nor cached, unless `cache` is given. */
  fetch?: typeof fetch;
  /** Persistent cache, for example `createIndexedDbPackageCache()`. Omitted: shared in memory only; `false`: not at all. */
  cache?: FhirPackageCache | false;
  /** `false` keeps the catalog from requesting packages on its own. Default `true`. */
  autoLoad?: boolean;
  /** Indexes created by `fdh-fhir-index` or the Vite plugin, complete or loaded on demand. */
  indexes?: Array<FhirPackageIndex | FhirPackageIndexReference>;
  /** Called when a configured package fails to load. */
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
 * @throws {TypeError} When the configuration is malformed.
 * @throws {FhirPackageError} Of kind `format` when a supplied index is damaged or was created by
 *   another version of this extension.
 */
export declare function createFhirCatalog(options?: CreateFhirCatalogOptions): FhirPackageCatalog;
/**
 * Converts a catalog entry of kind `resource` or `profile` to the data of a mapping, ready for `addMapping()`.
 *
 * @throws {TypeError} When the entry is an extension; use `toFhirExtensionData()` for those.
 */
export declare function toFhirMappingData(entry: FhirCatalogEntry): FhirMappingData;

// ─── Extensions ─────────────────────────────────────────────

/** The parts of a cross-version extension or profile URL. */
export interface CrossVersionReference {
  kind: 'extension' | 'profile';
  /** Major.minor of the defining release, for example `5.0`. */
  sourceVersion: string;
  sourceRelease?: string;
  path: string;
  resourceType: string;
}

/** A known extension or backport package. */
export interface FhirExtensionPackage {
  name: string;
  version: string;
  purpose: 'extensions-pack' | 'cross-version' | 'backport';
  description: string;
  sourceRelease?: string;
}

/** Known extension and backport packages by FHIR version. None is loaded by default. */
export declare const FHIR_EXTENSION_PACKAGES: Readonly<Record<string, ReadonlyArray<Readonly<FhirExtensionPackage>>>>;
/** The known extension and backport packages for a FHIR version; empty for an unknown version. */
export declare function getFhirExtensionPackages(
  fhirVersion: string,
  filter?: { purpose?: FhirExtensionPackage['purpose'] }
): ReadonlyArray<Readonly<FhirExtensionPackage>>;
/** Recognises a cross-version extension or profile URL (`http://hl7.org/fhir/{version}/StructureDefinition/extension-{Path}`); `null` for any other URL. */
export declare function parseCrossVersionExtensionUrl(url: string): CrossVersionReference | null;
/** Tests whether a URL is a cross-version extension URL. */
export declare function isCrossVersionExtensionUrl(url: string): boolean;
/**
 * Builds the cross-version extension URL of an element.
 *
 * @throws {TypeError} For a malformed path or an unknown version.
 */
export declare function buildCrossVersionExtensionUrl(options: { path: string; sourceVersion: string }): string;
/** Tests whether an extension may be used on a resource type, judged by the contexts its definition declares; one without contexts applies everywhere. */
export declare function extensionAppliesTo(
  entry: FhirCatalogEntry,
  resourceType: string
): boolean;
/**
 * Converts a catalog entry of kind `extension` to an item for the `extensions` of a mapping.
 *
 * @throws {TypeError} When the entry is not an extension.
 */
export declare function toFhirExtensionData(entry: FhirCatalogEntry): FhirExtensionData;
