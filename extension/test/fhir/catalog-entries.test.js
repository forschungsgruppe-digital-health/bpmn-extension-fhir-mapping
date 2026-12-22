import { describe, expect, it } from 'vitest';
import {
  changedTypes,
  classifiedType,
  collectTypeFacts,
  releaseKey,
  releaseVersion,
  sameRelease,
  toCatalogRecord
} from '../../src/fhir/catalog-entries.js';

const index = (name, definitions, fhirVersion = '4.0.1') => ({ name, version: '0.0.1', fhirVersion, definitions });
const resource = (type, facts = {}) => ({ kind: 'resource', name: type, type, url: `http://example.org/fhir/StructureDefinition/${type}`, ...facts });
const profile = (type, facts = {}) => ({ kind: 'profile', name: `${type}Profile`, type, url: `http://example.org/fhir/StructureDefinition/${type}-profile`, ...facts });
const extension = (contexts, facts = {}) => ({ kind: 'extension', name: 'SyntheticExtension', type: 'Extension', url: 'http://example.org/fhir/StructureDefinition/synthetic-extension', contexts, ...facts });
const NONE = new Map();

describe('FHIR release helpers', () => {
  it('maps a version to its release', () => {
    expect(releaseVersion('4.0.0')).toBe('4.0.1');
    expect(releaseVersion('5.0.0')).toBe('5.0.0');
    expect(releaseVersion('3.0.1')).toBe('3.0.1'); // no bundled release: unchanged
    expect(releaseKey('4.0.0')).toBe(releaseKey('4.0.1'));
    expect(releaseKey('x')).toBe('x');
    expect(releaseKey(undefined)).toBe('');
    expect(sameRelease('4.0.0', '4.0.1')).toBe(true);
    expect(sameRelease('x', 'x')).toBe(true);
    expect(sameRelease('4.0.1', '4.3.0')).toBe(false);
    expect(sameRelease('x', 'y')).toBe(false);
  });
});

describe('collectTypeFacts', () => {
  it('takes the facts of a resource type from the first package that defines it', () => {
    const facts = collectTypeFacts([
      index('example.first', [resource('SyntheticThing', { category: 'Clinical.Care Provision', workflowPatterns: ['request'] }), profile('SyntheticThing')]),
      index('example.second', [resource('SyntheticThing', { workflowPatterns: ['event'] }), resource('SyntheticOther')])
    ]);
    expect([...facts.keys()]).toEqual(['SyntheticThing', 'SyntheticOther']);
    expect(facts.get('SyntheticThing')).toEqual({ category: 'Clinical.Care Provision', workflowPatterns: ['request'] });
    expect(facts.get('SyntheticOther')).toEqual({ category: undefined, workflowPatterns: [] });
    expect(collectTypeFacts([]).size).toBe(0);
  });

  it('names the resource types two fact tables disagree about', () => {
    const thing = { category: 'Base', workflowPatterns: ['request', 'event'] };
    const a = collectTypeFacts([index('a', [resource('SyntheticThing', thing), resource('SyntheticKept')])]);
    const same = collectTypeFacts([index('b', [resource('SyntheticKept'), resource('SyntheticThing', thing)])]);
    expect(changedTypes(a, same)).toEqual([]);
    expect(changedTypes(NONE, NONE)).toEqual([]);
    // a type only one table knows, from either side
    expect(changedTypes(a, NONE)).toEqual(['SyntheticThing', 'SyntheticKept']);
    expect(changedTypes(NONE, a)).toEqual(['SyntheticThing', 'SyntheticKept']);
    // a type the tables describe differently; the one they agree about is not named
    const variants = [
      { category: 'Clinical', workflowPatterns: ['request', 'event'] },
      { category: 'Base', workflowPatterns: ['request'] },
      { category: 'Base', workflowPatterns: ['event', 'request'] }
    ];
    for (const variant of variants) {
      const other = collectTypeFacts([index('c', [resource('SyntheticThing', variant), resource('SyntheticKept')])]);
      expect(changedTypes(a, other)).toEqual(['SyntheticThing']);
    }
    const more = collectTypeFacts([index('d', [resource('SyntheticThing', thing), resource('SyntheticKept'), resource('SyntheticNew')])]);
    expect(changedTypes(a, more)).toEqual(['SyntheticNew']);
  });
});

