import type { FhirCatalogKind } from '../types.d.ts';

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

// The virtual module `virtual:fdh-fhir-packages` is declared in `./client.d.ts`
// (`…/vite/client`): an ambient module declaration has to live in a script file.
