/**
 * Properties-panel entry point (`…/properties-panel`).
 *
 * The bpmn-js properties-panel provider that lists, adds, edits and removes
 * the `fm:Mapping` annotations of the selected BPMN element, with a filtered
 * search over the FHIR catalog and the switches for `FM` badges and generated
 * BPMN comments.
 *
 * `createFhirMappingModule({ catalog, config })` is the usual way in: it
 * provides the `fhirMappingServices` service (FHIR catalog and mapping
 * configuration) together with the properties-panel and the diagram module.
 * The default export is the properties-panel module alone, for hosts that
 * provide `fhirMappingServices` themselves.
 *
 * This entry point imports `@bpmn-io/properties-panel`, `bpmn-js-properties-panel`
 * and `htm/preact`; like bpmn-js itself it is meant to be bundled.
 *
 * @module properties-panel
 */

export {
  default,
  createFhirMappingPropertiesPanelModule
} from './module.js';

export {
  createFhirMappingModule,
  createFhirMappingServices
} from '../services/FhirMappingServices.js';

export {
  DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG,
  resolveFhirMappingPropertiesConfig
} from './config.js';

export {
  FHIR_MAPPING_GROUP_ID,
  FHIR_MAPPING_ENTRY_ID,
  FHIR_MAPPING_SEARCH_ENTRY_ID,
  FHIR_MAPPING_PACKAGES_ENTRY_ID,
  SHOW_BADGES_ENTRY_ID,
  SHOW_AS_COMMENT_ENTRY_ID,
  FHIR_MAPPING_ERROR_EVENT,
  FHIR_MAPPING_PACKAGES_CHANGED_EVENT
} from './error-contract.js';

export { getTerminologyAnnotations } from './terminology-annotations.js';
