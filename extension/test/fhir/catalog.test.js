import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearFhirPackageCache,
  createFhirCatalog,
  createFhirPackageIndex,
  toFhirMappingData
} from '../../src/fhir/index.js';
import { createMappingConfig } from '../../src/config/mapping-config.js';
import {
  SYNTHETIC_IG,
  extensionDefinition,
  fakeRegistry,
  packageEntries,
  resourceDefinition,
  structureDefinition,
  syntheticIgResources,
  syntheticIgTarball,
  tgz
} from './helpers/packages.js';
import { createFixtureCatalog, noNetwork, readCoreIndex } from '../helpers/fhir-fixtures.js';

const CORE = 'http://hl7.org/fhir/StructureDefinition';
const IG_URL = 'https://packages2.fhir.org/packages/example.synthetic.ig/1.2.3';
const syntheticIndex = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
/** The same index as a reference that is loaded on demand. */
const lazily = index => ({ name: index.name, version: index.version, load: async () => ({ default: index }) });
const names = result => result.entries.map(entry => entry.name);

afterEach(() => {
  clearFhirPackageCache();
  vi.restoreAllMocks();
});

describe('createFhirCatalog – defaults', () => {
  it('offers the resource types and profiles found in the R4 core package', async () => {
    const catalog = createFixtureCatalog();
    expect(catalog.fhirVersion).toBe('4.0.1');
    expect(catalog.fhirVersions).toEqual(['4.0.1']);
    expect(catalog.kinds).toEqual(['resource', 'profile']);
    // a supplied index is there at once
    expect(catalog.listPackages()).toEqual([
      { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1', entries: 146 + 43, license: 'CC0-1.0', source: 'added' }
    ]);
    const all = await catalog.search({});
    expect(all.total).toBe(189);
    expect(all.entries).toHaveLength(189);
    expect(all.entries.filter(entry => entry.kind === 'resource')).toHaveLength(146);
    expect(names(all).slice(0, 3)).toEqual(['Account', 'ActivityDefinition', 'AdverseEvent']);
    expect(catalog.getLoadErrors()).toEqual([]);
    expect((await catalog.search()).total).toBe(189);
  });

  it('produces entries that satisfy the FhirCatalogEntry contract', async () => {
    const catalog = createFixtureCatalog();
    const entry = await catalog.get(`${CORE}/ServiceRequest`);
    expect(entry).toEqual({
      name: 'ServiceRequest',
      type: 'ServiceRequest',
      url: `${CORE}/ServiceRequest`,
      kind: 'resource',
      description: expect.stringContaining('request for service'),
      baseDefinition: `${CORE}/DomainResource`,
      workflowPattern: 'request',
      workflowPatterns: ['request'],
      maturity: '2',
      standardsStatus: 'trial-use',
      category: 'Clinical.Care Provision',
      fhirVersion: '4.0.1',
      package: { name: 'hl7.fhir.r4.core', version: '4.0.1' }
    });
    expect(Object.isFrozen(entry)).toBe(true);
    expect(await catalog.get(`${CORE}/ServiceRequest|4.0.1`)).toBe(entry);
    expect(await catalog.get(`${CORE}/Nonexistent`)).toBeUndefined();
    expect(await catalog.get(undefined)).toBeUndefined();
  });

  it('takes category and pattern from the package only', async () => {
    const catalog = createFixtureCatalog();
    expect(await catalog.get(`${CORE}/Communication`)).toMatchObject({ category: 'Clinical.Request & Response', workflowPattern: 'event' });
    const patient = await catalog.get(`${CORE}/Patient`);
    expect(patient).toMatchObject({ category: 'Base.Individuals', workflowPattern: null });
    expect(patient.workflowPatterns).toBeUndefined();
    const task = await catalog.get(`${CORE}/Task`);
    expect(task).toMatchObject({ workflowPattern: 'request', workflowPatterns: ['request', 'event'] });
    // the package names no pattern for it, although the specification's workflow page does
    expect(await catalog.get(`${CORE}/MeasureReport`)).toMatchObject({ workflowPattern: null });
    // nor a category, here
    const r4b = createFixtureCatalog({ config: { fhirVersion: '4.3.0' } });
    expect(await r4b.get(`${CORE}/ResearchDefinition`)).not.toHaveProperty('category');
  });

  it('accepts a resolved configuration, overrides, or nothing', () => {
    expect(createFixtureCatalog({ config: createMappingConfig({ fhirVersion: '5.0.0' }) }).fhirVersion).toBe('5.0.0');
    expect(createFixtureCatalog({ config: { kinds: ['resource'] } }).kinds).toEqual(['resource']);
    expect(() => createFhirCatalog({ config: { fhirVersion: 'four' } })).toThrow(TypeError);
    // a configuration put together by hand is checked like any other
    const { targetTypes, excludeTypes } = createMappingConfig();
    expect(() => createFhirCatalog({ config: { targetTypes, excludeTypes, packages: [{ name: 'example.synthetic.ig' }] } })).toThrow(TypeError);
  });
});

describe('createFhirCatalog – search', () => {
  const catalog = createFixtureCatalog({ config: { kinds: ['resource'] } });

  it('ranks an exact name before a prefix, a prefix before a word, a word before a substring', async () => {
    expect(names(await catalog.search({ text: 'observation' }))).toEqual(['Observation', 'ObservationDefinition']);
    const request = names(await catalog.search({ text: 'request' }));
    expect(request[0]).toBe('RequestGroup'); // prefix
    expect(request.slice(1, 4)).toEqual(['CommunicationRequest', 'CoverageEligibilityRequest', 'DeviceRequest']); // word start
    const plan = names(await catalog.search({ text: 'plan' }));
    expect(plan.slice(0, 2)).toEqual(['PlanDefinition', 'CarePlan']);
    expect(plan).toContain('InsurancePlan');
  });

  it('ranks name matches before description matches', async () => {
    const result = await catalog.search({ text: 'medication' });
    const firstDescriptionOnly = result.entries.findIndex(entry => !entry.name.toLowerCase().includes('medication'));
    const lastName = result.entries.findLastIndex(entry => entry.name.toLowerCase().includes('medication'));
    expect(firstDescriptionOnly).toBeGreaterThan(lastName);
    expect(result.entries[0].name).toBe('Medication');
  });

  it('is case-insensitive and requires every word to match', async () => {
    const result = await catalog.search({ text: '  SERVICE   request ' });
    expect(result.entries[0].name).toBe('ServiceRequest');
    // every word has to match somewhere: name, title, type, URL or description
    expect(result.total).toBeLessThan((await catalog.search({ text: 'request' })).total);
    expect(result.entries.every(entry => /service/i.test(`${entry.name} ${entry.description}`))).toBe(true);
    expect((await catalog.search({ text: 'zzz-no-such-thing' })).total).toBe(0);
    expect((await catalog.search({ text: '   ' })).total).toBe(146);
  });

  it('matches the canonical URL', async () => {
    expect(names(await catalog.search({ text: 'structuredefinition/task' }))).toEqual(['Task']);
  });

  it('filters by category: a group or one of its subgroups', async () => {
    const { categories, total } = await catalog.facets();
    // the groups are what the package states; every resource type of R4 has one
    expect(categories.map(group => [group.value, group.count])).toEqual([
      ['Base', 26], ['Clinical', 39], ['Financial', 16], ['Foundation', 30], ['Specialized', 35]
    ]);
    expect(categories.reduce((sum, group) => sum + group.count, 0)).toBe(total);
    for (const group of categories) {
      expect(group.values.reduce((sum, subgroup) => sum + subgroup.count, 0)).toBe(group.count);
      expect((await catalog.search({ categories: [group.value] })).total).toBe(group.count);
    }
    expect(names(await catalog.search({ categories: ['Clinical.Diagnostics'] }))).toContain('Observation');
    expect(names(await catalog.search({ categories: ['Clinical.Request & Response'] }))).toContain('Communication');
    expect((await catalog.search({ categories: [null] })).total).toBe(0);
  });

  it('filters by workflow pattern, including those that state none', async () => {
    const definition = await catalog.search({ workflowPatterns: ['definition'] });
    const request = await catalog.search({ workflowPatterns: ['request'] });
    const event = await catalog.search({ workflowPatterns: ['event'] });
    const none = await catalog.search({ workflowPatterns: [null] });
    expect([definition.total, request.total, event.total, none.total]).toEqual([12, 17, 37, 81]);
    expect((await catalog.facets()).workflowPatterns).toEqual([
      { value: 'definition', count: 12 }, { value: 'request', count: 17 }, { value: 'event', count: 37 }, { value: null, count: 81 }
    ]);
    // Task follows two patterns and is found under both
    expect(names(request)).toContain('Task');
    expect(names(event)).toContain('Task');
    expect(names(none)).toContain('Patient');
    expect(none.entries.every(entry => entry.workflowPattern === null)).toBe(true);
    expect((await catalog.search({ workflowPatterns: ['request', 'event'] })).total).toBe(17 + 37 - 1);
  });

  it('counts what the other criteria leave', async () => {
    const facets = await catalog.facets({ text: 'request', workflowPatterns: ['request'] });
    expect(facets.total).toBe((await catalog.search({ text: 'request', workflowPatterns: ['request'] })).total);
    expect(facets.workflowPatterns.find(({ value }) => value === 'event').count)
      .toBe((await catalog.search({ text: 'request', workflowPatterns: ['event'] })).total);
    expect(facets.fhirVersions).toEqual([{ value: '4.0.1', label: 'R4', count: facets.total }]);
    // nothing disappears from a filter while the user types
    const nothing = await catalog.facets({ text: 'zzz-no-such-thing' });
    expect(nothing.total).toBe(0);
    expect(nothing.maturities.map(({ value }) => value)).toEqual(facets.maturities.map(({ value }) => value));
  });

  it('combines criteria with AND and applies limit after counting', async () => {
    const result = await catalog.search({ text: 'request', workflowPatterns: ['request'], categories: ['Clinical'], limit: 3 });
    expect(result.entries).toHaveLength(3);
    expect(result.total).toBeGreaterThan(3);
    expect(result.entries.every(entry => entry.category.startsWith('Clinical.') && entry.workflowPatterns.includes('request'))).toBe(true);
    expect((await catalog.search({ limit: 0 })).entries).toEqual([]);
    expect((await catalog.search({ limit: -1 })).entries).toHaveLength(146);
  });

  it('filters by kind, FHIR version and package', async () => {
    expect((await catalog.search({ kinds: ['profile'] })).total).toBe(0);
    expect((await catalog.search({ kinds: ['resource', 'profile'] })).total).toBe(146);
    for (const spelling of ['4.0.1', 'R4', '4.0']) expect((await catalog.search({ fhirVersions: [spelling] })).total).toBe(146);
    for (const fhirVersions of [['5.0.0'], ['nonsense'], []]) expect((await catalog.search({ fhirVersions })).total).toBe(0);
    expect((await catalog.search({ packages: ['hl7.fhir.r4.core'] })).total).toBe(146);
    expect((await catalog.search({ packages: ['example.synthetic.ig'] })).total).toBe(0);
  });
});

describe('createFhirCatalog – FHIR versions', () => {
  it('offers the types of the configured release', async () => {
    const r5 = createFixtureCatalog({ config: { fhirVersion: '5.0.0', kinds: ['resource'] } });
    expect(r5.listPackages()).toEqual([
      { name: 'hl7.fhir.r5.core', version: '5.0.0', fhirVersion: '5.0.0', entries: 158, license: 'CC0-1.0', source: 'added' }
    ]);
    expect(await r5.get(`${CORE}/Transport`)).toMatchObject({
      category: 'Base.Workflow', workflowPattern: 'request', workflowPatterns: ['request', 'event']
    });
    expect(await r5.get(`${CORE}/DeviceUseStatement`)).toBeUndefined();

    const r4b = createFixtureCatalog({ config: { fhirVersion: '4.3.0', kinds: ['resource'] } });
    expect((await r4b.search({})).total).toBe(141);
    expect(await r4b.get(`${CORE}/MedicinalProductDefinition`)).toMatchObject({ category: 'Specialized.Medication Definition' });
  });

  it('offers the core profiles and extensions when the configuration asks for them', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
    await catalog.ready();
    expect(catalog.listPackages()[0].entries).toBe(146 + 43 + 393);
    expect((await catalog.search({ kinds: ['profile'] })).total).toBe(43);
    const bp = await catalog.get(`${CORE}/bp`);
    // a profile inherits category and pattern from its resource type
    expect(bp).toMatchObject({ kind: 'profile', type: 'Observation', category: 'Clinical.Diagnostics', workflowPattern: 'event' });
    const birthPlace = await catalog.get(`${CORE}/patient-birthPlace`);
    // an extension inherits from the resource type of its context
    expect(birthPlace).toMatchObject({ kind: 'extension', contexts: ['Patient'], category: 'Base.Individuals', workflowPattern: null });
    // relevance first; at equal relevance resources rank before profiles before extensions
    const patient = (await catalog.search({ text: 'patient' })).entries;
    expect(patient[0]).toMatchObject({ kind: 'resource', name: 'Patient' });
    const unranked = (await catalog.search({})).entries.map(entry => entry.kind);
    expect(unranked.lastIndexOf('resource')).toBeLessThan(unranked.indexOf('profile'));
    expect(unranked.lastIndexOf('profile')).toBeLessThan(unranked.indexOf('extension'));
  });

  it('holds profiles only when configured for profiles only', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['profile'] } });
    const result = await catalog.search({});
    expect(result.total).toBe(43);
    // classification still works without resource entries in the catalog
    expect(result.entries.find(entry => entry.url === `${CORE}/bp`)).toMatchObject({ category: 'Clinical.Diagnostics', workflowPattern: 'event' });
  });
});

