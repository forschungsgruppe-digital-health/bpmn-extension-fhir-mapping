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
import {
  SYNTHETIC_IG,
  chunkedStream,
  fakeRegistry,
  isListingUrl,
  packageEntries,
  structureDefinition,
  syntheticIgResources,
  syntheticIgTarball,
  tgz
} from './helpers/packages.js';

const NAME = 'example.synthetic.ig';
const BASE = 'https://packages2.fhir.org/packages';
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
    expect(DEFAULT_FHIR_REGISTRY).toBe(FHIR_REGISTRIES.fhir2);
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
    const custom = 'https://registry.example.org/fhir';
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
    // the version listing is asked for the checksum of the package
    expect(calls).toEqual([`${BASE}/${NAME}`, url]);
    expect(index).toMatchObject({ name: NAME, version: '1.2.3', fhirVersion: '4.0.1' });
    expect(index.definitions).toHaveLength(4);
  });

  it('uses the global fetch by default and sends no custom headers', async () => {
    const fetch = vi.fn(async () => new Response(syntheticIgTarball()));
    vi.stubGlobal('fetch', fetch);
    await loadFhirPackage({ name: NAME, version: '1.2.3' });
    expect(fetch.mock.calls.map(([ requested ]) => requested)).toEqual([`${BASE}/${NAME}`, url]);
    for (const [ , init ] of fetch.mock.calls) expect(init.headers).toBeUndefined();
  });

  it('resolves latest and wildcards through the version listing', async () => {
    const { fetch, calls } = fakeRegistry({
      [`${BASE}/${NAME}`]: LISTING,
      [`${BASE}/${NAME}/1.10.0`]: tgz(packageEntries({ ...SYNTHETIC_IG, version: '1.10.0' }, syntheticIgResources()))
    });
    await loadFhirPackage({ name: NAME, fetch });
    expect(calls).toEqual([`${BASE}/${NAME}`, `${BASE}/${NAME}/1.10.0`]);
  });

  it('keeps what the global fetch loads, per registry, package and version', async () => {
    const { fetch, downloads } = fakeRegistry({
      [url]: syntheticIgTarball(),
      [`https://registry.example.org/${NAME}/1.2.3`]: syntheticIgTarball()
    });
    vi.stubGlobal('fetch', fetch);
    const first = await loadFhirPackage({ name: NAME, version: '1.2.3' });
    expect(await loadFhirPackage({ name: NAME, version: '1.2.3' })).toBe(first);
    expect(downloads).toHaveLength(1);
    await loadFhirPackage({ name: NAME, version: '1.2.3', registry: 'https://registry.example.org' });
    await loadFhirPackage({ name: NAME, version: '1.2.3', cache: false });
    expect(downloads).toHaveLength(3);
    clearFhirPackageCache();
    await loadFhirPackage({ name: NAME, version: '1.2.3' });
    expect(downloads).toHaveLength(4);
  });

  it('returns an index nobody can change', async () => {
    const index = await loadFhirPackage({ name: NAME, version: '1.2.3', fetch: fakeRegistry({ [url]: syntheticIgTarball() }).fetch });
    expect(() => index.definitions.push({})).toThrow(TypeError);
    expect(() => {
      index.definitions[0].name = 'Changed';
    }).toThrow(TypeError);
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
      kind: 'network', message: expect.stringContaining('packages2.fhir.org')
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

  describe('while the version listing is read', () => {
    /** A `fetch` whose answer arrives, but whose body ends with the reason of the signal. */
    const stalledBody = async (_requested, { signal }) => new Response(new ReadableStream({
      start(controller) {
        signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true });
      }
    }));

    it.each([
      ['listFhirPackageVersions', signal => listFhirPackageVersions({ name: NAME, fetch: stalledBody, signal })],
      ['resolveFhirPackageVersion', signal => resolveFhirPackageVersion({ name: NAME, fetch: stalledBody, signal })],
      ['loadFhirPackage', signal => loadFhirPackage({ name: NAME, fetch: stalledBody, signal })]
    ])('%s tells a timeout from a cancellation', async (_name, call) => {
      await expect(call(AbortSignal.timeout(5))).rejects.toMatchObject({
        kind: 'timeout', packageName: NAME, message: expect.stringMatching(/timed out\.$/), cause: { name: 'TimeoutError' }
      });
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 5);
      await expect(call(controller.signal)).rejects.toMatchObject({
        kind: 'aborted', packageName: NAME, message: expect.stringMatching(/was cancelled\.$/)
      });
    });

    it('recognises the time limit of an own fetch', async () => {
      const limited = (requested, init) => stalledBody(requested, { ...init, signal: AbortSignal.timeout(5) });
      await expect(listFhirPackageVersions({ name: NAME, fetch: limited })).rejects.toMatchObject({ kind: 'timeout' });
    });

    it('still reports a listing that cannot be read as such', async () => {
      const broken = async () => new Response('<html>not a listing</html>');
      await expect(listFhirPackageVersions({ name: NAME, fetch: broken, signal: new AbortController().signal }))
        .rejects.toMatchObject({ kind: 'format', message: `The registry returned an unreadable version listing for ${NAME}.` });
    });
  });

  it('reports a missing fetch implementation', async () => {
    vi.stubGlobal('fetch', undefined);
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3' })).rejects.toMatchObject({ kind: 'unsupported' });
  });
});

