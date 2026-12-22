/**
 * HL7 FHIR mapping targets for BPMN process models.
 *
 * This package is a bpmn.io extension. It adds an `fm:` namespace to the BPMN
 * model so that BPMN elements can be annotated with the FHIR resource types
 * and profiles they map to.
 *
 * Package subpath entry points:
 *
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` — main barrel (this page)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle` — raw JSON moddle descriptor
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel` — properties-panel module (planned)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/diagram` — generated-comment diagram module (planned)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export` — FHIR XML export (planned)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir` — FHIR package loading and catalog (planned)
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css` — stylesheet for the properties panel
 * - `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/types` — standalone TypeScript declarations
 *
 * @packageDocumentation
 *
 * @categoryDescription XML schema
 * The bpmn-moddle extension descriptor defining the `fm:` namespace.
 */

import fhirMappingModdleJson from './moddle/fhir-mapping.json' with { type: 'json' };

/**
 * bpmn-moddle extension descriptor defining the `fm:` XML namespace.
 * Register it under `moddleExtensions: { fm: fhirMappingModdle }`.
 *
 * @type {object}
 * @category XML schema
 */
export const fhirMappingModdle = fhirMappingModdleJson;

/**
 * Package version. Release Please keeps the descriptor's `version` field in
 * step with `package.json`, so it is read from there.
 *
 * @type {string}
 * @category XML schema
 */
export const version = fhirMappingModdleJson.version;
