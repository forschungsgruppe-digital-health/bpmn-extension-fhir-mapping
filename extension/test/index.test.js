import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
);

/** The sample of the page "Getting started" that contains a text. */
function readSample(text) {
  const page = readFileSync(new URL('../../docs-site/src/content/docs/getting-started.md', import.meta.url), 'utf8');
  const samples = [ ...page.matchAll(/^```js\n([\s\S]*?)^```/gm) ].map(([ , code ]) => code).filter(code => code.includes(text));
  expect(samples, text).toHaveLength(1);
  return samples[0];
}

describe('@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping – entry points', () => {
  it('exports the moddle descriptor and the package version', async () => {
    const mod = await import('../src/index.js');
    expect(mod.FhirMappingModdleDescriptor.name).toBe('FhirMapping');
    expect(mod.FhirMappingModdleDescriptor.prefix).toBe('fm');
    expect(mod.FhirMappingModdleDescriptor.uri).toBe(
      'https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1'
    );
    expect(mod.version).toBe(packageJson.version);
  });

  it('exports exactly the documented public names', async () => {
    const mod = await import('../src/index.js');
    expect(Object.keys(mod).sort()).toEqual([
      'DEFAULT_MAPPING_CONFIG',
      'FHIR_CORE_PACKAGES',
      'FM_TYPES',
      'FhirMappingCopyModule',
      'FhirMappingModdleDescriptor',
      'SUPPORTED_FHIR_VERSIONS',
      'addMapping',
      'createFhirCatalog',
      'createMappingConfig',
      'createMappingId',
      'exportConceptMap',
      'exportFhir',
      'exportFhirXml',
      'exportFhirXmlFromBpmnXml',
      'getConceptMaps',
      'getMapping',
      'getMappings',
      'getUsedMappingIds',
      'hasMappingRole',
      'hasMappings',
      'isFhirPackageError',
      'isMappingTarget',
      'isValidMappingId',
      'loadFhirPackage',
      'removeMapping',
      'toFhirXml',
      'updateMapping',
      'version'
    ]);
  });

  it('declares every runtime export in the TypeScript declarations', async () => {
    const mod = await import('../src/index.js');
    const declarations = readFileSync(new URL('../src/types.d.ts', import.meta.url), 'utf8');
    for (const name of Object.keys(mod)) {
      expect(declarations, name).toMatch(new RegExp(`export declare (?:const|function) ${name}\\b`));
    }
  });

  it('declares no runtime dependencies and stays ESM-only', () => {
    expect(packageJson.dependencies).toBeUndefined();
    expect(packageJson.type).toBe('module');
  });

  it('names every peer under devDependencies as well', () => {
    const { peerDependencies, devDependencies = {} } = packageJson;
    const missing = Object.keys(peerDependencies).filter(name => !devDependencies[name]);
    expect(missing, 'Name these peers under "devDependencies" too. With legacy-peer-deps (.npmrc) npm ignores a '
      + 'package that is only a peer, so the command Dependabot updates it with fails').toEqual([]);
  });

  it.each(Object.entries(packageJson.exports))('resolves the "%s" export', async (subpath, target) => {
    const file = typeof target === 'string' ? target : target.default;
    if (file === undefined) {
      // a types-only subpath, such as the ambient declarations of the Vite plugin
      expect(Object.keys(target)).toEqual([ 'types' ]);
    } else if (file.endsWith('.js')) {
      // every JavaScript entry point comes with declarations
      expect(typeof target, `"${subpath}" needs a "types" condition`).toBe('object');
      expect(Object.keys(target)[0], '"types" must be the first condition').toBe('types');
      await expect(import(new URL(`../${file}`, import.meta.url).href)).resolves.toBeDefined();
    } else {
      expect(() => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).not.toThrow();
    }
    if (typeof target !== 'string') {
      expect(() => readFileSync(new URL(`../${target.types}`, import.meta.url), 'utf8')).not.toThrow();
    }
    // the first import of the properties panel transforms the bpmn.io libraries
  }, 60000);

  it.each([ './export', './properties-panel', './diagram' ])('declares every runtime export of "%s"', async subpath => {
    const target = packageJson.exports[subpath];
    const mod = await import(new URL(`../${target.default}`, import.meta.url).href);
    const declarations = readFileSync(new URL(`../${target.types}`, import.meta.url), 'utf8');
    for (const name of Object.keys(mod)) {
      const pattern = name === 'default'
        ? /export default \w+;/
        : new RegExp(`export declare (?:const|function) ${name}\\b|^  ${name},?$`, 'm');
      expect(declarations, name).toMatch(pattern);
    }
  }, 60000);

  it('compiles every published declaration file with skipLibCheck: false', () => {
    const source = fileURLToPath(new URL('../src/', import.meta.url));
    const files = readdirSync(source, { recursive: true }).map(String)
      .filter(name => name.endsWith('.d.ts')).map(name => join(source, name));
    for (const target of Object.values(packageJson.exports)) {
      const types = typeof target === 'string' ? target : target.types;
      if (types.endsWith('.d.ts')) expect(files).toContain(fileURLToPath(new URL(`../${types}`, import.meta.url)));
    }
    for (const [ module, moduleResolution ] of [ [ 'esnext', 'bundler' ], [ 'nodenext', 'nodenext' ] ]) {
      const result = spawnSync(process.execPath, [
        fileURLToPath(new URL('../../node_modules/typescript/bin/tsc', import.meta.url)),
        '--noEmit', '--strict', '--skipLibCheck', 'false', '--target', 'es2022',
        '--module', module, '--moduleResolution', moduleResolution, ...files
      ], { cwd: tmpdir(), encoding: 'utf8' });
      expect(result.stdout + result.stderr, moduleResolution).toBe('');
      expect(result.status, moduleResolution).toBe(0);
    }
  }, 120000);

  it('type-checks a strict TypeScript consumer of every subpath and samples of the documentation', () => {
    const directory = mkdtempSync(join(tmpdir(), 'fdh-fhir-types-'));
    try {
      const scope = join(directory, 'node_modules', '@forschungsgruppe-digital-health');
      mkdirSync(scope, { recursive: true });
      symlinkSync(fileURLToPath(new URL('..', import.meta.url)), join(scope, 'bpmn-extension-fhir-mapping'), 'dir');
      const name = packageJson.name;
      writeFileSync(join(directory, 'consumer.ts'), `/// <reference types="${name}/vite/client" />
import { exportFhirXml, EXPORT_EXTENSION_URLS, toFhirId, type ExportWarning, type ExportWarningCode } from '${name}/export';
import { createFhirCatalog, getFhirReleaseLabel } from '${name}/fhir';
import { addMapping, exportConceptMap, getMappings, type FhirMappingData } from '${name}';
import { createDefaultFhirMappingModule, type FhirMappingServices } from '${name}/modeler';
import panelModule, { createFhirMappingModule, createFhirMappingServices, FHIR_MAPPING_ERROR_EVENT, getTerminologyAnnotations } from '${name}/properties-panel';
import diagramModule, { createFhirMappingDiagramModule, isGeneratedComment, COMMENTS_CHANGED_EVENT } from '${name}/diagram';
import { fhirMappingVitePlugin } from '${name}/vite';
import indexes from 'virtual:fdh-fhir-packages';

const release: string | undefined = getFhirReleaseLabel('4.0.1');
const id: string = toFhirId(EXPORT_EXTENSION_URLS.elementId);
const code: ExportWarningCode = 'loop-not-exported';
const isLoop = (warning: ExportWarning): boolean => warning.code === code;
// @ts-expect-error the export has no such code
const misspelt: ExportWarningCode = 'loops-not-exported';
const services: FhirMappingServices = createFhirMappingServices({ createCatalog: config => createFhirCatalog({ config }) });
const failed: Promise<string[]> = services.setFhirVersions(['R4', 'R5'])
  .then(({ packages }) => packages.filter(({ status }) => status === 'failed').map(pkg => pkg.name));
const context = { moddle: {} as any, modeling: {} as any };
const one: FhirMappingData = addMapping({} as any, { resourceType: 'Task', role: 'output' }, context);
const several: FhirMappingData[] = addMapping({} as any, [{ resourceType: 'Task' }], context);
const ids: string[] = [addMapping({} as any, { resourceType: 'Task' }, context).id,
  ...addMapping({} as any, [{ resourceType: 'Task' }], context).map(mapping => mapping.id)];
// @ts-expect-error a mapping from a file can lack an id
const stored: string[] = getMappings({} as any).map(mapping => mapping.id);
const names: string[] = indexes.map(index => index.name).concat(panelModule.__init__, diagramModule.__init__);
const annotations: Array<{ id: string; text: string }> = getTerminologyAnnotations(undefined);
const generated: boolean = isGeneratedComment({ $type: 'bpmn:TextAnnotation' });
export const used = [isLoop, misspelt, failed, one, several, ids, stored, createDefaultFhirMappingModule({ fhirVersions: ['R4', 'R5'] }), release, id, services.config.fhirVersion, names, annotations, generated, createFhirMappingModule(), createFhirMappingDiagramModule({ showBadges: false }),
  FHIR_MAPPING_ERROR_EVENT, COMMENTS_CHANGED_EVENT, fhirMappingVitePlugin(),
  exportConceptMap({ $type: 'bpmn:Definitions' }).then(({ xml }) => xml.length),
  exportFhirXml({ $type: 'bpmn:Definitions' }, { catalog: createFhirCatalog(), fhirVersion: 'R4' })];
`);
      writeFileSync(join(directory, 'compose.ts'), readSample('createFhirCatalog({ config })'));
      writeFileSync(join(directory, 'edit.ts'), `declare const modeler: any;\n${readSample('updateMapping(element')}`);
      for (const moduleResolution of [ 'bundler', 'nodenext' ]) {
        const result = spawnSync(process.execPath, [
          fileURLToPath(new URL('../../node_modules/typescript/bin/tsc', import.meta.url)),
          '--noEmit', '--strict', '--skipLibCheck', '--target', 'es2022',
          '--module', moduleResolution === 'bundler' ? 'esnext' : 'nodenext',
          '--moduleResolution', moduleResolution, '--types', 'node',
          '--typeRoots', fileURLToPath(new URL('../../node_modules/@types', import.meta.url)),
          'consumer.ts', 'compose.ts', 'edit.ts'
        ], { cwd: directory, encoding: 'utf8' });
        expect(result.stdout + result.stderr, moduleResolution).toBe('');
        expect(result.status, moduleResolution).toBe(0);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 120000);

  it('keeps the main entry point loadable in plain Node.js, without the bundler-only UI libraries', () => {
    const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/from '\.\/(properties-panel|diagram|modeler)\//);
    expect(source).not.toMatch(/FhirMappingServices/);
  });

  it('keeps the services free of the user interface', () => {
    const directory = new URL('../src/services/', import.meta.url);
    for (const file of readdirSync(directory).filter(name => name.endsWith('.js'))) {
      expect(readFileSync(new URL(file, directory), 'utf8'), file)
        .not.toMatch(/from '(\.\.\/(properties-panel|diagram|modeler)\/|bpmn-js|diagram-js|@bpmn-io\/)/);
    }
  });

  it('exports the bpmn-js modules from the properties-panel, modeler and diagram subpaths', async () => {
    const panel = await import('../src/properties-panel/index.js');
    expect(Object.keys(panel).sort()).toEqual([
      'DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG',
      'FHIR_MAPPING_ENTRY_ID',
      'FHIR_MAPPING_ERROR_EVENT',
      'FHIR_MAPPING_GROUP_ID',
      'FHIR_MAPPING_PACKAGES_CHANGED_EVENT',
      'FHIR_MAPPING_PACKAGES_ENTRY_ID',
      'FHIR_MAPPING_PACKAGE_LOADED_EVENT',
      'FHIR_MAPPING_PROCESS_ENTRY_ID',
      'FHIR_MAPPING_SEARCH_ENTRY_ID',
      'SHOW_AS_COMMENT_ENTRY_ID',
      'SHOW_BADGES_ENTRY_ID',
      'createFhirMappingModule',
      'createFhirMappingPropertiesPanelModule',
      'createFhirMappingServices',
      'default',
      'getTerminologyAnnotations',
      'resolveFhirMappingPropertiesConfig'
    ]);
    expect(panel.default.__init__).toEqual([ 'fhirMappingPropertiesProvider', 'fhirMappingFindings' ]);

    const modelerEntry = await import('../src/modeler/index.js');
    expect(Object.keys(modelerEntry).sort()).toEqual([ 'FhirMappingModdleDescriptor', 'createDefaultFhirMappingModule' ]);
    const main = await import('../src/index.js');
    // The composition root needs a bundler; the main entry point must not pull it in.
    expect(main.createDefaultFhirMappingModule).toBeUndefined();
    const declarations = readFileSync(new URL('../src/modeler/index.d.ts', import.meta.url), 'utf8');
    for (const name of Object.keys(modelerEntry)) {
      expect(declarations, name).toMatch(new RegExp(`export declare (?:const|function) ${name}\\b`));
    }

    const diagram = await import('../src/diagram/index.js');
    expect(Object.keys(diagram).sort()).toEqual([
      'BADGES_CHANGED_EVENT',
      'COMMENTS_CHANGED_EVENT',
      'GENERATED_COMMENT_TYPE',
      'createFhirMappingDiagramModule',
      'default',
      'getGeneratedCommentLines',
      'isGeneratedComment'
    ]);
    expect(diagram.default.__init__).toEqual([ 'fhirMappingBadgeRenderer', 'fhirMappingCommentVisibility' ]);
  });
});
