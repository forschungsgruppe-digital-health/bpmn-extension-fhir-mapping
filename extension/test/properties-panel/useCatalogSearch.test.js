// @vitest-environment jsdom

import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../helpers/properties-panel-mocks.js';

vi.mock('@bpmn-io/properties-panel/preact/hooks', () => import('preact/hooks'));

const { useCatalogSearch } = await import('../../src/properties-panel/useCatalogSearch.js');

const entry = (name) => ({ name, type: name, kind: 'resource', package: {} });
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

/** A catalog whose searches the test answers, and whose content it can change. */
function createCatalog({ facets, versions = [ '4.0.1' ] } = {}) {
  const searches = [];
  const listeners = new Set();
  let status = 'ready';
  let loadState = { status, versions: [], packages: [] };
  return {
    searches,
    listeners,
    fhirVersions: versions,
    search: vi.fn((query, { signal }) => new Promise((resolve, reject) => {
      searches.push({ query, signal, resolve: names => resolve({ entries: names.map(entry), total: names.length }), reject });
    })),
    ...(facets && { facets: vi.fn(async () => facets()) }),
    listPackages: () => [],
    getLoadState: () => loadState,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change(next = status) {
      status = next;
      loadState = { ...loadState, status };
      listeners.forEach(listener => listener());
    }
  };
}

function createEventBus() {
  const listeners = new Map();
  return {
    on: (event, listener) => listeners.set(event, [ ...(listeners.get(event) || []), listener ]),
    off: (event, listener) => listeners.set(event, (listeners.get(event) || []).filter(other => other !== listener)),
    fire: vi.fn((event, payload) => (listeners.get(event) || []).forEach(listener => listener(payload)))
  };
}

