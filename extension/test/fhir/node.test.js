import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildFhirPackageIndexes,
  createFilePackageCache,
  discoverFhirPackages,
  isFhirPackageManifest,
  loadFhirPackageIndexes,
  readFhirPackageDirectory
} from '../../src/fhir/node.js';
import { clearFhirPackageCache, createFhirCatalog, createFhirPackageIndex } from '../../src/fhir/index.js';
import { parseArguments, run, serializeIndexes } from '../../src/cli/generate-fhir-index.js';
import { fhirMappingVitePlugin } from '../../src/vite/plugin.js';
import {
  SYNTHETIC_IG,
  codeSystem,
  fakeRegistry,
  packageEntries,
  structureDefinition,
  syntheticIgResources,
  tgz,
  typeDefinition,
  valueSet
} from './helpers/packages.js';

const roots = [];

function createRoot() {
  const root = mkdtempSync(join(tmpdir(), 'fdh-fhir-node-'));
  roots.push(root);
  return root;
}

function writePackage(directory, manifest, resources = [], extra = {}) {
  mkdirSync(directory, { recursive: true });
  if (manifest) writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest));
  for (const resource of resources) {
    writeFileSync(join(directory, `${resource.resourceType}-${resource.id}.json`), JSON.stringify(resource));
  }
  for (const [file, content] of Object.entries(extra)) {
    mkdirSync(dirname(join(directory, file)), { recursive: true });
    writeFileSync(join(directory, file), content);
  }
}

/** A project with one FHIR IG, one scoped FHIR package and ordinary npm packages. */
function createProject() {
  const root = createRoot();
  const modules = join(root, 'node_modules');
  writePackage(join(modules, 'example.synthetic.ig'), SYNTHETIC_IG, syntheticIgResources(), {
    '.index.json': '{"index-version":2,"files":[]}',
    'example/StructureDefinition-nested.json': JSON.stringify(structureDefinition({ id: 'nested' })),
    'unconventional.json': JSON.stringify(structureDefinition({ id: 'unconventional', name: 'Unconventional' })),
    'damaged.json': '{"resourceType":"StructureDefinition"'
  });
  writePackage(join(modules, '@example', 'scoped-fhir'), {
    name: '@example/scoped-fhir', version: '0.1.0', 'fhir-version-list': ['4.3.0']
  }, [structureDefinition({ id: 'scoped-profile', name: 'ScopedProfile', fhirVersion: '4.3.0' })]);
  writePackage(join(modules, 'ordinary-package'), { name: 'ordinary-package', version: '1.0.0', main: 'index.js' });
  writePackage(join(modules, '.bin'), null);
  writePackage(join(modules, 'broken-package'), null, [], { 'package.json': '{' });
  return root;
}

const REMOTE = 'example.synthetic.remote';
const REMOTE_URL = `https://packages2.fhir.org/packages/${REMOTE}/2.0.0`;
/** A package that only the registry has. */
const remoteTarball = () => tgz(packageEntries(
  { ...SYNTHETIC_IG, name: REMOTE, version: '2.0.0' }, [structureDefinition({ id: 'remote', name: 'RemoteProfile' })]
));

