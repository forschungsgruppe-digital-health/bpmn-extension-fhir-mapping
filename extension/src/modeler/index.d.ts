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
  FhirPackageRef,
  ModdleDescriptor
} from '../types.d.ts';
import type { FhirPackageIndex } from '../fhir/index.d.ts';

/** Catalog and display options of `createDefaultFhirMappingModule()`. */
export interface DefaultFhirMappingModuleOptions extends Partial<FhirMappingPropertiesConfig> {
  /** Catalog to use instead of the default one. */
  catalog?: FhirCatalog & FhirCatalogLoading;
  /** Fetch implementation for registry requests of the default catalog. */
  fetch?: typeof fetch;
  /** `false` keeps the default catalog from requesting packages without a bundled index. */
  autoLoad?: boolean;
  /** Pre-built package indexes for the default catalog. */
  indexes?: FhirPackageIndex[];
  /** Called when a configured package fails to load. */
  onError?: (error: Error, reference: FhirPackageRef) => void;
  /** Time limit in milliseconds for one initial package load (default 60000); `0` switches it off. */
  loadTimeout?: number;
}

/** Value of the bpmn-js service `fhirMappingServices` provided by the default module. */
export interface SwitchableFhirMappingServices {
  /** Current mapping configuration. */
  readonly config: Readonly<FhirMappingConfig>;
  /** Current FHIR catalog. */
  readonly catalog: FhirCatalog & FhirCatalogLoading;
  /**
   * Switch to another FHIR release. Registry, kinds and annotatable BPMN types
   * are kept; packages loaded for the previous release are dropped. Resolves
   * with the new catalog when its packages are loaded.
   */
  setFhirVersion(fhirVersion: string): Promise<FhirCatalog & FhirCatalogLoading>;
  /** Replace the whole configuration, optionally with the catalog for it. */
  setConfig(
    config: FhirMappingConfigOverrides | FhirMappingConfig,
    options?: { catalog?: FhirCatalog & FhirCatalogLoading }
  ): Promise<FhirCatalog & FhirCatalogLoading>;
}

/**
 * One bpmn-js module with the default FHIR catalog, the properties-panel
 * group, the `FM` badges and the generated comments.
 */
export declare function createDefaultFhirMappingModule(
  config?: FhirMappingConfigOverrides | FhirMappingConfig,
  options?: DefaultFhirMappingModuleOptions
): object;

/** The `fm:` moddle descriptor. Register as `moddleExtensions: { fm: fhirMappingModdle }`. */
export declare const fhirMappingModdle: ModdleDescriptor;
