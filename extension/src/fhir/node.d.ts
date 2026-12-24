/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir/node`.
 */
import type { FhirCatalogKind, FhirPackageCache } from '../types.d.ts';
import type { FhirPackageIndex } from './index.js';

export interface DiscoveredFhirPackage {
  name: string;
  version: string;
  directory: string;
}

export interface FhirPackageDiscoveryOptions {
  /** Project root; the current working directory when omitted. */
  root?: string;
  /** Restrict to these package names. */
  packages?: string[];
  /** Package names to leave out. */
  exclude?: string[];
}

export interface FhirPackageDirectoryOptions {
  kinds?: FhirCatalogKind[];
  descriptionLength?: number;
}

export declare function isFhirPackageManifest(manifest: unknown): boolean;
export declare function readFhirPackageDirectory(
  directory: string,
  options?: FhirPackageDirectoryOptions
): FhirPackageIndex;
export declare function discoverFhirPackages(options?: FhirPackageDiscoveryOptions): DiscoveredFhirPackage[];
export declare function buildFhirPackageIndexes(
  options?: FhirPackageDiscoveryOptions & FhirPackageDirectoryOptions
): FhirPackageIndex[];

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
  kinds?: FhirCatalogKind[];
}

/** Indexes the installed FHIR packages and fetches those named in `fetchPackages`. */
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
