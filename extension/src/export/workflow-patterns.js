/**
 * Workflow pattern (Definition, Request, Event) of a FHIR resource type.
 *
 * The export translates a mapping according to the pattern its target follows
 * in the FHIR Workflow module. The pattern normally comes from the FHIR
 * catalog (which derives it from the loaded packages) or from a lookup
 * function supplied by the caller. This module holds the fallback used when
 * neither is available, so the export also works standalone.
 *
 * @module export/workflow-patterns
 */

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {'definition'|'request'|'event'|null} WorkflowPattern */

const DEFINITION = [
  'ActivityDefinition', 'Measure', 'OperationDefinition', 'PlanDefinition', 'Questionnaire',
  // R5
  'ObservationDefinition'
];

const REQUEST = [
  'Appointment', 'AppointmentResponse', 'CarePlan', 'Claim', 'CommunicationRequest', 'Contract',
  'CoverageEligibilityRequest', 'DeviceRequest', 'EnrollmentRequest', 'ImmunizationRecommendation',
  'MedicationRequest', 'NutritionOrder', 'ServiceRequest', 'SupplyRequest', 'Task',
  'VisionPrescription',
  // Request pattern in the packages, absent from the list on the workflow page
  'RequestGroup',
  // R5
  'RequestOrchestration', 'Transport'
];

const EVENT = [
  'ChargeItem', 'ClaimResponse', 'ClinicalImpression', 'Communication', 'Composition', 'Condition',
  'Consent', 'Coverage', 'CoverageEligibilityResponse', 'DeviceUseStatement', 'DiagnosticReport',
  'DocumentManifest', 'DocumentReference', 'Encounter', 'EnrollmentResponse', 'EpisodeOfCare',
  'ExplanationOfBenefit', 'FamilyMemberHistory', 'GuidanceResponse', 'ImagingStudy', 'Immunization',
  'MeasureReport', 'Media', 'MedicationAdministration', 'MedicationDispense',
  'MedicationStatement', 'Observation', 'PaymentNotice', 'PaymentReconciliation', 'Procedure',
  'QuestionnaireResponse', 'RiskAssessment', 'SupplyDelivery',
  // R5
  'DeviceUsage'
];

/**
 * Built-in workflow patterns of FHIR core resource types.
 *
 * The table follows the resource lists of the FHIR R4 Workflow page
 * (https://hl7.org/fhir/R4/workflow.html#list) and adds the types R5 renames or
 * introduces. `Task` and `Transport` follow both the Request and the Event
 * pattern; the table lists them as `request`, because `ActivityDefinition.kind`
 * accepts them. `Contract` is listed as `request` (R4); the R5 page moves it to
 * the events.
 *
 * @type {Readonly<Record<string, 'definition'|'request'|'event'>>}
 * @category FHIR export
 */
export const DEFAULT_WORKFLOW_PATTERNS = Object.freeze({
  ...Object.fromEntries(DEFINITION.map(type => [type, 'definition'])),
  ...Object.fromEntries(REQUEST.map(type => [type, 'request'])),
  ...Object.fromEntries(EVENT.map(type => [type, 'event']))
});

const VALID = new Set(['definition', 'request', 'event']);
const CORE_DEFINITION_BASE = 'http://hl7.org/fhir/StructureDefinition/';

/**
 * Create the pattern resolver for one export run.
 *
 * Order of precedence: `options.getWorkflowPattern`, then `options.catalog`
 * (looked up by profile URL, then by the canonical URL of the core type), then
 * {@link DEFAULT_WORKFLOW_PATTERNS}.
 *
 * @param {object} options - Export options.
 * @param {(type: string, mapping: object) => (WorkflowPattern | undefined | Promise<WorkflowPattern | undefined>)} [options.getWorkflowPattern]
 *   Caller-supplied lookup; `undefined` means "no answer".
 * @param {Pick<FhirCatalog, 'get'>} [options.catalog] - FHIR catalog.
 * @param {(warning: { code: string, elementId?: string, message: string }) => void} warn - Warning sink.
 * @returns {(mapping: { resourceType?: string, profile?: string }, elementId?: string) => Promise<{ type: string | undefined, pattern: WorkflowPattern }>}
 *   Resolver returning the resource type and its pattern.
 * @internal
 */
export function createPatternResolver(options, warn) {
  const { getWorkflowPattern, catalog } = options;
  const entryCache = new Map();

  async function lookup(url, elementId) {
    if (!catalog || typeof catalog.get !== 'function' || !url) return undefined;
    if (!entryCache.has(url)) {
      entryCache.set(url, Promise.resolve()
        .then(() => catalog.get(url))
        .catch(error => {
          warn({
            code: 'catalog-lookup-failed',
            elementId,
            message: `The FHIR catalog could not look up ${url}: ${error?.message || error}. The built-in table is used instead.`
          });
          return undefined;
        }));
    }
    return entryCache.get(url);
  }

  return async function resolve(mapping, elementId) {
    const profileEntry = await lookup(mapping.profile, elementId);
    const type = mapping.resourceType || profileEntry?.type || undefined;
    if (!type) return { type: undefined, pattern: null };

    if (typeof getWorkflowPattern === 'function') {
      const answer = await getWorkflowPattern(type, mapping);
      if (answer === null || VALID.has(answer)) return { type, pattern: answer };
    }

    for (const getEntry of [() => profileEntry, () => lookup(CORE_DEFINITION_BASE + type, elementId)]) {
      const entry = await getEntry();
      if (entry && entry.workflowPattern !== undefined) {
        return { type, pattern: VALID.has(entry.workflowPattern) ? entry.workflowPattern : null };
      }
    }

    return { type, pattern: DEFAULT_WORKFLOW_PATTERNS[type] || null };
  };
}
