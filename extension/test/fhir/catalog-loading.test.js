import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearFhirPackageCache,
  createFhirCatalog,
  createFhirPackageIndex
} from '../../src/fhir/index.js';
import { createFixtureCatalog, noNetwork, readCoreIndex, readCoreIndexes } from '../helpers/fhir-fixtures.js';
import {
  SYNTHETIC_IG,
  codeSystem,
  fakeRegistry,
  packageEntries,
  resourceDefinition,
  structureDefinition,
  syntheticIgResources,
  syntheticIgTarball,
  tgz,
  typeDefinition,
  valueSet
} from './helpers/packages.js';

// Loading, load state, retry and release facts of the catalog.

const CORE = 'http://hl7.org/fhir/StructureDefinition';
const CORE_URL = 'https://packages2.fhir.org/packages/hl7.fhir.r4.core/4.0.1';
const IG_URL = 'https://packages2.fhir.org/packages/example.synthetic.ig/1.2.3';
const syntheticIndex = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());

/** A small archive under the name of the R4 core package, with types nobody has listed anywhere. */
function syntheticCore({ version = '4.0.1', name = 'hl7.fhir.r4.core' } = {}) {
  return tgz(packageEntries({ name, version, fhirVersions: [version] }, [
    typeDefinition('SyntheticRequest', [
      { path: 'id', type: [{ code: 'id' }] },
      { path: 'status', type: [{ code: 'code' }], binding: { strength: 'required', valueSet: 'http://example.org/fhir/ValueSet/status' } }
    ], { category: undefined }),
    resourceDefinition('SyntheticEvent', { workflow: 'Event', category: 'Clinical.Diagnostics', fhirVersion: version }),
    structureDefinition({ id: 'synthetic-event-profile', name: 'SyntheticEventProfile', type: 'SyntheticEvent', fhirVersion: version }),
    valueSet('status', { include: [{ system: 'http://example.org/fhir/CodeSystem/status' }] }),
    codeSystem('status', ['open', 'closed'])
  ]));
}

const deferred = () => {
  let resolve;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
};

