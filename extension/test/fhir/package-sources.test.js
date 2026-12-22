import { describe, expect, it, vi } from 'vitest';
import { createFhirPackageIndex, isFhirPackageError } from '../../src/fhir/index.js';
import {
  bundledSource,
  createSourceResolver,
  providedSource,
  registrySource
} from '../../src/fhir/package-sources.js';
import { SYNTHETIC_IG, syntheticIgResources } from './helpers/packages.js';

const syntheticIndex = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
const IG = { name: 'example.synthetic.ig', version: '1.2.3' };
const KINDS = ['resource', 'profile'];

describe('package sources', () => {
  it('answers from a pre-built index of the same name and version only', async () => {
    const index = syntheticIndex();
    const source = providedSource([undefined, index]);
    const resolved = source(IG, KINDS);
    expect(resolved).toMatchObject({ origin: 'added', remote: false });
    expect(resolved.immediate()).toBe(index);
    await expect(resolved.load()).resolves.toBe(index);
    // a reference without a version accepts any version
    expect(source({ name: IG.name }, KINDS).immediate()).toBe(index);
    // an index of another version, or of another package, does not stand in
    expect(source({ name: IG.name, version: '1.0.0' }, KINDS)).toBeUndefined();
    expect(source({ name: 'example.other', version: '1.2.3' }, KINDS)).toBeUndefined();
  });

  it('answers for the FHIR core packages from the bundled indexes', async () => {
    const source = bundledSource();
    const r4 = source({ name: 'hl7.fhir.r4.core', version: '4.0.1' }, KINDS);
    expect(r4).toMatchObject({ origin: 'bundled', remote: false });
    expect(r4.immediate()).toMatchObject({ name: 'hl7.fhir.r4.core', version: '4.0.1' });
    await expect(r4.load()).resolves.toBe(r4.immediate());

    // extensions and the other releases are separate modules: not at hand, but loadable offline
    const withExtensions = source({ name: 'hl7.fhir.r4.core', version: '4.0.1' }, ['resource', 'extension']);
    expect(withExtensions.immediate()).toBeUndefined();
    expect((await withExtensions.load()).definitions.some(definition => definition.kind === 'extension')).toBe(true);
    const r5 = source({ name: 'hl7.fhir.r5.core' }, KINDS);
    expect(r5.immediate()).toBeUndefined();
    await expect(r5.load()).resolves.toMatchObject({ name: 'hl7.fhir.r5.core', version: '5.0.0' });

    expect(source({ name: 'hl7.fhir.r4.core', version: '4.0.0' }, KINDS)).toBeUndefined();
    expect(source(IG, KINDS)).toBeUndefined();
  });

  it('reads "latest" of a core package as the bundled version, but not "latest" of a pre-built index', async () => {
    const bundled = bundledSource();
    const r4 = bundled({ name: 'hl7.fhir.r4.core', version: 'latest' }, KINDS);
    expect(r4).toMatchObject({ origin: 'bundled', remote: false });
    expect(r4.immediate()).toMatchObject({ name: 'hl7.fhir.r4.core', version: '4.0.1' });
    for (const [name, version] of [['hl7.fhir.r4b.core', '4.3.0'], ['hl7.fhir.r5.core', '5.0.0']]) {
      await expect(bundled({ name, version: 'latest' }, KINDS).load()).resolves.toMatchObject({ name, version });
    }
    // "latest" of a package that is not bundled is the registry's to answer …
    expect(bundled({ name: IG.name, version: 'latest' }, KINDS)).toBeUndefined();
    // … and so is "latest" of a pre-built index: it may not be the newest version
    expect(providedSource([syntheticIndex()])({ name: IG.name, version: 'latest' }, KINDS)).toBeUndefined();
    const resolve = createSourceResolver([providedSource([syntheticIndex()]), bundledSource(), registrySource()]);
    expect(resolve({ name: IG.name, version: 'latest' }, KINDS).origin).toBe('registry');
    expect(resolve({ name: 'hl7.fhir.r5.core', version: 'latest' }, KINDS).origin).toBe('bundled');
  });

  it('answers for anything from the registry, through the injected loader', async () => {
    const index = syntheticIndex();
    const load = vi.fn(async () => index);
    const fetch = async () => new Response('');
    const source = registrySource({ registry: 'https://registry.example.org/fhir', fetch, load });
    const resolved = source(IG, KINDS);
    expect(resolved).toMatchObject({ origin: 'registry', remote: true });
    expect(resolved.immediate()).toBeUndefined();
    expect(load).not.toHaveBeenCalled(); // resolving a source requests nothing

    const { signal } = new AbortController();
    await expect(resolved.load(signal)).resolves.toBe(index);
    expect(load).toHaveBeenCalledWith({
      name: 'example.synthetic.ig', version: '1.2.3', registry: 'https://registry.example.org/fhir', fetch, signal
    });
  });

  it('reports a failing registry load as a rejection, never as a throw', async () => {
    const source = registrySource({
      load: () => {
        throw new Error('synthetic failure');
      }
    });
    const pending = source(IG, KINDS).load();
    await expect(pending).rejects.toThrow('synthetic failure');
  });

  it('asks the sources in order and takes the first answer', () => {
    const index = syntheticIndex();
    const resolve = createSourceResolver([providedSource([index]), bundledSource(), registrySource()]);
    expect(resolve(IG, KINDS).origin).toBe('added');
    expect(resolve({ name: 'hl7.fhir.r4b.core', version: '4.3.0' }, KINDS).origin).toBe('bundled');
    expect(resolve({ name: IG.name, version: '1.0.0' }, KINDS).origin).toBe('registry');
    expect(resolve({ name: 'example.other', version: '0.0.1' }, KINDS).origin).toBe('registry');
    // a pre-built index of a core package wins over the bundled one
    const core = { ...index, name: 'hl7.fhir.r4.core', version: '4.0.1' };
    expect(createSourceResolver([providedSource([core]), bundledSource()])({ name: core.name, version: core.version }, KINDS).immediate())
      .toBe(core);
  });

  it('asks any function of that shape, and fails when every source passes', async () => {
    const index = syntheticIndex();
    const cache = reference => (reference.name === IG.name
      ? { origin: 'added', remote: false, immediate: () => undefined, load: async () => index }
      : undefined);
    const resolve = createSourceResolver([cache, bundledSource(), registrySource()]);
    await expect(resolve(IG, KINDS).load()).resolves.toBe(index);
    expect(resolve({ name: 'hl7.fhir.r4.core', version: '4.0.1' }, KINDS).origin).toBe('bundled');

    // The catalog ends its list with the registry, which answers for
    // everything. A list that does not is a mistake of the caller, and the
    // resolver says so instead of handing back nothing.
    let thrown;
    try {
      createSourceResolver([cache])({ name: 'example.other', version: '0.0.1' }, KINDS);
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
