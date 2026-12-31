/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir/node`.
 */
import type { FhirCatalogKind, FhirPackageCache } from '../types.d.ts';
import type { FhirPackageIndex } from './index.js';

/** An installed FHIR package and the directory it was found in. */
export interface DiscoveredFhirPackage {
  name: string;
  version: string;
  directory: string;
}

/** Where to look for installed FHIR packages, and for which. */
export interface FhirPackageDiscoveryOptions {
  /** Project root; the current working directory when omitted. */
  root?: string;
  /** Restrict to these package names. */
  packages?: string[];
  /** Package names to leave out. */
  exclude?: string[];
}

/** What to keep when a package directory is indexed. */
export interface FhirPackageDirectoryOptions {
  /** Kinds to keep; all three when omitted. */
  kinds?: FhirCatalogKind[];
  /** Maximum length of a kept description. Default 240. */
  descriptionLength?: number;
}

/** Tests whether a `package.json` describes a FHIR package. */
export declare function isFhirPackageManifest(manifest: unknown): boolean;
/**
 * Reads an unpacked FHIR package from a directory into a package index. Only the JSON files
 * directly in the folder are read.
 *
 * @throws {Error} When the folder has no readable `package.json`.
 */
export declare function readFhirPackageDirectory(
  directory: string,
  options?: FhirPackageDirectoryOptions
): FhirPackageIndex;
/**
 * Finds the FHIR packages installed for a project, in its `node_modules` folder and in those of
 * its parent directories, sorted by name. The nearest installation of a package wins.
 *
 * @throws {Error} When a package listed in `packages` is missing or is not a FHIR package.
 */
export declare function discoverFhirPackages(options?: FhirPackageDiscoveryOptions): DiscoveredFhirPackage[];
/**
 * Discovers the installed FHIR packages of a project and indexes them: one index per package,
 * sorted by package name.
 *
 * @throws {Error} As `discoverFhirPackages()` and `readFhirPackageDirectory()`.
 */
export declare function buildFhirPackageIndexes(
  options?: FhirPackageDiscoveryOptions & FhirPackageDirectoryOptions
): FhirPackageIndex[];

/** Options of `loadFhirPackageIndexes()`. */
export interface LoadFhirPackageIndexesOptions extends FhirPackageDiscoveryOptions {
  /** Packages to fetch from the registry, as `name@version`. Nothing is requested when omitted. */
  fetchPackages?: string[];
  /** Registry base URL; `https://packages2.fhir.org/packages` when omitted. */
  registry?: string;
  /** Where fetched indexes are kept; `node_modules/.cache/fdh-fhir-packages` when omitted. */
  cacheDirectory?: string;
  /** For example one that signs in to a private registry; then nothing is kept unless `cacheDirectory` is given. */
  fetch?: typeof fetch;
  /** How often to repeat a failed download. Default 3. */
  retries?: number;
  /** Time limit for one package in ms. Default 300000. */
  timeout?: number;
  /** Kinds to keep; all three when omitted. */
  kinds?: FhirCatalogKind[];
}

/**
 * Indexes the installed FHIR packages and fetches those named in `fetchPackages`.
 *
 * @throws {Error} When a package is missing or cannot be fetched; the message says what to do.
 */
export declare function loadFhirPackageIndexes(options?: LoadFhirPackageIndexesOptions): Promise<FhirPackageIndex[]>;
/** Package cache that keeps every index as a JSON file in a directory. */
export declare function createFilePackageCache(directory: string): FhirPackageCache;
/** Source text of an ES module with the index as default export. */
export declare function toIndexModule(index: FhirPackageIndex): string;
/** Source text of an ES module whose default export lists the indexes as references loaded on demand. */
export declare function toReferenceModule(
  indexes: ReadonlyArray<FhirPackageIndex>,
  specifierOf: (index: FhirPackageIndex) => string
): string;
