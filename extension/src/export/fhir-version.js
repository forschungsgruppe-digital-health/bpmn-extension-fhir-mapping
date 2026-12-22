/**
 * FHIR release differences that matter to the export.
 *
 * Everything that differs between R4, R4B and R5 for the resources the export
 * writes lives in this module: the shape of `PlanDefinition.action.input` and
 * `output`, the name of the related-action reference, the value set of
 * `ActivityDefinition.kind`, the participant type codes, the resource types an
 * action may reference as its definition, and the ConceptMap shape.
 *
 * The facts are taken from the StructureDefinitions, value sets and code
 * systems of `hl7.fhir.r4.core` 4.0.1, `hl7.fhir.r4b.core` 4.3.0 and
 * `hl7.fhir.r5.core` 5.0.0.
 *
 * @module export/fhir-version
 */

/** Base URL of HL7's cross-version extensions that make R5 elements usable in R4 and R4B. */
const XVER_R5 = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-';

/** `ActivityDefinition.kind` codes of R4 and R4B (`http://hl7.org/fhir/ValueSet/request-resource-types`). */
const ACTIVITY_KINDS_R4 = Object.freeze([
  'Appointment', 'AppointmentResponse', 'CarePlan', 'Claim', 'CommunicationRequest', 'Contract',
  'DeviceRequest', 'EnrollmentRequest', 'ImmunizationRecommendation', 'MedicationRequest',
  'NutritionOrder', 'ServiceRequest', 'SupplyRequest', 'Task', 'VisionPrescription'
]);

/** `ActivityDefinition.kind` codes of R5. */
const ACTIVITY_KINDS_R5 = Object.freeze([
  'Appointment', 'AppointmentResponse', 'CarePlan', 'Claim', 'CommunicationRequest',
  'CoverageEligibilityRequest', 'DeviceRequest', 'EnrollmentRequest', 'ImmunizationRecommendation',
  'MedicationRequest', 'NutritionOrder', 'RequestOrchestration', 'ServiceRequest', 'SupplyRequest',
  'Task', 'Transport', 'VisionPrescription'
]);

/** FHIR resource type → `action.participant.type` code (`action-participant-type`), R4 and R4B. */
const PARTICIPANT_TYPES_R4 = Object.freeze({
  Patient: 'patient',
  Practitioner: 'practitioner',
  RelatedPerson: 'related-person',
  Device: 'device'
});

/** FHIR resource type → participant type code, R5. */
const PARTICIPANT_TYPES_R5 = Object.freeze({
  CareTeam: 'careteam',
  Device: 'device',
  Group: 'group',
  HealthcareService: 'healthcareservice',
  Location: 'location',
  Organization: 'organization',
  Patient: 'patient',
  Practitioner: 'practitioner',
  PractitionerRole: 'practitionerrole',
  RelatedPerson: 'relatedperson'
});

const R4 = Object.freeze({
  release: 'R4',
  fhirVersion: '4.0.1',
  experimental: false,
  /** Name of the element of `relatedAction` that identifies the other action. */
  relatedActionKey: 'actionId',
  /** `action.input`/`output` are `DataRequirement` elements themselves. */
  wrapsDataRequirement: false,
  /** `action.linkId` exists. */
  hasLinkId: false,
  /** `PlanDefinition.actor` and `action.participant.actorId` exist. */
  hasActors: false,
  /** `action.code` repeats. */
  actionCodeRepeats: true,
  activityKinds: ACTIVITY_KINDS_R4,
  participantTypes: PARTICIPANT_TYPES_R4,
  /** Resource types `action.definitionCanonical` may reference. */
  definitionTargets: Object.freeze(['ActivityDefinition', 'PlanDefinition', 'Questionnaire']),
  /**
   * `Expression.language` codes the XML schema of the release accepts. The
   * binding is extensible, but the R4 and R4B schemas enumerate these codes.
   */
  expressionLanguages: Object.freeze(['text/cql', 'text/fhirpath', 'application/x-fhir-query']),
  /** Cross-version extensions used where the release lacks an R5 element. */
  xver: Object.freeze({
    linkId: `${XVER_R5}PlanDefinition.action.linkId`,
    inputTitle: `${XVER_R5}PlanDefinition.action.input.title`,
    outputTitle: `${XVER_R5}PlanDefinition.action.output.title`
  }),
  conceptMap: Object.freeze({
    shape: 'r4',
    resourceTypeSystem: 'http://hl7.org/fhir/resource-types',
    relatedTo: 'relatedto'
  })
});

