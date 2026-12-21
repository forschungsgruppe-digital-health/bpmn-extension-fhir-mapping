import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
);

describe('@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping – entry points', () => {
  it('exports the moddle descriptor and the package version', async () => {
    const mod = await import('../src/index.js');
    expect(mod.fhirMappingModdle.name).toBe('FhirMapping');
    expect(mod.fhirMappingModdle.prefix).toBe('fm');
    expect(mod.fhirMappingModdle.uri).toBe(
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
      'SUPPORTED_FHIR_VERSIONS',
      'addMapping',
      'createFhirCatalog',
      'createMappingConfig',
      'createMappingId',
      'exportConceptMap',
      'exportFhir',
      'exportFhirXml',
      'exportFhirXmlFromBpmnXml',
      'fhirMappingModdle',
      'getMapping',
      'getMappings',
      'getMappingsContainer',
      'getMappingsContainers',
      'getUsedMappingIds',
      'hasMappings',
      'isFhirPackageError',
      'isMappingTarget',
      'isValidMappingId',
      'loadFhirPackage',
      'removeMapping',
      'toFhirXml',
      'toMappingData',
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

  it.each(Object.entries(packageJson.exports))('resolves the "%s" export', async (subpath, target) => {
    const file = typeof target === 'string' ? target : target.default;
    const url = new URL(`../${file}`, import.meta.url);
    if (file.endsWith('.js')) {
      await expect(import(url.href)).resolves.toBeDefined();
    } else {
      expect(() => readFileSync(url, 'utf8')).not.toThrow();
    }
    if (typeof target !== 'string') {
      expect(() => readFileSync(new URL(`../${target.types}`, import.meta.url), 'utf8')).not.toThrow();
    }
    // the first import of the properties panel transforms the bpmn.io libraries
  }, 60000);

  it('keeps the main entry point loadable in plain Node.js, without the bundler-only UI libraries', () => {
    const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/from '\.\/(properties-panel|diagram|modeler)\//);
    expect(source).not.toMatch(/FhirMappingServices/);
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
    expect(panel.default.__init__).toEqual([ 'fhirMappingPropertiesProvider' ]);

    const modelerEntry = await import('../src/modeler/index.js');
    expect(Object.keys(modelerEntry).sort()).toEqual([ 'createDefaultFhirMappingModule', 'fhirMappingModdle' ]);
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
      'default',
      'getFhirReleaseLabel',
      'getGeneratedCommentLines',
      'isGeneratedComment'
    ]);
    expect(diagram.default.__init__).toEqual([ 'fhirMappingBadgeRenderer', 'fhirMappingCommentVisibility' ]);
  });
});
