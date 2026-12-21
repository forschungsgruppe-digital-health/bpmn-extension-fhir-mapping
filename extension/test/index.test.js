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
      'addMapping',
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
      'isMappingTarget',
      'isValidMappingId',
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
  });

  it('ships a valid placeholder bpmn-js module for properties-panel', async () => {
    const { default: module } = await import('../src/properties-panel/index.js');
    expect(module.__init__).toEqual([]);
  });

  it('ships the diagram module', async () => {
    const { default: module } = await import('../src/diagram/index.js');
    expect(module.__init__).toEqual([ 'fhirMappingBadgeRenderer', 'fhirMappingCommentVisibility' ]);
  });
});
