import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearFhirPackageCache,
  createFhirCatalog,
  createFhirPackageIndex,
  hasBundledFhirIndex,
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

const CORE = 'http://hl7.org/fhir/StructureDefinition';
const IG_URL = 'https://packages.fhir.org/example.synthetic.ig/1.2.3';
const syntheticIndex = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
const names = result => result.entries.map(entry => entry.name);
const noNetwork = async url => {
  throw new Error(`unexpected request: ${url}`);
};

afterEach(() => {
  clearFhirPackageCache();
});

describe('createFhirCatalog – defaults', () => {
  it('starts with the bundled R4 resource types, synchronously and offline', async () => {
    const catalog = createFhirCatalog({ fetch: noNetwork });
    expect(catalog.fhirVersion).toBe('4.0.1');
    expect(catalog.kinds).toEqual(['resource']);
    expect(catalog.listPackages()).toEqual([
      { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1', entries: 146, source: 'bundled' }
    ]);
    const all = await catalog.search({});
    expect(all.total).toBe(146);
    expect(all.entries).toHaveLength(146);
    expect(all.entries.every(entry => entry.kind === 'resource')).toBe(true);
    expect(names(all).slice(0, 3)).toEqual(['Account', 'ActivityDefinition', 'AdverseEvent']);
    expect(catalog.getLoadErrors()).toEqual([]);
    expect((await catalog.search()).total).toBe(146);
  });

  it('produces entries that satisfy the FhirCatalogEntry contract', async () => {
    const catalog = createFhirCatalog();
    const entry = await catalog.get(`${CORE}/ServiceRequest`);
    expect(entry).toEqual({
      name: 'ServiceRequest',
      type: 'ServiceRequest',
      url: `${CORE}/ServiceRequest`,
      kind: 'resource',
      description: expect.stringContaining('request for service'),
      baseDefinition: `${CORE}/DomainResource`,
      level: 4,
      levelSource: 'module',
      module: 'Workflow',
      moduleId: 'workflow',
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

  it('marks resource types without a module and without a pattern', async () => {
    const catalog = createFhirCatalog();
    const communication = await catalog.get(`${CORE}/Communication`);
    expect(communication).toMatchObject({ level: 4, levelSource: 'category-fallback', workflowPattern: 'event' });
    expect(communication.module).toBeUndefined();
    const patient = await catalog.get(`${CORE}/Patient`);
    expect(patient.workflowPattern).toBeNull();
    expect(patient.workflowPatterns).toBeUndefined();
    const task = await catalog.get(`${CORE}/Task`);
    expect(task).toMatchObject({ workflowPattern: 'request', workflowPatterns: ['request', 'event'] });
  });

  it('accepts a resolved configuration, overrides, or nothing', () => {
    expect(createFhirCatalog({ config: createMappingConfig({ fhirVersion: '4.0.1' }) }).fhirVersion).toBe('4.0.1');
    expect(createFhirCatalog({ config: { kinds: ['resource', 'profile'] } }).kinds).toEqual(['resource', 'profile']);
    expect(() => createFhirCatalog({ config: { fhirVersion: 'four' } })).toThrow(TypeError);
  });
});

describe('createFhirCatalog – search', () => {
  const catalog = createFhirCatalog();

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

  it('filters by level', async () => {
    const counts = {};
    for (const level of [1, 2, 3, 4, 5]) counts[level] = (await catalog.search({ levels: [level] })).total;
    expect(Object.values(counts).reduce((sum, value) => sum + value, 0)).toBe(146);
    expect(counts[4]).toBeGreaterThan(counts[1]);
    const foundation = await catalog.search({ levels: [1] });
    expect(names(foundation)).toContain('Bundle');
    expect(names(foundation)).not.toContain('Patient');
    expect((await catalog.search({ levels: [1, 3] })).total).toBe(counts[1] + counts[3]);
    expect((await catalog.search({ levels: [] })).total).toBe(0);
  });

  it('filters by workflow pattern, including "other"', async () => {
    const definition = await catalog.search({ workflowPatterns: ['definition'] });
    const request = await catalog.search({ workflowPatterns: ['request'] });
    const event = await catalog.search({ workflowPatterns: ['event'] });
    const other = await catalog.search({ workflowPatterns: ['other'] });
    expect([definition.total, request.total, event.total, other.total]).toEqual([12, 17, 38, 80]);
    // Task follows two patterns and is found under both
    expect(names(request)).toContain('Task');
    expect(names(event)).toContain('Task');
    expect(names(other)).toContain('Patient');
    expect(other.entries.every(entry => entry.workflowPattern === null)).toBe(true);
    expect((await catalog.search({ workflowPatterns: ['request', 'event'] })).total).toBe(17 + 38 - 1);
  });

  it('combines criteria with AND and applies limit after counting', async () => {
    const result = await catalog.search({ text: 'request', workflowPatterns: ['request'], levels: [4], limit: 3 });
    expect(result.entries).toHaveLength(3);
    expect(result.total).toBeGreaterThan(3);
    expect(result.entries.every(entry => entry.level === 4 && entry.workflowPatterns.includes('request'))).toBe(true);
    expect((await catalog.search({ limit: 0 })).entries).toEqual([]);
    expect((await catalog.search({ limit: -1 })).entries).toHaveLength(146);
  });

  it('filters by kind, FHIR version and package', async () => {
    expect((await catalog.search({ kinds: ['profile'] })).total).toBe(0);
    expect((await catalog.search({ kinds: ['resource', 'profile'] })).total).toBe(146);
    expect((await catalog.search({ fhirVersion: '4.0.1' })).total).toBe(146);
    expect((await catalog.search({ fhirVersion: 'R4' })).total).toBe(146);
    expect((await catalog.search({ fhirVersion: '5.0.0' })).total).toBe(0);
    expect((await catalog.search({ packages: ['hl7.fhir.r4.core'] })).total).toBe(146);
    expect((await catalog.search({ packages: ['hl7.fhir.r4.core@4.0.1'] })).total).toBe(146);
    expect((await catalog.search({ packages: ['example.synthetic.ig'] })).total).toBe(0);
  });
});

describe('createFhirCatalog – FHIR versions', () => {
  it('loads the R4B and R5 indexes on demand', async () => {
    const r5 = createFhirCatalog({ config: { fhirVersion: '5.0.0' }, fetch: noNetwork });
    expect(r5.listPackages()).toEqual([]); // not loaded yet
    await r5.ready();
    expect(r5.listPackages()).toEqual([
      { name: 'hl7.fhir.r5.core', version: '5.0.0', fhirVersion: '5.0.0', entries: 158, source: 'bundled' }
    ]);
    expect(await r5.get(`${CORE}/Transport`)).toMatchObject({
      level: 4, module: 'Workflow', workflowPattern: 'request', workflowPatterns: ['request', 'event']
    });
    expect(await r5.get(`${CORE}/DeviceUseStatement`)).toBeUndefined();

    const r4b = createFhirCatalog({ config: { fhirVersion: '4.3.0' }, fetch: noNetwork });
    expect((await r4b.search({})).total).toBe(141); // search waits for the index
    expect(await r4b.get(`${CORE}/MedicinalProductDefinition`)).toMatchObject({ level: 5, module: 'Medication Definition' });
  });

  it('offers the core profiles and extensions when the configuration asks for them', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile', 'extension'] }, fetch: noNetwork });
    await catalog.ready();
    expect(catalog.listPackages()[0].entries).toBe(146 + 43 + 396);
    expect((await catalog.search({ kinds: ['profile'] })).total).toBe(43);
    const bp = await catalog.get(`${CORE}/bp`);
    // a profile inherits level, module and pattern from its resource type
    expect(bp).toMatchObject({ kind: 'profile', type: 'Observation', level: 4, module: 'Diagnostics', workflowPattern: 'event' });
    const birthPlace = await catalog.get(`${CORE}/patient-birthPlace`);
    // an extension inherits from the resource type of its context
    expect(birthPlace).toMatchObject({ kind: 'extension', contexts: ['Patient'], level: 3, module: 'Administration', workflowPattern: null });
    // relevance first; at equal relevance resources rank before profiles before extensions
    const patient = (await catalog.search({ text: 'patient' })).entries;
    expect(patient[0]).toMatchObject({ kind: 'resource', name: 'Patient' });
    const unranked = (await catalog.search({})).entries.map(entry => entry.kind);
    expect(unranked.lastIndexOf('resource')).toBeLessThan(unranked.indexOf('profile'));
    expect(unranked.lastIndexOf('profile')).toBeLessThan(unranked.indexOf('extension'));
  });

  it('holds profiles only when configured for profiles only', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['profile'] } });
    const result = await catalog.search({});
    expect(result.total).toBe(43);
    // classification still works without resource entries in the catalog
    expect(result.entries.find(entry => entry.url === `${CORE}/bp`)).toMatchObject({ level: 4, workflowPattern: 'event' });
  });
});

