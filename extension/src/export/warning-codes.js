/**
 * The codes of the export warnings: the one place that lists them, in the order
 * of the table in `docs/export.md`.
 *
 * A code is public. An application can filter or translate warnings by it, so an
 * existing code keeps its text and its meaning. A new one also goes into the
 * table of the documentation and into the type `ExportWarningCode` of
 * `types.d.ts`; a test compares them.
 *
 * @module export/warning-codes
 */

/** The codes, named after their text. */
export const WARNING_CODES = Object.freeze({
  LOOP_NOT_EXPORTED: 'loop-not-exported',
  MULTI_INSTANCE_NOT_EXPORTED: 'multi-instance-not-exported',
  UNSUPPORTED_GATEWAY: 'unsupported-gateway',
  UNSTRUCTURED_GATEWAY: 'unstructured-gateway',
  MULTIPLE_CONDITIONS: 'multiple-conditions',
  BOUNDARY_EVENT_NOT_EXPORTED: 'boundary-event-not-exported',
  BOUNDARY_PATH_UNCONDITIONAL: 'boundary-path-unconditional',
  EXPRESSION_LANGUAGE_NOT_EXPORTED: 'expression-language-not-exported',
  ELEMENT_WITHOUT_ID: 'element-without-id',
  UNSUPPORTED_EVENT_DEFINITION: 'unsupported-event-definition',
  TIMER_WITHOUT_EXPRESSION: 'timer-without-expression',
  TRIGGER_NOT_EXPORTED: 'trigger-not-exported',
  UNSUPPORTED_SUBPROCESS: 'unsupported-subprocess',
  COMPENSATION_NOT_EXPORTED: 'compensation-not-exported',
  CALLED_ELEMENT_NOT_RESOLVED: 'called-element-not-resolved',
  MESSAGE_FLOW_NOT_EXPORTED: 'message-flow-not-exported',
  PARTICIPANT_WITHOUT_PROCESS: 'participant-without-process',
  UNSUPPORTED_ROOT_ELEMENT: 'unsupported-root-element',
  LANE_NOT_EXPORTED: 'lane-not-exported',
  DANGLING_SEQUENCE_FLOW: 'dangling-sequence-flow',
  MAPPING_NOT_EXPORTED: 'mapping-not-exported',
  MAPPING_PARTLY_EXPORTED: 'mapping-partly-exported',
  DATA_MAPPING_NOT_CONNECTED: 'data-mapping-not-connected',
  MAPPING_WITHOUT_TYPE: 'mapping-without-type',
  DEFINITION_WITHOUT_CANONICAL: 'definition-without-canonical',
  DEFINITION_NOT_REFERENCEABLE: 'definition-not-referenceable',
  MULTIPLE_DEFINITIONS: 'multiple-definitions',
  INVALID_CANONICAL: 'invalid-canonical',
  ACTIVITY_KIND_NOT_ALLOWED: 'activity-kind-not-allowed',
  ELEMENT_VALUE_NOT_EXPORTED: 'element-value-not-exported',
  ELEMENT_MAPPING_NOT_EXPORTED: 'element-mapping-not-exported',
  SLICE_NOT_EXPORTED: 'slice-not-exported',
  VALUE_TYPE_AMBIGUOUS: 'value-type-ambiguous',
  ANNOTATION_NOT_FOUND: 'annotation-not-found',
  ANNOTATION_WITHOUT_CODING: 'annotation-without-coding',
  TERMINOLOGY_ANNOTATION_NOT_EXPORTED: 'terminology-annotation-not-exported',
  ROLE_DEFAULTED: 'role-defaulted',
  UNKNOWN_ROLE: 'unknown-role',
  FHIR_VERSION_MISMATCH: 'fhir-version-mismatch',
  OTHER_VERSION_NOT_EXPORTED: 'other-version-not-exported',
  TYPE_NOT_IN_RELEASE: 'type-not-in-release',
  TYPE_NOT_IN_CORE_PACKAGE: 'type-not-in-core-package',
  CATALOG_LOOKUP_FAILED: 'catalog-lookup-failed',
  CANONICAL_BASE_DEFAULTED: 'canonical-base-defaulted',
  EXPERIMENTAL_FHIR_RELEASE: 'experimental-fhir-release',
  NOT_A_MODDLE_ELEMENT: 'not-a-moddle-element',
  BPMN_PARSE_WARNING: 'bpmn-parse-warning'
});

/** @typedef {import('../types.d.ts').ExportWarningCode} ExportWarningCode */
