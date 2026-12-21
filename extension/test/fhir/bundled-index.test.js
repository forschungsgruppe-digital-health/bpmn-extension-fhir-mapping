/**
 * Offline consistency of the committed index files. The drift check against
 * the published packages (`npm run fhir:index:check`) needs the tarballs and is
 * not part of `npm run verify`; this test guards everything that can be checked
 * without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FHIR_RELEASES,
  classifyResourceType,
  hasBundledFhirIndex,
  isFhirPackageIndex,
  loadBundledFhirIndex
} from '../../src/fhir/index.js';
import { serializeIndex } from '../../../tools/generate-fhir-index.mjs';

const dataDir = new URL('../../src/fhir/index-data/', import.meta.url);
const read = name => readFileSync(new URL(name, dataDir), 'utf8');

const EXPECTED = {
  '4.0.1': { resource: 146, profile: 43, extension: 396 },
  '4.3.0': { resource: 141, profile: 40, extension: 398 },
  '5.0.0': { resource: 158, profile: 63, extension: 0 }
};

function count(index) {
  const counts = { resource: 0, profile: 0, extension: 0 };
  for (const definition of index.definitions) counts[definition.kind] += 1;
  return counts;
}

describe('bundled FHIR core indexes', () => {
  it('ships exactly the expected files', () => {
    expect(readdirSync(dataDir).sort()).toEqual([
      'hl7.fhir.r4.core.extensions.json',
      'hl7.fhir.r4.core.json',
      'hl7.fhir.r4b.core.extensions.json',
      'hl7.fhir.r4b.core.json',
      'hl7.fhir.r5.core.json'
    ]);
  });

  it.each(readdirSync(dataDir).sort())('%s is in the generator\'s canonical form', fileName => {
    const text = read(fileName);
    const index = JSON.parse(text);
    expect(isFhirPackageIndex(index)).toBe(true);
    expect(serializeIndex(index)).toBe(text);
    const urls = index.definitions.map(definition => definition.url);
    expect(urls).toEqual([...new Set(urls)].sort());
    expect(index.definitions.every(definition => index.kinds.includes(definition.kind))).toBe(true);
    expect(text).not.toMatch(/"snapshot"|"differential"/);
  });

  it.each(FHIR_RELEASES.map(release => [release.release, release]))('%s: package, counts and classification', async (_label, release) => {
    expect(hasBundledFhirIndex(release.fhirVersion)).toBe(true);
    expect(hasBundledFhirIndex({ name: release.corePackage, version: release.fhirVersion })).toBe(true);

    const main = await loadBundledFhirIndex(release.fhirVersion);
    expect(main).toMatchObject({ name: release.corePackage, version: release.fhirVersion, fhirVersion: release.fhirVersion });
    expect(main.kinds).toEqual(['resource', 'profile']);

    const all = await loadBundledFhirIndex(release.release, { kinds: ['resource', 'profile', 'extension'] });
    expect(count(all)).toEqual(EXPECTED[release.fhirVersion]);

    for (const definition of all.definitions) {
      expect(definition.name && definition.type && definition.url, definition.url).toBeTruthy();
      if (definition.description) expect(definition.description.length).toBeLessThanOrEqual(240);
      if (definition.kind === 'extension') expect(definition.type).toBe('Extension');
    }
    // every resource type gets a level, from its module or from the documented fallback
    const sources = { module: 0, 'category-fallback': 0 };
    for (const definition of all.definitions.filter(candidate => candidate.kind === 'resource')) {
      const classification = classifyResourceType(definition.type, release.fhirVersion, { category: definition.category });
      expect(classification.level, definition.type).toBeGreaterThanOrEqual(1);
      sources[classification.levelSource] += 1;
    }
    expect(sources.module).toBeGreaterThan(sources['category-fallback'] * 2);
  });

  it('records the workflow patterns of the Workflow module', async () => {
    const r4 = await loadBundledFhirIndex('4.0.1');
    const patterns = Object.fromEntries(r4.definitions
      .filter(definition => definition.kind === 'resource')
      .map(definition => [definition.type, definition.workflowPatterns || []]));
    expect(patterns.Task).toEqual(['request', 'event']);
    expect(patterns.ServiceRequest).toEqual(['request']);
    expect(patterns.Observation).toEqual(['event']);
    expect(patterns.PlanDefinition).toEqual(['definition']);
    expect(patterns.MeasureReport).toEqual(['event']); // workflow.html override
    expect(patterns.Patient).toEqual([]);
    expect(patterns.CodeSystem).toEqual([]); // declares the mapping but maps no root element
    const counts = { definition: 0, request: 0, event: 0 };
    for (const list of Object.values(patterns)) for (const pattern of list) counts[pattern] += 1;
    expect(counts).toEqual({ definition: 12, request: 17, event: 38 });
  });

  it('returns undefined for a package without a bundled index', async () => {
    expect(hasBundledFhirIndex('3.0.2')).toBe(false);
    expect(hasBundledFhirIndex({ name: 'hl7.fhir.r4.core', version: '4.0.0' })).toBe(false);
    expect(hasBundledFhirIndex({ name: 'hl7.fhir.r4.core' })).toBe(true);
    expect(await loadBundledFhirIndex({ name: 'example.synthetic.ig', version: '1.0.0' })).toBeUndefined();
  });

  it('keeps non-default releases and extensions behind dynamic imports', () => {
    const source = readFileSync(new URL('../../src/fhir/bundled-index.js', import.meta.url), 'utf8');
    const staticImports = [...source.matchAll(/^import .* from '(\.\/index-data\/[^']+)'/gm)].map(match => match[1]);
    expect(staticImports).toEqual(['./index-data/hl7.fhir.r4.core.json']);
    // Through JavaScript modules, never a dynamic import of a JSON file: that
    // needs an import attribute, which Vite's dev server leaves in place while
    // serving the JSON as JavaScript, and the browser rejects the mismatch.
    expect(source).not.toMatch(/import\([^)]*\.json/);
    const chunks = [...source.matchAll(/import\('\.\/index-chunks\/([^']+)\.js'\)/g)].map(match => match[1]);
    expect(chunks.sort()).toEqual(
      readdirSync(dataDir).map(name => name.replace(/\.json$/, '')).filter(name => name !== 'hl7.fhir.r4.core').sort()
    );
    for (const chunk of chunks) {
      const wrapper = readFileSync(new URL(`../../src/fhir/index-chunks/${chunk}.js`, import.meta.url), 'utf8');
      expect(wrapper).toContain(`import index from '../index-data/${chunk}.json' with { type: 'json' };`);
    }
  });
});
