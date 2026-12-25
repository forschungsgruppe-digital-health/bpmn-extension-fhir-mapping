import { describe, expect, it, vi } from 'vitest';
import { createFhirMappingServices } from '../../src/services/FhirMappingServices.js';
import { getActiveFhirVersions, getAvailableKinds, getLoadState, listPackages } from '../../src/services/catalog-state.js';
import { createCommandStack } from '../helpers/command-stack.js';
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';
import { createStubCatalog } from '../helpers/stub-catalog.js';

const CHANGED = 'fhirMapping.packages.changed';

function setup(options) {
  const { eventBus } = createCommandStack();
  const events = [];
  for (const name of [CHANGED, 'propertiesPanel.providersChanged']) {
    eventBus.on(name, (event) => events.push([name, event]));
  }
  return { eventBus, events, services: createFhirMappingServices({ eventBus, ...options }) };
}

describe('fhirMappingServices', () => {
  it('works without a catalog and without an event bus', async () => {
    const services = createFhirMappingServices({ config: { fhirVersions: ['R5', 'R4'] } });
    expect(services.catalog).toBeUndefined();
    expect(services.config.fhirVersions).toEqual(['5.0.0', '4.0.1']);
    expect(await services.ready()).toEqual({ status: 'ready', versions: [], packages: [] });
    await services.setFhirVersion('4.3');
    expect(services.config.fhirVersion).toBe('4.3.0');
    await expect(services.setFhirVersions([])).rejects.toThrow(TypeError);
    await services.setConfig({ kinds: ['resource'] });
    expect(services.config).toMatchObject({ kinds: ['resource'], fhirVersion: '4.0.1' });
  });

  it('follows the catalog: the active versions of the configuration are those the catalog offers', async () => {
    const catalog = createFixtureCatalog({ config: { fhirVersion: 'R4B' } });
    const { services, events } = setup({ catalog, config: { fhirVersion: 'R4', kinds: ['resource'] } });
    expect(services.config).toMatchObject({ fhirVersions: ['4.3.0'], kinds: ['resource'] });
    expect(services.config).toBe(services.config);

    // whoever switches them: the panel and the host may both use the catalog directly
    await catalog.setFhirVersions(['R5', 'R4B']);
    expect(services.config.fhirVersions).toEqual(['5.0.0', '4.3.0']);
    expect(events.at(-1)).toEqual([CHANGED, expect.objectContaining({
      fhirVersions: ['5.0.0', '4.3.0'], loadState: catalog.getLoadState()
    })]);
  });

  it('creates a catalog for its configuration, and another one for the next', async () => {
    const createCatalog = vi.fn(config => createFixtureCatalog({ config }));
    const { services, events } = setup({ createCatalog, config: { fhirVersion: 'R5' } });
    const first = services.catalog;
    expect(first.fhirVersions).toEqual(['5.0.0']);

    const state = await services.setConfig({ fhirVersion: 'R4B' });
    expect(createCatalog).toHaveBeenCalledTimes(2);
    expect(services.catalog).not.toBe(first);
    expect(state).toBe(services.catalog.getLoadState());
    expect(events.map(([name]) => name)).toContain('propertiesPanel.providersChanged');

    // The replaced catalog has nothing to say any more.
    const count = events.length;
    await first.setFhirVersions(['R4']);
    expect(events).toHaveLength(count);
    expect(services.config.fhirVersions).toEqual(['4.3.0']);

    // A malformed configuration changes nothing.
    const current = services.catalog;
    await expect(services.setConfig({ kinds: ['nonsense'] })).rejects.toThrow(TypeError);
    await expect(services.setConfig({}, { catalog: {} })).rejects.toThrow('FhirCatalog');
    expect(services.catalog).toBe(current);
    expect(services.config.fhirVersion).toBe('4.3.0');
  });

  describe('checks a catalog where the application hands it over', () => {
    const required = { search: async () => ({ entries: [], total: 0 }), get: async () => undefined, listPackages: () => [] };
    const messageFor = (catalog) => {
      try {
        createFhirMappingServices({ catalog });
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        return error.message;
      }
      return undefined;
    };

    it('and says which required members are missing', async () => {
      expect(messageFor({ search: required.search })).toBe(
        'The catalog does not follow the FhirCatalog contract: get() is missing, listPackages() is missing.'
      );
      // What an asynchronous factory returns is no catalog.
      expect(messageFor(Promise.resolve(required))).toContain('search() is missing');
      expect(() => createFhirMappingServices({ createCatalog: () => ({ ...required, get: 'R4' }) }))
        .toThrow('get is not a function');
      await expect(createFhirMappingServices().setConfig({}, { catalog: { ...required, listPackages: null } }))
        .rejects.toThrow('listPackages() is missing');
    });

    it.each([
      'facets', 'setFhirVersions', 'ready', 'getLoadState', 'subscribe', 'retry', 'getReleaseFacts', 'getTypeFacts', 'loadPackage'
    ])('and rejects %s when it is there but no function', (name) => {
      expect(messageFor({ ...required, [name]: true }))
        .toBe(`The catalog does not follow the FhirCatalog contract: ${name} is not a function.`);
    });

    it.each([ 'fhirVersions', 'kinds' ])('and rejects %s when it is there but no array', (name) => {
      expect(messageFor({ ...required, [name]: 'R4' }))
        .toBe(`The catalog does not follow the FhirCatalog contract: ${name} is not an array.`);
    });

    it('and takes every catalog that has the required members', async () => {
      class HostCatalog {
        async search() { return { entries: [], total: 0 }; }
        async get() { return undefined; }
        listPackages() { return []; }
      }
      const nothingElse = {
        facets: undefined, setFhirVersions: undefined, ready: undefined, getLoadState: undefined, subscribe: null,
        retry: undefined, getReleaseFacts: undefined, getTypeFacts: undefined, loadPackage: null, fhirVersions: null, kinds: undefined
      };
      for (const catalog of [ required, { ...required, ...nothingElse }, { ...required, fhirVersions: [], kinds: [] },
        new HostCatalog(), createStubCatalog({ loadable: true }), createFixtureCatalog() ]) {
        const { services } = setup({ catalog });
        expect(services.catalog).toBe(catalog);
        expect(await services.ready()).toMatchObject({ status: 'ready' });
        expect((await services.setConfig({ fhirVersion: 'R5' })).status).toBe('ready');
      }
    });

    it('without asking it anything', () => {
      const catalog = { ...createStubCatalog({ loadable: true }), getTypeFacts: vi.fn(), retry: vi.fn(), facets: vi.fn() };
      createFhirMappingServices({ catalog });
      for (const name of [ 'search', 'get', 'listPackages', 'loadPackage', 'getTypeFacts', 'retry', 'facets' ]) {
        expect(catalog[name]).not.toHaveBeenCalled();
      }
    });
  });

  it('keeps a supplied catalog when the configuration changes, with the versions of the configuration', async () => {
    const catalog = createFixtureCatalog();
    const { services } = setup({ catalog });
    await services.setConfig({ fhirVersions: ['R5', 'R4'], excludeTypes: ['bpmn:StartEvent'] });
    expect(services.catalog).toBe(catalog);
    expect(catalog.fhirVersions).toEqual(['5.0.0', '4.0.1']);
    expect(services.config.excludeTypes).toEqual(['bpmn:StartEvent']);

    // The catalog refuses a version: neither of the two changes.
    vi.spyOn(catalog, 'setFhirVersions').mockRejectedValue(new TypeError('Synthetic refusal'));
    await expect(services.setConfig({ fhirVersion: 'R4B' })).rejects.toThrow('Synthetic refusal');
    expect(services.config).toMatchObject({ fhirVersions: ['5.0.0', '4.0.1'], excludeTypes: ['bpmn:StartEvent'] });
  });

  it('waits for the catalog that is current in the end', async () => {
    let finish;
    const slow = Object.assign(createStubCatalog(), { ready: () => new Promise(resolve => { finish = resolve; }) });
    const { services } = setup({ catalog: slow });
    const ready = services.ready();
    await Promise.resolve();
    const next = Object.assign(createStubCatalog(), { ready: vi.fn(async () => {}) });
    await services.setConfig({}, { catalog: next });
    next.ready.mockClear();
    finish();
    await ready;
    expect(next.ready).toHaveBeenCalledTimes(1);
  });

  it('switches the export version of a catalog that offers what it has', async () => {
    const { services, events } = setup({ catalog: createStubCatalog() });
    await services.setFhirVersions(['R4', 'R5']);
    expect(services.config.fhirVersions).toEqual(['4.0.1', '5.0.0']);
    expect(events).toHaveLength(1);
  });

  it('says nothing after the modeler was destroyed', async () => {
    const catalog = createFixtureCatalog();
    const { services, eventBus, events } = setup({ catalog });
    eventBus.fire('diagram.destroy');
    await services.setFhirVersion('R5');
    await services.setConfig({ fhirVersion: 'R4' }, { catalog: createFixtureCatalog() });
    await services.setFhirVersion('R5');
    expect(events).toEqual([]);
  });
});