afterEach(() => {
  clearFhirPackageCache();
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('isFhirPackageManifest', () => {
  it.each([
    [{ name: 'a', fhirVersions: ['4.0.1'] }, true],
    [{ name: 'a', 'fhir-version-list': ['4.0.1'] }, true],
    [{ name: 'a', type: 'fhir.ig' }, true],
    [{ name: 'a', type: 'IG' }, true],
    [{ name: 'hl7.fhir.r4.core' }, true],
    [{ name: 'a', type: 'module' }, false],
    [{ name: 'a', type: 'commonjs' }, false],
    [{ fhirVersions: ['4.0.1'] }, false],
    [null, false]
  ])('%j → %s', (manifest, expected) => {
    expect(isFhirPackageManifest(manifest)).toBe(expected);
  });
});

describe('readFhirPackageDirectory', () => {
  it('indexes an installed package like the archive reader does', () => {
    const root = createProject();
    const index = readFhirPackageDirectory(join(root, 'node_modules', 'example.synthetic.ig'));
    const expected = createFhirPackageIndex(SYNTHETIC_IG, [
      ...syntheticIgResources(),
      structureDefinition({ id: 'unconventional', name: 'Unconventional' })
    ]);
    expect(index).toEqual(expected);
    expect(JSON.stringify(index)).not.toMatch(/snapshot|nested/);
  });

  it('reads types, value sets and code systems as well', () => {
    const root = createRoot();
    const resources = [
      typeDefinition('SyntheticThing', [
        { path: 'status', type: [{ code: 'code' }], binding: { strength: 'required', valueSet: 'http://example.org/fhir/ValueSet/status' } }
      ]),
      valueSet('status', { include: [{ system: 'http://example.org/fhir/CodeSystem/status' }] }),
      codeSystem('status', ['open'])
    ];
    writePackage(join(root, 'pkg'), SYNTHETIC_IG, resources);
    const index = readFhirPackageDirectory(join(root, 'pkg'));
    expect(index).toEqual(createFhirPackageIndex(SYNTHETIC_IG, resources));
    expect(index.structures).toHaveLength(1);
    expect(index.valueSets).toHaveLength(1);
  });

  it('reads the FHIR cache layout with a nested package folder and filters kinds', () => {
    const root = createRoot();
    writePackage(join(root, 'example.synthetic.ig#1.2.3', 'package'), SYNTHETIC_IG, syntheticIgResources());
    const index = readFhirPackageDirectory(join(root, 'example.synthetic.ig#1.2.3'), { kinds: ['extension'] });
    expect(index.kinds).toEqual(['extension']);
    expect(index.definitions).toHaveLength(2);
  });

  it('fails without a readable package.json', () => {
    expect(() => readFhirPackageDirectory(createRoot())).toThrow(/package\.json/);
  });
});

describe('discoverFhirPackages / buildFhirPackageIndexes', () => {
  it('finds FHIR packages, including scoped ones, and nothing else', () => {
    const root = createProject();
    expect(discoverFhirPackages({ root }).map(pkg => [pkg.name, pkg.version])).toEqual([
      ['@example/scoped-fhir', '0.1.0'],
      ['example.synthetic.ig', '1.2.3']
    ]);
    expect(discoverFhirPackages({ root, exclude: ['@example/scoped-fhir'] })).toHaveLength(1);
    expect(discoverFhirPackages({ root, packages: ['example.synthetic.ig'] })).toHaveLength(1);
    expect(() => discoverFhirPackages({ root, packages: ['ordinary-package'] })).toThrow(/not installed/);
    expect(discoverFhirPackages({ root: createRoot() })).toEqual([]);
  });

  it('builds indexes a catalog can consume', async () => {
    const indexes = buildFhirPackageIndexes({ root: createProject(), kinds: ['profile'] });
    expect(indexes.map(index => [index.name, index.fhirVersion, index.definitions.length])).toEqual([
      ['@example/scoped-fhir', '4.3.0', 1],
      ['example.synthetic.ig', '4.0.1', 3]
    ]);
    const catalog = createFhirCatalog({ autoLoad: false, indexes });
    expect((await catalog.search({ packages: ['example.synthetic.ig'] })).total).toBe(3);
    // written for R4B: ready for a catalog of that release
    const r4b = createFhirCatalog({ config: { fhirVersion: '4.3.0' }, autoLoad: false, indexes });
    expect((await r4b.search({})).entries.map(entry => entry.name)).toEqual(['ScopedProfile']);
  });
});

describe('createFilePackageCache', () => {
  it('keeps indexes in files and forgives a damaged one', async () => {
    const directory = join(createRoot(), 'cache', 'fhir');
    const cache = createFilePackageCache(directory);
    const index = createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
    const key = '2|https://packages2.fhir.org/packages|example.synthetic.ig|1.2.3';
    await expect(cache.get(key)).resolves.toBeUndefined();
    await cache.set(key, index);
    await expect(cache.get(key)).resolves.toEqual(index);
    // the same package from another registry is another file
    await cache.set(key.replace('packages', 'other'), index);
    const files = readdirSync(directory);
    expect(files).toHaveLength(2);
    expect(files.every(file => /^example\.synthetic\.ig@1\.2\.3-[0-9a-f]{12}\.json$/.test(file))).toBe(true);
    for (const file of files) writeFileSync(join(directory, file), '{');
    await expect(cache.get(key)).resolves.toBeUndefined();
  });

  it('cannot be led out of its directory by a key', async () => {
    const root = createRoot();
    await createFilePackageCache(join(root, 'cache')).set('2|x|../../evil|../1', {});
    expect(readdirSync(root)).toEqual(['cache']);
  });
});

describe('loadFhirPackageIndexes', () => {
  const names = indexes => indexes.map(index => `${index.name}@${index.version}`);

  it('indexes installed packages without any request', async () => {
    const fetch = vi.fn();
    const root = createProject();
    expect(await loadFhirPackageIndexes({ root, fetch })).toEqual(buildFhirPackageIndexes({ root }));
    expect(await loadFhirPackageIndexes({ root, fetch, packages: [] })).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('adds packages from the registry and keeps them in node_modules/.cache', async () => {
    const { fetch, downloads } = fakeRegistry({ [REMOTE_URL]: remoteTarball() });
    vi.stubGlobal('fetch', fetch);
    const root = createProject();
    const options = { root, packages: ['example.synthetic.ig'], fetchPackages: [`${REMOTE}@2.0.0`] };
    expect(names(await loadFhirPackageIndexes(options))).toEqual(['example.synthetic.ig@1.2.3', `${REMOTE}@2.0.0`]);
    const cache = join(root, 'node_modules', '.cache', 'fdh-fhir-packages');
    await vi.waitFor(() => expect(readdirSync(cache).filter(file => file.endsWith('.json'))).toHaveLength(1));

    // the next build
    clearFhirPackageCache();
    const [index] = await loadFhirPackageIndexes({ ...options, packages: [], kinds: ['extension'] });
    expect(downloads).toHaveLength(1);
    expect(index).toMatchObject({ name: REMOTE, kinds: ['extension'], definitions: [] });
  });

  it('reads an installed package of the version asked for from disk, and prefers a fetched other version', async () => {
    const newer = tgz(packageEntries({ ...SYNTHETIC_IG, version: '2.0.0' }, []));
    const { fetch, downloads } = fakeRegistry({ 'https://packages2.fhir.org/packages/example.synthetic.ig/2.0.0': newer });
    const root = createProject();
    expect(names(await loadFhirPackageIndexes({ root, fetch, packages: [], fetchPackages: ['example.synthetic.ig@1.2.3'] })))
      .toEqual(['example.synthetic.ig@1.2.3']);
    expect(downloads).toEqual([]);
    expect(names(await loadFhirPackageIndexes({ root, fetch, fetchPackages: ['example.synthetic.ig@2.0.0'] })))
      .toEqual(['@example/scoped-fhir@0.1.0', 'example.synthetic.ig@2.0.0']);
  });

  it('keeps nothing of an own fetch unless a cache directory is given', async () => {
    const { fetch, downloads } = fakeRegistry({ 'https://registry.example.org/fhir/example.synthetic.remote/2.0.0': remoteTarball() });
    const root = createProject();
    const options = { root, packages: [], fetchPackages: [`${REMOTE}@2.0.0`], fetch, registry: 'https://registry.example.org/fhir' };
    await loadFhirPackageIndexes(options);
    expect(existsSync(join(root, 'node_modules', '.cache'))).toBe(false);
    await loadFhirPackageIndexes({ ...options, cacheDirectory: 'own-cache' });
    await vi.waitFor(() => expect(readdirSync(join(root, 'own-cache')).filter(file => file.endsWith('.json'))).toHaveLength(1));
    await loadFhirPackageIndexes({ ...options, cacheDirectory: 'own-cache' });
    expect(downloads).toHaveLength(2);
  });

  it('fails with a message that says what to do', async () => {
    const load = (fetch, extra) => loadFhirPackageIndexes({ root: createRoot(), fetchPackages: [`${REMOTE}@2.0.0`], fetch, retries: 0, ...extra });
    await expect(load(fakeRegistry({}).fetch)).rejects.toThrow(
      /^Could not fetch the FHIR package example\.synthetic\.remote@2\.0\.0 from https:\/\/packages2\.fhir\.org\/packages: .* Check the package name and the version\.$/
    );
    await expect(load(async () => { throw new TypeError('synthetic'); })).rejects.toThrow(/\(1 attempts?\).*Check the network and proxy settings/);
    await expect(load(() => new Promise(() => {}), { timeout: 10 })).rejects.toThrow(/timed out|in time/);
    for (const reference of [REMOTE, `${REMOTE}@`, '@scope', undefined]) {
      await expect(load(undefined, { fetchPackages: [reference] })).rejects.toThrow(/expected name@version/);
    }
  });
});

describe('fdh-fhir-index', () => {
  it('parses its arguments', () => {
    expect(parseArguments(['--help'])).toEqual({ help: true });
    expect(parseArguments(['--out', '/tmp/x.json', '--root', '/tmp/project', '--package', 'a', '--package', 'b',
      '--exclude-package', 'c', '--kinds', 'profile, extension'])).toEqual({
      root: '/tmp/project', out: '/tmp/x.json', packages: ['a', 'b'], exclude: ['c'], fetchPackages: [], kinds: ['profile', 'extension']
    });
    expect(parseArguments(['--out-dir', '/tmp/x', '--fetch', 'a@1.0.0', '--fetch', 'b@2.0.0', '--registry', 'https://r.example.org',
      '--cache-dir', '/tmp/c', '--retries', '0'])).toMatchObject({
      outDir: '/tmp/x', fetchPackages: ['a@1.0.0', 'b@2.0.0'], registry: 'https://r.example.org', cacheDirectory: '/tmp/c', retries: 0
    });
    expect(() => parseArguments([])).toThrow(/Missing --out/);
    expect(() => parseArguments(['--out'])).toThrow(/Missing value/);
    expect(() => parseArguments(['--out', 'x', '--out-dir', 'y'])).toThrow(/either --out or --out-dir/);
    expect(() => parseArguments(['--out', 'x', '--kinds', 'datatype'])).toThrow(/--kinds/);
    expect(() => parseArguments(['--out', 'x', '--retries', 'many'])).toThrow(/--retries/);
    expect(() => parseArguments(['--out', 'x', '--nope'])).toThrow(/Unknown option/);
    expect(() => parseArguments(['--out', 'x', 'constructor', 'y'])).toThrow(/Unknown option/);
  });

  it('writes JSON or an ES module', async () => {
    const root = createProject();
    const log = [];
    const json = join(root, 'out', 'fhir-packages.json');
    expect(await run(['--root', root, '--out', json, '--package', 'example.synthetic.ig'], { log: line => log.push(line) })).toBe(1);
    const indexes = JSON.parse(readFileSync(json, 'utf8'));
    expect(indexes).toHaveLength(1);
    expect(indexes[0]).toMatchObject({ formatVersion: 2, name: 'example.synthetic.ig' });
    expect(log.join('\n')).toMatch(/example\.synthetic\.ig@1\.2\.3 \(FHIR 4\.0\.1\): 5 definitions, 0 types/);

    const esm = join(root, 'out', 'fhir-packages.mjs');
    expect(await run(['--root', root, '--out', esm, '--kinds', 'profile'], { log: () => {} })).toBe(2);
    const module = await import(/* @vite-ignore */ `${pathToFileURL(esm)}?t=${Date.now()}`);
    expect(module.default.map(index => index.name)).toEqual(['@example/scoped-fhir', 'example.synthetic.ig']);
    expect(serializeIndexes([], 'esm')).toMatch(/^\/\/ Generated by fdh-fhir-index/);
    expect(await run(['--help'], { log: line => log.push(line) })).toBe(0);
    expect(log.at(-1)).toMatch(/Usage:/);
  });

  it('fetches packages and writes a directory of modules that are loaded on demand', async () => {
    const root = createProject();
    const { fetch } = fakeRegistry({ [REMOTE_URL]: remoteTarball() });
    const outDir = join(root, 'src', 'fhir-packages');
    writeFileSync(join(root, 'package.json'), '{"type":"module"}');
    expect(await run(['--root', root, '--out-dir', outDir, '--fetch', `${REMOTE}@2.0.0`], { log: () => {}, fetch })).toBe(3);
    expect(readdirSync(outDir).sort()).toEqual([
      '_example_scoped-fhir-0.1.0.js', 'example.synthetic.ig-1.2.3.js', 'example.synthetic.remote-2.0.0.js', 'index.d.ts', 'index.js'
    ]);
    const { default: references } = await import(/* @vite-ignore */ pathToFileURL(join(outDir, 'index.js')).href);
    expect(references).toMatchObject([
      { name: '@example/scoped-fhir', version: '0.1.0', fhirVersion: '4.3.0' },
      { name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1' },
      { name: REMOTE, version: '2.0.0', fhirVersion: '4.0.1' }
    ]);
    const catalog = createFhirCatalog({ autoLoad: false, indexes: references });
    await catalog.ready();
    expect(catalog.listPackages().map(pkg => pkg.name)).toEqual(['example.synthetic.ig', REMOTE]);
  });
});

describe('fhirMappingVitePlugin', () => {
  const MODULE = 'virtual:fdh-fhir-packages';
  const evaluate = code => import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(code)}`);

  it('serves a list of references and a module for each index', async () => {
    const root = createProject();
    const plugin = fhirMappingVitePlugin({ packages: ['example.synthetic.ig'], kinds: ['profile'] });
    plugin.configResolved({ root });
    expect(plugin.name).toBe('fdh-fhir-packages');
    expect(plugin.resolveId('something-else')).toBeUndefined();
    const id = plugin.resolveId(MODULE);
    expect(id).toBe(`\0${MODULE}`);
    expect(await plugin.load('other')).toBeUndefined();

    const code = await plugin.load(id);
    const { default: references } = await evaluate(code);
    expect(references).toMatchObject([{ name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1' }]);
    expect(code).not.toContain('definitions'); // the content is elsewhere
    const [, specifier] = /import\("([^"]+)"\)/.exec(code);
    const { default: index } = await evaluate(await plugin.load(plugin.resolveId(specifier)));
    expect(index).toMatchObject({ formatVersion: 2, name: 'example.synthetic.ig', kinds: ['profile'] });
    expect(await plugin.load(plugin.resolveId(`${MODULE}/example.absent@1.0.0.js`))).toBeUndefined();
  });

  it('prefers an explicit root', async () => {
    const plugin = fhirMappingVitePlugin({ root: createProject() });
    plugin.configResolved({ root: '/nonexistent' });
    expect(await plugin.load(plugin.resolveId(MODULE))).toContain('example.synthetic.ig');
  });

  it('fetches packages once per build, and again after a failure', async () => {
    let available = false;
    const { fetch, downloads } = fakeRegistry({ [REMOTE_URL]: () => (available ? remoteTarball() : 404) });
    const plugin = fhirMappingVitePlugin({ root: createRoot(), fetchPackages: [`${REMOTE}@2.0.0`], fetch });
    const id = plugin.resolveId(MODULE);
    await expect(plugin.load(id)).rejects.toThrow(/Could not fetch the FHIR package example\.synthetic\.remote@2\.0\.0/);
    available = true;
    await Promise.all([plugin.load(id), plugin.load(id), plugin.load(plugin.resolveId(`${MODULE}/${REMOTE}@2.0.0.js`))]);
    expect(downloads).toHaveLength(2);
    plugin.buildStart(); // a rebuild in watch mode
    await plugin.load(id);
    expect(downloads).toHaveLength(3);
  });

  it('keeps the indexes out of the main chunk of a real build', async () => {
    const { build } = await import('vite');
    const root = createProject();
    writeFileSync(join(root, 'main.js'), `import references from '${MODULE}';\nglobalThis.synthetic = references;\n`);
    const { output } = /** @type {any} */ (await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [fhirMappingVitePlugin()],
      build: { write: false, minify: false, rollupOptions: { input: join(root, 'main.js') } }
    }));
    const chunks = output.filter(item => item.type === 'chunk');
    const entry = chunks.find(chunk => chunk.isEntry);
    expect(entry.code).toContain('example.synthetic.ig');
    expect(entry.code).not.toContain('SyntheticLabObservation');
    expect(entry.dynamicImports).toHaveLength(2);
    expect(chunks.some(chunk => !chunk.isEntry && chunk.code.includes('SyntheticLabObservation'))).toBe(true);
  });
});

describe('fhir/node – review regressions', () => {
  it('finds packages hoisted to a parent node_modules folder; the nearest installation wins', () => {
    const workspace = createProject();
    const app = join(workspace, 'packages', 'app');
    mkdirSync(app, { recursive: true });
    expect(discoverFhirPackages({ root: app }).map(pkg => pkg.name)).toEqual(['@example/scoped-fhir', 'example.synthetic.ig']);
    expect(buildFhirPackageIndexes({ root: app, packages: ['example.synthetic.ig'] })).toHaveLength(1);

    writePackage(join(app, 'node_modules', 'example.synthetic.ig'), { ...SYNTHETIC_IG, version: '9.0.0' });
    expect(discoverFhirPackages({ root: app }).map(pkg => [pkg.name, pkg.version])).toEqual([
      ['@example/scoped-fhir', '0.1.0'],
      ['example.synthetic.ig', '9.0.0']
    ]);
    expect(() => discoverFhirPackages({ root: app, packages: ['example.absent'] })).toThrow(/or a parent node_modules folder: example.absent/);
  });

  it('warns when the Vite plugin or the CLI ends up without any package', async () => {
    const root = createRoot();
    const warnings = [];
    const plugin = fhirMappingVitePlugin({ root });
    const code = await plugin.load.call({ warn: message => warnings.push(message) }, plugin.resolveId('virtual:fdh-fhir-packages'));
    expect(code).toBe('export default [\n\n];\n');
    expect(warnings).toEqual([expect.stringContaining('No FHIR package is installed')]);

    const lines = [];
    expect(await run(['--root', root, '--out', join(root, 'out.json')], { log: line => lines.push(line) })).toBe(0);
    expect(lines.join('\n')).toMatch(/Warning: no FHIR package is installed/);
  });

  it('reads a StructureDefinition whose resourceType comes after a contained resource', () => {
    const root = createRoot();
    const { resourceType, ...rest } = structureDefinition({ id: 'sorted', name: 'Sorted' });
    writePackage(join(root, 'pkg'), SYNTHETIC_IG, [], {
      'StructureDefinition-sorted.json': JSON.stringify({ contained: [{ resourceType: 'ValueSet', id: 'vs' }], ...rest, resourceType })
    });
    expect(readFhirPackageDirectory(join(root, 'pkg')).definitions.map(definition => definition.name)).toEqual(['Sorted']);
  });
});
