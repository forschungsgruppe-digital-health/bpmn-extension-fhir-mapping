import { describe, expect, it } from 'vitest';
import {
  classifiedType,
  collectTypeFacts,
  getDefinitionVersion,
  toCatalogRecord
} from '../../src/fhir/catalog-entries.js';

const index = (name, definitions, fhirVersion = '4.0.1') => ({ name, version: '0.0.1', fhirVersion, definitions });
const resource = (type, facts = {}) => ({ kind: 'resource', name: type, type, url: `http://example.org/fhir/StructureDefinition/${type}`, ...facts });
const profile = (type, facts = {}) => ({ kind: 'profile', name: `${type}Profile`, type, url: `http://example.org/fhir/StructureDefinition/${type}-profile`, ...facts });
const extension = (contexts, facts = {}) => ({ kind: 'extension', name: 'SyntheticExtension', type: 'Extension', url: 'http://example.org/fhir/StructureDefinition/synthetic-extension', contexts, ...facts });
const NONE = new Map();

describe('getDefinitionVersion', () => {
  it('takes the FHIR version from the definition, then the package, then the assumption', () => {
    const versionOf = (definition, fhirVersion) => getDefinitionVersion(definition, index('example.v', [], fhirVersion), '4.0.1');
    expect(versionOf(profile('Observation', { fhirVersion: '4.0.0' }), '5.0.0')).toBe('4.0.1');
    expect(versionOf(profile('Observation'), '5.0.0')).toBe('5.0.0');
    expect(versionOf(profile('Observation'), '')).toBe('4.0.1');
    expect(versionOf(profile('Observation'), '3.0.1')).toBe('3.0.1'); // not in the release table: unchanged
    expect(versionOf(profile('Observation'), 'synthetic')).toBe('synthetic');
  });
});

describe('collectTypeFacts', () => {
  it('takes the facts of a resource type from the first definition', () => {
    const facts = collectTypeFacts([
      resource('SyntheticThing', { category: 'Synthetic.One', workflowPatterns: ['request'] }), profile('SyntheticThing'),
      resource('SyntheticThing', { workflowPatterns: ['event'] }), resource('SyntheticOther')
    ]);
    expect([...facts.keys()]).toEqual(['SyntheticThing', 'SyntheticOther']);
    expect(facts.get('SyntheticThing')).toEqual({ category: 'Synthetic.One', workflowPatterns: ['request'] });
    expect(facts.get('SyntheticOther')).toEqual({ category: undefined, workflowPatterns: [] });
    expect(collectTypeFacts([]).size).toBe(0);
  });
});

describe('classifiedType', () => {
  const known = collectTypeFacts([resource('SyntheticThing'), resource('SyntheticOther')]);

  it('classifies a resource by itself and a profile by its type', () => {
    expect(classifiedType(resource('SyntheticThing'), NONE)).toBe('SyntheticThing');
    expect(classifiedType(profile('SyntheticThing'), known)).toBe('SyntheticThing');
    // no package of the release defines the type
    expect(classifiedType(profile('SyntheticThing'), NONE)).toBeUndefined();
  });

  it('classifies an extension by the single resource type of its contexts', () => {
    expect(classifiedType(extension(['SyntheticThing', 'SyntheticThing.code']), known)).toBe('SyntheticThing');
    expect(classifiedType(extension(['SyntheticThing', 'Element']), known)).toBe('SyntheticThing');
    expect(classifiedType(extension(['Element']), known)).toBeUndefined();
    expect(classifiedType(extension(['SyntheticThing', 'SyntheticOther']), known)).toBeUndefined();
    expect(classifiedType(extension(undefined), known)).toBeUndefined();
    expect(classifiedType(extension(['SyntheticThing.code']), NONE)).toBeUndefined();
  });

  it('classifies cross-version content by the type its URL names', () => {
    const url = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-SyntheticThing.x';
    expect(classifiedType(extension(['SyntheticOther'], { url }), known)).toBe('SyntheticThing');
    expect(classifiedType(profile('SyntheticOther', { url }), known)).toBe('SyntheticThing');
    // the type it is defined on says nothing about a type that is not known
    const foreign = { url: 'http://hl7.org/fhir/5.0/StructureDefinition/profile-SyntheticForeign' };
    expect(classifiedType(profile('SyntheticOther', foreign), known)).toBeUndefined();
  });
});

describe('toCatalogRecord', () => {
  const pkg = index('example.synthetic', []);
  const context = typeFacts => ({ fhirVersion: '4.0.1', typeFacts });

  it('builds a frozen entry with the search fields', () => {
    const facts = collectTypeFacts([resource('ServiceRequest', { category: 'Clinical.Care Provision' })]);
    const record = toCatalogRecord(profile('ServiceRequest', {
      title: 'Synthetic Order', description: 'A Synthetic profile.', baseDefinition: 'http://hl7.org/fhir/StructureDefinition/ServiceRequest',
      maturity: '2', standardsStatus: 'trial-use'
    }), pkg, context(facts));
    expect(record.entry).toEqual({
      name: 'ServiceRequestProfile',
      type: 'ServiceRequest',
      url: 'http://example.org/fhir/StructureDefinition/ServiceRequest-profile',
      kind: 'profile',
      title: 'Synthetic Order',
      description: 'A Synthetic profile.',
      baseDefinition: 'http://hl7.org/fhir/StructureDefinition/ServiceRequest',
      category: 'Clinical.Care Provision',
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
      description: 'a synthetic profile.'
    });
  });

  it('lets a profile and an extension inherit from the facts about their resource type', () => {
    const facts = collectTypeFacts([
      resource('SyntheticThing', { category: 'Synthetic.One', workflowPatterns: ['request'], maturity: '5', standardsStatus: 'normative' })
    ]);
    const inherited = toCatalogRecord(profile('SyntheticThing'), pkg, context(facts)).entry;
    expect(inherited).toMatchObject({ category: 'Synthetic.One', workflowPattern: 'request', workflowPatterns: ['request'] });
    // how mature the resource type is says nothing about a profile on it
    expect(inherited).not.toHaveProperty('maturity');
    expect(inherited).not.toHaveProperty('standardsStatus');
    const applied = toCatalogRecord(extension(['SyntheticThing']), pkg, context(facts)).entry;
    expect(applied).toMatchObject({ category: 'Synthetic.One', workflowPattern: 'request', contexts: ['SyntheticThing'] });
    expect(Object.isFrozen(applied.contexts) && Object.isFrozen(applied.workflowPatterns)).toBe(true);
    // without the facts there is nothing to inherit
    const alone = toCatalogRecord(profile('SyntheticThing'), pkg, context(NONE)).entry;
    expect(alone).not.toHaveProperty('category');
    expect(alone.workflowPattern).toBeNull();
    expect(alone).not.toHaveProperty('workflowPatterns');
  });

  it('prefers what the definition says itself', () => {
    const facts = collectTypeFacts([resource('Observation', { workflowPatterns: ['event'], category: 'Clinical.Diagnostics' })]);
    const record = toCatalogRecord(profile('Observation', { workflowPatterns: ['definition'], category: 'Synthetic' }), pkg, context(facts));
    expect(record.entry).toMatchObject({ workflowPattern: 'definition', category: 'Synthetic' });
    // a resource type has only what it states
    const own = toCatalogRecord(resource('Observation'), pkg, context(facts)).entry;
    expect(own.workflowPattern).toBeNull();
    expect(own).not.toHaveProperty('category');
  });
});
