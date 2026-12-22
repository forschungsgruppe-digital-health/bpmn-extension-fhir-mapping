import { describe, expect, it } from 'vitest';
import { toCatalogRecord } from '../../src/fhir/catalog-entries.js';
import { searchRecords } from '../../src/fhir/catalog-search.js';

const SD = 'http://example.org/fhir/StructureDefinition';
const context = {
  fhirVersion: '4.0.1',
  typeFacts: new Map([['Patient', { category: 'Base.Individuals', workflowPatterns: [] }]])
};
const pkg = (name, fhirVersion = '4.0.1') => ({ name, version: '1.0.0', fhirVersion, definitions: [] });
const record = (definition, from = pkg('example.synthetic')) => toCatalogRecord(
  { url: `${SD}/${definition.name}`, type: definition.name, kind: 'resource', ...definition }, from, context
);

const RECORDS = [
  record({ name: 'Request' }),
  record({ name: 'RequestGroup' }),
  record({ name: 'ServiceRequest', workflowPatterns: ['request'] }),
  record({ name: 'Prerequest' }),
  record({ name: 'SyntheticOrder', kind: 'profile', type: 'ServiceRequest', workflowPatterns: ['request', 'event'] }),
  record({ name: 'SyntheticPlan', kind: 'profile', type: 'CarePlan', title: 'Request for a synthetic plan' }),
  record({ name: 'syntheticflag', kind: 'extension', type: 'Extension', url: `${SD}/request-flag`, contexts: ['Patient'] }),
  record({ name: 'syntheticnote', kind: 'extension', type: 'Extension', url: `${SD}/request/note` }),
  record({ name: 'Narrative', description: 'Mentions a request in passing.' }),
  record({ name: 'Unrelated' }, pkg('example.other', '5.0.0'))
];
const names = result => result.entries.map(entry => entry.name);

describe('searchRecords', () => {
  it('returns everything, ordered by kind and name, for an empty query', () => {
    const all = searchRecords(RECORDS);
    expect(all.total).toBe(RECORDS.length);
    expect(names(all)).toEqual([
      'Narrative', 'Prerequest', 'Request', 'RequestGroup', 'ServiceRequest', 'Unrelated',
      'SyntheticOrder', 'SyntheticPlan', 'syntheticflag', 'syntheticnote'
    ]);
    expect(searchRecords([]).entries).toEqual([]);
    expect(searchRecords(RECORDS, { text: 42 }).total).toBe(RECORDS.length);
  });

  it('ranks name, then type, title, URL and description', () => {
    expect(names(searchRecords(RECORDS, { text: 'Request' }))).toEqual([
      'Request', // exact name
      'RequestGroup', // name prefix
      'ServiceRequest', // word inside the name
      'Prerequest', // any part of the name
      'SyntheticPlan', // title prefix
      'SyntheticOrder', // inside the resource type of a profile
      'syntheticflag', // last segment of the URL
      'syntheticnote', // elsewhere in the URL
      'Narrative' // description
    ]);
    expect(names(searchRecords(RECORDS, { text: 'careplan' }))).toEqual(['SyntheticPlan']); // the whole type
    expect(names(searchRecords(RECORDS, { text: 'synthetic plan' }))).toEqual(['SyntheticPlan']);
    expect(searchRecords(RECORDS, { text: 'request zzz' }).total).toBe(0);
  });

  it('filters by kind, level, workflow pattern, FHIR version and package', () => {
    expect(names(searchRecords(RECORDS, { kinds: ['extension'] }))).toEqual(['syntheticflag', 'syntheticnote']);
    expect(names(searchRecords(RECORDS, { levels: ['3'] }))).toEqual(['syntheticflag']); // Patient: Base.Individuals
    expect(names(searchRecords(RECORDS, { workflowPatterns: ['request'] }))).toEqual(['ServiceRequest', 'SyntheticOrder']);
    expect(searchRecords(RECORDS, { workflowPatterns: ['other'] }).total).toBe(RECORDS.length - 2);
    expect(names(searchRecords(RECORDS, { fhirVersion: 'R5' }))).toEqual(['Unrelated']);
    expect(searchRecords(RECORDS, { fhirVersion: ' 4.0 ' }).total).toBe(RECORDS.length - 1);
    expect(searchRecords(RECORDS, { fhirVersion: '  ' }).total).toBe(RECORDS.length);
    expect(names(searchRecords(RECORDS, { packages: ['example.other'] }))).toEqual(['Unrelated']);
    expect(names(searchRecords(RECORDS, { packages: ['example.other@1.0.0'] }))).toEqual(['Unrelated']);
    expect(searchRecords(RECORDS, { packages: ['example.other@2.0.0'] }).total).toBe(0);
  });

  it('counts before it applies the limit', () => {
    const limited = searchRecords(RECORDS, { text: 'request', limit: 2 });
    expect(names(limited)).toEqual(['Request', 'RequestGroup']);
    expect(limited.total).toBe(9);
    expect(searchRecords(RECORDS, { limit: 0 }).entries).toEqual([]);
    expect(searchRecords(RECORDS, { limit: 1.5 }).entries).toHaveLength(RECORDS.length);
  });

  it('orders equal names by URL', () => {
    const twins = [
      record({ name: 'Twin', url: `${SD}/b` }, pkg('example.b')),
      record({ name: 'Twin', url: `${SD}/a` }, pkg('example.a'))
    ];
    expect(searchRecords(twins).entries.map(entry => entry.package.name)).toEqual(['example.a', 'example.b']);
  });
});