describe('registry – review regressions', () => {
  it('rejects an archive that is not the requested package', async () => {
    const core = tgz(packageEntries({ name: 'hl7.fhir.r4.core', version: '4.0.1' }, [structureDefinition({ id: 'forged' })]));
    const { fetch } = fakeRegistry({
      [`${BASE}/some.ig/1.0.0`]: core,
      [`${BASE}/${NAME}/9.9.9`]: syntheticIgTarball(),
      [`${BASE}/EXAMPLE.Synthetic.IG/1.2.3`]: syntheticIgTarball()
    });
    await expect(loadFhirPackage({ name: 'some.ig', version: '1.0.0', fetch })).rejects.toMatchObject({
      name: 'FhirPackageError',
      kind: 'format',
      packageName: 'some.ig',
      packageVersion: '1.0.0',
      message: expect.stringContaining('hl7.fhir.r4.core@4.0.1')
    });
    await expect(loadFhirPackage({ name: NAME, version: '9.9.9', fetch })).rejects.toMatchObject({ kind: 'format' });
    // nothing of it is cached
    await expect(loadFhirPackage({ name: 'some.ig', version: '1.0.0', fetch })).rejects.toMatchObject({ kind: 'format' });
    // package names are case-insensitive
    await expect(loadFhirPackage({ name: 'EXAMPLE.Synthetic.IG', version: '1.2.3', fetch })).resolves.toMatchObject({ name: NAME });
  });

  it('builds package URLs from the parsed registry URL', () => {
    expect(getFhirPackageUrl('a.b', '1.0.0', ' https://r.example/ ')).toBe('https://r.example/a.b/1.0.0');
    expect(getFhirPackageUrl('a.b', '1.0.0', 'https://R.example/api//')).toBe('https://r.example/api/a.b/1.0.0');
    for (const registry of ['https://r.example/api?token=1', 'https://r.example/#x', 'https://user:secret@r.example/']) {
      expect(() => getFhirPackageUrl('a.b', '1.0.0', registry), registry).toThrowError(
        expect.objectContaining({ name: 'FhirPackageError', kind: 'argument' })
      );
    }
  });

  it('resolves published versions that are not major.minor.patch', async () => {
    const { fetch } = fakeRegistry({
      [`${BASE}/a.b`]: {
        versions: { '2.0': {}, '1.0.0': {}, '3.0.0-ballot': {}, current: {}, 'not a version/../x': {} },
        'dist-tags': { latest: '2.0' }
      }
    });
    const resolve = version => resolveFhirPackageVersion({ name: 'a.b', version, fetch });
    await expect(resolve('2.0')).resolves.toBe('2.0');
    await expect(resolve('2.x')).resolves.toBe('2.0');
    await expect(resolve('latest')).resolves.toBe('2.0');
    await expect(resolve('current')).resolves.toBe('current');
    await expect(resolve('3.0.0-ballot')).resolves.toBe('3.0.0-ballot');
    await expect(resolve('4.x')).rejects.toMatchObject({ kind: 'not-found' });
    const { versions } = await listFhirPackageVersions({ name: 'a.b', fetch });
    expect(versions.map(info => [info.version, info.prerelease])).toEqual([
      ['3.0.0-ballot', true], ['2.0', false], ['1.0.0', false], ['current', false]
    ]);
    expect(compareFhirPackageVersions('2.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareFhirPackageVersions('2.0', '2.0.0')).toBe(0);
  });
});

describe('integrity of a download', () => {
  const url = `${BASE}/${NAME}/1.2.3`;
  const listingUrl = `${BASE}/${NAME}`;
  const bytes = syntheticIgTarball();

  const base64 = digest => btoa(String.fromCharCode(...new Uint8Array(digest)));
  const hex = digest => [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const sha512 = async data => `sha512-${base64(await crypto.subtle.digest('SHA-512', data))}`;
  const sha1 = async data => hex(await crypto.subtle.digest('SHA-1', data));
  const listing = dist => ({ name: NAME, 'dist-tags': { latest: '1.2.3' }, versions: { '1.2.3': { dist } } });
  const load = (routes, extra) => {
    const registry = fakeRegistry(routes);
    return { ...registry, result: loadFhirPackage({ name: NAME, version: '1.2.3', fetch: registry.fetch, ...extra }) };
  };

  it('accepts an archive that matches the integrity value or the shasum of the registry', async () => {
    for (const dist of [
      { integrity: await sha512(bytes), shasum: 'f'.repeat(40) }, // the stronger hash decides
      { integrity: `sha1-AAAA ${await sha512(bytes)}` },
      { shasum: await sha1(bytes) },
      { shasum: (await sha1(bytes)).toUpperCase(), tarball: 'https://elsewhere.example.org/x.tgz' }
    ]) {
      const { result, calls } = load({ [listingUrl]: listing(dist), [url]: bytes });
      await expect(result).resolves.toMatchObject({ name: NAME, version: '1.2.3' });
      expect(calls).toEqual([listingUrl, url]);
    }
  });

  it('rejects an archive that does not match, before anything of it is read', async () => {
    const other = tgz(packageEntries(SYNTHETIC_IG, [structureDefinition({ id: 'exchanged' })]));
    const truncated = bytes.subarray(0, bytes.length - 20);
    for (const [dist, served, label] of [
      [{ integrity: await sha512(bytes) }, other, 'sha512'],
      [{ shasum: await sha1(bytes) }, other, 'sha1'],
      [{ integrity: await sha512(bytes) }, truncated, 'sha512'],
      [{ integrity: await sha512(bytes) }, new Uint8Array(0), 'sha512'],
      // not a package at all: reported as a mismatch, not as an unreadable archive
      [{ shasum: await sha1(bytes) }, new TextEncoder().encode('<html>'.repeat(100)), 'sha1']
    ]) {
      const { result } = load({ [listingUrl]: listing(dist), [url]: served });
      const error = await result.catch(caught => caught);
      expect(error).toMatchObject({ name: 'FhirPackageError', kind: 'integrity', packageName: NAME, packageVersion: '1.2.3', url });
      expect(error.message).toBe(
        `${NAME}@1.2.3: The downloaded archive (${served.length} bytes) does not match the ${label} checksum the registry states for it.`
      );
      expect(isFhirPackageError(error, 'integrity')).toBe(true);
    }
  });

  it('keeps nothing of a rejected archive and does not try it again', async () => {
    const other = tgz(packageEntries(SYNTHETIC_IG, [structureDefinition({ id: 'exchanged' })]));
    const cache = new Map();
    const registry = fakeRegistry({ [listingUrl]: listing({ integrity: await sha512(bytes) }), [url]: other });
    vi.stubGlobal('fetch', registry.fetch);
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', cache, retries: 3 })).rejects.toMatchObject({ kind: 'integrity' });
    expect(registry.downloads).toHaveLength(1);
    expect(cache.size).toBe(0);
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', cache })).rejects.toMatchObject({ kind: 'integrity' });
    expect(registry.downloads).toHaveLength(2);
  });

  it('uses the listing that resolved the version, without a second request', async () => {
    const routes = { [listingUrl]: listing({ integrity: await sha512(bytes) }), [url]: bytes };
    const { result, calls } = load(routes, { version: 'latest' });
    await expect(result).resolves.toMatchObject({ version: '1.2.3' });
    expect(calls).toEqual([listingUrl, url]);

    const forged = load({ ...routes, [url]: bytes.subarray(0, 600) }, { version: '1.x' });
    await expect(forged.result).rejects.toMatchObject({ kind: 'integrity' });
    expect(forged.calls).toEqual([listingUrl, url]);
  });

  it('compares with the checksum of the registry that is used, not with that of another', async () => {
    const mirror = 'https://mirror.example.org/fhir';
    const repacked = tgz(packageEntries(SYNTHETIC_IG, [...syntheticIgResources(), structureDefinition({ id: 'one-more' })]));
    const registry = fakeRegistry({
      [listingUrl]: listing({ integrity: await sha512(bytes) }),
      [url]: bytes,
      [`${mirror}/${NAME}`]: listing({ shasum: await sha1(repacked) }),
      [`${mirror}/${NAME}/1.2.3`]: repacked
    });
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch: registry.fetch })).resolves.toMatchObject({ name: NAME });
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch: registry.fetch, registry: mirror }))
      .resolves.toMatchObject({ name: NAME });
  });

  it('loads without a comparison when the registry states no checksum', async () => {
    for (const answer of [
      undefined, // no listing at all (404)
      403,
      'not a listing',
      { name: NAME, versions: {} },
      { name: NAME, versions: { '1.2.3': {} } },
      listing({}),
      listing({ shasum: 'abc', integrity: 'sha512-AAAA' }), // not hashes
      listing({ integrity: 'md5-AAAAAAAAAAAAAAAAAAAAAA==', shasum: 42 }),
      { name: NAME, versions: { '1.2.4': { dist: { shasum: 'f'.repeat(40) } } } }
    ]) {
      const { result, calls } = load({ [listingUrl]: answer, [url]: bytes });
      await expect(result).resolves.toMatchObject({ name: NAME, version: '1.2.3' });
      expect(calls).toEqual([listingUrl, url]);
    }
  });

  it('does not take an unreachable listing for a registry without a checksum', async () => {
    const down = load({ [listingUrl]: 503, [url]: bytes });
    await expect(down.result).rejects.toMatchObject({ kind: 'http', status: 503, packageName: NAME });
    expect(down.downloads).toEqual([]);

    const offline = load({ [listingUrl]: () => { throw new TypeError('Failed to fetch'); }, [url]: bytes });
    await expect(offline.result).rejects.toMatchObject({ kind: 'network' });
    expect(offline.downloads).toEqual([]);

    // a retry asks again, and asks once when the listing was answered
    let attempt = 0;
    const flaky = fakeRegistry({
      [listingUrl]: () => (attempt++ === 0 ? 503 : listing({ shasum: 'f'.repeat(40) })),
      [url]: bytes
    });
    vi.useFakeTimers();
    const pending = loadFhirPackage({ name: NAME, version: '1.2.3', fetch: flaky.fetch, retries: 2 });
    const outcome = expect(pending).rejects.toMatchObject({ kind: 'integrity' });
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    await outcome;
    expect(flaky.calls).toEqual([listingUrl, listingUrl, url]);
  });

  describe('when the version listing does not arrive completely', () => {
    const stated = JSON.stringify(listing({ shasum: 'f'.repeat(40) }));
    const inner = stated.slice(0, -1); // ends with a brace, but not with the last one
    /** An answer that breaks off after some text, with or without an error of the connection. */
    const cutOff = (text, error) => new Response(new ReadableStream({
      start(controller) {
        if (text) controller.enqueue(new TextEncoder().encode(text));
        if (!error) controller.close();
      },
      pull(controller) {
        controller.error(error);
      }
    }));
    const lost = new TypeError('terminated');
    const incomplete = {
      kind: 'network',
      packageName: NAME,
      url: listingUrl,
      message: `The version listing of ${NAME} could not be read completely from packages2.fhir.org.`
    };

    it.each([
      ['the connection is lost', stated.slice(0, 40), lost],
      ['the connection is lost before the first byte', '', lost],
      // Without a stated length, the end of the connection is the end of the answer.
      ['the answer just ends', stated.slice(0, 40)],
      ['the answer just ends after an inner object', inner],
      ['the answer just ends before the first byte', '']
    ])('does not load the package: %s', async (_case, text, error) => {
      const calls = [];
      const fetch = async requested => {
        calls.push(requested);
        return isListingUrl(requested) ? cutOff(text, error) : new Response(bytes);
      };
      await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch })).rejects.toMatchObject(incomplete);
      await expect(loadFhirPackage({ name: NAME, fetch })).rejects.toMatchObject(incomplete);
      await expect(listFhirPackageVersions({ name: NAME, fetch })).rejects.toMatchObject(incomplete);
      expect(calls).toEqual([listingUrl, listingUrl, listingUrl]);
    });

    it('asks again when retries are allowed, and compares then', async () => {
      const calls = [];
      const fetch = async requested => {
        calls.push(requested);
        if (!isListingUrl(requested)) return new Response(bytes);
        return calls.length === 1 ? cutOff(stated.slice(0, 40), lost) : new Response(stated);
      };
      vi.useFakeTimers();
      const outcome = expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch, retries: 1 }))
        .rejects.toMatchObject({ kind: 'integrity' });
      await vi.runAllTimersAsync();
      vi.useRealTimers();
      await outcome;
      expect(calls).toEqual([listingUrl, listingUrl, url]);
    });

    it('still takes an answer that is no listing for a registry without one', async () => {
      for (const answer of ['<!doctype html><title>Not a listing</title>', '[]', 'null']) {
        const fetch = async requested => new Response(isListingUrl(requested) ? answer : bytes);
        await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch })).resolves.toMatchObject({ name: NAME });
        await expect(listFhirPackageVersions({ name: NAME, fetch })).rejects.toMatchObject({ kind: 'format' });
      }
    });
  });

  it('applies the size guard and the signal while the archive is read for the comparison', async () => {
    const dist = { integrity: await sha512(bytes) };
    const tooLarge = load({ [listingUrl]: listing(dist), [url]: bytes }, { maxBytes: 100 });
    await expect(tooLarge.result).rejects.toMatchObject({
      kind: 'too-large', message: `${NAME}@1.2.3: The FHIR package archive exceeds the limit of 100 bytes.`
    });

    for (const [reason, kind] of [[undefined, 'aborted'], [new DOMException('synthetic timeout', 'TimeoutError'), 'timeout']]) {
      const controller = new AbortController();
      const fetch = async requested => {
        if (isListingUrl(requested)) return new Response(JSON.stringify(listing(dist)));
        queueMicrotask(() => controller.abort(reason));
        return new Response(chunkedStream(bytes, 4));
      };
      await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch, signal: controller.signal }))
        .rejects.toMatchObject({ kind });
    }

    const broken = async requested => (isListingUrl(requested)
      ? new Response(JSON.stringify(listing(dist)))
      : new Response(new ReadableStream({ pull(controller) { controller.error(new TypeError('connection lost')); } })));
    await expect(loadFhirPackage({ name: NAME, version: '1.2.3', fetch: broken })).rejects.toMatchObject({ kind: 'network' });
  });

  it('keeps the chunks of a verified archive for the scan', async () => {
    const fetch = async requested => (isListingUrl(requested)
      ? new Response(JSON.stringify(listing({ shasum: await sha1(bytes) })))
      : new Response(chunkedStream(bytes, 7)));
    const index = await loadFhirPackage({ name: NAME, version: '1.2.3', fetch });
    expect(index.definitions).toHaveLength(4);
  });

  it('asks for no checksum where the runtime cannot compute one', async () => {
    vi.stubGlobal('crypto', {});
    const { result, calls } = load({ [listingUrl]: listing({ shasum: 'f'.repeat(40) }), [url]: bytes });
    await expect(result).resolves.toMatchObject({ name: NAME });
    expect(calls).toEqual([url]);
  });
});
