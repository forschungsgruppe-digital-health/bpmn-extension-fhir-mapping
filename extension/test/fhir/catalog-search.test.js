import { describe, expect, it } from 'vitest';
import { toCatalogRecord } from '../../src/fhir/catalog-entries.js';
import { countFacets, searchRecords } from '../../src/fhir/catalog-search.js';

const SD = 'http://example.org/fhir/StructureDefinition';
const pkg = (name, fhirVersion = '4.0.1') => ({ name, version: '1.0.0', fhirVersion, definitions: [] });
const record = (definition, from = pkg('example.synthetic')) => toCatalogRecord(
  { url: `${SD}/${definition.name}`, type: definition.name, kind: 'resource', ...definition },
  from, { fhirVersion: from.fhirVersion, typeFacts: new Map() }
);
/** One definition per group, as with a single FHIR release. */
const groups = records => records.map(single => [single]);

const RECORDS = groups([
  record({ name: 'Request' }),
  record({ name: 'RequestGroup' }),
  record({ name: 'ServiceRequest', workflowPatterns: ['request'] }),
  record({ name: 'Prerequest' }),
  record({ name: 'SyntheticOrder', kind: 'profile', type: 'ServiceRequest', workflowPatterns: ['request', 'event'] }),
  record({ name: 'SyntheticPlan', kind: 'profile', type: 'CarePlan', title: 'Request for a synthetic plan' }),
  record({ name: 'syntheticflag', kind: 'extension', type: 'Extension', url: `${SD}/request-flag`, contexts: ['Patient'] }),
  record({ name: 'syntheticnote', kind: 'extension', type: 'Extension', url: `${SD}/request/note` }),
  record({ name: 'Narrative', description: 'Mentions a request in passing.' }),
  record({ name: 'Unrelated' }, pkg('example.other'))
]);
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

  it('counts before it applies the limit', () => {
    const limited = searchRecords(RECORDS, { text: 'request', limit: 2 });
    expect(names(limited)).toEqual(['Request', 'RequestGroup']);
    expect(limited.total).toBe(9);
    expect(searchRecords(RECORDS, { limit: 0 }).entries).toEqual([]);
    expect(searchRecords(RECORDS, { limit: 1.5 }).entries).toHaveLength(RECORDS.length);
  });

  it('orders equal names by URL', () => {
    const twins = groups([
      record({ name: 'Twin', url: `${SD}/b` }, pkg('example.b')),
      record({ name: 'Twin', url: `${SD}/a` }, pkg('example.a'))
    ]);
    expect(searchRecords(twins).entries.map(entry => entry.package.name)).toEqual(['example.a', 'example.b']);
  });
});

/** Names and values no FHIR release uses, in two releases: nothing may depend on a list in the code. */
const THING = { name: 'SyntheticThing', category: 'Alpha.One' };
const CONTENT = [
  [
    record({ ...THING, workflowPatterns: ['request'], maturity: '2', standardsStatus: 'trial-use' }),
    record({ ...THING, workflowPatterns: ['event', 'synthetic'], maturity: '10', standardsStatus: 'normative' }, pkg('example.next', '5.0.0'))
  ],
  [record({ name: 'SyntheticOther', category: 'Alpha.Two', maturity: '3' })],
  [record({ name: 'SyntheticPlain', category: 'Beta' }, pkg('example.next', '5.0.0'))],
  [record({ name: 'SyntheticBare' })],
  [record({ name: 'ThingProfile', kind: 'profile', type: 'SyntheticThing', category: 'Alpha.One', workflowPatterns: ['request'] })]
];
const VERSIONS = ['4.0.1', '5.0.0'];

describe('searchRecords – filters', () => {
  const find = query => names(searchRecords(CONTENT, query)).sort();

  it('filters by what the definitions carry', () => {
    expect(find({ kinds: ['profile'] })).toEqual(['ThingProfile']);
    expect(find({ categories: ['Alpha.Two'] })).toEqual(['SyntheticOther']);
    expect(find({ categories: ['Alpha'] })).toEqual(['SyntheticOther', 'SyntheticThing', 'ThingProfile']); // the whole group
    expect(find({ categories: ['Alpha.Two', 'Beta'] })).toEqual(['SyntheticOther', 'SyntheticPlain']);
    expect(find({ categories: ['Alp'] })).toEqual([]);
    expect(find({ workflowPatterns: ['synthetic'] })).toEqual(['SyntheticThing']);
    expect(find({ maturities: ['3', '10'] })).toEqual(['SyntheticOther', 'SyntheticThing']);
    expect(find({ maturities: [3] })).toEqual(['SyntheticOther']);
    expect(find({ standardsStatuses: ['normative'] })).toEqual(['SyntheticThing']);
    expect(find({ types: ['SyntheticThing'] })).toEqual(['SyntheticThing', 'ThingProfile']);
    expect(find({ kinds: ['profile'], types: ['SyntheticThing'] })).toEqual(['ThingProfile']);
    expect(find({ packages: ['example.next'] })).toEqual(['SyntheticPlain', 'SyntheticThing']);
  });

  it('selects what states no value with null, and nothing with an empty list', () => {
    expect(find({ categories: [null] })).toEqual(['SyntheticBare']);
    expect(find({ workflowPatterns: [null] })).toEqual(['SyntheticBare', 'SyntheticOther', 'SyntheticPlain']);
    expect(find({ workflowPatterns: [null, 'request'] })).toHaveLength(5);
    expect(find({ standardsStatuses: [null], maturities: ['3'] })).toEqual(['SyntheticOther']);
    expect(find({ categories: [] })).toEqual([]);
    expect(find({ categories: undefined })).toHaveLength(5);
  });

  it('gives one result per URL, with the definition of every release', () => {
    const { entries, total } = searchRecords(CONTENT, { text: 'SyntheticThing', kinds: ['resource'] });
    expect(total).toBe(1);
    expect(entries[0]).toMatchObject({ name: 'SyntheticThing', fhirVersion: '4.0.1', workflowPattern: 'request' });
    expect(entries[0].releases.map(entry => [entry.fhirVersion, entry.package.name, entry.workflowPattern])).toEqual([
      ['4.0.1', 'example.synthetic', 'request'], ['5.0.0', 'example.next', 'event']
    ]);
    expect(Object.isFrozen(entries[0]) && Object.isFrozen(entries[0].releases)).toBe(true);
    // a result of a single release has the same shape
    expect(searchRecords(CONTENT, { text: 'SyntheticBare' }).entries[0].releases).toHaveLength(1);
  });

  it('takes a result from the first release that meets all criteria together', () => {
    const [match] = searchRecords(CONTENT, { workflowPatterns: ['event'] }).entries;
    expect(match).toMatchObject({ fhirVersion: '5.0.0', workflowPattern: 'event' });
    expect(match.releases).toHaveLength(2); // the other one is listed all the same
    // one release has the pattern, the other one the maturity: neither has both
    expect(find({ workflowPatterns: ['event'], maturities: ['2'] })).toEqual([]);
  });
});