afterEach(() => {
  clearFhirPackageCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('automatic loading', () => {
  it('loads and scans the core package on its own and offers what it finds', async () => {
    const { fetch, downloads } = fakeRegistry({ [CORE_URL]: syntheticCore() });
    vi.stubGlobal('fetch', fetch);
    const catalog = createFhirCatalog();
    expect(catalog.listPackages()).toEqual([]);
    const core = { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1' };
    const versions = status => [
      { fhirVersion: '4.0.1', release: 'R4', active: true, status },
      { fhirVersion: '4.3.0', release: 'R4B', active: false, status: 'idle' },
      { fhirVersion: '5.0.0', release: 'R5', active: false, status: 'idle' }
    ];
    expect(catalog.getLoadState()).toEqual({
      status: 'loading', versions: versions('loading'), packages: [{ ...core, status: 'loading' }]
    });
    // an answer from what is there, for a user interface that does not wait
    await expect(catalog.search({}, { wait: false })).resolves.toEqual({ entries: [], total: 0 });
    await expect(catalog.get(`${CORE}/SyntheticEvent`, { wait: false })).resolves.toBeUndefined();

    // search() waits; no other call is needed
    const { entries } = await catalog.search({});
    expect(entries.map(entry => [entry.kind, entry.name, entry.category, entry.workflowPattern])).toEqual([
      ['resource', 'SyntheticEvent', 'Clinical.Diagnostics', 'event'],
      ['resource', 'SyntheticRequest', undefined, null],
      ['profile', 'SyntheticEventProfile', 'Clinical.Diagnostics', 'event']
    ]);
    expect(downloads).toEqual([CORE_URL]);
    expect(catalog.getLoadState()).toEqual({
      status: 'ready', versions: versions('ready'), packages: [{ ...core, status: 'loaded' }]
    });
  });

  it('requests nothing for a configured package the application supplies', async () => {
    const fetch = vi.fn(noNetwork);
    const catalog = createFhirCatalog({ fetch, indexes: [readCoreIndex()] });
    expect(catalog.getLoadState().status).toBe('ready');
    await catalog.ready();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('adds supplied packages for its active versions and keeps the others ready', async () => {
    const guide = version => createFhirPackageIndex({ ...SYNTHETIC_IG, name: `example.guide.${version[0]}`, fhirVersions: [version] }, []);
    const load = vi.fn(async () => guide('5.0.0'));
    const indexes = [
      ...readCoreIndexes(), guide('4.0.1'), { name: 'example.guide.5', version: '1.2.3', fhirVersion: '5.0.0', load }
    ];
    const names = catalog => catalog.listPackages().map(pkg => pkg.name);
    const r4 = createFhirCatalog({ fetch: noNetwork, indexes });
    await r4.ready();
    expect(names(r4)).toEqual(['hl7.fhir.r4.core', 'example.guide.4']);
    expect(load).not.toHaveBeenCalled();
    await r4.loadPackage('example.guide.5'); // on demand
    expect(names(r4)).toContain('example.guide.5');
    const r5 = createFhirCatalog({ config: { fhirVersion: '5.0.0' }, fetch: noNetwork, indexes });
    await r5.ready();
    expect(names(r5)).toEqual(['hl7.fhir.r5.core', 'example.guide.5']);
  });

  it('rejects an index of the old format when it is created', () => {
    const old = { formatVersion: 1, name: 'example.old', version: '1.0.0', fhirVersion: '4.0.1', definitions: [] };
    expect(() => createFhirCatalog({ indexes: [old] })).toThrow(expect.objectContaining({
      name: 'FhirPackageError', kind: 'format', message: expect.stringContaining('has format 1')
    }));
    expect(() => createFhirCatalog({ indexes: {} })).toThrow(TypeError);
    expect(() => createFixtureCatalog().addPackage(old)).toThrow(/has format 1/);
  });

  it('gives out what a slow package leaves usable', async () => {
    const slow = deferred();
    const { fetch } = fakeRegistry({ [IG_URL]: () => slow.promise });
    const catalog = createFixtureCatalog({ config: { packages: ['hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3'] }, fetch });
    const { entries } = await catalog.search({ text: 'patient', kinds: ['resource'] }, { wait: false });
    expect(entries[0].name).toBe('Patient');
    slow.resolve(syntheticIgTarball());
    await catalog.ready();
    expect(catalog.listPackages()).toHaveLength(2);
  });
});

describe('load state', () => {
  const config = { packages: ['hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3'] };

  it('goes from loading to failed, and retry() loads what is missing', async () => {
    let available = false;
    const { fetch, downloads } = fakeRegistry({ [IG_URL]: () => (available ? syntheticIgTarball() : 503) });
    const onError = vi.fn();
    const catalog = createFixtureCatalog({ config, fetch, onError });
    const seen = [];
    const stop = catalog.subscribe(state => seen.push(state.status));

    await catalog.ready();
    const failed = catalog.getLoadState();
    expect(failed).toMatchObject({
      status: 'failed',
      packages: [{ status: 'loaded' }, { name: 'example.synthetic.ig', status: 'failed', error: { kind: 'http', status: 503 } }]
    });
    // the rest is usable meanwhile
    expect((await catalog.search({ text: 'patient' })).total).toBeGreaterThan(0);
    // retrying too early fails again
    await expect(catalog.retry()).resolves.toMatchObject({ status: 'failed' });

    available = true;
    const pending = catalog.retry();
    expect(catalog.getLoadState().status).toBe('loading');
    expect(catalog.getLoadErrors()).toEqual([]);
    const ready = await pending;
    expect(ready).toBe(catalog.getLoadState());
    expect(ready).toMatchObject({ status: 'ready' });
    expect(ready.packages.every(pkg => !('error' in pkg))).toBe(true);
    expect(downloads).toHaveLength(3); // the package that was there is not loaded again
    expect(onError).toHaveBeenCalledTimes(2);
    expect(seen).toEqual(['failed', 'loading', 'failed', 'loading', 'ready']);

    stop();
    catalog.addPackage(createFhirPackageIndex({ name: 'example.later', version: '1.0.0' }, []));
    expect(seen).toHaveLength(5);
    await expect(catalog.retry()).resolves.toBe(ready); // nothing to do
  });

  it('is one frozen object until it changes, and changes of the package list are reported', async () => {
    const catalog = createFixtureCatalog();
    const state = catalog.getLoadState();
    expect(catalog.getLoadState()).toBe(state);
    for (const value of [state, state.packages, state.packages[0], state.versions, state.versions[0]]) expect(Object.isFrozen(value)).toBe(true);
    const listener = vi.fn();
    catalog.subscribe(listener);
    catalog.addPackage(syntheticIndex());
    expect(listener).toHaveBeenLastCalledWith(state); // the list of what is configured is as it was
    catalog.removePackage('example.synthetic.ig');
    catalog.removePackage('example.synthetic.ig');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('counts a failed package as loaded once the application adds it itself', async () => {
    const catalog = createFixtureCatalog({ config, fetch: fakeRegistry({}).fetch });
    await catalog.ready();
    expect(catalog.getLoadState().status).toBe('failed');
    catalog.addPackage(syntheticIndex());
    expect(catalog.getLoadState().status).toBe('ready');
    expect(catalog.getLoadErrors()).toEqual([]);
  });

  it('does not replace a package the application added while it was loading', async () => {
    const slow = deferred();
    const { fetch } = fakeRegistry({ [IG_URL]: () => slow.promise });
    const catalog = createFixtureCatalog({ config, fetch });
    catalog.addPackage(createFhirPackageIndex({ ...SYNTHETIC_IG, version: '9.0.0' }, []));
    slow.resolve(syntheticIgTarball());
    await catalog.ready();
    expect(catalog.listPackages()[1]).toMatchObject({ version: '9.0.0', source: 'added' });
  });

  it('is "idle" while autoLoad: false holds packages back, and retry() is the way to load them', async () => {
    const { fetch, downloads } = fakeRegistry({ [CORE_URL]: syntheticCore() });
    const catalog = createFhirCatalog({ fetch, autoLoad: false });
    expect(catalog.getLoadState()).toMatchObject({
      status: 'idle', packages: [{ name: 'hl7.fhir.r4.core', version: '4.0.1', status: 'waiting' }]
    });
    expect((await catalog.search({})).total).toBe(0);
    expect(downloads).toEqual([]);
    await expect(catalog.retry()).resolves.toMatchObject({ status: 'ready' });
    expect(downloads).toEqual([CORE_URL]);
  });

  it('survives a subscriber that throws, and wants a function', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const catalog = createFixtureCatalog();
    const later = vi.fn();
    catalog.subscribe(() => {
      throw new Error('synthetic subscriber failure');
    });
    catalog.subscribe(later);
    catalog.addPackage(syntheticIndex());
    expect(later).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(() => catalog.subscribe()).toThrow(TypeError);
  });

  it('does not make loadPackage() wait for the packages of the configuration', async () => {
    const { fetch } = fakeRegistry({ [CORE_URL]: () => new Promise(() => {}), [IG_URL]: syntheticIgTarball() });
    const catalog = createFhirCatalog({ fetch });
    await expect(catalog.loadPackage('example.synthetic.ig@1.2.3')).resolves.toMatchObject({ source: 'registry' });
    expect(catalog.getLoadState().status).toBe('loading');
  });
});

describe('getReleaseFacts', () => {
  it('waits for the core package and describes the release of the catalog', async () => {
    const { fetch } = fakeRegistry({ [CORE_URL]: syntheticCore() });
    const catalog = createFhirCatalog({ fetch });
    const facts = await catalog.getReleaseFacts();
    expect(facts).toMatchObject({ fhirVersion: '4.0.1', resourceTypes: ['SyntheticEvent', 'SyntheticRequest'] });
    expect(facts.getElement('SyntheticRequest.status').binding.codes).toEqual(['open', 'closed']);
    expect(await catalog.getReleaseFacts('R4')).toBe(facts);
    expect(await catalog.getReleaseFacts('4.0.0')).toBe(facts); // the same release
  });

  it('describes another release from a supplied index, without adding or requesting it', async () => {
    const fetch = vi.fn(noNetwork);
    const catalog = createFixtureCatalog({ fetch });
    expect((await catalog.getReleaseFacts('5.0.0')).fhirVersion).toBe('5.0.0');
    expect(catalog.listPackages()).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('describes whatever kinds the catalog offers', async () => {
    const catalog = createFixtureCatalog({ config: { kinds: ['profile'] } });
    expect((await catalog.getReleaseFacts()).getType('Task').workflowPattern).toBe('request');
  });

  it('takes only a core package for one, also for a release nobody has listed', async () => {
    const own = createFhirPackageIndex({ name: 'aaa.example.vet', version: '1.0.0', fhirVersions: ['7.0.0'] }, [
      typeDefinition('VetVisit', [{ path: 'note' }], { fhirVersion: '7.0.0' })
    ]);
    const catalog = createFixtureCatalog({ indexes: [own] });
    catalog.addPackage(own);
    await catalog.setFhirVersions(['7.0.0']);
    await expect(catalog.getReleaseFacts('7.0.0')).rejects.toMatchObject({ kind: 'missing-package' });
    expect((await catalog.getTypeFacts('VetVisit')).elements.map(({ path }) => path)).toEqual(['VetVisit.note']);

    catalog.addPackage({ ...readCoreIndex('R5'), name: 'hl7.fhir.r7.core', version: '7.0.0', fhirVersion: '7.0.0' });
    expect((await catalog.getReleaseFacts('7.0.0')).package.name).toBe('hl7.fhir.r7.core');
  });

  it('says which package is missing, why, and what to do', async () => {
    const catalog = createFhirCatalog({ fetch: fakeRegistry({ [CORE_URL]: 503 }).fetch });
    await expect(catalog.getReleaseFacts()).rejects.toMatchObject({
      name: 'FhirPackageError',
      kind: 'missing-package',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      cause: { kind: 'http', status: 503 },
      message: expect.stringMatching(/hl7\.fhir\.r4\.core@4\.0\.1 is needed.*Loading it failed: .*503.*loadPackage\('hl7\.fhir\.r4\.core@4\.0\.1'\)/)
    });
    await expect(catalog.getReleaseFacts('R5')).rejects.toMatchObject({
      kind: 'missing-package', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0'
    });
    // a release without a known core package
    await expect(catalog.getReleaseFacts('3.0.2')).rejects.toMatchObject({ kind: 'missing-package', packageName: undefined });
    for (const version of ['nonsense', '', null]) {
      await expect(catalog.getReleaseFacts(version)).rejects.toMatchObject({ kind: 'argument' });
    }
  });

  it('names a supplied core package that cannot be loaded as the cause', async () => {
    const broken = { name: 'hl7.fhir.r5.core', version: '5.0.0', load: async () => { throw new Error('synthetic chunk failure'); } };
    const catalog = createFhirCatalog({ fetch: noNetwork, indexes: [readCoreIndex(), broken] });
    await expect(catalog.getReleaseFacts('R5')).rejects.toMatchObject({
      kind: 'missing-package', packageName: 'hl7.fhir.r5.core', cause: { kind: 'network' }
    });
  });

  it('makes no request of its own when nothing is to be loaded automatically', async () => {
    const fetch = vi.fn(noNetwork);
    const catalog = createFhirCatalog({ fetch, autoLoad: false });
    await expect(catalog.getReleaseFacts()).rejects.toMatchObject({ kind: 'missing-package' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('gives up when the caller aborts', async () => {
    const stalled = { name: 'hl7.fhir.r4.core', version: '4.0.1', load: () => new Promise(() => {}) };
    const controller = new AbortController();
    const waiting = createFhirCatalog({ fetch: noNetwork, loadTimeout: 0, indexes: [stalled] }).getReleaseFacts('R4', { signal: controller.signal });
    const other = createFhirCatalog({ fetch: noNetwork, indexes: [readCoreIndex(), { ...stalled, name: 'hl7.fhir.r5.core', version: '5.0.0' }] });
    const reserved = other.getReleaseFacts('R5', { signal: controller.signal });
    await new Promise(resolve => {
      setTimeout(resolve, 0);
    });
    controller.abort();
    await expect(reserved).rejects.toMatchObject({ kind: 'aborted' });
    await expect(waiting).rejects.toMatchObject({ kind: 'aborted' });
    await expect(other.getReleaseFacts('R5', { signal: controller.signal })).rejects.toMatchObject({ kind: 'aborted' });
  });
});

describe('getTypeFacts', () => {
  const own = createFhirPackageIndex({ name: 'aaa.example.vet', version: '1.0.0', fhirVersions: ['4.0.1'] }, [
    typeDefinition('VetVisit', [{ path: 'note' }], { workflow: 'Event' }),
    typeDefinition('VetRitual', [], { snapshot: undefined }),
    typeDefinition('Observation', [{ path: 'wrong' }])
  ]);

  it('asks the core package first, then the other packages of the release', async () => {
    const catalog = createFixtureCatalog({ config: { packages: ['aaa.example.vet@1.0.0', 'hl7.fhir.r4.core@4.0.1'] }, indexes: [own] });
    expect(await catalog.getTypeFacts('Observation')).toBe((await catalog.getReleaseFacts()).getType('Observation'));
    expect(await catalog.getTypeFacts('Coding')).toMatchObject({ kind: 'complex-type' });
    const visit = await catalog.getTypeFacts('VetVisit');
    expect(visit).toMatchObject({ name: 'VetVisit', kind: 'resource', workflowPattern: 'event', elements: [{ path: 'VetVisit.note' }] });
    expect(await catalog.getTypeFacts('VetVisit', { fhirVersion: '4.0' })).toBe(visit);
    expect(Object.isFrozen(visit)).toBe(true);
    // a definition without snapshot says that the type exists, but not how it is built
    expect(await catalog.getTypeFacts('VetRitual')).toMatchObject({ kind: 'resource', elements: [], workflowPattern: null });
    for (const [type, fhirVersion] of [['VetVisit', 'R5'], ['Nonexistent', 'R4'], ['constructor', 'R4']]) {
      expect(await catalog.getTypeFacts(type, { fhirVersion })).toBeUndefined();
    }
  });

  it('does without a core package, and rejects only what the caller did wrong or gave up', async () => {
    const catalog = createFhirCatalog({ fetch: noNetwork, autoLoad: false, indexes: [own] });
    expect(await catalog.getTypeFacts('VetVisit')).toMatchObject({ name: 'VetVisit' });
    expect(await catalog.getTypeFacts('Patient')).toBeUndefined();
    await expect(catalog.getTypeFacts('Patient', { fhirVersion: 'nonsense' })).rejects.toMatchObject({ kind: 'argument' });
    await expect(catalog.getTypeFacts('Patient', { signal: AbortSignal.abort() })).rejects.toMatchObject({ kind: 'aborted' });
  });
});