const R4B = Object.freeze({
  ...R4,
  release: 'R4B',
  fhirVersion: '4.3.0'
});

const R5 = Object.freeze({
  release: 'R5',
  fhirVersion: '5.0.0',
  experimental: true,
  relatedActionKey: 'targetId',
  wrapsDataRequirement: true,
  hasLinkId: true,
  hasActors: true,
  actionCodeRepeats: false,
  activityKinds: ACTIVITY_KINDS_R5,
  participantTypes: PARTICIPANT_TYPES_R5,
  definitionTargets: Object.freeze([
    'ActivityDefinition', 'MessageDefinition', 'ObservationDefinition', 'PlanDefinition',
    'Questionnaire', 'SpecimenDefinition'
  ]),
  expressionLanguages: undefined,
  xver: Object.freeze({}),
  conceptMap: Object.freeze({
    shape: 'r5',
    resourceTypeSystem: 'http://hl7.org/fhir/fhir-types',
    relatedTo: 'related-to'
  })
});

/**
 * Release profiles by release name.
 *
 * @type {Readonly<Record<'R4'|'R4B'|'R5', FhirReleaseProfile>>}
 * @category FHIR export
 */
export const FHIR_RELEASES = Object.freeze({ R4, R4B, R5 });

/**
 * What the export needs to know about one FHIR release.
 *
 * @typedef {object} FhirReleaseProfile - Release-specific facts used by the export.
 * @property {'R4'|'R4B'|'R5'} release - Release name.
 * @property {string} fhirVersion - Version number of the release, for example `4.0.1`.
 * @property {boolean} experimental - `true` when export support for the release is experimental.
 * @property {'actionId'|'targetId'} relatedActionKey - Element of `relatedAction` naming the other action.
 * @property {boolean} wrapsDataRequirement - `true` when `action.input`/`output` wrap the
 *   `DataRequirement` in a backbone element (`requirement`).
 * @property {boolean} hasLinkId - Whether `action.linkId` exists.
 * @property {boolean} hasActors - Whether `PlanDefinition.actor` exists.
 * @property {boolean} actionCodeRepeats - Whether `action.code` repeats.
 * @property {readonly string[]} activityKinds - Allowed `ActivityDefinition.kind` codes.
 * @property {Readonly<Record<string, string>>} participantTypes - Resource type → participant type code.
 * @property {readonly string[]} definitionTargets - Types `action.definitionCanonical` may reference.
 * @property {readonly string[] | undefined} expressionLanguages - `Expression.language`
 *   codes the release's XML schema accepts; `undefined` when it accepts any code.
 * @property {Readonly<Record<string, string>>} xver - Cross-version extension URLs in use.
 * @property {{ shape: 'r4'|'r5', resourceTypeSystem: string, relatedTo: string }} conceptMap - ConceptMap specifics.
 * @category FHIR export
 */

/**
 * Map a FHIR version number or release name to a release name.
 *
 * @param {string | undefined} version - For example `4.0.1`, `4.3.0`, `5.0.0`, `R4`, `r4b` or `R5`.
 * @returns {'R4'|'R4B'|'R5'|undefined} The release, or `undefined` when the
 *   version is empty or not supported by the export.
 * @category FHIR export
 */
export function resolveFhirRelease(version) {
  if (typeof version !== 'string') return undefined;
  const text = version.trim().toUpperCase();
  if (text === 'R4' || /^4\.0(\.|$)/.test(text)) return 'R4';
  if (text === 'R4B' || /^4\.[13](\.|$)/.test(text)) return 'R4B';
  if (text === 'R5' || /^5\.0(\.|$)/.test(text)) return 'R5';
  return undefined;
}

/**
 * Return the release profile for a FHIR version.
 *
 * @param {string} version - Version number or release name.
 * @returns {FhirReleaseProfile} The release profile.
 * @throws {RangeError} When the version is not supported.
 * @internal
 */
export function getReleaseProfile(version) {
  const release = resolveFhirRelease(version);
  if (!release) {
    throw new RangeError(
      `Unsupported FHIR version "${version}". Supported: 4.0.x (R4), 4.3.x (R4B), 5.0.x (R5).`
    );
  }
  return FHIR_RELEASES[release];
}
