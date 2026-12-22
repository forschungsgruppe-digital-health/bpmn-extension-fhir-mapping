import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FHIR_REGISTRY,
  FHIR_REGISTRIES,
  FhirPackageError,
  clearFhirPackageCache,
  compareFhirPackageVersions,
  getFhirPackageUrl,
  isFhirPackageError,
  listFhirPackageVersions,
  loadFhirPackage,
  resolveFhirPackageVersion
} from '../../src/fhir/index.js';
import { DEFAULT_MAPPING_CONFIG } from '../../src/config/mapping-config.js';
import { chunkedStream, fakeRegistry, syntheticIgTarball } from './helpers/packages.js';

const NAME = 'example.synthetic.ig';
const BASE = 'https://packages.fhir.org';
const LISTING = {
  name: NAME,
  'dist-tags': { latest: '2.0.0-ballot' },
  versions: {
    '1.2.3': { fhirVersion: 'R4', description: 'Synthetic' },
    '1.10.0': { fhirVersion: 'R4' },
    '1.9.9': {},
    '2.0.0-ballot': {},
    '0.9.0': {},
    current: {}
  }
};

afterEach(() => {
  clearFhirPackageCache();
  vi.unstubAllGlobals();
});

describe('registry helpers', () => {
  it('defaults to the configured registry', () => {
    expect(DEFAULT_FHIR_REGISTRY).toBe(DEFAULT_MAPPING_CONFIG.registry);
    expect(DEFAULT_FHIR_REGISTRY).toBe(FHIR_REGISTRIES.fhir);
  });

  it('builds tarball URLs and validates their parts', () => {
    expect(getFhirPackageUrl(NAME, '1.2.3')).toBe(`${BASE}/${NAME}/1.2.3`);
    expect(getFhirPackageUrl(NAME, '1.2.3', 'https://registry.example.org/fhir/')).toBe(`https://registry.example.org/fhir/${NAME}/1.2.3`);
    for (const call of [
      () => getFhirPackageUrl('../evil', '1.0.0'),
      () => getFhirPackageUrl(NAME, '1.0.0/../../x'),
      () => getFhirPackageUrl(NAME, '1.0.0', 'ftp://example.org'),
      () => getFhirPackageUrl(NAME, '1.0.0', 'not a url')
    ]) {
      expect(call).toThrowError(FhirPackageError);
    }
  });

  it('orders versions by semantic-version precedence', () => {
    const versions = ['1.10.0', '1.9.9', '2.0.0-ballot', '2.0.0', '2.0.0-ballot.2', 'current', '0.9.0'];
    expect([...versions].sort(compareFhirPackageVersions)).toEqual(
      ['current', '0.9.0', '1.9.9', '1.10.0', '2.0.0-ballot', '2.0.0-ballot.2', '2.0.0']
    );
  });

  it('recognises package errors by name and kind', () => {
    const error = new FhirPackageError('x', { kind: 'not-found', status: 404, cause: new Error('c') });
    expect(error).toBeInstanceOf(Error);
    expect(error.cause).toBeInstanceOf(Error);
    expect(isFhirPackageError(error)).toBe(true);
    expect(isFhirPackageError(error, 'not-found')).toBe(true);
    expect(isFhirPackageError(error, 'network')).toBe(false);
    expect(isFhirPackageError(new Error('x'))).toBe(false);
    expect(new FhirPackageError('x').kind).toBe('network');
  });
});