describe('classifiedType', () => {
  const known = collectTypeFacts([index('example.types', [resource('SyntheticThing')])]);

  it('classifies a resource or profile by its type', () => {
    expect(classifiedType(profile('Observation'), '4.0.1', NONE)).toEqual({ type: 'Observation', fhirVersion: '4.0.1' });
    expect(classifiedType(resource('SyntheticThing'), '4.0.1', NONE)).toEqual({ type: 'SyntheticThing', fhirVersion: '4.0.1' });
  });

  it('classifies an extension by the single resource type of its contexts', () => {
    expect(classifiedType(extension(['ServiceRequest', 'ServiceRequest.code']), '4.0.1', NONE))
      .toEqual({ type: 'ServiceRequest', fhirVersion: '4.0.1' });
    expect(classifiedType(extension(['Element']), '4.0.1', NONE)).toBeUndefined();
    expect(classifiedType(extension(['Patient', 'Observation']), '4.0.1', NONE)).toBeUndefined();
    expect(classifiedType(extension(undefined), '4.0.1', NONE)).toBeUndefined();
    // a resource type is one that the specification lists or that a package of the catalog defines
    expect(classifiedType(extension(['SyntheticThing.code']), '4.0.1', NONE)).toBeUndefined();
    expect(classifiedType(extension(['SyntheticThing.code']), '4.0.1', known)).toEqual({ type: 'SyntheticThing', fhirVersion: '4.0.1' });
  });

  it('classifies cross-version content by the type it stands in for', () => {
    const transport = 'http://hl7.org/fhir/5.0/StructureDefinition/profile-Transport';
    expect(classifiedType(profile('Basic', { url: transport }), '4.0.1', NONE)).toEqual({ type: 'Transport', fhirVersion: '5.0.0' });
    // not foreign in a release that has the type
    expect(classifiedType(profile('Basic', { url: transport }), '5.0.0', NONE)).toEqual({ type: 'Basic', fhirVersion: '5.0.0' });
    const status = { url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-Transport.status' };
    expect(classifiedType(extension(['Basic'], status), '4.0.1', NONE)).toEqual({ type: 'Transport', fhirVersion: '5.0.0' });
    // without contexts the URL names the resource type, when the release has it
    const patient = { url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-Patient.x' };
    expect(classifiedType(extension([], patient), '4.0.1', NONE)).toEqual({ type: 'Patient', fhirVersion: '4.0.1' });
    const unknown = { url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-SyntheticThing.x' };
    expect(classifiedType(extension([], unknown), '4.0.1', NONE)).toBeUndefined();
    expect(classifiedType(extension([], unknown), '4.0.1', known)).toEqual({ type: 'SyntheticThing', fhirVersion: '4.0.1' });
  });
});

describe('toCatalogRecord', () => {
  const pkg = index('example.synthetic', []);
  const context = typeFacts => ({ fhirVersion: '4.0.1', typeFacts });

  it('builds a frozen entry with the search fields', () => {
    const record = toCatalogRecord(profile('ServiceRequest', {
      title: 'Synthetic Order', description: 'A Synthetic profile.', baseDefinition: 'http://hl7.org/fhir/StructureDefinition/ServiceRequest',
      maturity: '2', standardsStatus: 'trial-use'
    }), pkg, context(NONE));
    expect(record.entry).toEqual({
      name: 'ServiceRequestProfile',
      type: 'ServiceRequest',
      url: 'http://example.org/fhir/StructureDefinition/ServiceRequest-profile',
      kind: 'profile',
      title: 'Synthetic Order',
      description: 'A Synthetic profile.',
      baseDefinition: 'http://hl7.org/fhir/StructureDefinition/ServiceRequest',
      level: 4,
      levelSource: 'module',
      module: 'Workflow',
      moduleId: 'workflow',
      workflowPattern: null,
      maturity: '2',
      standardsStatus: 'trial-use',
      fhirVersion: '4.0.1',
      package: { name: 'example.synthetic', version: '0.0.1' }
    });
    expect(Object.isFrozen(record.entry)).toBe(true);
    expect(Object.isFrozen(record.entry.package)).toBe(true);
    expect(record).toMatchObject({
      name: 'servicerequestprofile',
      type: 'servicerequest',
      title: 'synthetic order',
      url: 'http://example.org/fhir/structuredefinition/servicerequest-profile',
      tail: 'servicerequest-profile',
      description: 'a synthetic profile.',
      patterns: []
    });
  });

  it('lets a profile and an extension inherit from the facts about their resource type', () => {
    const facts = collectTypeFacts([index('example.types', [
      resource('SyntheticThing', { category: 'Clinical.Care Provision', workflowPatterns: ['request'] })
    ])]);
    expect(toCatalogRecord(profile('SyntheticThing'), pkg, context(facts)).entry)
      .toMatchObject({ level: 4, levelSource: 'category-fallback', workflowPattern: 'request', workflowPatterns: ['request'] });
    const inherited = toCatalogRecord(extension(['SyntheticThing']), pkg, context(facts));
    expect(inherited.entry).toMatchObject({ level: 4, workflowPattern: 'request', contexts: ['SyntheticThing'] });
    expect(Object.isFrozen(inherited.entry.contexts)).toBe(true);
    // without the facts there is nothing to inherit
    const alone = toCatalogRecord(profile('SyntheticThing'), pkg, context(NONE)).entry;
    expect(alone.level).toBeUndefined();
    expect(alone.workflowPattern).toBeNull();
    expect(alone.workflowPatterns).toBeUndefined();
  });

  it('prefers what the definition says itself', () => {
    const facts = collectTypeFacts([index('example.types', [resource('Observation', { workflowPatterns: ['event'] })])]);
    const record = toCatalogRecord(profile('Observation', { workflowPatterns: ['definition'], category: 'Base' }), pkg, context(facts));
    expect(record.entry).toMatchObject({ workflowPattern: 'definition', category: 'Base', module: 'Diagnostics' });
    // a resource type has only its own patterns
    expect(toCatalogRecord(resource('Observation'), pkg, context(facts)).entry.workflowPattern).toBeNull();
    // with no facts at all, the documented overrides still apply
    expect(toCatalogRecord(profile('MeasureReport'), pkg, context(NONE)).entry.workflowPattern).toBe('event');
  });

  it('takes the FHIR version from the definition, then the package, then the catalog', () => {
    const versionOf = (definition, fhirVersion) => toCatalogRecord(definition, index('example.v', [], fhirVersion), context(NONE)).entry.fhirVersion;
    expect(versionOf(profile('Observation', { fhirVersion: '4.0.0' }), '5.0.0')).toBe('4.0.1');
    expect(versionOf(profile('Observation'), '5.0.0')).toBe('5.0.0');
    expect(versionOf(profile('Observation'), undefined)).toBe('4.0.1');
  });
});
