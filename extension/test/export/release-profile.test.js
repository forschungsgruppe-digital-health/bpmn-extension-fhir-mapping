import { describe, expect, it } from 'vitest';
import { createReleaseProfile } from '../../src/export/release-profile.js';
import { readReleaseFacts } from '../helpers/fhir-fixtures.js';

// Pins what the export derives from the three core packages. A change here
// changes the exported FHIR — review docs/export.md.

const profile = release => createReleaseProfile(readReleaseFacts(release));

describe('release profile', () => {
  it.each(['R4', 'R4B'])('describes %s', release => {
    const actual = profile(release);
    expect(actual).toMatchObject({
      release,
      experimental: false,
      relatedActionKey: 'actionId',
      wrapsDataRequirement: false,
      hasLinkId: false,
      hasActors: false,
      actionCodeRepeats: true,
      definitionTargets: ['ActivityDefinition', 'PlanDefinition', 'Questionnaire'],
      conceptMap: { relationKey: 'equivalence', relatedTo: 'relatedto', identifierRepeats: false }
    });
    expect([...actual.participantTypes]).toEqual([
      ['Patient', 'patient'], ['Practitioner', 'practitioner'], ['RelatedPerson', 'related-person'], ['Device', 'device']
    ]);
    expect(actual.activityKinds).toHaveLength(15);
    expect(actual.activityKinds).toContain('Contract');
    expect(actual.activityKinds).not.toContain('CoverageEligibilityRequest');
    expect(actual.conceptMap.systemOf('Observation')).toBe('http://hl7.org/fhir/resource-types');
    expect(['text/cql', 'text/fhirpath', 'application/x-fhir-query'].every(actual.acceptsExpressionLanguage)).toBe(true);
    expect(actual.acceptsExpressionLanguage('text/plain')).toBe(false);
  });

  it('describes R5', () => {
    const actual = profile('R5');
    expect(actual).toMatchObject({
      release: 'R5',
      experimental: true,
      relatedActionKey: 'targetId',
      wrapsDataRequirement: true,
      hasLinkId: true,
      hasActors: true,
      actionCodeRepeats: false,
      definitionTargets: [
        'ActivityDefinition', 'MessageDefinition', 'ObservationDefinition', 'PlanDefinition', 'Questionnaire', 'SpecimenDefinition'
      ],
      conceptMap: { relationKey: 'relationship', relatedTo: 'related-to', identifierRepeats: true }
    });
    expect([...actual.participantTypes.keys()]).toEqual([
      'CareTeam', 'Device', 'Group', 'HealthcareService', 'Location', 'Organization', 'Patient', 'Practitioner',
      'PractitionerRole', 'RelatedPerson'
    ]);
    expect(actual.participantTypes.get('RelatedPerson')).toBe('relatedperson');
    expect(actual.activityKinds).toHaveLength(17);
    expect(actual.activityKinds).toEqual(expect.arrayContaining(['CoverageEligibilityRequest', 'RequestOrchestration', 'Transport']));
    expect(actual.activityKinds).not.toContain('Contract');
    expect(actual.conceptMap.systemOf('Observation')).toBe('http://hl7.org/fhir/fhir-types');
    // the binding draws from all media types
    expect(actual.acceptsExpressionLanguage('text/plain')).toBe(true);
  });

  it('knows the types of its release and their pattern', () => {
    const patternOf = (release, type) => profile(release).getType(type)?.workflowPattern;
    expect(patternOf('R4', 'Transport')).toBeUndefined();
    expect(patternOf('R5', 'Transport')).toBe('request');
    expect([patternOf('R4', 'Contract'), patternOf('R5', 'Contract')]).toEqual(['request', 'event']);
    expect(patternOf('R4', 'Patient')).toBeNull();
    // follows two patterns; the export needs the request
    expect(patternOf('R4', 'Task')).toBe('request');
  });

  it('describes a release without label by what its core package states', () => {
    const { fhirVersion, release, experimental, relatedActionKey } =
      createReleaseProfile({ ...readReleaseFacts('R5'), fhirVersion: '7.0.0' });
    expect({ fhirVersion, release, experimental, relatedActionKey })
      .toEqual({ fhirVersion: '7.0.0', release: '7.0.0', experimental: true, relatedActionKey: 'targetId' });
    expect(() => createReleaseProfile({ ...readReleaseFacts('R4'), fhirVersion: '' }))
      .toThrow(expect.objectContaining({ kind: 'format', message: expect.stringContaining('the FHIR version') }));
  });
});
