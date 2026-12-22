// Seam between the FHIR catalog and the exporter, with the REAL core packages
// (test/fixtures/fhir, no network): the exporter reads the structure of the release from
// `catalog.getReleaseFacts()` and looks profiles up with `catalog.get()`.

import { describe, expect, it } from 'vitest';
import { exportFhir } from '../../src/export/index.js';
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';
import { createModdle } from '../helpers/moddle.js';
import { bpmn } from '../export/helpers.js';

const catalog = createFixtureCatalog({ config: { fhirVersions: [ 'R4', 'R4B', 'R5' ] } });

/** A process with one task per mapping. */
async function parse(mappings) {
  const tasks = mappings.map((mapping, index) => `
    <bpmn:task id="T${index}"><bpmn:extensionElements><fm:mappings>${mapping}</fm:mappings></bpmn:extensionElements></bpmn:task>`);
  const { rootElement } = await createModdle({ withTerminology: true })
    .fromXML(bpmn(`<bpmn:process id="P">${tasks.join('')}</bpmn:process>`));
  return rootElement;
}

describe('FHIR export with the real catalog', () => {
  it.each([ 'R4', 'R4B', 'R5' ])('translates every resource type of %s by the pattern its package states', async (fhirVersion) => {
    const facts = await catalog.getReleaseFacts(fhirVersion);
    const definitions = await parse(facts.resourceTypes.map(type => `<fm:mapping id="m" resourceType="${type}" role="output" />`));
    const { resources: [ plan, ...activityDefinitions ], warnings } = await exportFhir(definitions, { catalog, fhirVersion });

    const patterns = new Map(facts.resourceTypes.map(type => [ type, facts.getType(type).workflowPattern ]));
    const withPattern = pattern => facts.resourceTypes.filter(type => patterns.get(type) === pattern);
    const kinds = facts.getElement('ActivityDefinition.kind').binding.codes;

    // a request becomes an ActivityDefinition; a kind only when the binding has the type
    expect(activityDefinitions).toHaveLength(withPattern('request').length);
    expect(activityDefinitions.map(definition => definition.kind).filter(Boolean).sort())
      .toEqual(withPattern('request').filter(type => kinds.includes(type)));

    // everything else is an output of its action
    const outputs = plan.action.flatMap(action => action.output || []).map(output => (output.requirement || output).type);
    expect(outputs).toEqual(facts.resourceTypes.filter(type => patterns.get(type) !== 'request'));

    // a definition cannot be referenced: no canonical URL is mapped, or the action does not allow the type
    const targets = facts.getElement('PlanDefinition.action.definition[x]').types.find(type => type.code === 'canonical').targets;
    const count = code => warnings.filter(warning => warning.code === code).length;
    expect(count('definition-without-canonical')).toBe(withPattern('definition').filter(type => targets.includes(type)).length);
    expect(count('definition-not-referenceable')).toBe(withPattern('definition').filter(type => !targets.includes(type)).length);
  });

  it('writes a definition an action cannot reference as output, with a warning', async () => {
    // docs/export.md, "Mappings"
    const { resources, warnings } = await exportFhir(await parse([
      '<fm:mapping id="m" resourceType="EventDefinition" role="output"><fm:elementMapping path="EventDefinition.url" value="https://example.invalid/e" /></fm:mapping>'
    ]), { catalog });
    expect(resources[0].action[0].definitionCanonical).toBeUndefined();
    expect(resources[0].action[0].output[0].type).toBe('EventDefinition');
    expect(warnings.map(warning => warning.code)).toEqual([ 'definition-not-referenceable' ]);
  });

  it('resolves the type of a profile-only mapping through the catalog', async () => {
    const profile = 'http://hl7.org/fhir/StructureDefinition/vitalsigns';
    const definitions = await parse([ `<fm:mapping id="fm-map-1" kind="profile" profile="${profile}" role="output" />` ]);
    const { resources, warnings } = await exportFhir(definitions, { catalog });
    expect(warnings).toEqual([]);
    expect(resources[0].action[0].output).toEqual([ { type: 'Observation', profile: [ profile ] } ]);
  });

  it('uses the pattern of the resource type for a profile the catalog does not hold', async () => {
    const profile = 'https://example.invalid/fhir/StructureDefinition/synthetic-referral';
    const definitions = await parse([ `<fm:mapping id="fm-map-1" resourceType="ServiceRequest" kind="profile" profile="${profile}" role="output" />` ]);
    const { resources, warnings } = await exportFhir(definitions, { catalog });
    expect(warnings).toEqual([]);
    expect(resources[1]).toMatchObject({ resourceType: 'ActivityDefinition', kind: 'ServiceRequest', profile });
  });

  it('exports a release that is not active in the catalog', async () => {
    const r4 = createFixtureCatalog();
    expect((await exportFhir(await parse([]), { catalog: r4, fhirVersion: 'R5' })).fhirVersion).toBe('5.0.0');
  });
});
