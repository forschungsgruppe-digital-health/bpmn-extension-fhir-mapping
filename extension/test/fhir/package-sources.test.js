import { describe, expect, it, vi } from 'vitest';
import { createFhirPackageIndex, isFhirPackageError } from '../../src/fhir/index.js';
import {
  createSourceResolver,
  isIndexReference,
  pinCorePackage,
  registrySource,
  suppliedSource
} from '../../src/fhir/package-sources.js';
import { SYNTHETIC_IG, syntheticIgResources } from './helpers/packages.js';

const syntheticIndex = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
const IG = { name: 'example.synthetic.ig', version: '1.2.3' };
const lazily = (index, load = async () => ({ default: index })) => ({ name: index.name, version: index.version, load });

describe('package sources', () => {
  it('answers from a supplied index that satisfies the version asked for', async () => {
    const index = syntheticIndex();
    const source = suppliedSource([index]);
    const resolved = source(IG);
    expect(resolved).toMatchObject({ origin: 'added', remote: false });
    expect(resolved.immediate()).toBe(index);
    await expect(resolved.load()).resolves.toBe(index);
    // the application decided which version it ships
    for (const version of [undefined, 'latest', '1.2.x', '1.x', 'x', '*']) {
      expect(source({ name: IG.name, version })?.immediate(), String(version)).toBe(index);
    }
    // an index of another version, or of another package, does not stand in
    for (const version of ['1.0.0', '1.3.x', '2.x', '1.2.30', 'current']) {
      expect(source({ name: IG.name, version }), version).toBeUndefined();
    }
    expect(source({ name: 'example.other', version: '1.2.3' })).toBeUndefined();
  });

  it('loads a supplied reference on demand and checks what it delivers', async () => {
    const index = syntheticIndex();
    const load = vi.fn(async () => ({ default: index }));
    const resolved = suppliedSource([lazily(index, load)])(IG);
    expect(resolved).toMatchObject({ origin: 'added', remote: false });
    expect(resolved.immediate()).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
    await expect(resolved.load()).resolves.toBe(index);
    // the bare index is accepted as well
    await expect(suppliedSource([lazily(index, async () => index)])(IG).load()).resolves.toBe(index);

    const delivering = value => suppliedSource([lazily(index, async () => value)])(IG).load();
    await expect(delivering(undefined)).rejects.toMatchObject({ kind: 'format' });
    await expect(delivering({ ...index, formatVersion: 1 })).rejects.toMatchObject({ kind: 'format', message: expect.stringContaining('format 1') });
    await expect(delivering({ ...index, version: '9.9.9' })).rejects.toMatchObject({
      kind: 'format', packageName: IG.name, message: expect.stringContaining('example.synthetic.ig@9.9.9')
    });
    await expect(suppliedSource([lazily(index, async () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    })])(IG).load()).rejects.toMatchObject({ name: 'FhirPackageError', kind: 'network', packageName: IG.name });
  });

  it('tells a reference from an index', () => {
    expect(isIndexReference(lazily(syntheticIndex()))).toBe(true);
    expect(isIndexReference(syntheticIndex())).toBe(false);
    expect(isIndexReference({ name: 'a', load: () => {} })).toBe(false);
    expect(isIndexReference(null)).toBe(false);
  });

  it('knows the version of a core package without asking the registry', async () => {
    expect(pinCorePackage({ name: 'hl7.fhir.r4.core', version: 'latest' })).toEqual({ name: 'hl7.fhir.r4.core', version: '4.0.1' });
    expect(pinCorePackage({ name: 'hl7.fhir.r5.core' })).toEqual({ name: 'hl7.fhir.r5.core', version: '5.0.0' });
    for (const reference of [{ name: 'hl7.fhir.r4.core', version: '4.0.0' }, { name: IG.name, version: 'latest' }, { name: IG.name }]) {
      expect(pinCorePackage(reference)).toBe(reference);
    }
    const load = vi.fn(async () => syntheticIndex());
    await registrySource({ load })({ name: 'hl7.fhir.r4b.core', version: 'latest' }).load();
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ name: 'hl7.fhir.r4b.core', version: '4.3.0' }));
  });

  it('answers for anything from the registry, through the injected loader', async () => {
    const index = syntheticIndex();
    const load = vi.fn(async () => index);
    const fetch = async () => new Response('');
    const source = registrySource({ registry: 'https://registry.example.org/fhir', fetch, cache: false, load });
    const resolved = source(IG);
    expect(resolved).toMatchObject({ origin: 'registry', remote: true });
    expect(resolved.immediate()).toBeUndefined();
    expect(load).not.toHaveBeenCalled(); // resolving a source requests nothing

    const { signal } = new AbortController();
    const cache = false;
    await expect(resolved.load(signal)).resolves.toBe(index);
    expect(load).toHaveBeenCalledWith({
      name: 'example.synthetic.ig', version: '1.2.3', registry: 'https://registry.example.org/fhir', fetch, cache, signal
    });
  });

  it('reports a failing registry load as a rejection, never as a throw', async () => {
    const source = registrySource({
      load: () => {
        throw new Error('synthetic failure');
      }
    });
    const pending = source(IG).load();
    await expect(pending).rejects.toThrow('synthetic failure');
  });

  it('asks the sources in order and takes the first answer', () => {
    const resolve = createSourceResolver([suppliedSource([syntheticIndex()]), registrySource()]);
    expect(resolve(IG).origin).toBe('added');
    expect(resolve({ name: IG.name, version: '1.0.0' }).origin).toBe('registry');
    expect(resolve({ name: 'example.other', version: '0.0.1' }).origin).toBe('registry');
  });

  it('asks any function of that shape, and fails when every source passes', async () => {
    const index = syntheticIndex();
    const own = reference => (reference.name === IG.name
      ? { origin: 'added', remote: false, immediate: () => undefined, load: async () => index }
      : undefined);
    await expect(createSourceResolver([own, registrySource()])(IG).load()).resolves.toBe(index);

    // The catalog ends its list with the registry, which answers for
    // everything. A list that does not is a mistake of the caller, and the
    // resolver says so instead of handing back nothing.
    let thrown;
    try {
      createSourceResolver([own])({ name: 'example.other', version: '0.0.1' });
    } catch (error) {
      thrown = error;
    }
    expect(isFhirPackageError(thrown, 'unsupported')).toBe(true);
    expect(thrown).toMatchObject({
      message: 'No package source answers for example.other@0.0.1.',
      packageName: 'example.other',
      packageVersion: '0.0.1'
    });
  });
});
