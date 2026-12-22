// Seam between the FHIR catalog and the exporter, with the REAL core packages
// (test/fixtures/fhir, no network): the exporter reads the structure of the release from
// `catalog.getReleaseFacts()` and looks profiles up with `catalog.get()`.

import { describe, expect, it } from 'vitest';
import { exportConceptMap, exportFhir, exportFhirXml } from '../../src/export/index.js';
import { createFhirPackageIndex } from '../../src/fhir/index.js';
import { structureDefinition, typeDefinition } from '../fhir/helpers/packages.js';
import { createFixtureCatalog, readCoreIndex } from '../helpers/fhir-fixtures.js';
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

describe('FHIR export of types from other packages', () => {
  // A package that defines resource types of its own, as FHIR allows for additional resources.
  const vet = createFhirPackageIndex({ name: 'example.vet', version: '1.0.0', fhirVersions: [ '4.0.1' ] }, [
    typeDefinition('VetVisit', [ { path: 'id' }, { path: 'note' } ], { workflow: 'Event' }),
    typeDefinition('VetOrder', [ { path: 'id' } ], { workflow: 'Request' }),
    typeDefinition('VetRitual', [], { snapshot: undefined }),
    structureDefinition({ id: 'horse-visit', name: 'HorseVisit', type: 'VetVisit' })
  ]);
  const withVet = createFixtureCatalog({ config: { fhirVersions: [ 'R4', 'R5' ] }, indexes: [ vet ] });
  const mapping = (id, attributes, version = '4.0.1') => `<fm:mapping id="${id}" ${attributes} fhirVersion="${version}" />`;
  const all = [
    mapping('visit', 'resourceType="VetVisit" role="output"'),
    mapping('read', 'resourceType="VetVisit" role="input"'),
    mapping('order', 'resourceType="VetOrder" role="output"'),
    mapping('ritual', 'resourceType="VetRitual" role="output"'),
    mapping('horse', 'profile="http://example.org/fhir/StructureDefinition/horse-visit" kind="profile" role="output"')
  ];

  it('exports them by the pattern their package states, with a warning', async () => {
    const { resources: [ plan, order ], warnings } = await exportFhir(await parse(all), { catalog: withVet });
    const slots = plan.action.map(({ input, output }) => ({ input, output }));
    expect(slots).toEqual([
      { output: [ { type: 'VetVisit' } ] },
      { input: [ { type: 'VetVisit' } ] },
      {},
      { output: [ { type: 'VetRitual' } ] },
      { output: [ { type: 'VetVisit', profile: [ 'http://example.org/fhir/StructureDefinition/horse-visit' ] } ] }
    ]);
    expect(order).toMatchObject({ resourceType: 'ActivityDefinition' });
    expect(warnings.map(({ code, elementId }) => `${code} ${elementId}`)).toEqual([
      ...[ 0, 1, 2, 3, 4 ].map(index => `type-not-in-core-package T${index}`),
      'activity-kind-not-allowed T2'
    ]);
    expect(warnings[0].message).toContain('another loaded package does');
    expect((await exportFhirXml(await parse(all), { catalog: withVet })).xml).toContain('<type value="VetVisit"/>');
  });

  it('lists them in the ConceptMap', async () => {
    const { conceptMap } = await exportConceptMap(await parse([ ...all, mapping('o', 'resourceType="Observation"') ]), { catalog: withVet });
    const targets = conceptMap.group.map(({ target, element }) => [ target, element[0].target.map(({ code }) => code) ]);
    expect(targets).toContainEqual([ undefined, [ 'VetOrder', 'VetRitual', 'VetVisit' ] ]);
    expect(targets).toContainEqual([ 'http://hl7.org/fhir/resource-types', [ 'Observation' ] ]);
  });

  it('leaves them out where they stand in for another release', async () => {
    const { resources: [ plan ], warnings } = await exportFhir(await parse(all.slice(0, 1)), { catalog: withVet, fhirVersion: 'R5' });
    expect(plan.action[0].output).toBeUndefined();
    expect(warnings.map(({ code }) => code)).toEqual([ 'experimental-fhir-release', 'type-not-in-release' ]);
  });

  it('goes on when the catalog cannot say what a type is', async () => {
    const failing = { ...withVet, getTypeFacts: async () => { throw new Error('synthetic failure'); } };
    const { resources: [ plan ], warnings } = await exportFhir(await parse(all.slice(0, 1)), { catalog: failing });
    expect(plan.action[0].output).toEqual([ { type: 'VetVisit' } ]);
    expect(warnings.map(({ code }) => code)).toEqual([ 'catalog-lookup-failed', 'type-not-in-core-package' ]);
  });
});

describe('FHIR export of a release that is not in the release table', () => {
  it('writes it from its core package, as experimental', async () => {
    const future = { ...readCoreIndex('R5'), name: 'hl7.fhir.r7.core', version: '7.0.0', fhirVersion: '7.0.0' };
    const catalog = createFixtureCatalog({ config: { fhirVersions: [ '7.0.0' ], packages: [ 'hl7.fhir.r7.core@7.0.0' ] }, indexes: [ future ] });
    const definitions = await parse([ '<fm:mapping id="m" resourceType="Transport" role="output" fhirVersion="7.0.0" />' ]);
    const { fhirVersion, xml, warnings } = await exportFhirXml(definitions, { catalog });
    expect(fhirVersion).toBe('7.0.0');
    expect(xml).toContain('<kind value="Transport"/>');
    expect(warnings).toEqual([ { code: 'experimental-fhir-release', message: 'Export to FHIR 7.0.0 is experimental.' } ]);
    expect((await exportConceptMap(definitions, { catalog })).conceptMap.group).toHaveLength(1);
  });

  it('says that the core package is missing', async () => {
    const r4 = createFixtureCatalog();
    for (const options of [ { catalog: r4, fhirVersion: '7.0.0' }, { fhirVersion: '7.0.0' } ]) {
      await expect(exportFhir(await parse([]), options)).rejects.toMatchObject({ kind: 'missing-package', packageName: undefined });
      await expect(exportFhir(await parse([]), options)).rejects.toThrow(/FHIR 7\.0\.0/);
    }
  });
});