describe('listFhirPackageVersions / resolveFhirPackageVersion', () => {
  it('lists versions newest first and flags pre-releases', async () => {
    const { fetch, calls } = fakeRegistry({ [`${BASE}/${NAME}`]: LISTING });
    const listing = await listFhirPackageVersions({ name: NAME, fetch });
    expect(calls).toEqual([`${BASE}/${NAME}`]);
    expect(listing.latest).toBe('2.0.0-ballot');
    expect(listing.versions.map(info => info.version)).toEqual(['2.0.0-ballot', '1.10.0', '1.9.9', '1.2.3', '0.9.0', 'current']);
    expect(listing.versions[0].prerelease).toBe(true);
    expect(listing.versions[3]).toEqual({ version: '1.2.3', prerelease: false, fhirVersion: 'R4', description: 'Synthetic' });
  });

  it('resolves latest to the newest stable version, wildcards and pre-releases', async () => {
    const { fetch } = fakeRegistry({ [`${BASE}/${NAME}`]: LISTING });
    const resolve = (version, extra) => resolveFhirPackageVersion({ name: NAME, version, fetch, ...extra });
    expect(await resolve('latest')).toBe('1.10.0');
    expect(await resolve(undefined)).toBe('1.10.0');
    expect(await resolve('1.9.x')).toBe('1.9.9');
    expect(await resolve('1.x')).toBe('1.10.0');
    expect(await resolve('latest', { includePrerelease: true })).toBe('2.0.0-ballot');
    await expect(resolve('3.x')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(resolve('1.2.3; rm')).rejects.toMatchObject({ kind: 'argument' });
  });

  it('returns an exact version without a request', async () => {
    const { fetch, calls } = fakeRegistry({});
    expect(await resolveFhirPackageVersion({ name: NAME, version: '1.2.0-ballot', fetch })).toBe('1.2.0-ballot');
    expect(calls).toEqual([]);
  });

  it('reports unknown packages, unreadable listings and a custom registry path', async () => {
    const custom = 'https://packages2.fhir.org/packages';
    const { fetch, calls } = fakeRegistry({
      [`${BASE}/example.broken`]: new TextEncoder().encode('<html>'),
      [`${BASE}/example.odd`]: { name: 'example.odd' },
      [`${custom}/${NAME}`]: LISTING
    });
    await expect(listFhirPackageVersions({ name: 'example.unknown', fetch })).rejects.toMatchObject({
      kind: 'not-found', status: 404, packageName: 'example.unknown'
    });
    await expect(listFhirPackageVersions({ name: 'example.broken', fetch })).rejects.toMatchObject({ kind: 'format' });
    await expect(listFhirPackageVersions({ name: 'example.odd', fetch })).rejects.toMatchObject({ kind: 'format' });
    await listFhirPackageVersions({ name: NAME, fetch, registry: `${custom}/` });
    expect(calls.at(-1)).toBe(`${custom}/${NAME}`);
  });
});

describe('loadFhirPackage', () => {
  const url = `${BASE}/${NAME}/1.2.3`;

  it('downloads, unpacks and indexes a package', async () => {
    const { fetch, calls } = fakeRegistry({ [url]: syntheticIgTarball() });
    const index = await loadFhirPackage({ name: NAME, version: '1.2.3', fetch });
    expect(calls).toEqual([url]);
    expect(index).toMatchObject({ name: NAME, version: '1.2.3', fhirVersion: '4.0.1' });
    expect(index.definitions).toHaveLength(4);
  });

  it('uses the global fetch by default and sends no custom headers', async () => {
    const fetch = vi.fn(async () => new Response(syntheticIgTarball()));
    vi.stubGlobal('fetch', fetch);
    await loadFhirPackage({ name: NAME, version: '1.2.3' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].headers).toBeUndefined();
  });

  it('resolves latest and wildcards through the version listing', async () => {
    const { fetch, calls } = fakeRegistry({
      [`${BASE}/${NAME}`]: LISTING,
      [`${BASE}/${NAME}/1.10.0`]: syntheticIgTarball()
    });
    await loadFhirPackage({ name: NAME, fetch });
    expect(calls).toEqual([`${BASE}/${NAME}`, `${BASE}/${NAME}/1.10.0`]);
  });

  it('caches results per registry, package, version and options', async () => {
    const { fetch, calls } = fakeRegistry({
      [url]: syntheticIgTarball(),
      [`https://registry.example.org/${NAME}/1.2.3`]: syntheticIgTarball()
    });
    const first = await loadFhirPackage({ name: NAME, version: '1.2.3', fetch });
    expect(await loadFhirPackage({ name: NAME, version: '1.2.3', fetch })).toBe(first);
    expect(calls).toHaveLength(1);
    await loadFhirPackage({ name: NAME, version: '1.2.3', fetch, kinds: ['profile'] });
    await loadFhirPackage({ name: NAME, version: '1.2.3', fetch, registry: 'https://registry.example.org' });
    await loadFhirPackage({ name: NAME, version: '1.2.3', fetch, cache: false });
    expect(calls).toHaveLength(4);
    clearFhirPackageCache();
    await loadFhirPackage({ name: NAME, version: '1.2.3', fetch });
    expect(calls).toHaveLength(5);
  });

  it('shares one download between concurrent calls', async () => {
    const { fetch, calls } = fakeRegistry({ [url]: syntheticIgTarball() });
    const [a, b] = await Promise.all([
      loadFhirPackage({ name: NAME, version: '1.2.3', fetch }),
      loadFhirPackage({ name: NAME, version: '1.2.3', fetch })
    ]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
  });

  it('does not cache failures', async () => {
    let attempt = 0;
    const { fetch } = fakeRegistry({ [url]: () => (attempt++ === 0 ? 503 : syntheticIgTarball()) });
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch })).rejects.toMatchObject({
      kind: 'http', status: 503, packageName: NAME, packageVersion: '1.2.3', url
    });
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch })).resolves.toMatchObject({ name: NAME });
  });

  it('maps failures to typed errors', async () => {
    const load = (fetch, extra) => loadFhirPackage({ name: NAME, version: '1.2.3', fetch, ...extra });
    await expect(load(fakeRegistry({}).fetch)).rejects.toMatchObject({
      name: 'FhirPackageError', kind: 'not-found', message: expect.stringContaining(`${NAME}@1.2.3`)
    });
    await expect(load(async () => { throw new TypeError('Failed to fetch'); })).rejects.toMatchObject({
      kind: 'network', message: expect.stringContaining('packages.fhir.org')
    });
    await expect(load(async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }))
      .rejects.toMatchObject({ kind: 'timeout' });
    await expect(load(async () => new Response('<html>not a package</html>'.repeat(40)))).rejects.toMatchObject({
      kind: 'format', packageName: NAME, message: expect.stringContaining(`${NAME}@1.2.3`)
    });
    await expect(load(fakeRegistry({ [url]: syntheticIgTarball() }).fetch, { maxBytes: 100 }))
      .rejects.toMatchObject({ kind: 'too-large' });
    await expect(loadFhirPackage({ name: 'bad name', version: '1.2.3' })).rejects.toMatchObject({ kind: 'argument' });
    await expect(load(undefined, { registry: 'file:///etc' })).rejects.toMatchObject({ kind: 'argument' });
  });

  it('supports cancellation before and during the download', async () => {
    const { fetch, calls } = fakeRegistry({ [url]: syntheticIgTarball() });
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch, signal: AbortSignal.abort() }))
      .rejects.toMatchObject({ kind: 'aborted' });
    expect(calls).toEqual([]);

    const controller = new AbortController();
    const bytes = syntheticIgTarball();
    const slow = async () => {
      queueMicrotask(() => controller.abort());
      return new Response(chunkedStream(bytes, 4));
    };
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch: slow, signal: controller.signal }))
      .rejects.toMatchObject({ kind: 'aborted' });
    // nothing was cached; a later call succeeds
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch })).resolves.toMatchObject({ name: NAME });
  });

  it('reports a caller-supplied timeout as a timeout', async () => {
    const bytes = syntheticIgTarball();
    const never = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    });
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch: never, signal: AbortSignal.timeout(5) }))
      .rejects.toMatchObject({ kind: 'timeout' });
    // … also when it fires while the archive is being read
    const controller = new AbortController();
    const reading = loadFhirPackage({
      name: NAME,
      version: '1.2.3',
      signal: controller.signal,
      fetch: async () => {
        queueMicrotask(() => controller.abort(new DOMException('synthetic timeout', 'TimeoutError')));
        return new Response(chunkedStream(bytes, 4));
      }
    });
    await expect(reading).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('reports a missing fetch implementation', async () => {
    vi.stubGlobal('fetch', undefined);
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3' })).rejects.toMatchObject({ kind: 'unsupported' });
  });
});
