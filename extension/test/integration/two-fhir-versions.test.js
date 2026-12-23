// The demo's example for several FHIR versions at once, exported once per
// version with the real core packages (test/fixtures/fhir, no network).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportConceptMap, exportFhir } from '../../src/export/index.js';
import { getMappings } from '../../src/index.js';
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';
import { createModdle } from '../helpers/moddle.js';

const xml = readFileSync(new URL('../../../demo/src/examples/two-fhir-versions.bpmn', import.meta.url), 'utf8');
const catalog = createFixtureCatalog({ config: { fhirVersions: [ 'R4', 'R5' ] } });

async function parse() {
  return (await createModdle().fromXML(xml)).rootElement;
}

describe('one element mapped for FHIR R4 and R5', () => {
  it('has mappings for definitions the packages contain', async () => {
    const { flowElements } = (await parse()).rootElements.find(({ $type }) => $type === 'bpmn:Process');
    const mappings = flowElements.flatMap(getMappings);
    expect(mappings).toHaveLength(6);
    for (const { resourceType, fhirVersion } of mappings) {
      const facts = await catalog.getReleaseFacts(fhirVersion);
      expect(facts.resourceTypes, `${resourceType} in ${fhirVersion}`).toContain(resourceType);
    }
  });

  it('has all of them in one ConceptMap, one group per version', async () => {
    const { conceptMap } = await exportConceptMap(await parse());
    expect(conceptMap.group.map(({ targetVersion, element }) =>
      [ targetVersion, element.flatMap(({ target }) => target).length ])).toEqual([ [ '4.0.1', 3 ], [ '5.0.0', 3 ] ]);
  });

  it.each([
    { fhirVersion: '4.0.1', written: 'Task', leftOut: 'fm-map-4' },
    { fhirVersion: '5.0.0', written: 'Transport', leftOut: 'fm-map-3' }
  ])('exports the mappings of $fhirVersion and reports the one without a counterpart', async ({ fhirVersion, written, leftOut }) => {
    const { resources, warnings, fhirVersion: exported } = await exportFhir(await parse(), { catalog, fhirVersion });
    expect(exported).toBe(fhirVersion);

    const text = JSON.stringify(resources);
    for (const type of [ 'Task', 'Transport' ]) {
      expect(text.includes(`"${type}"`), type).toBe(type === written);
    }
    expect(resources.filter(resource => resource.kind === 'ServiceRequest')).toHaveLength(1);

    const reported = warnings.filter(warning => warning.code === 'other-version-not-exported');
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toContain(leftOut);
  });
});
