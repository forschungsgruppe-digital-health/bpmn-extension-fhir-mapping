import { describe, expect, it } from 'vitest';
import { createFhirPackageIndex, createFhirReleaseFacts, isFhirPackageIndex } from '../../src/fhir/index.js';
import { describesFhirRelease } from '../../src/fhir/release-facts.js';
import { readCoreIndex, readReleaseFacts } from '../helpers/fhir-fixtures.js';
import { SYNTHETIC_IG, syntheticIgResources } from './helpers/packages.js';

// The facts are derived without any list of types. The expectations here are
// what the specification of each release says, so that a change of the scanner
// that loses a fact is noticed.

const count = (index, kind) => index.definitions.filter(definition => definition.kind === kind).length;

describe('indexes of the core packages', () => {
  it.each([
    ['4.0.1', 'hl7.fhir.r4.core', 146, 43, 393, 189],
    ['4.3.0', 'hl7.fhir.r4b.core', 141, 40, 398, 186],
    ['5.0.0', 'hl7.fhir.r5.core', 158, 63, 0, 209]
  ])('are complete for FHIR %s', (fhirVersion, name, resources, profiles, extensions, types) => {
    const index = readCoreIndex(fhirVersion);
    expect(isFhirPackageIndex(index)).toBe(true);
    expect(index).toMatchObject({ name, version: fhirVersion, fhirVersion, kinds: ['resource', 'profile', 'extension'] });
    expect([count(index, 'resource'), count(index, 'profile'), count(index, 'extension')]).toEqual([resources, profiles, extensions]);
    expect(index.structures).toHaveLength(types);
    // every selectable resource type has a structure
    const structures = new Set(index.structures.map(structure => structure.type));
    expect(index.definitions.filter(definition => definition.kind === 'resource' && !structures.has(definition.type))).toEqual([]);
    // small enough for a cache and for a chunk of a web application
    expect(JSON.stringify(index).length).toBeLessThan(700000);
  });
});

