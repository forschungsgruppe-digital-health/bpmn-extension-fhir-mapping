/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir/node`.
 */
import type { FhirCatalogKind } from '../types.d.ts';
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
