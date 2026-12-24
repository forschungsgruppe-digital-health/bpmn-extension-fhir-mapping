import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FHIR_PACKAGE_INDEX_FORMAT,
  clearFhirPackageCache,
  createFhirCatalog,
  createFhirPackageIndex,
  createIndexedDbPackageCache,
  loadFhirPackage
} from '../../src/fhir/index.js';
import { getPackageCacheKey, readCachedIndex } from '../../src/fhir/package-cache.js';
import { SYNTHETIC_IG, fakeRegistry, isListingUrl, syntheticIgResources, syntheticIgTarball } from './helpers/packages.js';
import { fakeIndexedDb } from './helpers/indexed-db.js';
import { readCoreIndex } from '../helpers/fhir-fixtures.js';

const NAME = 'example.synthetic.ig';
const REGISTRY = 'https://packages2.fhir.org/packages';
const KEY = `2|${REGISTRY}|${NAME}|1.2.3`;
const url = `${REGISTRY}/${NAME}/1.2.3`;
const reference = { name: NAME, version: '1.2.3' };
const syntheticIndex = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());

/** Replace the global `fetch` by a registry that serves the synthetic guide. */
function stubGlobal(routes = { [url]: syntheticIgTarball() }) {
  const registry = fakeRegistry(routes);
  vi.stubGlobal('fetch', registry.fetch);
  return registry;
}

/**
 * A fetch that answers a package request once `release()` is called, and
 * records aborts. It has no version listing, so it states no checksum.
 */
function heldRegistry() {
  const held = [];
  const fetch = (url, { signal } = {}) => (isListingUrl(url)
    ? Promise.resolve(new Response('', { status: 404 }))
    : new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason));
      held.push({ signal, release: () => resolve(new Response(syntheticIgTarball())) });
    }));
  return { fetch, held };
}

const settle = () => new Promise(resolve => {
  setTimeout(resolve, 0);
});

