import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearFhirPackageCache,
  createFhirCatalog,
  createFhirPackageIndex,
  toFhirMappingData
} from '../../src/fhir/index.js';
import { createFixtureCatalog, noNetwork, readCoreIndex, readCoreIndexes } from '../helpers/fhir-fixtures.js';
import {
  SYNTHETIC_IG,
  fakeRegistry,
  packageEntries,
  resourceDefinition,
  structureDefinition,
  syntheticIgResources,
  tgz,
  typeDefinition
} from './helpers/packages.js';

// Several FHIR versions in one catalog: search results, activation, load state.

const CORE = 'http://hl7.org/fhir/StructureDefinition';
const REGISTRY = 'https://packages2.fhir.org/packages';
const ALL = ['4.0.1', '4.3.0', '5.0.0'];
const coreUrl = version => `${REGISTRY}/${{ '4.0.1': 'hl7.fhir.r4.core', '4.3.0': 'hl7.fhir.r4b.core', '5.0.0': 'hl7.fhir.r5.core' }[version]}/${version}`;
const guide = (fhirVersion, name = `example.guide.${fhirVersion}`) => createFhirPackageIndex(
  { ...SYNTHETIC_IG, name, fhirVersions: [fhirVersion] },
  [structureDefinition({ id: 'synthetic-task', name: 'SyntheticTask', type: 'Task', fhirVersion })]
);
/** A small archive under the name of a core package. */
const syntheticCore = version => tgz(packageEntries(
  { name: coreUrl(version).split('/').at(-2), version, fhirVersions: [version] },
  [resourceDefinition('SyntheticThing', { fhirVersion: version, category: `Synthetic.${version[0]}`, workflow: version === '5.0.0' ? 'Event' : 'Request' })]
));
const versionsOf = entry => entry.releases.map(({ fhirVersion }) => fhirVersion);
const statuses = catalog => Object.fromEntries(catalog.getLoadState().versions.map(version => [version.release ?? version.fhirVersion, version.status]));

