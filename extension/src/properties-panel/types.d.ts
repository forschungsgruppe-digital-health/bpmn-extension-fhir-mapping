/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel`.
 */
import type {
  DiagramElement,
  FhirMappingModuleOptions,
  FhirMappingPropertiesConfig,
  FhirMappingServices,
  ModdleElement
} from '../types.d.ts';

export type {
  FhirCatalogLoading,
  FhirMappingModuleOptions,
  FhirMappingPropertiesConfig,
  FhirMappingServices
} from '../types.d.ts';

/** bpmn-js module for the "FHIR mapping" properties group. */
export interface FhirMappingPropertiesPanelModuleDefinition {
  /** Modules it needs: the one that keeps mappings on copy and paste. */
  __depends__: object[];
  __init__: string[];
  fhirMappingPropertiesProvider: [string, Function];
  /** Reports package problems to a findings layer, when the editor has one. */
  fhirMappingFindings: [string, Function];
  fhirMappingPropertiesConfig: [string, FhirMappingPropertiesConfig];
}

/** Properties-panel module with the default display options. */
declare const FhirMappingPropertiesPanelModule: FhirMappingPropertiesPanelModuleDefinition;
export default FhirMappingPropertiesPanelModule;

/**
 * Build the properties-panel module with display options.
 *
 * @throws {TypeError} When an option is malformed.
 */
export declare function createFhirMappingPropertiesPanelModule(
  config?: Partial<FhirMappingPropertiesConfig>
): FhirMappingPropertiesPanelModuleDefinition;

/**
 * The bpmn-js module of the extension: the `fhirMappingServices` service, the
 * properties-panel group and the diagram module.
 *
 * @throws {TypeError} When an option is malformed.
 */
export declare function createFhirMappingModule(options?: FhirMappingModuleOptions): object;

/**
 * Create the value of the bpmn-js service `fhirMappingServices`.
 *
 * @throws {TypeError} When the catalog does not follow the `FhirCatalog` contract or the configuration is malformed.
 */
export declare function createFhirMappingServices(
  options?: Pick<FhirMappingModuleOptions, 'catalog' | 'createCatalog' | 'config'> & {
    /** The bpmn-js `eventBus`; changes are reported there as `fhirMapping.packages.changed`. */
    eventBus?: { on: Function; fire: Function };
  }
): FhirMappingServices;

/** Default display options. */
export declare const DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG: Readonly<FhirMappingPropertiesConfig>;

/**
 * Merge display options into the defaults and validate them.
 *
 * @throws {TypeError} When a value has the wrong type or a key is unknown.
 */
export declare function resolveFhirMappingPropertiesConfig(
  config?: Partial<FhirMappingPropertiesConfig>
): FhirMappingPropertiesConfig;

/** Id of the properties-panel group. */
export declare const FHIR_MAPPING_GROUP_ID: string;
/** Id of the mapping list entry. */
export declare const FHIR_MAPPING_ENTRY_ID: string;
/** Id of the catalog search entry. */
export declare const FHIR_MAPPING_SEARCH_ENTRY_ID: string;
/** Id of the mapping list of the process of a pool; its catalog search has this id with `-search` at the end. */
export declare const FHIR_MAPPING_PROCESS_ENTRY_ID: string;
/** Id of the FHIR version and packages entry. */
export declare const FHIR_MAPPING_PACKAGES_ENTRY_ID: string;
/** Id of the badge switch. */
export declare const SHOW_BADGES_ENTRY_ID: string;
/** Id of the comment switch. */
export declare const SHOW_AS_COMMENT_ENTRY_ID: string;
/** bpmn-js EventBus event fired when an operation of the panel fails. */
export declare const FHIR_MAPPING_ERROR_EVENT: string;
/**
 * bpmn-js EventBus event fired when the load state, the active FHIR versions or the packages of
 * the catalog change (`{ fhirVersions, loadState }`). After the user loaded a package it has
 * `package` as well, which is deprecated: use `FHIR_MAPPING_PACKAGE_LOADED_EVENT`.
 */
export declare const FHIR_MAPPING_PACKAGES_CHANGED_EVENT: string;
/**
 * bpmn-js EventBus event fired after the user loaded a package with the form of the panel
 * (`{ package: { name, version } }`).
 */
export declare const FHIR_MAPPING_PACKAGE_LOADED_EVENT: string;

/** List the terminology annotations (`mt:`) of a BPMN element that have an id. */
export declare function getTerminologyAnnotations(
  element: DiagramElement | ModdleElement | undefined
): Array<{ id: string; text: string }>;