describe('what may be assumed about a catalog', () => {
  it('answers for the members a catalog leaves out', () => {
    expect(getLoadState(undefined)).toBe(getLoadState(createStubCatalog()));
    expect(getLoadState(undefined).status).toBe('ready');
    expect(listPackages(undefined)).toEqual([]);
    expect(getActiveFhirVersions(undefined)).toEqual([]);
    expect(getActiveFhirVersions(createStubCatalog({ packages: [
      { name: 'a', version: '1', fhirVersion: 'R4' },
      { name: 'b', version: '1', fhirVersion: '4.0.1' },
      { name: 'c', version: '1' }
    ] }))).toEqual(['4.0.1']);
    expect(getActiveFhirVersions({ fhirVersions: ['R5', '4.0'] })).toEqual(['5.0.0', '4.0.1']);
  });

  it('takes the active FHIR versions from the catalog, and from the configuration when it does not say', () => {
    const config = { fhirVersions: ['4.3.0', '5.0.0'] };
    expect(getActiveFhirVersions({ fhirVersions: ['R4'] }, config)).toEqual(['4.0.1']);
    expect(getActiveFhirVersions(createStubCatalog(), config)).toEqual(['4.0.1']);
    for (const catalog of [undefined, createStubCatalog({ packages: [] }), createStubCatalog({ packages: [{ name: 'c', version: '1' }] })]) {
      expect(getActiveFhirVersions(catalog, config)).toEqual(['4.3.0', '5.0.0']);
    }
  });

  it('offers the kinds the catalog holds, as far as the configuration does', () => {
    const kinds = ['resource', 'profile'];
    expect(getAvailableKinds({ kinds: ['extension', 'profile'] }, { kinds })).toEqual(['profile']);
    expect(getAvailableKinds({ kinds: ['resource', 'profile', 'extension'] }, { kinds })).toEqual(kinds);
    // one that does not say holds everything
    for (const catalog of [undefined, createStubCatalog(), { kinds: [] }]) expect(getAvailableKinds(catalog, { kinds })).toEqual(kinds);
  });
});
