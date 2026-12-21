import type { FhirCatalogKind } from '../types.d.ts';
import type { FhirPackageIndex } from '../fhir/index.js';

export interface FhirMappingVitePluginOptions {
  /** Package names to index; every installed FHIR package when omitted. */
  packages?: string[];
  /** Package names to leave out. */
  exclude?: string[];
  /** Kinds to keep; all three when omitted. */
  kinds?: FhirCatalogKind[];
  /** Project root; Vite's `root` when omitted. */
  root?: string;
}

export function fhirMappingVitePlugin(options?: FhirMappingVitePluginOptions): unknown;
export default fhirMappingVitePlugin;

declare module 'virtual:fdh-fhir-packages' {
  const indexes: FhirPackageIndex[];
  export default indexes;
}
