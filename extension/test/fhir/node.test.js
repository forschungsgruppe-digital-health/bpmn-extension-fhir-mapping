import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFhirPackageIndexes,
  discoverFhirPackages,
  isFhirPackageManifest,
  readFhirPackageDirectory
} from '../../src/fhir/node.js';
import { createFhirCatalog, createFhirPackageIndex } from '../../src/fhir/index.js';
import { parseArguments, run, serializeIndexes } from '../../src/cli/generate-fhir-index.js';
import { fhirMappingVitePlugin } from '../../src/vite/plugin.js';
import { SYNTHETIC_IG, structureDefinition, syntheticIgResources } from './helpers/packages.js';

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

afterEach(() => {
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
    const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] }, indexes });
    expect((await catalog.search({ kinds: ['profile'], packages: ['example.synthetic.ig'] })).total).toBe(3);
    expect((await catalog.search({ fhirVersion: 'R4B' })).entries.map(entry => entry.name)).toEqual(['ScopedProfile']);
  });
});

describe('fdh-fhir-index', () => {
  it('parses its arguments', () => {
    expect(parseArguments(['--help'])).toEqual({ help: true });
    expect(parseArguments(['--out', '/tmp/x.json', '--root', '/tmp/project', '--package', 'a', '--package', 'b',
      '--exclude-package', 'c', '--kinds', 'profile, extension'])).toEqual({
      root: '/tmp/project', out: '/tmp/x.json', packages: ['a', 'b'], exclude: ['c'], kinds: ['profile', 'extension']
    });
    expect(() => parseArguments([])).toThrow(/Missing --out/);
    expect(() => parseArguments(['--out'])).toThrow(/Missing value/);
    expect(() => parseArguments(['--out', 'x', '--kinds', 'datatype'])).toThrow(/--kinds/);
    expect(() => parseArguments(['--out', 'x', '--nope'])).toThrow(/Unknown option/);
  });

  it('writes JSON or an ES module', async () => {
    const root = createProject();
    const log = [];
    const json = join(root, 'out', 'fhir-packages.json');
    expect(run(['--root', root, '--out', json, '--package', 'example.synthetic.ig'], { log: line => log.push(line) })).toBe(1);
    const indexes = JSON.parse(readFileSync(json, 'utf8'));
    expect(indexes).toHaveLength(1);
    expect(indexes[0]).toMatchObject({ formatVersion: 1, name: 'example.synthetic.ig' });
    expect(log.join('\n')).toMatch(/example\.synthetic\.ig@1\.2\.3 \(FHIR 4\.0\.1\): 5 definitions/);

    const esm = join(root, 'out', 'fhir-packages.mjs');
    expect(run(['--root', root, '--out', esm, '--kinds', 'profile'], { log: () => {} })).toBe(2);
    const module = await import(`${esm}?t=${Date.now()}`);
    expect(module.default.map(index => index.name)).toEqual(['@example/scoped-fhir', 'example.synthetic.ig']);
    expect(serializeIndexes([], 'esm')).toMatch(/^\/\/ Generated by fdh-fhir-index/);
    expect(run(['--help'], { log: line => log.push(line) })).toBe(0);
    expect(log.at(-1)).toMatch(/Usage:/);
  });
});

describe('fhirMappingVitePlugin', () => {
  it('serves the package indexes as a virtual module', async () => {
    const root = createProject();
    const plugin = fhirMappingVitePlugin({ packages: ['example.synthetic.ig'], kinds: ['profile'] });
    plugin.configResolved({ root });
    expect(plugin.name).toBe('fdh-fhir-packages');
    expect(plugin.resolveId('something-else')).toBeUndefined();
    const id = plugin.resolveId('virtual:fdh-fhir-packages');
    expect(id).toBe('\0virtual:fdh-fhir-packages');
    expect(plugin.load('other')).toBeUndefined();
    const code = plugin.load(id);
    const indexes = JSON.parse(code.replace(/^export default /, '').replace(/;\n$/, ''));
    expect(indexes.map(index => [index.name, index.kinds])).toEqual([['example.synthetic.ig', ['profile']]]);
  });

  it('prefers an explicit root', () => {
    const plugin = fhirMappingVitePlugin({ root: createProject() });
    plugin.configResolved({ root: '/nonexistent' });
    expect(plugin.load(plugin.resolveId('virtual:fdh-fhir-packages'))).toContain('example.synthetic.ig');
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

  it('warns when the Vite plugin or the CLI ends up without any package', () => {
    const root = createRoot();
    const warnings = [];
    const plugin = fhirMappingVitePlugin({ root });
    const code = plugin.load.call({ warn: message => warnings.push(message) }, plugin.resolveId('virtual:fdh-fhir-packages'));
    expect(code).toBe('export default [];\n');
    expect(warnings).toEqual([expect.stringContaining('No FHIR package is installed')]);

    const lines = [];
    expect(run(['--root', root, '--out', join(root, 'out.json')], { log: line => lines.push(line) })).toBe(0);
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