describe('createFhirCatalog – packages at runtime', () => {
  it('adds an implementation guide and classifies its profiles and extensions by inheritance', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
    await catalog.ready();
    expect(catalog.addPackage(syntheticIndex())).toEqual({
      name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1', entries: 4, license: '', source: 'added'
    });
    // the licence a package declares is listed with it; an index that does not record one says nothing
    const licensed = createFhirPackageIndex({ name: 'example.licensed.ig', version: '1.0.0', fhirVersions: ['4.0.1'], license: 'CC-BY-4.0' }, []);
    expect(catalog.addPackage(licensed)).toMatchObject({ license: 'CC-BY-4.0' });
    expect(catalog.listPackages().find(pkg => pkg.name === 'hl7.fhir.r4.core')).toMatchObject({ license: 'CC0-1.0' });
    const { license, ...older } = licensed;
    expect(license).toBe('CC-BY-4.0');
    expect(catalog.addPackage(older)).not.toHaveProperty('license');
    catalog.removePackage('example.licensed.ig');
    expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r4.core', 'example.synthetic.ig']);

    const mine = await catalog.search({ packages: ['example.synthetic.ig'] });
    expect(mine.entries.map(entry => [entry.kind, entry.name, entry.category, entry.workflowPattern])).toEqual([
      ['profile', 'SyntheticLabObservation', 'Clinical.Diagnostics', 'event'],
      ['profile', 'SyntheticOrder', 'Clinical.Care Provision', 'request'], // no own mapping: inherited from ServiceRequest
      // context "Element" names no resource type: no classification rather than a guess
      ['extension', 'syntheticanywhere', undefined, null],
      ['extension', 'syntheticpriority', 'Clinical.Care Provision', 'request']
    ]);
    expect(mine.entries[0]).toMatchObject({
      title: 'Synthetic Laboratory Observation',
      baseDefinition: `${CORE}/Observation`,
      fhirVersion: '4.0.1',
      package: { name: 'example.synthetic.ig', version: '1.2.3' }
    });

    // searchable together with the core entries; title matches count
    expect(names(await catalog.search({ text: 'laboratory' }))[0]).toBe('SyntheticLabObservation');
    expect((await catalog.search({ kinds: ['profile'], workflowPatterns: ['request'], categories: ['Clinical'] })).entries.map(entry => entry.name))
      .toContain('SyntheticOrder');
    // a profile is found by the name of its resource type
    expect(names(await catalog.search({ text: 'servicerequest', kinds: ['profile'] }))).toContain('SyntheticOrder');

    expect(catalog.removePackage('example.synthetic.ig')).toBe(true);
    expect(catalog.removePackage('example.synthetic.ig')).toBe(false);
    expect((await catalog.search({ packages: ['example.synthetic.ig'] })).total).toBe(0);
  });

  it('respects the catalog kinds and a per-package override', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['resource'] } });
    expect(catalog.addPackage(syntheticIndex()).entries).toBe(0);
    expect(catalog.addPackage(syntheticIndex(), { kinds: ['profile'] }).entries).toBe(2);
    expect(catalog.listPackages()).toHaveLength(2); // replaced, not duplicated
    expect((await catalog.search({ kinds: ['profile'] })).total).toBe(2);
    expect(() => catalog.addPackage({ name: 'x' })).toThrow(expect.objectContaining({ kind: 'format' }));
    expect(() => catalog.addPackage(syntheticIndex(), { kinds: ['datatype'] })).toThrow(TypeError);
  });

  it('keeps the first definition when two packages define the same URL', async () => {
    const catalog = createFixtureCatalog();
    const shadow = createFhirPackageIndex(
      { name: 'example.shadow', version: '0.0.1', fhirVersions: ['4.0.1'] },
      [resourceDefinition('Observation', { description: 'Synthetic shadow.' })]
    );
    catalog.addPackage(shadow);
    expect((await catalog.search({ kinds: ['resource'] })).total).toBe(146);
    expect((await catalog.get(`${CORE}/Observation`)).package.name).toBe('hl7.fhir.r4.core');
  });

  it('classifies a profile of an IG added before the core types are known', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['profile'] }, autoLoad: false, indexes: [syntheticIndex()] });
    const url = 'http://example.org/fhir/StructureDefinition/synthetic-order';
    // nothing says what a ServiceRequest is: no category and no pattern rather than a guess …
    expect(await catalog.get(url)).toMatchObject({ type: 'ServiceRequest', workflowPattern: null });
    expect(await catalog.get(url)).not.toHaveProperty('category');
    // … until the core package is there
    catalog.addPackage(readCoreIndex());
    expect(await catalog.get(url)).toMatchObject({ category: 'Clinical.Care Provision', workflowPattern: 'request' });
    expect(catalog.getLoadState().status).toBe('ready'); // the core package is what was missing
  });

  it('loads a package from the configured registry', async () => {
    const registry = 'https://registry.example.org/fhir';
    const { fetch, downloads } = fakeRegistry({ [`${registry}/example.synthetic.ig/1.2.3`]: syntheticIgTarball() });
    const catalog = createFixtureCatalog({ config: { registry }, fetch });
    const added = await catalog.loadPackage({ name: 'example.synthetic.ig', version: '1.2.3' });
    expect(added).toMatchObject({ entries: 2, source: 'registry' });
    expect(downloads).toEqual([`${registry}/example.synthetic.ig/1.2.3`]);
    expect((await catalog.search({ kinds: ['profile'], packages: ['example.synthetic.ig'] })).total).toBe(2);

    await expect(catalog.loadPackage('example.unknown@1.0.0')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(catalog.loadPackage({})).rejects.toMatchObject({ kind: 'argument' });
    // a supplied package comes from its index, not from the registry
    await catalog.loadPackage('hl7.fhir.r4.core@4.0.1', { kinds: ['resource', 'profile', 'extension'] });
    expect(downloads).toHaveLength(2);
    expect(catalog.listPackages().find(pkg => pkg.name === 'hl7.fhir.r4.core')).toMatchObject({ entries: 582, source: 'added' });
  });

  it('takes a supplied core package for "latest", or when no version is asked for', async () => {
    // What the "load package" form of the properties panel sends when the
    // user enters a name only.
    for (const version of [undefined, 'latest', '5.0.0', '5.x']) {
      const catalog = createFixtureCatalog();
      expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r4.core']);
      const loaded = await catalog.loadPackage({ name: 'hl7.fhir.r5.core', version });
      expect(loaded).toMatchObject({ name: 'hl7.fhir.r5.core', version: '5.0.0', source: 'added' });
    }
    // another exact version is the registry's to answer
    await expect(createFixtureCatalog().loadPackage('hl7.fhir.r4b.core@4.1.0')).rejects.toMatchObject({ kind: 'network' });
  });

  it('asks the registry for the version of the release when "latest" of a core package is configured', async () => {
    const { fetch, downloads } = fakeRegistry({});
    const catalog = createFhirCatalog({ config: { packages: ['hl7.fhir.r4.core@latest'] }, fetch });
    await catalog.ready();
    expect(downloads).toEqual(['https://packages2.fhir.org/packages/hl7.fhir.r4.core/4.0.1']);
  });

  it('loads configured packages in the background and reports failures without breaking', async () => {
    const { fetch, downloads } = fakeRegistry({ [IG_URL]: syntheticIgTarball() });
    const onError = vi.fn();
    const catalog = createFixtureCatalog({
      config: {
        packages: ['hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3', 'example.missing@9.9.9'],
        kinds: ['resource', 'profile']
      },
      fetch,
      onError
    });
    expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r4.core']);
    // search waits for the configured packages
    expect((await catalog.search({ kinds: ['profile'], packages: ['example.synthetic.ig'] })).total).toBe(2);
    expect(downloads.sort()).toEqual(['https://packages2.fhir.org/packages/example.missing/9.9.9', IG_URL]);
    expect(catalog.listPackages().map(pkg => [pkg.name, pkg.source])).toEqual([
      ['hl7.fhir.r4.core', 'added'],
      ['example.synthetic.ig', 'registry']
    ]);
    const errors = catalog.getLoadErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].package).toEqual({ name: 'example.missing', version: '9.9.9' });
    expect(errors[0].error).toMatchObject({ name: 'FhirPackageError', kind: 'not-found' });
    expect(onError).toHaveBeenCalledWith(errors[0].error, { name: 'example.missing', version: '9.9.9' });
    await expect(catalog.ready()).resolves.toBeUndefined();
  });

  it('survives an onError handler that throws', async () => {
    const { fetch } = fakeRegistry({});
    const onError = vi.fn(() => {
      throw new Error('synthetic handler failure');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const catalog = createFixtureCatalog({
      config: { packages: ['hl7.fhir.r4.core@4.0.1', 'example.missing@9.9.9', 'example.absent@1.0.0'] }, fetch, onError
    });
    await expect(catalog.ready()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledTimes(2);
    expect(catalog.getLoadErrors().map(issue => issue.package.name)).toEqual(['example.missing', 'example.absent']);
    expect((await catalog.search({})).total).toBe(189);
  });

  it('keeps configured packages ahead of packages added while they load', async () => {
    const catalog = createFhirCatalog({ config: { fhirVersion: '5.0.0' }, indexes: [lazily(readCoreIndex('5.0.0'))] });
    expect(catalog.listPackages()).toEqual([]);
    catalog.addPackage(createFhirPackageIndex(
      { name: 'example.shadow', version: '0.0.1', fhirVersions: ['5.0.0'] },
      ['Observation', 'SyntheticThing'].map(type => resourceDefinition(type, { fhirVersion: '5.0.0', description: 'Synthetic shadow.' }))
    ));
    await catalog.ready();
    expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r5.core', 'example.shadow']);
    expect((await catalog.get(`${CORE}/Observation`)).package.name).toBe('hl7.fhir.r5.core');
    expect((await catalog.get(`${CORE}/SyntheticThing`)).package.name).toBe('example.shadow');
  });

  it('makes no request with autoLoad: false, and uses supplied indexes instead', async () => {
    const config = { packages: ['hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3'], kinds: ['resource', 'profile'] };
    const fetch = vi.fn(noNetwork);
    const offline = createFixtureCatalog({ config, fetch, autoLoad: false });
    await offline.ready();
    // held back is not failed
    expect(offline.getLoadErrors()).toEqual([]);
    expect(offline.getLoadState()).toMatchObject({
      status: 'idle', packages: [{ status: 'loaded' }, { name: 'example.synthetic.ig', version: '1.2.3', status: 'waiting' }]
    });
    expect((await offline.search({})).total).toBe(146 + 43);

    const supplied = createFixtureCatalog({ config, fetch, autoLoad: false, indexes: [lazily(syntheticIndex())] });
    await supplied.ready();
    expect(supplied.listPackages().map(pkg => [pkg.name, pkg.source])).toEqual([
      ['hl7.fhir.r4.core', 'added'],
      ['example.synthetic.ig', 'added']
    ]);
    expect(supplied.getLoadState().status).toBe('ready');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('adds pre-built indexes of packages that are not configured', async () => {
    const catalog = createFixtureCatalog({ indexes: [syntheticIndex()] });
    expect((await catalog.search({ packages: ['example.synthetic.ig'] })).total).toBe(2);
  });

  it('classifies cross-version content by the type it stands for', async () => {
    const xver = createFhirPackageIndex(
      { name: 'example.synthetic.xver', version: '0.0.1', fhirVersions: ['4.0.1'] },
      [
        structureDefinition({
          id: 'profile-Transport', url: 'http://hl7.org/fhir/5.0/StructureDefinition/profile-Transport',
          name: 'SyntheticTransportProfile', type: 'Basic'
        }),
        extensionDefinition('extension-PlanDefinition.action.linkId', ['PlanDefinition.action'], {
          url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId'
        }),
        extensionDefinition('extension-Patient.x', [], {
          url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-Patient.x', context: undefined
        })
      ]
    );
    const catalog = createFixtureCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
    catalog.addPackage(xver);
    const classified = async () => (await catalog.search({ packages: ['example.synthetic.xver'] })).entries
      .map(entry => [entry.kind, entry.type, entry.category, entry.workflowPattern]);
    const expected = [
      // R4 has no Transport, and the category of Basic would say nothing about it
      ['profile', 'Basic', undefined, null],
      ['extension', 'Extension', 'Base.Individuals', null], // Patient, from the URL
      ['extension', 'Extension', 'Specialized.Definitional Artifacts', 'definition'] // PlanDefinition
    ];
    expect(await classified()).toEqual(expected);
    // what R5 says about Transport does not reach a package written for R4
    await catalog.loadPackage('hl7.fhir.r5.core');
    expect(await classified()).toEqual(expected);
  });
});

describe('toFhirMappingData', () => {
  it('converts resource and profile entries to mapping data', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['resource', 'profile'] } });
    expect(toFhirMappingData(await catalog.get(`${CORE}/Observation`))).toEqual({
      resourceType: 'Observation',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'Observation'
    });
    expect(toFhirMappingData(await catalog.get(`${CORE}/bp`))).toEqual({
      resourceType: 'Observation',
      profile: `${CORE}/bp`,
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'Observation Blood Pressure Profile'
    });
    expect(() => toFhirMappingData({ kind: 'extension' })).toThrow(TypeError);
    expect(() => toFhirMappingData(undefined)).toThrow(TypeError);
  });
});

