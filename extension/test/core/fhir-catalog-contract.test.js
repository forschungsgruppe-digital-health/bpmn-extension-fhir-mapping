// What the panel and the export rely on, checked for the catalog of the
// extension and for the stub that stands in for the catalog of a host. A stub
// that does less than the contract says would hide a mistake of a consumer.

import { describe, expect, it } from 'vitest';
import { createFhirPackageIndex } from '../../src/fhir/index.js';
import { SYNTHETIC_IG, syntheticIgResources } from '../fhir/helpers/packages.js';
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';
import { STUB_ENTRIES, createStubCatalog } from '../helpers/stub-catalog.js';

const observation = 'http://hl7.org/fhir/StructureDefinition/Observation';

/** The real catalog, with a profile and an extension next to the core package. */
function createRealCatalog() {
  return createFixtureCatalog({
    config: { kinds: [ 'resource', 'profile', 'extension' ], packages: [ `${SYNTHETIC_IG.name}@${SYNTHETIC_IG.version}` ] },
    indexes: [ createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources()) ]
  });
}

/** The stub with an entry that a second FHIR version defines as well. */
function createStub() {
  const r5 = STUB_ENTRIES.filter(({ url }) => url === observation).map(entry => ({
    ...entry, title: 'Observation in R5', fhirVersion: '5.0.0', package: { name: 'hl7.fhir.r5.core', version: '5.0.0' }
  }));
  return createStubCatalog({ entries: [ ...STUB_ENTRIES, ...r5 ] });
}

describe.each([
  [ 'createFhirCatalog()', createRealCatalog ],
  [ 'the stub of the tests', createStub ]
])('FhirCatalog contract: %s', (_, createCatalog) => {
  const catalog = createCatalog();
  const search = async (query) => (await catalog.search(query)).entries;

  it('get() finds a canonical URL, with or without a version', async () => {
    const entry = await catalog.get(observation);
    expect(entry).toMatchObject({ name: 'Observation', type: 'Observation', kind: 'resource', url: observation });
    expect(await catalog.get(`${observation}|4.0.1`)).toEqual(entry);
    expect(await catalog.get(`${observation}|9.9.9`)).toEqual(entry);
  });

  it('get() answers for the FHIR versions it is given, in any spelling, and for no other', async () => {
    expect(await catalog.get(observation, { fhirVersions: [ 'R4' ] })).toMatchObject({ fhirVersion: '4.0.1' });
    expect(await catalog.get(observation, { fhirVersions: [ '4.0' ] })).toMatchObject({ fhirVersion: '4.0.1' });
    expect(await catalog.get(observation, { fhirVersions: [ '3.0.2' ] })).toBeUndefined();
  });

  it('get() resolves with nothing for an unknown URL', async () => {
    expect(await catalog.get('https://example.invalid/fhir/StructureDefinition/unknown')).toBeUndefined();
    expect(await catalog.get('')).toBeUndefined();
  });

  it('search() finds everything without criteria, once per URL', async () => {
    const { entries, total } = await catalog.search({});
    expect(entries).toHaveLength(total);
    expect(new Set(entries.map(({ url }) => url)).size).toBe(total);
    expect(new Set(entries.map(({ kind }) => kind))).toEqual(new Set([ 'resource', 'profile', 'extension' ]));
    for (const entry of entries) {
      expect(entry.releases.length, entry.url).toBeGreaterThan(0);
      expect(entry.releases[0], entry.url).toMatchObject({ url: entry.url, fhirVersion: expect.any(String) });
    }
  });

  it('search() counts before the limit', async () => {
    const { total } = await catalog.search({});
    const limited = await catalog.search({ limit: 2 });
    expect(limited.entries).toHaveLength(2);
    expect(limited.total).toBe(total);
  });

  it('search() combines the criteria with AND and the values of one with OR', async () => {
    const found = await search({ kinds: [ 'resource' ], types: [ 'Observation', 'Patient' ] });
    expect(found.map(({ name }) => name).sort()).toEqual([ 'Observation', 'Patient' ]);
    expect(await search({ kinds: [ 'extension' ], types: [ 'Patient' ] })).toEqual([]);
    expect(await search({ kinds: [] })).toEqual([]);
  });

  it('search() takes a category with everything in it, and null for "not stated"', async () => {
    const inGroup = await search({ kinds: [ 'resource' ], categories: [ 'Clinical' ] });
    const inSubgroup = await search({ kinds: [ 'resource' ], categories: [ 'Clinical.Diagnostics' ] });
    expect(inGroup.length).toBeGreaterThan(inSubgroup.length);
    expect(inSubgroup.map(({ name }) => name)).toContain('Observation');
    for (const { workflowPattern } of await search({ workflowPatterns: [ null ] })) expect(workflowPattern ?? null).toBeNull();
  });

  it('search() takes FHIR versions in any spelling', async () => {
    expect((await search({ fhirVersions: [ 'R4' ], types: [ 'Patient' ], kinds: [ 'resource' ] }))).toHaveLength(1);
    expect((await search({ fhirVersions: [ '3.0.2' ] }))).toEqual([]);
  });

  it('search() ignores the case of a text and puts the best match first', async () => {
    expect((await search({ text: 'oBserVation' }))[0].name).toBe('Observation');
    // Many names contain the letter; those that start with it are better matches.
    expect((await search({ text: 'P', kinds: [ 'resource' ] }))[0].name).toMatch(/^P/);
  });

  it('listPackages() names the packages with their FHIR version', () => {
    const packages = catalog.listPackages();
    expect(packages.length).toBeGreaterThan(1);
    for (const pkg of packages) {
      expect(pkg).toMatchObject({ name: expect.any(String), version: expect.any(String), fhirVersion: expect.any(String) });
    }
  });
});
