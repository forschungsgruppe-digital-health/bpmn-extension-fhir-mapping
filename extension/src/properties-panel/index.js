/**
 * Properties-panel entry point (`…/properties-panel`).
 *
 * Placeholder. This module will hold `FhirMappingPropertiesPanelModule`: the
 * bpmn-js properties-panel provider that lists, adds, edits and removes the
 * `fm:Mapping` annotations of the selected BPMN element, with search over the
 * loaded FHIR catalog and the toggle for generated BPMN comments.
 *
 * Until then the default export is an empty bpmn-js module, so it is safe to
 * pass to `additionalModules`.
 *
 * @module properties-panel
 */

/** @type {{ __init__: string[] }} */
const FhirMappingPropertiesPanelModule = { __init__: [] };

export default FhirMappingPropertiesPanelModule;
