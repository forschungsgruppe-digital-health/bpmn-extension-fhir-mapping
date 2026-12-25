import { describe, expect, it, vi } from 'vitest';
import { createMappingConfig } from '../../src/config/mapping-config.js';
import { createFhirPackageIndex, getFhirPackageUrl, loadFhirPackage } from '../../src/fhir/index.js';
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';

const NAME = 'example.synthetic.ig';
const REGISTRY = 'https://registry.example.invalid/fhir';

/** What a call answers: its result, or the error it throws. */
async function outcome(call) {
  try {
    return { result: await call() };
  } catch (error) {
    return { error };
  }
}

// The configuration, the catalog and the registry client take package references and
// registry URLs from the host, and read them in the same way.
describe('package references and registry URLs', () => {
  /** A `fetch` that knows no package. */
  const createFetch = () => vi.fn(async () => new Response('', { status: 404 }));

  it.each([
    [{ name: NAME, version: '1.2.3' }],
    [{ name: NAME, version: ' 1.2.3 ' }],
    [`${NAME}@1.2.3`],
    [`${NAME}@ 1.2.3 `]
  ])('reads %j as the same package in the configuration and in loadPackage()', async reference => {
    expect(createMappingConfig({ packages: [reference] }).packages).toContainEqual({ name: NAME, version: '1.2.3' });
    await expect(createFixtureCatalog({ fetch: createFetch() }).loadPackage(reference))
      .rejects.toMatchObject({ kind: 'not-found', packageName: NAME, packageVersion: '1.2.3' });
  });

  it.each(['', '  '])('refuses the blank version "%s" everywhere', async version => {
    expect(() => createMappingConfig({ packages: [{ name: NAME, version }] })).toThrow(TypeError);
    expect(() => createMappingConfig({ packages: [`${NAME}@${version}`] })).toThrow(TypeError);
    for (const reference of [{ name: NAME, version }, `${NAME}@${version}`]) {
      await expect(createFixtureCatalog().loadPackage(reference)).rejects.toMatchObject({ kind: 'argument' });
    }
    await expect(loadFhirPackage({ name: NAME, version })).rejects.toMatchObject({ kind: 'argument' });
  });

  it.each(['1 0', '^1.2.3', '../1.2.3', '*'])('never asks a registry for the version "%s", which a supplied index may have', async version => {
    const fetch = createFetch();
    const config = { packages: [{ name: NAME, version }] };
    expect(() => getFhirPackageUrl(NAME, version, REGISTRY)).toThrow(expect.objectContaining({ kind: 'argument' }));
    await expect(loadFhirPackage({ name: NAME, version, fetch })).rejects.toMatchObject({ kind: 'argument' });
    await expect(createFixtureCatalog({ fetch }).loadPackage({ name: NAME, version })).rejects.toMatchObject({ kind: 'argument' });

    const missing = createFixtureCatalog({ config, fetch });
    await missing.ready();
    expect(missing.getLoadErrors()).toMatchObject([{ package: { name: NAME, version }, error: { kind: 'argument' } }]);
    expect(fetch).not.toHaveBeenCalled();

    const index = createFhirPackageIndex({ name: NAME, version, fhirVersions: ['4.0.1'] }, []);
    const supplied = createFixtureCatalog({ config, indexes: [index], fetch });
    await supplied.ready();
    expect(supplied.getLoadErrors()).toEqual([]);
    expect(supplied.listPackages()).toContainEqual(expect.objectContaining({ name: NAME, version }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['https://registry.example.invalid/fhir', REGISTRY],
    [' https://registry.example.invalid/fhir// ', REGISTRY],
    ['HTTPS://Registry.Example.invalid', 'https://registry.example.invalid'],
    ['registry.example.invalid', undefined],
    ['ftp://registry.example.invalid', undefined],
    ['https://user:secret@registry.example.invalid', undefined],
    ['https://registry.example.invalid/fhir?a=1', undefined],
    ['https://registry.example.invalid/fhir?', undefined],
    ['https://registry.example.invalid/fhir#', undefined],
    ['', undefined]
  ])('takes the registry "%s" for what it is everywhere', async (registry, base) => {
    const config = await outcome(() => createMappingConfig({ registry }).registry);
    const url = await outcome(() => getFhirPackageUrl(NAME, '1.2.3', registry));
    if (base) {
      expect(config.result).toBe(base);
      expect(url.result).toBe(`${base}/${NAME}/1.2.3`);
    } else {
      expect(config.error).toBeInstanceOf(TypeError);
      expect(url.error).toMatchObject({ name: 'FhirPackageError', kind: 'argument' });
      expect(url.error.message).toBe(config.error.message);
    }
  });
});