afterEach(() => {
  clearFhirPackageCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('several active FHIR versions', () => {
  it('offers a type of several releases as one result', async () => {
    const catalog = createFixtureCatalog({ config: { fhirVersions: ['R4', '4.3', '5.0.0'], kinds: ['resource'] } });
    expect(catalog.fhirVersions).toEqual(ALL);
    expect(catalog.fhirVersion).toBe('4.0.1');
    expect(catalog.listPackages().map(pkg => pkg.entries)).toEqual([146, 141, 158]);
    const { entries, total } = await catalog.search({});
    expect(total).toBe(new Set(ALL.flatMap(version => readCoreIndex(version).definitions
      .filter(definition => definition.kind === 'resource').map(definition => definition.url))).size);
    expect(entries).toHaveLength(total);

    const find = name => entries.find(entry => entry.name === name);
    expect(versionsOf(find('Observation'))).toEqual(ALL);
    expect(versionsOf(find('DeviceUseStatement'))).toEqual(['4.0.1', '4.3.0']); // until R4B
    expect(versionsOf(find('Transport'))).toEqual(['5.0.0']); // new in R5

    // what a user interface does with the versions the user picks
    const chosen = find('Observation').releases.filter(({ fhirVersion }) => fhirVersion !== '4.3.0');
    expect(chosen.map(toFhirMappingData)).toMatchObject([
      { resourceType: 'Observation', fhirVersion: '4.0.1', packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1' },
      { resourceType: 'Observation', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0' }
    ]);
  });

  it('takes the version from a listed core package, also of a release that is not in the table', async () => {
    const version = '6.0.0-ballot3';
    const core = tgz(packageEntries(
      { name: 'hl7.fhir.r6.core', version, fhirVersions: [version] },
      [resourceDefinition('Resource', { fhirVersion: version, abstract: true }), resourceDefinition('SyntheticThing', { fhirVersion: version })]
    ));
    const { fetch, downloads } = fakeRegistry({ [`${REGISTRY}/hl7.fhir.r6.core/${version}`]: core });
    const catalog = createFhirCatalog({ config: { packages: [`hl7.fhir.r6.core@${version}`] }, fetch });
    await catalog.ready();
    expect(downloads).toEqual([`${REGISTRY}/hl7.fhir.r6.core/${version}`]);
    expect(catalog.fhirVersions).toEqual([version]);
    const { entries: [thing] } = await catalog.search({ text: 'SyntheticThing' });
    expect(toFhirMappingData(thing)).toMatchObject({ resourceType: 'SyntheticThing', fhirVersion: version, packageName: 'hl7.fhir.r6.core' });
    expect(await catalog.getReleaseFacts()).toMatchObject({ fhirVersion: version });
  });

  it('narrows search, get and facets to some of them', async () => {
    const catalog = createFixtureCatalog({ config: { fhirVersions: ALL, kinds: ['resource'] } });
    expect((await catalog.search({ fhirVersions: ['R5'] })).total).toBe(158);
    const [observation] = (await catalog.search({ text: 'Observation', fhirVersions: ['5.0', 'R4'] })).entries;
    expect(versionsOf(observation)).toEqual(['5.0.0', '4.0.1']); // in the order asked for
    expect(await catalog.get(`${CORE}/Observation`)).toMatchObject({ fhirVersion: '4.0.1' });
    expect(await catalog.get(`${CORE}/Observation`, { fhirVersions: ['R5'] })).toMatchObject({ fhirVersion: '5.0.0' });
    expect(await catalog.get(`${CORE}/Transport`)).toMatchObject({ fhirVersion: '5.0.0' }); // the only one that has it
    expect(await catalog.get(`${CORE}/Transport`, { fhirVersions: ['R4', 'R4B'] })).toBeUndefined();
    const { fhirVersions, total } = await catalog.facets({ fhirVersions: ['R4B'] });
    expect(total).toBe(141);
    expect(fhirVersions).toEqual([
      { value: '4.0.1', label: 'R4', count: 146 }, { value: '4.3.0', label: 'R4B', count: 141 }, { value: '5.0.0', label: 'R5', count: 158 }
    ]);
  });

  it('keeps apart what each release says about a type', async () => {
    const catalog = createFixtureCatalog({ config: { fhirVersions: ALL } });
    // a request in R4 and R4B, a request and an event in R5
    const [contract] = (await catalog.search({ types: ['Contract'], kinds: ['resource'] })).entries;
    expect(contract.releases.map(({ workflowPattern }) => workflowPattern)).toEqual(['request', 'request', 'event']);
    // a profile inherits from the resource type of its own release only
    for (const fhirVersion of ALL) catalog.addPackage(guide(fhirVersion));
    const [profile] = (await catalog.search({ text: 'SyntheticTask' })).entries;
    const tasks = await Promise.all(ALL.map(version => catalog.get(`${CORE}/Task`, { fhirVersions: [version] })));
    expect(profile.releases.map(({ category, workflowPatterns }) => ({ category, workflowPatterns })))
      .toEqual(tasks.map(({ category, workflowPatterns }) => ({ category, workflowPatterns })));
    // the structural facts are per release, too
    const facts = await Promise.all(ALL.map(version => catalog.getReleaseFacts(version)));
    expect(facts.map(({ fhirVersion }) => fhirVersion)).toEqual(ALL);
    expect(facts.map(fact => fact.getType('Contract').workflowPattern)).toEqual(['request', 'request', 'event']);
    expect((await catalog.getReleaseFacts()).fhirVersion).toBe('4.0.1');
  });

  it('answers alike in whatever order the packages arrive', async () => {
    const snapshots = [];
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
      const releases = [];
      const indexes = readCoreIndexes().map((index, position) => ({
        name: index.name, version: index.version, load: () => new Promise(resolve => {
          releases[position] = () => resolve(index);
        })
      }));
      const catalog = createFhirCatalog({ config: { fhirVersions: ALL, kinds: ['resource', 'profile', 'extension'] }, fetch: noNetwork, indexes });
      const seen = [];
      catalog.subscribe(() => seen.push(catalog.listPackages().length));
      for (const position of order) {
        releases[position]();
        await vi.waitFor(() => expect(catalog.getLoadState().packages[position].status).toBe('loaded'));
      }
      expect(seen).toEqual([1, 2, 3]);
      snapshots.push({
        entries: (await catalog.search({})).entries, facets: await catalog.facets(), packages: catalog.listPackages(), state: catalog.getLoadState()
      });
    }
    expect(snapshots[1]).toEqual(snapshots[0]);
    expect(snapshots[2]).toEqual(snapshots[0]);
  });

  it('waits only for the versions it is asked about', async () => {
    const stalled = { name: 'hl7.fhir.r5.core', version: '5.0.0', load: () => new Promise(() => {}) };
    const catalog = createFhirCatalog({ config: { fhirVersions: ['R4', 'R5'] }, fetch: noNetwork, loadTimeout: 0, indexes: [readCoreIndex(), stalled] });
    expect(catalog.getLoadState().status).toBe('loading');
    expect((await catalog.search({ fhirVersions: ['R4'], kinds: ['resource'] })).total).toBe(146);
    expect((await catalog.get(`${CORE}/Task`, { fhirVersions: ['R4'] })).name).toBe('Task');
    expect((await catalog.getReleaseFacts('R4')).fhirVersion).toBe('4.0.1');
    // one that could still arrive is waited for
    for (const call of [
      signal => catalog.search({}, { signal }), signal => catalog.facets({}, { signal }), signal => catalog.getReleaseFacts('R5', { signal })
    ]) {
      const controller = new AbortController();
      const pending = call(controller.signal);
      controller.abort();
      await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
    }
    expect((await catalog.facets({}, { wait: false })).fhirVersions).toMatchObject([{ count: 189 }, { count: 0 }]);
  });
});

describe('setFhirVersions', () => {
  it('activates a version by loading its core package, and keeps what is loaded', async () => {
    const { fetch, downloads } = fakeRegistry(Object.fromEntries(ALL.map(version => [coreUrl(version), syntheticCore(version)])));
    const catalog = createFhirCatalog({ fetch });
    await catalog.ready();
    expect(downloads).toEqual([coreUrl('4.0.1')]);
    expect(catalog.getLoadState().versions).toEqual([
      { fhirVersion: '4.0.1', release: 'R4', active: true, status: 'ready' },
      { fhirVersion: '4.3.0', release: 'R4B', active: false, status: 'idle' },
      { fhirVersion: '5.0.0', release: 'R5', active: false, status: 'idle' }
    ]);
    const states = [];
    catalog.subscribe(state => states.push(state));

    const pending = catalog.setFhirVersions(['R4', 'R5']);
    // the switch takes effect at once
    expect(catalog.fhirVersions).toEqual(['4.0.1', '5.0.0']);
    expect(catalog.getLoadState()).toMatchObject({
      status: 'loading',
      versions: [{ status: 'ready' }, { active: false }, { active: true, status: 'loading' }],
      packages: [
        { name: 'hl7.fhir.r4.core', fhirVersion: '4.0.1', status: 'loaded' },
        { name: 'hl7.fhir.r5.core', version: '5.0.0', fhirVersion: '5.0.0', status: 'loading' }
      ]
    });
    const state = await pending;
    expect(state).toBe(catalog.getLoadState());
    expect(state.status).toBe('ready');
    expect(states.map(({ status }) => status)).toEqual(['loading', 'ready']);
    const [thing] = (await catalog.search({})).entries;
    expect(thing.releases.map(entry => [entry.fhirVersion, entry.category, entry.workflowPattern])).toEqual([
      ['4.0.1', 'Synthetic.4', 'request'], ['5.0.0', 'Synthetic.5', 'event']
    ]);

    // deactivating hides, and unloads nothing
    await catalog.setFhirVersions(['5.0']);
    expect(catalog.fhirVersion).toBe('5.0.0');
    expect(versionsOf((await catalog.search({})).entries[0])).toEqual(['5.0.0']);
    expect((await catalog.facets()).fhirVersions).toEqual([{ value: '5.0.0', label: 'R5', count: 1 }]);
    expect(catalog.listPackages()).toHaveLength(2);
    expect(catalog.getLoadState().packages.map(({ name }) => name)).toEqual(['hl7.fhir.r5.core']);
    expect(statuses(catalog)).toEqual({ R4: 'ready', R4B: 'idle', R5: 'ready' });
    // a mapping of a version that is not active can still be looked up
    expect(await catalog.get(`${CORE}/SyntheticThing`, { fhirVersions: ['R4'] })).toMatchObject({ fhirVersion: '4.0.1' });
    expect((await catalog.search({ fhirVersions: ['R4'] })).total).toBe(1);
    expect((await catalog.getReleaseFacts('R4')).resourceTypes).toEqual(['SyntheticThing']);

    // and back, without a request
    await catalog.setFhirVersions(['4.0.1']);
    expect(versionsOf((await catalog.search({})).entries[0])).toEqual(['4.0.1']);
    expect(downloads).toEqual([coreUrl('4.0.1'), coreUrl('5.0.0')]);
  });

  it('answers as if the versions had been configured', async () => {
    const indexes = [guide('4.0.1'), guide('5.0.0')];
    const configured = createFixtureCatalog({ config: { fhirVersions: ['R5', 'R4'] }, indexes });
    const switched = createFixtureCatalog({ indexes });
    expect(switched.listPackages().map(({ name }) => name)).toEqual(['hl7.fhir.r4.core', 'example.guide.4.0.1']);
    await switched.setFhirVersions(['R5', 'R4']);
    expect((await switched.search({})).entries).toEqual((await configured.search({})).entries);
    expect(await switched.facets()).toEqual(await configured.facets());
    expect(switched.getLoadState().versions).toEqual(configured.getLoadState().versions);
  });

  it('reports a version that fails and tries it again', async () => {
    let available = false;
    const { fetch, downloads } = fakeRegistry({ [coreUrl('5.0.0')]: () => (available ? syntheticCore('5.0.0') : 503) });
    const onError = vi.fn();
    const catalog = createFhirCatalog({ fetch, onError, indexes: [readCoreIndex()] });
    await expect(catalog.setFhirVersions(['R4', 'R5'])).resolves.toMatchObject({ status: 'failed' });
    expect(statuses(catalog)).toEqual({ R4: 'ready', R4B: 'idle', R5: 'failed' });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ kind: 'http' }), { name: 'hl7.fhir.r5.core', version: '5.0.0' });
    expect(catalog.getLoadErrors()).toHaveLength(1);
    // a failure of a version that is no longer active is none
    await expect(catalog.setFhirVersions(['R4'])).resolves.toMatchObject({ status: 'ready' });
    expect(catalog.getLoadErrors()).toEqual([]);
    expect(await catalog.retry()).toMatchObject({ status: 'ready' });
    expect(downloads).toHaveLength(1);
    // activating it again is another attempt
    available = true;
    await expect(catalog.setFhirVersions(['R4', 'R5'])).resolves.toMatchObject({ status: 'ready' });
    expect(downloads).toHaveLength(2);
  });

  it('requests nothing with autoLoad: false until retry()', async () => {
    const { fetch, downloads } = fakeRegistry({ [coreUrl('5.0.0')]: syntheticCore('5.0.0') });
    const catalog = createFhirCatalog({ fetch, autoLoad: false, indexes: [readCoreIndex()] });
    await expect(catalog.setFhirVersions(['R4', 'R5'])).resolves.toMatchObject({
      status: 'idle', packages: [{ status: 'loaded' }, { name: 'hl7.fhir.r5.core', status: 'waiting' }]
    });
    expect(downloads).toEqual([]);
    await expect(catalog.retry()).resolves.toMatchObject({ status: 'ready' });
    expect(downloads).toEqual([coreUrl('5.0.0')]);
  });

  it('rejects what cannot be activated, and changes nothing', async () => {
    const catalog = createFixtureCatalog();
    const state = catalog.getLoadState();
    const listener = vi.fn();
    catalog.subscribe(listener);
    for (const versions of [[], 'R5', undefined, ['R4', 'latest'], ['3.0.2'], ['R4', '6.0.0-ballot2']]) {
      await expect(catalog.setFhirVersions(versions)).rejects.toThrow(TypeError);
    }
    expect(catalog.fhirVersions).toEqual(['4.0.1']);
    expect(catalog.getLoadState()).toBe(state);
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the list of active versions while nothing changes', async () => {
    const catalog = createFixtureCatalog();
    const versions = catalog.fhirVersions;
    catalog.addPackage(guide('4.0.1'));
    expect(catalog.fhirVersions).toBe(versions);
    expect(Object.isFrozen(versions)).toBe(true);
    // another default is a change
    await catalog.setFhirVersions(['R4', 'R5']);
    await catalog.setFhirVersions(['R5', 'R4']);
    expect(catalog.fhirVersion).toBe('5.0.0');
    expect((await catalog.get(`${CORE}/Task`)).fhirVersion).toBe('5.0.0');
  });
});

