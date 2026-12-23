/**
 * The names of the storage format: a FHIR `ConceptMap` in the form of FHIR R4
 * (ADR-0009).
 *
 * Everything here is a URL or a code defined by HL7 or by this project. No FHIR
 * resource type is named: what a mapping points to comes from the FHIR packages.
 *
 * @module concept-map/vocabulary
 */

import { normalizeFhirVersion } from '../fhir/versions.js';

/** XML namespace of FHIR. */
export const FHIR_NAMESPACE = 'http://hl7.org/fhir';

/** FHIR version of the form a ConceptMap is written in; its targets can be of any version. */
export const CONCEPT_MAP_FHIR_VERSION = '4.0.1';

/**
 * Code system URI used for BPMN element types (codes are moddle type names
 * such as `bpmn:UserTask`). No HL7 or OMG code system for BPMN element types
 * exists; this project publishes one under this URL
 * (`docs-site/public/CodeSystem/`).
 *
 * As `ConceptMap.group.source` it also marks the ConceptMaps this extension
 * reads and edits: one with other sources is foreign data.
 *
 * @type {string}
 * @category FHIR export
 */
export const BPMN_ELEMENT_TYPE_SYSTEM =
  'https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types';

/** Code systems of the resource types: up to FHIR R4B, and since R5. */
const RESOURCE_TYPES = 'http://hl7.org/fhir/resource-types';
const FHIR_TYPES = 'http://hl7.org/fhir/fhir-types';
const FIRST_MAJOR_WITH_FHIR_TYPES = 5;

const XVER_R5 = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-';

/** Extensions used in the map. The first two make elements of R5 usable in R4. */
export const EXTENSION_URLS = Object.freeze({
  /** Declares a property on the map (`ConceptMap.property` of R5). */
  property: `${XVER_R5}ConceptMap.property`,
  /** States a property of a target (`ConceptMap.group.element.target.property` of R5). */
  targetProperty: `${XVER_R5}ConceptMap.group.element.target.property`,
  /** Where a value comes from; here the terminology annotation of the BPMN element. */
  elementSource: 'http://hl7.org/fhir/StructureDefinition/elementSource',
  /** Says that a value is left out on purpose. */
  dataAbsentReason: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason'
});

/** Code system of the roles: codes `in` and `out`. */
export const ROLE_SYSTEM = 'http://hl7.org/fhir/operation-parameter-use';

/**
 * The properties of a target this extension writes, with the declaration FHIR
 * requires for each, in the order they are written.
 */
export const TARGET_PROPERTIES = Object.freeze({
  role: Object.freeze({
    uri: 'http://hl7.org/fhir/conceptmap-properties#relationshipRefinement',
    type: 'Coding'
  }),
  label: Object.freeze({ type: 'string' }),
  package: Object.freeze({ type: 'string' }),
  'extension-package': Object.freeze({ type: 'string' })
});

/**
 * Code system of the FHIR types in a FHIR version.
 *
 * @param {string} [fhirVersion] - FHIR version of a mapping target.
 * @returns {string} URI of the code system.
 * @internal
 */
export function getTargetSystem(fhirVersion) {
  const major = Number.parseInt((normalizeFhirVersion(fhirVersion) ?? fhirVersion ?? '').replace(/^R/i, ''), 10);
  return major >= FIRST_MAJOR_WITH_FHIR_TYPES ? FHIR_TYPES : RESOURCE_TYPES;
}