describe('countFacets', () => {
  const facets = query => countFacets(CONTENT, query || {}, VERSIONS);
  const values = list => list.map(facet => [facet.value, facet.count]);

  it('lists every value that occurs, with counts, and "not stated" last', () => {
    const all = facets();
    expect(all.total).toBe(5);
    expect(values(all.kinds)).toEqual([['resource', 4], ['profile', 1]]);
    expect(all.categories).toEqual([
      { value: 'Alpha', count: 3, values: [
        { value: 'Alpha.One', label: 'One', count: 2 }, { value: 'Alpha.Two', label: 'Two', count: 1 }
      ] },
      { value: 'Beta', count: 1 },
      { value: null, count: 1 }
    ]);
    // definition, request and event first, then whatever else there is
    expect(values(all.workflowPatterns)).toEqual([['request', 2], ['event', 1], ['synthetic', 1], [null, 3]]);
    expect(values(all.maturities)).toEqual([['2', 1], ['3', 1], ['10', 1], [null, 3]]);
    expect(values(all.standardsStatuses)).toEqual([['normative', 1], ['trial-use', 1], [null, 4]]);
    expect(values(all.types)).toEqual([['SyntheticBare', 1], ['SyntheticOther', 1], ['SyntheticPlain', 1], ['SyntheticThing', 2]]);
    expect(values(all.packages)).toEqual([['example.next', 2], ['example.synthetic', 4]]);
    expect(all.fhirVersions).toEqual([{ value: '4.0.1', label: 'R4', count: 4 }, { value: '5.0.0', label: 'R5', count: 2 }]);
  });

  it('counts what choosing a value would find: every other criterion applies, its own does not', () => {
    const query = { kinds: ['resource'], categories: ['Alpha.One'], text: 'synthetic' };
    const narrowed = facets(query);
    expect(narrowed.total).toBe(1);
    expect(values(narrowed.kinds)).toEqual([['resource', 1], ['profile', 1]]);
    expect(values(narrowed.categories)).toEqual([['Alpha', 2], ['Beta', 1], [null, 1]]);
    expect(values(narrowed.maturities)).toEqual([['2', 1], ['3', 0], ['10', 1], [null, 0]]);

    // the counts are what a search finds
    const plain = { ...narrowed, categories: narrowed.categories.flatMap(group => [group, ...(group.values || [])]) };
    for (const name of ['kinds', 'categories', 'workflowPatterns', 'maturities', 'standardsStatuses', 'types', 'packages']) {
      for (const { value, count } of plain[name]) {
        expect(searchRecords(CONTENT, { ...query, [name]: [value] }).total, `${name}: ${value}`).toBe(count);
      }
    }
  });

  it('narrows to FHIR versions in any spelling, and keeps the others countable', () => {
    const r4 = facets({ fhirVersions: ['R4'] });
    expect(r4.total).toBe(4);
    expect(values(r4.fhirVersions)).toEqual([['4.0.1', 4], ['5.0.0', 2]]);
    expect(values(r4.workflowPatterns)).toEqual([['request', 2], ['event', 0], ['synthetic', 0], [null, 2]]);
    expect(facets({ fhirVersions: ['R9'] }).total).toBe(0);
  });

  it('offers the versions even when there is nothing yet', () => {
    expect(countFacets([], {}, ['4.0.1', '3.0.2', '7.0.0'])).toEqual({
      total: 0, kinds: [], categories: [], workflowPatterns: [], maturities: [], standardsStatuses: [], types: [], packages: [],
      fhirVersions: [{ value: '4.0.1', label: 'R4', count: 0 }, { value: '3.0.2', label: 'STU3', count: 0 }, { value: '7.0.0', count: 0 }]
    });
  });
});