describe('packages of a FHIR version that is not active', () => {
  it('make the version selectable', async () => {
    const catalog = createFixtureCatalog();
    // for a supported release …
    await catalog.loadPackage('hl7.fhir.r5.core');
    expect(catalog.getLoadState()).toMatchObject({ status: 'ready', packages: [{ name: 'hl7.fhir.r4.core' }] });
    expect(statuses(catalog)).toEqual({ R4: 'ready', R4B: 'idle', R5: 'ready' });
    expect((await catalog.search({ text: 'Transport', kinds: ['resource'] })).entries.map(({ name }) => name)).not.toContain('Transport');
    await catalog.setFhirVersions(['R4', 'R5']);
    expect((await catalog.search({ text: 'Transport' })).entries[0].name).toBe('Transport');

    // … and for one nobody has listed
    catalog.addPackage(guide('6.0.0-ballot2', 'example.future'));
    expect(catalog.getLoadState().versions.at(-1)).toEqual({ fhirVersion: '6.0.0-ballot2', active: false, status: 'ready' });
    await catalog.setFhirVersions(['R4', '6.0.0-ballot2']);
    expect(versionsOf((await catalog.search({ text: 'SyntheticTask' })).entries[0])).toEqual(['6.0.0-ballot2']);
  });

  it('leave a core package to be loaded when only a guide is there', async () => {
    const { fetch, downloads } = fakeRegistry({ [coreUrl('5.0.0')]: syntheticCore('5.0.0') });
    const catalog = createFhirCatalog({ fetch, indexes: [readCoreIndex()] });
    catalog.addPackage(guide('5.0.0'));
    expect(statuses(catalog).R5).toBe('idle');
    await catalog.setFhirVersions(['R5']);
    expect(downloads).toEqual([coreUrl('5.0.0')]);
    expect((await catalog.search({})).total).toBe(2);
  });

  it('are listed but hidden when the configuration names them', async () => {
    const url = `${REGISTRY}/example.guide/1.2.3`;
    const resources = syntheticIgResources().map(resource => ({ ...resource, fhirVersion: '5.0.0' }));
    const { fetch } = fakeRegistry({ [url]: tgz(packageEntries({ ...SYNTHETIC_IG, name: 'example.guide', fhirVersions: ['5.0.0'] }, resources)) });
    const catalog = createFixtureCatalog({ config: { packages: ['example.guide@1.2.3'] }, fetch });
    // as long as nobody knows its version, it counts
    expect(catalog.getLoadState()).toMatchObject({ status: 'loading', packages: [{ status: 'loaded' }, { name: 'example.guide', status: 'loading' }] });
    expect(catalog.getLoadState().packages[1]).not.toHaveProperty('fhirVersion');
    expect((await catalog.search({ packages: ['example.guide'] })).total).toBe(0);
    expect(catalog.getLoadState()).toMatchObject({ status: 'ready', packages: [{ name: 'hl7.fhir.r4.core' }] });
    await catalog.setFhirVersions(['R4', 'R5']);
    expect((await catalog.search({ packages: ['example.guide'] })).total).toBe(2);
  });

  it('are listed for the version of the core package they depend on, also outside the release table', async () => {
    const url = 'http://example.org/fhir/StructureDefinition/synthetic-task';
    const profile = structureDefinition({ id: 'synthetic-task', name: 'SyntheticTask', type: 'Task', fhirVersion: undefined });
    const dependent = version => createFhirPackageIndex(
      { name: 'example.dependent', version: '1.0.0', dependencies: { 'hl7.fhir.r3.core': version } }, [profile]
    );
    const stored = { ...dependent('3.0.2'), fhirVersion: '' }; // as an earlier version of the extension kept it
    for (const index of [dependent('3.0.2'), stored]) {
      const catalog = createFixtureCatalog();
      expect(catalog.addPackage(index)).toMatchObject({ fhirVersion: '3.0.2', entries: 1 });
      expect(catalog.listPackages().find(({ name }) => name === 'example.dependent').fhirVersion).toBe('3.0.2');
      expect(await catalog.get(url)).toBeUndefined(); // not a definition of R4
      await catalog.setFhirVersions(['R4', '3.0.2']);
      expect(await catalog.get(url)).toMatchObject({ name: 'SyntheticTask', fhirVersion: '3.0.2' });
    }
  });

  it('are listed without a version when they name a core package but not its version', async () => {
    const dependent = (name, core) => createFhirPackageIndex(
      { name, version: '1.0.0', dependencies: { [core]: 'latest' } },
      [structureDefinition({ id: name, name: 'SyntheticTask', type: 'Task', fhirVersion: undefined })]
    );
    const catalog = createFixtureCatalog();
    expect(catalog.addPackage(dependent('example.r3', 'hl7.fhir.r3.core'))).toMatchObject({ fhirVersion: '', entries: 1 });
    expect((await catalog.search({ text: 'SyntheticTask' })).total).toBe(0);
    expect(catalog.getLoadState().versions.map(({ fhirVersion }) => fhirVersion)).toEqual(ALL);

    // the configured version is taken where it can be the one of that core package
    const future = createFhirCatalog({
      config: { fhirVersions: ['6.0.0-ballot3'], packages: ['hl7.fhir.r6.core@latest'] }, fetch: noNetwork, autoLoad: false
    });
    expect(future.addPackage(dependent('example.r6', 'hl7.fhir.r6.core')).fhirVersion).toBe('6.0.0-ballot3');
    expect(future.addPackage(dependent('example.r3', 'hl7.fhir.r3.core')).fhirVersion).toBe('');
    expect((await future.search({ text: 'SyntheticTask' })).entries.map(entry => entry.package.name)).toEqual(['example.r6']);
  });

  it('answer for their own release only, when they are the core package of one', async () => {
    const built = createFhirPackageIndex({ name: 'hl7.fhir.r3.core', version: '3.0.2' }, [
      typeDefinition('Resource', [{ path: 'id', type: [{ code: 'id' }] }], { fhirVersion: undefined })
    ]);
    expect(built.fhirVersion).toBe('3.0.2');
    const catalog = createFhirCatalog({
      config: { fhirVersions: ['6.0.0-ballot3'], packages: ['hl7.fhir.r6.core@6.0.0-ballot3'] }, fetch: noNetwork, autoLoad: false
    });
    catalog.addPackage({ ...built, fhirVersion: '' }); // as an earlier version of the extension kept it
    await expect(catalog.getReleaseFacts('6.0.0-ballot3')).rejects.toMatchObject({ kind: 'missing-package' });
    await expect(catalog.getReleaseFacts('3.0.2')).resolves.toMatchObject({ fhirVersion: '3.0.2', package: { name: 'hl7.fhir.r3.core' } });
  });

  it('take the first configured version when they state none', async () => {
    const catalog = createFixtureCatalog({ config: { fhirVersions: ['R4B', 'R4'] } });
    const added = catalog.addPackage(createFhirPackageIndex({ name: 'example.silent', version: '1.0.0' }, []));
    expect(added.fhirVersion).toBe('4.3.0');
    await catalog.setFhirVersions(['R5']);
    expect(catalog.listPackages().find(({ name }) => name === 'example.silent').fhirVersion).toBe('4.3.0');
  });
});