afterEach(() => {
  clearFhirPackageCache();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('persistent cache', () => {
  it('is keyed by format, registry, name and exact version', () => {
    expect(getPackageCacheKey({ registry: REGISTRY, ...reference })).toBe(KEY);
    expect(KEY.startsWith(`${FHIR_PACKAGE_INDEX_FORMAT}|`)).toBe(true);
  });

  it('is filled after a download and read instead of the next one', async () => {
    const { downloads } = stubGlobal();
    const cache = new Map();
    const index = await loadFhirPackage({ ...reference, cache });
    await settle();
    expect([...cache.keys()]).toEqual([KEY]);
    expect(downloads).toHaveLength(1);

    // the next page load: nothing in memory
    clearFhirPackageCache();
    const again = await loadFhirPackage({ ...reference, cache });
    expect(again).toEqual(index);
    expect(downloads).toHaveLength(1);
    // another registry is another package
    await expect(loadFhirPackage({ ...reference, cache, registry: 'https://registry.example.org' })).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('also receives what is in memory already', async () => {
    const { downloads } = stubGlobal();
    await loadFhirPackage(reference);
    const cache = new Map();
    await loadFhirPackage({ ...reference, cache });
    await settle();
    expect([...cache.keys()]).toEqual([KEY]);
    expect(downloads).toHaveLength(1);
  });

  it('hands out frozen indexes', async () => {
    stubGlobal();
    const cache = new Map([[KEY, JSON.parse(JSON.stringify(syntheticIndex()))]]);
    const index = await loadFhirPackage({ ...reference, cache });
    expect(Object.isFrozen(index)).toBe(true);
    expect(Object.isFrozen(index.definitions[0])).toBe(true);
  });

  it.each([
    ['an index of the old format', { ...syntheticIndex(), formatVersion: 1 }],
    ['another package', { ...syntheticIndex(), name: 'example.other' }],
    ['another version', { ...syntheticIndex(), version: '9.9.9' }],
    ['a damaged index', { ...syntheticIndex(), structures: null }],
    ['something else', 'text']
  ])('is not believed when it returns %s', async (_label, value) => {
    const { downloads } = stubGlobal();
    const cache = new Map([[KEY, value]]);
    await expect(loadFhirPackage({ ...reference, cache })).resolves.toMatchObject(reference);
    expect(downloads).toHaveLength(1);
    await settle();
    expect(cache.get(KEY)).toMatchObject({ formatVersion: 2, ...reference }); // repaired
  });

  it.each([
    ['throws', { get() { throw new Error('synthetic'); }, set() { throw new Error('synthetic'); } }],
    ['rejects', { get: async () => { throw new Error('synthetic'); }, set: async () => { throw new Error('synthetic'); } }],
    ['is an IndexedDB that fails', createIndexedDbPackageCache({ indexedDB: fakeIndexedDb({ failing: true }) })],
    ['is an IndexedDB that is blocked', createIndexedDbPackageCache({ indexedDB: fakeIndexedDb({ blocked: true }) })],
    ['is an IndexedDB that does not exist', createIndexedDbPackageCache()]
  ])('never breaks loading when it %s', async (_label, cache) => {
    stubGlobal();
    await expect(loadFhirPackage({ ...reference, cache })).resolves.toMatchObject(reference);
    await settle();
  });

  it('does not hold up loading when it never answers', async () => {
    vi.useFakeTimers();
    const pending = readCachedIndex({ get: () => new Promise(() => {}), set: () => {} }, KEY, reference);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toBeUndefined();
  });

  it('has to have get and set', async () => {
    stubGlobal();
    for (const cache of [true, {}, 'x', null]) {
      await expect(loadFhirPackage({ ...reference, cache })).rejects.toMatchObject({ kind: 'argument' });
    }
  });
});

describe('own fetch', () => {
  it('shares nothing by default: neither memory, nor downloads, nor a cache', async () => {
    const shared = stubGlobal();
    await loadFhirPackage(reference);
    const signedIn = fakeRegistry({ [url]: syntheticIgTarball() });
    // what is public in memory is not used in place of what the host's fetch would deliver …
    const [first, second] = await Promise.all([
      loadFhirPackage({ ...reference, fetch: signedIn.fetch }),
      loadFhirPackage({ ...reference, fetch: signedIn.fetch })
    ]);
    expect(signedIn.downloads).toHaveLength(2);
    expect(first).not.toBe(second);
    // … and what it delivers does not reach others
    clearFhirPackageCache();
    await loadFhirPackage({ ...reference, fetch: signedIn.fetch });
    await loadFhirPackage(reference);
    expect(shared.downloads).toHaveLength(2);
  });

  it('uses a cache the host passes, and only that', async () => {
    const shared = stubGlobal();
    const signedIn = fakeRegistry({ [url]: syntheticIgTarball() });
    const cache = new Map();
    const [first, second] = await Promise.all([
      loadFhirPackage({ ...reference, fetch: signedIn.fetch, cache }),
      loadFhirPackage({ ...reference, fetch: signedIn.fetch, cache })
    ]);
    expect(first).toBe(second);
    await settle();
    expect(signedIn.downloads).toHaveLength(1);
    expect(cache.size).toBe(1);
    await loadFhirPackage({ ...reference, fetch: signedIn.fetch, cache });
    expect(signedIn.downloads).toHaveLength(1);
    // not in the memory all catalogs share
    await loadFhirPackage(reference);
    expect(shared.downloads).toHaveLength(1);
  });

  it('gives a catalog the same protection', async () => {
    stubGlobal({});
    const signedIn = fakeRegistry({ [url]: syntheticIgTarball() });
    const config = { packages: [`${NAME}@1.2.3`] };
    const own = createFhirCatalog({ config, indexes: [readCoreIndex()], fetch: signedIn.fetch });
    await own.ready();
    expect(own.getLoadState().status).toBe('ready');
    const other = createFhirCatalog({ config, indexes: [readCoreIndex()] });
    await other.ready();
    expect(other.getLoadErrors()).toMatchObject([{ error: { kind: 'not-found' } }]);
  });

  it('is told apart from the global fetch, which sends no credentials', async () => {
    const fetch = vi.fn(async () => new Response(syntheticIgTarball()));
    vi.stubGlobal('fetch', fetch);
    await loadFhirPackage({ ...reference, fetch: globalThis.fetch });
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit' });
    expect(fetch.mock.calls.map(([ requested ]) => requested)).toEqual([ url.slice(0, url.lastIndexOf('/')), url ]);
    expect(fetch.mock.calls[1][1]).toMatchObject({ credentials: 'omit' });
    await loadFhirPackage(reference); // from memory
    expect(fetch).toHaveBeenCalledTimes(2);
    const own = vi.fn(async () => new Response(syntheticIgTarball()));
    await loadFhirPackage({ ...reference, fetch: own });
    expect(own).toHaveBeenCalledTimes(2);
    for (const [ , init ] of own.mock.calls) expect(init).not.toHaveProperty('credentials');
  });
});

describe('concurrent loads', () => {
  it('share one download although each has its own signal; one abort does not end the others', async () => {
    const { fetch, held } = heldRegistry();
    vi.stubGlobal('fetch', fetch);
    const leaving = new AbortController();
    const staying = new AbortController();
    const first = loadFhirPackage({ ...reference, signal: leaving.signal });
    const second = loadFhirPackage({ ...reference, signal: staying.signal });
    const third = loadFhirPackage(reference);
    await settle();
    expect(held).toHaveLength(1);

    leaving.abort();
    await expect(first).rejects.toMatchObject({ kind: 'aborted', packageName: NAME });
    expect(held[0].signal.aborted).toBe(false);
    held[0].release();
    expect(await second).toBe(await third);
  });

  it('cancel the download when the last one gives up, and the next call starts afresh', async () => {
    const { fetch, held } = heldRegistry();
    vi.stubGlobal('fetch', fetch);
    const controllers = [new AbortController(), new AbortController()];
    const pending = controllers.map(({ signal }) => loadFhirPackage({ ...reference, signal }));
    await settle();
    controllers[0].abort(new DOMException('synthetic timeout', 'TimeoutError'));
    controllers[1].abort();
    await expect(pending[0]).rejects.toMatchObject({ kind: 'timeout' });
    await expect(pending[1]).rejects.toMatchObject({ kind: 'aborted' });
    expect(held[0].signal.aborted).toBe(true);

    const next = loadFhirPackage(reference);
    await settle();
    expect(held).toHaveLength(2);
    held[1].release();
    await expect(next).resolves.toMatchObject(reference);
  });

  it('are shared by catalogs with their default time limits', async () => {
    const { downloads } = stubGlobal();
    const config = { packages: [`${NAME}@1.2.3`] };
    const catalogs = [{}, { loadTimeout: 5000 }, { loadTimeout: 0 }]
      .map(options => createFhirCatalog({ config, indexes: [readCoreIndex()], ...options }));
    await Promise.all(catalogs.map(catalog => catalog.ready()));
    expect(catalogs.map(catalog => catalog.getLoadState().status)).toEqual(['ready', 'ready', 'ready']);
    expect(downloads).toHaveLength(1);
  });
});

describe('retries', () => {
  it('repeats what can succeed later, with growing pauses', async () => {
    vi.useFakeTimers();
    let attempt = 0;
    const { fetch, downloads } = fakeRegistry({
      [url]: () => {
        attempt += 1;
        if (attempt === 1) throw new TypeError('synthetic network failure');
        return attempt === 2 ? 503 : syntheticIgTarball();
      }
    });
    const pending = loadFhirPackage({ ...reference, fetch, retries: 2 });
    await vi.advanceTimersByTimeAsync(499);
    expect(downloads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(downloads).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    await expect(pending).resolves.toMatchObject(reference);
  });

  it('gives up after the given number, and at once when trying again is pointless', async () => {
    vi.useFakeTimers();
    const failing = fakeRegistry({ [url]: 500 });
    const pending = loadFhirPackage({ ...reference, fetch: failing.fetch, retries: 1 });
    const outcome = expect(pending).rejects.toMatchObject({ kind: 'http', status: 500 });
    await vi.runAllTimersAsync();
    await outcome;
    expect(failing.downloads).toHaveLength(2);

    const unknown = fakeRegistry({});
    await expect(loadFhirPackage({ ...reference, fetch: unknown.fetch, retries: 5 })).rejects.toMatchObject({ kind: 'not-found' });
    expect(unknown.downloads).toHaveLength(1);
  });

  it('stops when the caller aborts during a pause', async () => {
    const controller = new AbortController();
    const { fetch, downloads } = fakeRegistry({ [url]: 503 });
    const pending = loadFhirPackage({ ...reference, fetch, retries: 5, signal: controller.signal });
    await settle();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
    expect(downloads).toHaveLength(1);
  });
});

describe('createIndexedDbPackageCache', () => {
  it('keeps indexes across page loads', async () => {
    const indexedDB = fakeIndexedDb();
    const { downloads } = stubGlobal();
    await loadFhirPackage({ ...reference, cache: createIndexedDbPackageCache({ indexedDB }) });
    await settle();
    clearFhirPackageCache();
    const cache = createIndexedDbPackageCache({ indexedDB });
    await expect(loadFhirPackage({ ...reference, cache })).resolves.toEqual(syntheticIndex());
    expect(downloads).toHaveLength(1);
    expect([...indexedDB.databases.keys()]).toEqual(['fdh-fhir-packages']);

    await cache.clear();
    await expect(cache.get(KEY)).resolves.toBeUndefined();
  });

  it('starts empty after a change of the index format', async () => {
    const indexedDB = fakeIndexedDb();
    indexedDB.databases.set('own', { version: 1, stores: new Map([['indexes', new Map([[KEY, 'old']])]]) });
    const cache = createIndexedDbPackageCache({ indexedDB, name: 'own' });
    await expect(cache.get(KEY)).resolves.toBeUndefined();
    await cache.set(KEY, { some: 'value' });
    await expect(cache.get(KEY)).resolves.toEqual({ some: 'value' });
  });

  it('uses the IndexedDB of the page and rejects without one', async () => {
    const cache = createIndexedDbPackageCache();
    await expect(cache.get(KEY)).rejects.toThrow(/no IndexedDB/);
    vi.stubGlobal('indexedDB', fakeIndexedDb());
    await cache.set(KEY, 1);
    await expect(cache.get(KEY)).resolves.toBe(1);
  });
});