describe('createFhirCatalog – packages at runtime', () => {
  it('adds an implementation guide and classifies its profiles and extensions by inheritance', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
    await catalog.ready();
    expect(catalog.addPackage(syntheticIndex())).toEqual({
      name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1', entries: 4, source: 'added'
    });
    expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r4.core', 'example.synthetic.ig']);

    const mine = await catalog.search({ packages: ['example.synthetic.ig'] });
    expect(mine.entries.map(entry => [entry.kind, entry.name, entry.level, entry.module, entry.workflowPattern])).toEqual([
      ['profile', 'SyntheticLabObservation', 4, 'Diagnostics', 'event'],
      ['profile', 'SyntheticOrder', 4, 'Workflow', 'request'], // no own mapping: inherited from ServiceRequest
      // context "Element" names no resource type: no classification rather than a guess
      ['extension', 'syntheticanywhere', undefined, undefined, null],
      ['extension', 'syntheticpriority', 4, 'Workflow', 'request']
    ]);
    expect(mine.entries[0]).toMatchObject({
      title: 'Synthetic Laboratory Observation',
      baseDefinition: `${CORE}/Observation`,
      fhirVersion: '4.0.1',
      package: { name: 'example.synthetic.ig', version: '1.2.3' }
    });

    // searchable together with the core entries; title matches count
    expect(names(await catalog.search({ text: 'laboratory' }))[0]).toBe('SyntheticLabObservation');
    expect((await catalog.search({ kinds: ['profile'], workflowPatterns: ['request'], levels: [4] })).entries.map(entry => entry.name))
      .toContain('SyntheticOrder');
    // a profile is found by the name of its resource type
    expect(names(await catalog.search({ text: 'servicerequest', kinds: ['profile'] }))).toContain('SyntheticOrder');

    expect(catalog.removePackage('example.synthetic.ig')).toBe(true);
    expect(catalog.removePackage('example.synthetic.ig')).toBe(false);
    expect((await catalog.search({ packages: ['example.synthetic.ig'] })).total).toBe(0);
  });

  it('respects the catalog kinds and a per-package override', async () => {
    const catalog = createFhirCatalog(); // resources only
    expect(catalog.addPackage(syntheticIndex()).entries).toBe(0);
    expect(catalog.addPackage(syntheticIndex(), { kinds: ['profile'] }).entries).toBe(2);
    expect(catalog.listPackages()).toHaveLength(2); // replaced, not duplicated
    expect((await catalog.search({ kinds: ['profile'] })).total).toBe(2);
    expect(() => catalog.addPackage({ name: 'x' })).toThrow(TypeError);
    expect(() => catalog.addPackage(syntheticIndex(), { kinds: ['datatype'] })).toThrow(TypeError);
  });

  it('keeps the first definition when two packages define the same URL', async () => {
    const catalog = createFhirCatalog();
    const shadow = createFhirPackageIndex(
      { name: 'example.shadow', version: '0.0.1', fhirVersions: ['4.0.1'] },
      [resourceDefinition('Observation', { description: 'Synthetic shadow.' })]
    );
    catalog.addPackage(shadow);
    expect((await catalog.search({})).total).toBe(146);
    expect((await catalog.get(`${CORE}/Observation`)).package.name).toBe('hl7.fhir.r4.core');
  });

  it('classifies a profile of an IG added before the core types are known', async () => {
    const catalog = createFhirCatalog({ config: { fhirVersion: '4.0.1', packages: ['example.synthetic.ig@1.2.3'], kinds: ['profile'] }, indexes: [syntheticIndex()] });
    // ServiceRequest is known from the curated module table even without the core index …
    expect(await catalog.get('http://example.org/fhir/StructureDefinition/synthetic-order'))
      .toMatchObject({ level: 4, module: 'Workflow', workflowPattern: null });
    // … and the inherited workflow pattern appears once the core package is there.
    await catalog.loadPackage('hl7.fhir.r4.core@4.0.1');
    expect(await catalog.get('http://example.org/fhir/StructureDefinition/synthetic-order'))
      .toMatchObject({ workflowPattern: 'request' });
  });

  it('loads a package from the configured registry', async () => {
    const registry = 'https://registry.example.org/fhir';
    const { fetch, calls } = fakeRegistry({ [`${registry}/example.synthetic.ig/1.2.3`]: syntheticIgTarball() });
    const catalog = createFhirCatalog({ config: { registry, kinds: ['resource', 'profile'] }, fetch });
    const added = await catalog.loadPackage({ name: 'example.synthetic.ig', version: '1.2.3' });
    expect(added).toMatchObject({ entries: 2, source: 'registry' });
    expect(calls).toEqual([`${registry}/example.synthetic.ig/1.2.3`]);
    expect((await catalog.search({ kinds: ['profile'], packages: ['example.synthetic.ig'] })).total).toBe(2);

    await expect(catalog.loadPackage('example.unknown@1.0.0')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(catalog.loadPackage({})).rejects.toMatchObject({ kind: 'argument' });
    // a core package comes from the bundled index, not from the registry
    await catalog.loadPackage('hl7.fhir.r4.core@4.0.1', { kinds: ['resource', 'profile', 'extension'] });
    expect(calls).toHaveLength(2);
    expect(catalog.listPackages().find(pkg => pkg.name === 'hl7.fhir.r4.core')).toMatchObject({ entries: 585, source: 'bundled' });
  });

  it('loads a bundled core package offline when no version or "latest" is asked for', async () => {
    // What the "load package" form of the properties panel sends when the
    // user enters a name only.
    for (const version of [undefined, 'latest', '5.0.0']) {
      const catalog = createFhirCatalog({ fetch: noNetwork });
      const loaded = await catalog.loadPackage({ name: 'hl7.fhir.r5.core', version });
      expect(loaded).toMatchObject({ name: 'hl7.fhir.r5.core', version: '5.0.0', source: 'bundled' });
    }
    const catalog = createFhirCatalog({ fetch: noNetwork });
    await expect(catalog.loadPackage('hl7.fhir.r4b.core@latest')).resolves
      .toMatchObject({ version: '4.3.0', source: 'bundled' });
    // another version of a core package is not in the bundle
    await expect(catalog.loadPackage('hl7.fhir.r4b.core@4.1.0')).rejects.toThrow();
    // the exported predicate keeps its strict reading of a version
    expect(hasBundledFhirIndex({ name: 'hl7.fhir.r5.core', version: 'latest' })).toBe(false);
  });

  it('takes a configured core package from the bundle as well when its version is "latest"', async () => {
    // The source of a package is decided in one place, so the rule for
    // "latest" holds for a configured package as it does for loadPackage():
    // no request, no load error, with and without autoLoad.
    const fetch = vi.fn(noNetwork);
    for (const autoLoad of [true, false]) {
      const r4 = createFhirCatalog({ config: { packages: ['hl7.fhir.r4.core@latest'] }, fetch, autoLoad });
      // R4 resource types are at hand without waiting
      expect(r4.listPackages()).toEqual([
        { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1', entries: 146, source: 'bundled' }
      ]);
      await r4.ready();
      expect(r4.getLoadErrors()).toEqual([]);

      const r5 = createFhirCatalog({
        config: { fhirVersion: '5.0.0', packages: [{ name: 'hl7.fhir.r5.core', version: 'latest' }] }, fetch, autoLoad
      });
      expect(r5.listPackages()).toEqual([]); // a separate module: loaded, but offline
      await r5.ready();
      expect(r5.listPackages()).toMatchObject([{ name: 'hl7.fhir.r5.core', version: '5.0.0', source: 'bundled' }]);
      expect(r5.getLoadErrors()).toEqual([]);
    }
    expect(fetch).not.toHaveBeenCalled();

    // "latest" of any other package is the registry's to answer
    const other = createFhirCatalog({ config: { packages: ['example.synthetic.ig@latest'] }, fetch, autoLoad: false });
    await other.ready();
    expect(other.getLoadErrors()).toMatchObject([
      { package: { name: 'example.synthetic.ig', version: 'latest' }, error: { kind: 'unsupported' } }
    ]);
  });

  it('loads configured packages in the background and reports failures without breaking', async () => {
    const { fetch, calls } = fakeRegistry({ [IG_URL]: syntheticIgTarball() });
    const onError = vi.fn();
    const catalog = createFhirCatalog({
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
    expect(calls.sort()).toEqual(['https://packages.fhir.org/example.missing/9.9.9', IG_URL]);
    expect(catalog.listPackages().map(pkg => [pkg.name, pkg.source])).toEqual([
      ['hl7.fhir.r4.core', 'bundled'],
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
    const catalog = createFhirCatalog({
      config: { packages: ['hl7.fhir.r4.core@4.0.1', 'example.missing@9.9.9', 'example.absent@1.0.0'] }, fetch, onError
    });
    await expect(catalog.ready()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(2);
    expect(catalog.getLoadErrors().map(issue => issue.package.name)).toEqual(['example.missing', 'example.absent']);
    expect((await catalog.search({})).total).toBe(146);
  });

  it('keeps configured packages ahead of packages added while they load', async () => {
    const catalog = createFhirCatalog({ config: { fhirVersion: '5.0.0' } });
    catalog.addPackage(createFhirPackageIndex(
      { name: 'example.shadow', version: '0.0.1', fhirVersions: ['5.0.0'] },
      [resourceDefinition('Observation', { description: 'Synthetic shadow.' }), resourceDefinition('SyntheticThing')]
    ));
    await catalog.ready();
    expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r5.core', 'example.shadow']);
    expect((await catalog.get(`${CORE}/Observation`)).package.name).toBe('hl7.fhir.r5.core');
    expect((await catalog.get(`${CORE}/SyntheticThing`)).package.name).toBe('example.shadow');
  });

  it('makes no request with autoLoad: false, and uses pre-built indexes instead', async () => {
    const config = { packages: ['hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3'], kinds: ['resource', 'profile'] };
    const offline = createFhirCatalog({ config, fetch: noNetwork, autoLoad: false });
    await offline.ready();
    expect(offline.getLoadErrors()[0]).toMatchObject({
      package: { name: 'example.synthetic.ig', version: '1.2.3' },
      error: { kind: 'unsupported' }
    });
    expect((await offline.search({})).total).toBe(146 + 43);

    const prebuilt = createFhirCatalog({ config, fetch: noNetwork, autoLoad: false, indexes: [syntheticIndex()] });
    expect(prebuilt.listPackages().map(pkg => [pkg.name, pkg.source])).toEqual([
      ['hl7.fhir.r4.core', 'bundled'],
      ['example.synthetic.ig', 'added']
    ]);
    expect(prebuilt.getLoadErrors()).toEqual([]);
  });

  it('serves a configured reference without a version from a pre-built index, as loadPackage() does', async () => {
    // createMappingConfig() requires a version, so only a configuration that
    // was assembled by hand gets here. Such a reference accepts the index of
    // any version, at once and without a request; it is not held back as
    // "example.synthetic.ig@undefined" when autoLoad is off.
    const config = Object.freeze({
      ...createMappingConfig({ kinds: ['resource', 'profile'] }),
      packages: Object.freeze([Object.freeze({ name: 'example.synthetic.ig' })])
    });
    for (const autoLoad of [true, false]) {
      const catalog = createFhirCatalog({ config, fetch: noNetwork, autoLoad, indexes: [syntheticIndex()] });
      expect(catalog.listPackages()).toEqual([
        { name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1', entries: 2, source: 'added' }
      ]);
      await catalog.ready();
      expect(catalog.getLoadErrors()).toEqual([]);
      await expect(catalog.loadPackage('example.synthetic.ig')).resolves.toMatchObject({ version: '1.2.3', source: 'added' });
    }
  });

  it('adds pre-built indexes of packages that are not configured', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] }, indexes: [syntheticIndex()] });
    expect((await catalog.search({ packages: ['example.synthetic.ig'] })).total).toBe(2);
  });

  it('classifies cross-version content for R5-only resource types by the R5 type', async () => {
    const xver = createFhirPackageIndex(
      { name: 'example.synthetic.xver', version: '0.0.1', fhirVersions: ['4.0.1'] },
      [
        structureDefinition({
          id: 'profile-Transport', url: 'http://hl7.org/fhir/5.0/StructureDefinition/profile-Transport',
          name: 'SyntheticTransportProfile', type: 'Basic'
        }),
        extensionDefinition('extension-Transport.status', ['Basic'], {
          url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-Transport.status'
        }),
        extensionDefinition('extension-PlanDefinition.action.linkId', ['PlanDefinition.action'], {
          url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId'
        }),
        extensionDefinition('extension-Patient.x', [], {
          url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-Patient.x', context: undefined
        })
      ]
    );
    const catalog = createFhirCatalog({ config: { kinds: ['profile', 'extension'] } });
    catalog.addPackage(xver);
    const result = await catalog.search({ packages: ['example.synthetic.xver'] });
    expect(result.entries.map(entry => [entry.kind, entry.type, entry.level, entry.module, entry.workflowPattern])).toEqual([
      ['profile', 'Basic', 4, 'Workflow', null],
      ['extension', 'Extension', 3, 'Administration', null], // no context: resource type from the URL
      ['extension', 'Extension', 4, 'Workflow', 'definition'], // PlanDefinition
      ['extension', 'Extension', 4, 'Workflow', null] // Transport via Basic
    ]);
  });
});

describe('toFhirMappingData', () => {
  it('converts resource and profile entries to mapping data', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
    expect(toFhirMappingData(await catalog.get(`${CORE}/Observation`))).toEqual({
      resourceType: 'Observation',
      kind: 'resource',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'Observation'
    });
    expect(toFhirMappingData(await catalog.get(`${CORE}/bp`))).toEqual({
      resourceType: 'Observation',
      profile: `${CORE}/bp`,
      kind: 'profile',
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
      'https://packages.fhir.org/some.ig/1.0.0': forged,
      [IG_URL]: forged
    });
    const catalog = createFhirCatalog({ fetch });
    await expect(catalog.loadPackage('some.ig@1.0.0')).rejects.toMatchObject({ kind: 'format' });
    expect(catalog.listPackages()).toEqual([expect.objectContaining({ name: 'hl7.fhir.r4.core', entries: 146, source: 'bundled' })]);

    // a configured package that turns out to be another one is a load error, not silence
    const onError = vi.fn();
    const configured = createFhirCatalog({ config, fetch, onError });
    await configured.ready();
    expect(configured.getLoadErrors()).toEqual([
      { package: { name: 'example.synthetic.ig', version: '1.2.3' }, error: expect.objectContaining({ kind: 'format' }) }
    ]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(configured.listPackages().map(pkg => pkg.source)).toEqual(['bundled']);
  });

  it('is left as it was when addPackage() throws', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] }, fetch: noNetwork });
    catalog.addPackage(syntheticIndex());
    const state = async () => ({ packages: catalog.listPackages(), entries: (await catalog.search({})).entries });
    const before = await state();

    // a hand-made index of a newer version, with one definition that has no URL
    const broken = {
      formatVersion: 1,
      name: 'example.synthetic.ig',
      version: '2.0.0',
      fhirVersion: '4.0.1',
      definitions: [
        { kind: 'profile', name: 'SyntheticNew', type: 'Observation', url: 'http://example.org/fhir/StructureDefinition/synthetic-new' },
        { kind: 'profile', name: 'SyntheticBroken', type: 'Observation' }
      ]
    };
    expect(() => catalog.addPackage(broken)).toThrow(TypeError);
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

  it('bounds the initial registry loads, so that a stalled registry ends as a load error', async () => {
    const onError = vi.fn();
    const catalog = createFhirCatalog({ config, fetch: stalled, loadTimeout: 30, onError });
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
    const stalledCatalog = createFhirCatalog({ config, fetch: stalled, loadTimeout: 30, indexes: [stale] });
    await stalledCatalog.ready();
    expect(stalledCatalog.getLoadErrors()).toEqual([
      { package: { name: 'example.synthetic.ig', version: '1.2.3' }, error: expect.objectContaining({ kind: 'timeout' }) }
    ]);
    expect((await stalledCatalog.search({ text: 'patient', kinds: ['resource'] })).entries[0].name).toBe('Patient');

    // with a registry that answers, the configured version is what the catalog holds
    const { fetch, calls } = fakeRegistry({ [IG_URL]: syntheticIgTarball() });
    const catalog = createFhirCatalog({ config, fetch, indexes: [stale] });
    await catalog.ready();
    expect(calls).toEqual([IG_URL]);
    expect(catalog.getLoadErrors()).toEqual([]);
    expect(catalog.listPackages().map(pkg => [pkg.name, pkg.version, pkg.source])).toEqual([
      ['hl7.fhir.r4.core', '4.0.1', 'bundled'],
      ['example.synthetic.ig', '1.2.3', 'registry']
    ]);
  });

  it('does not bound a pre-built or bundled package by loadTimeout', async () => {
    const catalog = createFhirCatalog({
      config: { ...config, kinds: ['resource', 'profile', 'extension'] }, // R4 with extensions is loaded asynchronously
      fetch: noNetwork,
      loadTimeout: 1,
      indexes: [syntheticIndex()]
    });
    await catalog.ready();
    expect(catalog.getLoadErrors()).toEqual([]);
    expect(catalog.listPackages().map(pkg => [pkg.name, pkg.source])).toEqual([
      ['hl7.fhir.r4.core', 'bundled'],
      ['example.synthetic.ig', 'added']
    ]);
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
    const request = { workflow: 'Request', category: 'Clinical.Care Provision' };

    it('forgets the resource types of a removed package', async () => {
      const used = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
      used.addPackage(types('1.0.0', request));
      used.addPackage(profiles());
      expect(await used.get(THING)).toMatchObject({ level: 4, workflowPattern: 'request' });
      used.removePackage('example.synthetic.types');
      expect(await used.get(THING)).toMatchObject({ workflowPattern: null });
      expect((await used.get(THING)).level).toBeUndefined();

      // removed before the profile arrives: the same answer as a catalog that never saw the package
      const history = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
      history.addPackage(types('1.0.0', request));
      history.removePackage('example.synthetic.types');
      history.addPackage(profiles());
      const fresh = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
      fresh.addPackage(profiles());
      expect(history.listPackages()).toEqual(fresh.listPackages());
      expect(await history.get(THING)).toEqual(await fresh.get(THING));
    });

    it('follows a package that is replaced by another version', async () => {
      const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
      catalog.addPackage(types('1.0.0', request));
      catalog.addPackage(profiles());
      catalog.addPackage(types('2.0.0', { workflow: 'Event', category: 'Clinical.Care Provision' }));
      expect(await catalog.get(THING)).toMatchObject({ level: 4, workflowPattern: 'event' });
    });

    it('lets a configured package speak for a resource type that a package added meanwhile also defines', async () => {
      const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
      expect(catalog.listPackages()).toEqual([]); // R4 with extensions is still loading
      catalog.addPackage(createFhirPackageIndex(
        { name: 'example.shadow', version: '0.0.1', fhirVersions: ['4.0.1'] },
        [resourceDefinition('Observation', { description: 'Synthetic shadow.' })]
      ));
      await catalog.ready();
      expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['hl7.fhir.r4.core', 'example.shadow']);
      expect(await catalog.get(`${CORE}/bp`)).toMatchObject({ kind: 'profile', type: 'Observation', workflowPattern: 'event' });
    });
  });

  it('keeps the definitions of different FHIR releases apart', async () => {
    const catalog = createFhirCatalog();
    const added = await catalog.loadPackage('hl7.fhir.r5.core@5.0.0');
    const r5 = await catalog.search({ fhirVersion: '5.0.0', kinds: ['resource'] });
    expect(r5.total).toBe(added.entries);
    expect(r5.total).toBe(158);
    expect((await catalog.search({ fhirVersion: '5.0.0', text: 'Observation' })).entries[0])
      .toMatchObject({ name: 'Observation', fhirVersion: '5.0.0', package: { name: 'hl7.fhir.r5.core' } });
    expect((await catalog.search({ fhirVersion: '4.0.1', kinds: ['resource'] })).total).toBe(146);
    // get() prefers the release of the catalog
    expect(await catalog.get(`${CORE}/Observation`)).toMatchObject({ fhirVersion: '4.0.1' });
    expect(await catalog.get(`${CORE}/ActorDefinition`)).toMatchObject({ fhirVersion: '5.0.0' });

    const r5Catalog = createFhirCatalog({ config: { fhirVersion: '5.0.0' } });
    await r5Catalog.loadPackage('hl7.fhir.r4.core@4.0.1');
    expect(await r5Catalog.get(`${CORE}/Observation`)).toMatchObject({ fhirVersion: '5.0.0' });
  });

  it('shows a package of a supported release under the version of that release', async () => {
    const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
    const added = catalog.addPackage(createFhirPackageIndex(
      { ...SYNTHETIC_IG, fhirVersions: ['4.0.0'] },
      [structureDefinition({ id: 'old', name: 'OldProfile', fhirVersion: '4.0.0' })]
    ));
    expect(added.fhirVersion).toBe('4.0.1');
    expect([...new Set(catalog.listPackages().map(pkg => pkg.fhirVersion))]).toEqual(['4.0.1']);
    expect((await catalog.search({ text: 'OldProfile' })).entries[0].fhirVersion).toBe('4.0.1');
    // a release without bundled index keeps its version
    const stu3 = catalog.addPackage(createFhirPackageIndex({ name: 'example.stu3', version: '1.0.0', fhirVersions: ['3.0.1'] }, []));
    expect(stu3.fhirVersion).toBe('3.0.1');
  });
});