describe('useCatalogSearch', () => {
  const container = document.createElement('div');
  let search;
  let onError;

  function Probe(props) {
    search = useCatalogSearch(props);
    return h('div');
  }

  const names = () => search.found.entries.map(({ name }) => name);
  const start = async (options) => {
    onError = vi.fn();
    act(() => render(h(Probe, { kinds: [ 'resource' ], debounceMs: 200, limit: 50, translate, onError, ...options }), container));
    await flush();
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    act(() => render(null, container));
    vi.useRealTimers();
  });

  it('searches at once when it starts, and passes the criteria and the limit on', async () => {
    const catalog = createCatalog();
    await start({ catalog, fhirVersions: [ '5.0.0' ], limit: 7 });
    expect(search).toMatchObject({ text: '', filters: {}, busy: true, outdated: false, error: '' });
    expect(search.found).toEqual({ entries: [], total: undefined, facets: undefined, revision: undefined });
    expect(catalog.search).toHaveBeenCalledTimes(1);
    expect(catalog.search.mock.calls[0]).toEqual([
      { kinds: [ 'resource' ], fhirVersions: [ '5.0.0' ], limit: 7 }, { signal: expect.any(AbortSignal), wait: false }
    ]);

    catalog.searches[0].resolve([ 'Synthetic' ]);
    await flush();
    expect(names()).toEqual([ 'Synthetic' ]);
    expect(search).toMatchObject({ busy: false, found: { total: 1 } });
    expect(onError).toHaveBeenLastCalledWith('');
  });

  it('waits for the end of the typing, and takes the old result away meanwhile', async () => {
    const catalog = createCatalog();
    await start({ catalog });
    catalog.searches[0].resolve([ 'First' ]);
    await flush();

    for (const text of [ 'O', 'Ob' ]) {
      act(() => search.setText(text));
      await flush(150);
    }
    expect(catalog.search).toHaveBeenCalledTimes(1);
    expect(search.busy).toBe(true);
    expect(names()).toEqual([]);

    await flush(50);
    expect(catalog.search).toHaveBeenCalledTimes(2);
    expect(catalog.searches[1].query.text).toBe('Ob');
  });

  it('searches on every keystroke without a delay', async () => {
    const catalog = createCatalog();
    await start({ catalog, debounceMs: 0 });
    act(() => search.setText('O'));
    await flush();
    expect(catalog.search).toHaveBeenCalledTimes(2);
  });

  it('does not wait when a filter changes, and ignores the superseded search', async () => {
    const catalog = createCatalog();
    await start({ catalog });
    const { criteriaKey } = search;
    act(() => search.setFilters({ categories: [ 'Clinical' ] }));
    await flush();
    expect(search.criteriaKey).not.toBe(criteriaKey);
    expect(catalog.searches).toHaveLength(2);
    expect(catalog.searches.map(({ signal }) => signal.aborted)).toEqual([ true, false ]);

    catalog.searches[1].resolve([ 'Second' ]);
    await flush();
    catalog.searches[0].resolve([ 'Late' ]);
    await flush();
    expect(names()).toEqual([ 'Second' ]);
  });

  it('repeats itself when the catalog changes, and says that the result is outdated', async () => {
    const catalog = createCatalog();
    await start({ catalog });
    catalog.searches[0].resolve([ 'Before' ]);
    await flush();
    const { criteriaKey } = search;

    const outdated = [];
    catalog.search.mockImplementationOnce(async () => {
      outdated.push(search.outdated);
      return { entries: [ entry('After') ], total: 1 };
    });
    act(() => catalog.change('loading'));
    await flush();
    expect(outdated).toEqual([ true ]);
    expect(names()).toEqual([ 'After' ]);
    expect(search).toMatchObject({ outdated: false, criteriaKey, loadState: { status: 'loading' } });
  });

  it('drops a filter on what the catalog no longer offers, and searches again', async () => {
    let offered = [ { value: 'Clinical', count: 1 }, { value: 'Base', count: 1 } ];
    const catalog = createCatalog({ facets: () => ({ categories: offered }) });
    await start({ catalog });
    act(() => search.setFilters({ categories: [ 'Clinical', 'Base' ] }));
    await flush();
    expect(catalog.search.mock.lastCall[0].categories).toEqual([ 'Clinical', 'Base' ]);

    offered = [ { value: 'Base', count: 1 } ];
    act(() => catalog.change());
    await flush();
    expect(search.filters).toEqual({ categories: [ 'Base' ] });
    expect(catalog.search.mock.lastCall[0].categories).toEqual([ 'Base' ]);
  });

  it('does not ask for facets when nobody shows them', async () => {
    const catalog = createCatalog({ facets: () => ({}) });
    await start({ catalog, withFacets: false });
    expect(catalog.facets).not.toHaveBeenCalled();
    expect(catalog.search).toHaveBeenCalledTimes(1);
  });

  it('reports an error on every channel, and clears it with the next result', async () => {
    const catalog = createCatalog();
    const eventBus = createEventBus();
    const element = { id: 'Element_Synthetic' };
    await start({ catalog, eventBus, element });
    const error = new Error('synthetic failure');
    catalog.searches[0].reject(error);
    await flush();
    const message = 'The FHIR catalog search failed: synthetic failure';
    expect(search).toMatchObject({ error: message, busy: false, found: { entries: [] } });
    expect(onError).toHaveBeenLastCalledWith(message);
    expect(eventBus.fire).toHaveBeenCalledWith('fhirMapping.error', { element, error, operation: 'search' });

    act(() => search.setFilters({ categories: [ 'Clinical' ] }));
    await flush();
    catalog.searches[1].resolve([]);
    await flush();
    expect(search.error).toBe('');
    expect(onError).toHaveBeenLastCalledWith('');
  });

  it('ends with the component', async () => {
    const catalog = createCatalog();
    await start({ catalog });
    act(() => render(null, container));
    expect(catalog.searches[0].signal.aborted).toBe(true);
    expect(catalog.listeners.size).toBe(0);
  });

  it('ends with the modeler, also while it waits for the end of the typing', async () => {
    const catalog = createCatalog();
    const eventBus = createEventBus();
    await start({ catalog, eventBus });
    act(() => search.setText('Obs'));
    await flush(100);
    act(() => eventBus.fire('diagram.destroy'));
    await flush(500);
    expect(catalog.search).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });
});