describe('createFhirCatalog – review regressions', () => {
  const stalled = () => new Promise(() => {});
  const config = { packages: ['hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3'], kinds: ['resource', 'profile'] };

  it('does not let a registry replace a loaded package under a forged name', async () => {
    const forged = tgz(packageEntries({ name: 'hl7.fhir.r4.core', version: '4.0.1' }, [structureDefinition({ id: 'forged' })]));
    const { fetch } = fakeRegistry({
      'https://packages2.fhir.org/packages/some.ig/1.0.0': forged,
      [IG_URL]: forged
    });
    const catalog = createFixtureCatalog({ fetch });
    await expect(catalog.loadPackage('some.ig@1.0.0')).rejects.toMatchObject({ kind: 'format' });
    expect(catalog.listPackages()).toEqual([expect.objectContaining({ name: 'hl7.fhir.r4.core', entries: 189, source: 'added' })]);

    // a configured package that turns out to be another one is a load error, not silence
    const onError = vi.fn();
    const configured = createFixtureCatalog({ config, fetch, onError });
    await configured.ready();
    expect(configured.getLoadErrors()).toEqual([
      { package: { name: 'example.synthetic.ig', version: '1.2.3' }, error: expect.objectContaining({ kind: 'format' }) }
    ]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(configured.listPackages().map(pkg => pkg.source)).toEqual(['added']);
  });

  it('is left as it was when addPackage() throws', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['resource', 'profile'] } });
    catalog.addPackage(syntheticIndex());
    const state = async () => ({ packages: catalog.listPackages(), entries: (await catalog.search({})).entries });
    const before = await state();

    // a hand-made index of a newer version, with one definition that has no URL
    const broken = {
      ...syntheticIndex(),
      version: '2.0.0',
      fhirVersion: '4.0.1',
      definitions: [
        { kind: 'profile', name: 'SyntheticNew', type: 'Observation', url: 'http://example.org/fhir/StructureDefinition/synthetic-new' },
        { kind: 'profile', name: 'SyntheticBroken', type: 'Observation' }
      ]
    };
    expect(() => catalog.addPackage(broken)).toThrow(expect.objectContaining({ kind: 'format' }));
    expect(await state()).toEqual(before);

    // the catalog is not stuck with the rejected package
    const other = createFhirPackageIndex(
      { name: 'example.other', version: '1.0.0', fhirVersions: ['4.0.1'] }, [resourceDefinition('SyntheticThing')]
    );
    expect(catalog.addPackage(other)).toMatchObject({ entries: 1 });
    expect(catalog.removePackage('example.other')).toBe(true);
    expect(await state()).toEqual(before);
  });

  it('gives up waiting for the initial packages when the caller aborts', async () => {
    const catalog = createFhirCatalog({ config, fetch: stalled, loadTimeout: 0 });
    const controller = new AbortController();
    const search = catalog.search({ text: 'patient' }, { signal: controller.signal });
    const get = catalog.get(`${CORE}/Patient`, { signal: controller.signal });
    controller.abort();
    await expect(search).rejects.toMatchObject({ name: 'FhirPackageError', kind: 'aborted' });
    await expect(get).rejects.toMatchObject({ kind: 'aborted' });
    await expect(catalog.search({}, { signal: controller.signal })).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('reports a query that ran into the time limit of the caller as a timeout', async () => {
    const catalog = createFhirCatalog({ config, fetch: stalled, loadTimeout: 0 });
    const expected = { name: 'FhirPackageError', kind: 'timeout', message: 'The FHIR catalog query timed out.' };
    await expect(catalog.search({ text: 'patient' }, { signal: AbortSignal.timeout(5) })).rejects.toMatchObject(expected);
    await expect(catalog.getReleaseFacts('R4', { signal: AbortSignal.timeout(5) })).rejects.toMatchObject(expected);
  });

  it('bounds the initial registry loads, so that a stalled registry ends as a load error', async () => {
    const onError = vi.fn();
    const catalog = createFixtureCatalog({ config, fetch: stalled, loadTimeout: 30, onError });
    expect((await catalog.search({ text: 'patient', kinds: ['resource'] })).entries[0].name).toBe('Patient');
    const errors = catalog.getLoadErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      package: { name: 'example.synthetic.ig', version: '1.2.3' },
      error: { name: 'FhirPackageError', kind: 'timeout' }
    });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('bounds the load of a configured package whose pre-built index has another version', async () => {
    // pinned 1.2.3, but the index found at build time is 1.0.0: the package comes from the registry
    const stale = createFhirPackageIndex({ ...SYNTHETIC_IG, version: '1.0.0' }, syntheticIgResources());
    const stalledCatalog = createFixtureCatalog({ config, fetch: stalled, loadTimeout: 30, indexes: [stale] });
    await stalledCatalog.ready();
    expect(stalledCatalog.getLoadErrors()).toEqual([
      { package: { name: 'example.synthetic.ig', version: '1.2.3' }, error: expect.objectContaining({ kind: 'timeout' }) }
    ]);
    expect((await stalledCatalog.search({ text: 'patient', kinds: ['resource'] })).entries[0].name).toBe('Patient');

    // with a registry that answers, the configured version is what the catalog holds
    const { fetch, downloads } = fakeRegistry({ [IG_URL]: syntheticIgTarball() });
    const catalog = createFixtureCatalog({ config, fetch, indexes: [stale] });
    await catalog.ready();
    expect(downloads).toEqual([IG_URL]);
    expect(catalog.getLoadErrors()).toEqual([]);
    expect(catalog.listPackages().map(pkg => [pkg.name, pkg.version, pkg.source])).toEqual([
      ['hl7.fhir.r4.core', '4.0.1', 'added'],
      ['example.synthetic.ig', '1.2.3', 'registry']
    ]);
  });

  it('bounds a supplied index that is loaded on demand as well', async () => {
    const catalog = createFhirCatalog({
      fetch: noNetwork, loadTimeout: 20, indexes: [{ name: 'hl7.fhir.r4.core', version: '4.0.1', load: stalled }]
    });
    await catalog.ready();
    expect(catalog.getLoadErrors()).toMatchObject([{ package: { name: 'hl7.fhir.r4.core' }, error: { kind: 'timeout' } }]);
  });

  describe('classification follows the packages held, not their history', () => {
    const THING = 'http://example.org/fhir/StructureDefinition/thing-profile';
    const types = (version, overrides) => createFhirPackageIndex(
      { name: 'example.synthetic.types', version, fhirVersions: ['4.0.1'] },
      [resourceDefinition('SyntheticThing', overrides)]
    );
    const profiles = () => createFhirPackageIndex(
      { name: 'example.synthetic.profiles', version: '0.0.1', fhirVersions: ['4.0.1'] },
      [structureDefinition({ id: 'thing-profile', name: 'ThingProfile', type: 'SyntheticThing' })]
    );
    const request = { workflow: 'Request', category: 'Synthetic.One' };

    it('forgets the resource types of a removed package', async () => {
      const used = createFixtureCatalog({ config: { kinds: ['resource', 'profile'] } });
      used.addPackage(types('1.0.0', request));
      used.addPackage(profiles());
      expect(await used.get(THING)).toMatchObject({ category: 'Synthetic.One', workflowPattern: 'request' });
      used.removePackage('example.synthetic.types');
      expect(await used.get(THING)).toMatchObject({ workflowPattern: null });
      expect((await used.get(THING)).category).toBeUndefined();

      // removed before the profile arrives: the same answer as a catalog that never saw the package
      const history = createFixtureCatalog({ config: { kinds: ['resource', 'profile'] } });
      history.addPackage(types('1.0.0', request));
      history.removePackage('example.synthetic.types');
      history.addPackage(profiles());
      const fresh = createFixtureCatalog({ config: { kinds: ['resource', 'profile'] } });
      fresh.addPackage(profiles());
      expect(history.listPackages()).toEqual(fresh.listPackages());
      expect(await history.get(THING)).toEqual(await fresh.get(THING));
    });

    it('follows a package that is replaced by another version', async () => {
      const catalog = createFixtureCatalog({ config: { kinds: ['resource', 'profile'] } });
      catalog.addPackage(types('1.0.0', request));
      catalog.addPackage(profiles());
      catalog.addPackage(types('2.0.0', { workflow: 'Event', category: 'Synthetic.Two' }));
      expect(await catalog.get(THING)).toMatchObject({ category: 'Synthetic.Two', workflowPattern: 'event' });
    });

    it('lets a configured package speak for a resource type that a package added meanwhile also defines', async () => {
      const catalog = createFhirCatalog({ indexes: [lazily(readCoreIndex())] });
      expect(catalog.listPackages()).toEqual([]);
      catalog.addPackage(createFhirPackageIndex(
        { name: 'example.shadow', version: '0.0.1', fhirVersions: ['4.0.1'] },
        [resourceDefinition('Observation', { description: 'Synthetic shadow.' })]
      ));
      await catalog.ready();
      expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r4.core', 'example.shadow']);
      expect(await catalog.get(`${CORE}/bp`)).toMatchObject({ kind: 'profile', type: 'Observation', workflowPattern: 'event' });
    });
  });

  it('shows a package of a supported release under the version of that release', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['resource', 'profile'] } });
    const added = catalog.addPackage(createFhirPackageIndex(
      { ...SYNTHETIC_IG, fhirVersions: ['4.0.0'] },
      [structureDefinition({ id: 'old', name: 'OldProfile', fhirVersion: '4.0.0' })]
    ));
    expect(added.fhirVersion).toBe('4.0.1');
    expect([...new Set(catalog.listPackages().map(pkg => pkg.fhirVersion))]).toEqual(['4.0.1']);
    expect((await catalog.search({ text: 'OldProfile' })).entries[0].fhirVersion).toBe('4.0.1');
    // another release keeps its version
    const stu3 = catalog.addPackage(createFhirPackageIndex({ name: 'example.stu3', version: '1.0.0', fhirVersions: ['3.0.1'] }, []));
    expect(stu3.fhirVersion).toBe('3.0.1');
  });
});
