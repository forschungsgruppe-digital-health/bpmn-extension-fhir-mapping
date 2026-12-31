import type { FhirCatalogKind } from '../types.d.ts';

/** Options of the Vite plugin. */
export interface FhirMappingVitePluginOptions {
  /** Installed packages to index, by name; every installed FHIR package when omitted, `[]` for none. */
  packages?: string[];
  /** Installed packages to leave out. */
  exclude?: string[];
  /** Packages to fetch from the registry at build time, as `name@version`. */
  fetchPackages?: string[];
  /** Registry base URL; `https://packages2.fhir.org/packages` when omitted. */
  registry?: string;
  /** Where fetched indexes are kept; `node_modules/.cache/fdh-fhir-packages` when omitted. */
  cacheDirectory?: string;
  /** For example one that signs in to a private registry; then nothing is kept unless `cacheDirectory` is given. */
  fetch?: typeof fetch;
  /** How often to repeat a failed download. Default 3. */
  retries?: number;
  /** Kinds to keep; all three when omitted. */
  kinds?: FhirCatalogKind[];
  /** Project root; Vite's `root` when omitted. */
  root?: string;
}

/**
 * Creates the Vite plugin that indexes FHIR packages at build time. The default export of
 * `virtual:fdh-fhir-packages` is an array of references for `createFhirCatalog({ indexes })`;
 * each index is a chunk of its own that the catalog loads when it needs the package.
 */
export function fhirMappingVitePlugin(options?: FhirMappingVitePluginOptions): unknown;
export default fhirMappingVitePlugin;

// The virtual module `virtual:fdh-fhir-packages` is declared in `./client.d.ts`
// (`…/vite/client`): an ambient module declaration has to live in a script file.