describe('createFhirReleaseFacts', () => {
  const r4 = readReleaseFacts('R4');
  const r4b = readReleaseFacts('R4B');
  const r5 = readReleaseFacts('R5');
  const all = [r4, r4b, r5];

  it('names the release, the package and the resource types', () => {
    expect(r4).toMatchObject({ fhirVersion: '4.0.1', package: { name: 'hl7.fhir.r4.core', version: '4.0.1' } });
    expect(all.map(facts => facts.resourceTypes.length)).toEqual([146, 141, 158]);
    expect(r4.resourceTypes).toContain('Patient');
    expect(r4.resourceTypes).not.toContain('Coding'); // a data type
    expect(r4.resourceTypes).not.toContain('DomainResource'); // abstract
  });

  it('describes a type', () => {
    expect(r4.getType('Task')).toMatchObject({
      name: 'Task', kind: 'resource', abstract: false,
      workflowPattern: 'request', workflowPatterns: ['request', 'event'], category: 'Base.Workflow'
    });
    expect(r4.getType('Patient')).toMatchObject({ workflowPattern: null, workflowPatterns: [], category: 'Base.Individuals' });
    expect(r4.getType('Coding')).toMatchObject({ kind: 'complex-type', workflowPattern: null });
    expect(r4.getType('Coding')).not.toHaveProperty('category');
    expect(r4.getType('DomainResource')).toMatchObject({ abstract: true });
    expect(r4b.getType('ResearchDefinition')).not.toHaveProperty('category'); // ships without one
    for (const name of ['Nonexistent', 'constructor', '', undefined]) expect(r4.getType(name)).toBeUndefined();
    expect(r4.getType('Task')).toBe(r4.getType('Task'));
    expect(r4.getType('Task').elements.length).toBeGreaterThan(30);
  });

  it('describes an element', () => {
    expect(r4.getElement('PlanDefinition.action')).toEqual({
      path: 'PlanDefinition.action', types: [{ code: 'BackboneElement', targets: [] }], repeats: true, attribute: false
    });
    expect(r4.getElement('PlanDefinition.action.action')).toMatchObject({ types: [], contentReference: 'PlanDefinition.action', repeats: true });
    expect(r4.getElement('Coding.id')).toMatchObject({ attribute: true, types: [{ code: 'string' }] });
    expect(r4.getElement('Patient.id')).toMatchObject({ attribute: false, types: [{ code: 'id' }] });
    expect(r4.getElement('Observation.subject').types[0]).toEqual({ code: 'Reference', targets: ['Patient', 'Group', 'Device', 'Location'] });
    for (const path of ['PlanDefinition.nope', 'Nonexistent.id', 'PlanDefinition', '', undefined]) expect(r4.getElement(path)).toBeUndefined();
  });

  it('lists what an activity can create: the required binding of ActivityDefinition.kind', () => {
    const kinds = all.map(facts => facts.getElement('ActivityDefinition.kind').binding);
    expect(kinds.map(binding => binding.strength)).toEqual(['required', 'required', 'required']);
    expect(kinds[0].valueSet).toBe('http://hl7.org/fhir/ValueSet/request-resource-types');
    expect([...kinds[0].codes].sort()).toEqual([
      'Appointment', 'AppointmentResponse', 'CarePlan', 'Claim', 'CommunicationRequest', 'Contract', 'DeviceRequest',
      'EnrollmentRequest', 'ImmunizationRecommendation', 'MedicationRequest', 'NutritionOrder', 'ServiceRequest',
      'SupplyRequest', 'Task', 'VisionPrescription'
    ]);
    expect([...kinds[1].codes].sort()).toEqual([...kinds[0].codes].sort());
    expect(kinds[2].codes).toContain('CoverageEligibilityRequest');
    expect(kinds[2].codes).toContain('Transport');
  });

  it('lists the participant types of a plan and what an action may point to', () => {
    const codes = all.map(facts => facts.getElement('PlanDefinition.action.participant.type').binding.codes);
    expect([...codes[0]].sort()).toEqual(['device', 'patient', 'practitioner', 'related-person']);
    expect(codes[2]).toContain('organization');
    const targets = facts => facts.getElement('PlanDefinition.action.definition[x]').types.find(type => type.code === 'canonical').targets;
    expect(targets(r4)).toEqual(['ActivityDefinition', 'PlanDefinition', 'Questionnaire']);
    expect(targets(r4b)).toEqual(targets(r4));
    expect(targets(r5)).toEqual(expect.arrayContaining(['MessageDefinition', 'ObservationDefinition']));
  });

  it('tells which elements a release has', () => {
    const has = path => all.map(facts => Boolean(facts.getElement(path)));
    expect(has('PlanDefinition.action.relatedAction.actionId')).toEqual([true, true, false]);
    expect(has('PlanDefinition.action.relatedAction.targetId')).toEqual([false, false, true]);
    expect(has('PlanDefinition.action.linkId')).toEqual([false, false, true]);
    expect(has('PlanDefinition.actor')).toEqual([false, false, true]);
    expect(has('PlanDefinition.action.input.requirement')).toEqual([false, false, true]);
    expect(has('ConceptMap.group.element.target.equivalence')).toEqual([true, true, false]);
    expect(has('ConceptMap.group.element.target.relationship')).toEqual([false, false, true]);
    expect(all.map(facts => facts.getElement('PlanDefinition.action.code').repeats)).toEqual([true, true, false]);
  });

  it('knows the code systems behind the codes', () => {
    const systemOf = facts => facts.getElement('DataRequirement.type').binding.systems.find(system => system.codes.includes('Patient')).system;
    expect(all.map(systemOf)).toEqual(['http://hl7.org/fhir/resource-types', 'http://hl7.org/fhir/resource-types', 'http://hl7.org/fhir/fhir-types']);
    // bound, but not enumerated by the package
    const language = r4.getElement('Attachment.contentType').binding;
    expect(language).toMatchObject({ strength: 'required', valueSet: 'http://hl7.org/fhir/ValueSet/mimetypes' });
    expect(language.codes).toBeUndefined();
  });

  it('lists the XML children of a type in the order of the schema', () => {
    expect([...r4.getXmlElements('Coding')]).toEqual([
      ['id', '@'], ['extension', 'Extension'], ['system', 'uri'], ['version', 'string'], ['code', 'code'],
      ['display', 'string'], ['userSelected', 'boolean']
    ]);
    const plan = r4.getXmlElements('PlanDefinition');
    expect(plan.get('action')).toBe('PlanDefinition.action'); // children defined in place
    expect(plan.get('contained')).toBe('Resource'); // any resource
    expect(plan.get('text')).toBe('Narrative');
    const names = [...plan.keys()];
    expect(names.slice(0, 5)).toEqual(['id', 'meta', 'implicitRules', 'language', 'text']);
    expect(names.indexOf('subjectCodeableConcept')).toBe(names.indexOf('subjectReference') - 1); // one entry per choice type
    const action = r4.getXmlElements('PlanDefinition.action');
    expect(action.get('action')).toBe('PlanDefinition.action'); // a content reference
    expect(r4.getXmlElements('Nonexistent')).toBeUndefined();
    expect(r4.getXmlElements('PlanDefinition.status')).toBeUndefined(); // a primitive has no children
    expect(r4.getXmlElements('Coding')).toBe(r4.getXmlElements('Coding'));
  });

  it('is frozen', () => {
    const element = r4.getElement('ActivityDefinition.kind');
    for (const value of [r4, r4.resourceTypes, r4.getType('Task'), r4.getType('Task').elements, element, element.types, element.binding, element.binding.codes, element.binding.systems[0].codes]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
  });

  it('refuses changes to the XML children, which every catalog with this index shares', () => {
    const children = r4.getXmlElements('Bundle');
    const before = [...children];
    for (const change of [() => children.delete('type'), () => children.set('x', '@'), () => children.clear()]) {
      expect(change).toThrow(TypeError);
    }
    expect([...r4.getXmlElements('Bundle')]).toEqual(before);
    expect(Object.isFrozen(children)).toBe(true);
  });

  it('rejects an index that does not describe a release', () => {
    const guide = createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
    expect(describesFhirRelease(guide)).toBe(false);
    expect(() => createFhirReleaseFacts(guide)).toThrow(expect.objectContaining({
      name: 'FhirPackageError', kind: 'missing-package', packageName: 'example.synthetic.ig'
    }));
    expect(() => createFhirReleaseFacts({ ...readCoreIndex('R4'), formatVersion: 1 })).toThrow(expect.objectContaining({ kind: 'format' }));
  });
});
