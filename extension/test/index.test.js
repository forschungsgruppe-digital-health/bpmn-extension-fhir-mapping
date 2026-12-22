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

  it.each(['properties-panel', 'diagram'])('ships a valid placeholder bpmn-js module for %s', async (name) => {
    const { default: module } = await import(`../src/${name}/index.js`);
    expect(module.__init__).toEqual([]);
  });
});
