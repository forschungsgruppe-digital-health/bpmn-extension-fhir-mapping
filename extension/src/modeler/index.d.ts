/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler`.
 */
import type {
  FhirCatalog,
  FhirCatalogLoading,
  FhirMappingConfig,
  FhirMappingConfigOverrides,
  FhirMappingPropertiesConfig,
  FhirPackageCache,
  FhirPackageRef,
  ModdleDescriptor
} from '../types.d.ts';
import type { FhirPackageIndex, FhirPackageIndexReference } from '../fhir/index.d.ts';

export type { FhirMappingServices } from '../types.d.ts';

/** Catalog and display options of `createDefaultFhirMappingModule()`. */
export interface DefaultFhirMappingModuleOptions extends Partial<FhirMappingPropertiesConfig> {
  /** Catalog to use instead of the default one, as given, until `setConfig()` is called. */
  catalog?: FhirCatalog & FhirCatalogLoading;
  /** Fetch implementation for registry requests of the default catalog. What it loads is not cached unless `cache` is given. */
  fetch?: typeof fetch;
  /** Persistent cache; the browser's IndexedDB when neither `cache` nor `fetch` is given. `false` keeps nothing. */
  cache?: FhirPackageCache | false;
  /** `false` keeps the default catalog from requesting packages on its own. */
  autoLoad?: boolean;
  /** Package indexes created at build time, for one or several FHIR releases. */
  indexes?: Array<FhirPackageIndex | FhirPackageIndexReference>;
  /** Called when a configured package fails to load. */
  onError?: (error: Error, reference: FhirPackageRef) => void;
  /** Time limit in milliseconds for loading one configured package (default 300000); `0` switches it off. */
  loadTimeout?: number;
}

/**
 * One bpmn-js module with the default FHIR catalog, the properties-panel
 * group, the `FM` badges and the generated comments. The service `fhirMappingServices` it
 * provides is a `FhirMappingServices`.
 *
 * @throws {TypeError} When the configuration or an option is malformed.
 */
export declare function createDefaultFhirMappingModule(
  config?: FhirMappingConfigOverrides | FhirMappingConfig,
  options?: DefaultFhirMappingModuleOptions
): object;

/** The `fm:` moddle descriptor. Register as `moddleExtensions: { fm: FhirMappingModdleDescriptor }`. */
export declare const FhirMappingModdleDescriptor: ModdleDescriptor;
