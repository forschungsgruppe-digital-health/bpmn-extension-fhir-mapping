import { describe, expect, it } from 'vitest';
import {
  createFhirPackageIndex,
  getPackageFhirVersion,
  getStructureDefinitionKind,
  isFhirPackageIndex,
  readFhirPackageArchive,
  summarizeStructureDefinition
} from '../../src/fhir/index.js';
import {
  SYNTHETIC_IG,
  extensionDefinition,
  packageEntries,
  resourceDefinition,
  structureDefinition,
  syntheticIgResources,
  syntheticIgTarball,
  tgz
} from './helpers/packages.js';

describe('getStructureDefinitionKind', () => {
  it.each([
    ['resource type', resourceDefinition('Observation'), 'resource'],
    ['profile', structureDefinition(), 'profile'],
    ['extension', extensionDefinition('synthetic-ext'), 'extension'],
    ['abstract resource', resourceDefinition('DomainResource', { abstract: true }), undefined],
    ['base Resource without derivation', resourceDefinition('Resource', { abstract: true, derivation: undefined, baseDefinition: undefined }), undefined],
    ['complex data type', structureDefinition({ kind: 'complex-type', type: 'Quantity', derivation: 'specialization' }), undefined],
    ['data type profile', structureDefinition({ kind: 'complex-type', type: 'Quantity' }), undefined],
    ['the Extension type itself', structureDefinition({ kind: 'complex-type', type: 'Extension', derivation: 'specialization' }), undefined],
    ['primitive type', structureDefinition({ kind: 'primitive-type', type: 'string', derivation: 'specialization' }), undefined],
    ['logical model', structureDefinition({ kind: 'logical', type: 'http://example.org/Model', derivation: 'specialization' }), undefined],
    ['another resource', { resourceType: 'ValueSet', kind: 'resource', derivation: 'constraint' }, undefined],
    ['nothing', null, undefined]
  ])('classifies a %s', (_label, resource, expected) => {
    expect(getStructureDefinitionKind(resource)).toBe(expected);
  });

  it('infers a missing derivation from id and type', () => {
    expect(getStructureDefinitionKind(resourceDefinition('Patient', { derivation: undefined }))).toBe('resource');
    expect(getStructureDefinitionKind(structureDefinition({ derivation: undefined }))).toBe('profile');
  });
});

describe('summarizeStructureDefinition', () => {
  it('keeps the catalog facts of a resource type and drops the snapshot', () => {
    const definition = summarizeStructureDefinition(resourceDefinition('Task', {
      workflow: 'Request, Event',
      category: 'Base.Workflow',
      fmm: 2,
      standardsStatus: 'trial-use'
    }));
    expect(definition).toEqual({
      kind: 'resource',
      name: 'Task',
      type: 'Task',
      url: 'http://hl7.org/fhir/StructureDefinition/Task',
      description: 'Synthetic resource type Task.',
      baseDefinition: 'http://hl7.org/fhir/StructureDefinition/DomainResource',
      fhirVersion: '4.0.1',
      category: 'Base.Workflow',
      maturity: '2',
      standardsStatus: 'trial-use',
      workflowPatterns: ['request', 'event']
    });
  });

  it('unescapes the category and reads "Event,Request" without a space', () => {
    const definition = summarizeStructureDefinition(resourceDefinition('Transport', {
      workflow: 'Event,Request',
      category: 'Clinical.Request &amp; Response'
    }));
    expect(definition.category).toBe('Clinical.Request & Response');
    expect(definition.workflowPatterns).toEqual(['request', 'event']);
  });

  it('applies the workflow.html overrides to resource types only', () => {
    expect(summarizeStructureDefinition(resourceDefinition('MeasureReport')).workflowPatterns).toEqual(['event']);
    expect(summarizeStructureDefinition(structureDefinition({ type: 'MeasureReport' })).workflowPatterns).toBeUndefined();
  });

  it('ignores a workflow mapping that is not on the root element', () => {
    const resource = resourceDefinition('CodeSystem');
    resource.snapshot.element[1].mapping = [{ identity: 'workflow', map: 'Definition.url' }];
    expect(summarizeStructureDefinition(resource).workflowPatterns).toBeUndefined();
  });

  it('keeps the contexts of an extension, also in the STU3 string form', () => {
    expect(summarizeStructureDefinition(extensionDefinition('e', ['Patient', 'Patient.name', 'Patient'])).contexts)
      .toEqual(['Patient', 'Patient.name']);
    expect(summarizeStructureDefinition(extensionDefinition('e', [], { context: ['Observation'] })).contexts)
      .toEqual(['Observation']);
  });

  it('shortens long descriptions at a word boundary', () => {
    const description = `${'Synthetic words in a row. '.repeat(30)}`;
    const definition = summarizeStructureDefinition(structureDefinition({ description }), { descriptionLength: 60 });
    expect(definition.description.length).toBeLessThanOrEqual(60);
    expect(definition.description.endsWith('…')).toBe(true);
    expect(summarizeStructureDefinition(structureDefinition({ description }), { descriptionLength: 0 }).description)
      .toBeUndefined();
  });

  it('filters by kind and omits a title equal to the name', () => {
    expect(summarizeStructureDefinition(structureDefinition(), { kinds: ['resource'] })).toBeUndefined();
    expect(summarizeStructureDefinition(structureDefinition({ title: 'SyntheticProfile' })).title).toBeUndefined();
  });

  it('rejects definitions without a URL or type', () => {
    expect(summarizeStructureDefinition(structureDefinition({ url: ' ' }))).toBeUndefined();
    expect(summarizeStructureDefinition({ resourceType: 'StructureDefinition' })).toBeUndefined();
  });
});

describe('readFhirPackageArchive', () => {
  it('reads profiles and extensions of a synthetic implementation guide', async () => {
    const index = await readFhirPackageArchive(syntheticIgTarball());
    expect(index).toMatchObject({
      formatVersion: 1,
      name: 'example.synthetic.ig',
      version: '1.2.3',
      fhirVersion: '4.0.1',
      title: 'Synthetic Implementation Guide',
      canonical: 'http://example.org/fhir',
      dependencies: { 'hl7.fhir.r4.core': '4.0.1' },
      kinds: ['resource', 'profile', 'extension']
    });
    expect(index.definitions.map(definition => [definition.kind, definition.name])).toEqual([
      ['extension', 'syntheticanywhere'],
      ['profile', 'SyntheticLabObservation'],
      ['profile', 'SyntheticOrder'],
      ['extension', 'syntheticpriority']
    ]);
    expect(isFhirPackageIndex(index)).toBe(true);
    // compact: nothing of the snapshot survives, and the package's FHIR version is not repeated
    expect(JSON.stringify(index)).not.toMatch(/snapshot|differential|"element"/);
    expect(index.definitions.every(definition => definition.fhirVersion === undefined)).toBe(true);
  });

  it('keeps only the requested kinds', async () => {
    const index = await readFhirPackageArchive(syntheticIgTarball(), { kinds: ['extension'] });
    expect(index.kinds).toEqual(['extension']);
    expect(index.definitions.map(definition => definition.kind)).toEqual(['extension', 'extension']);
    await expect(readFhirPackageArchive(syntheticIgTarball(), { kinds: ['datatype'] }))
      .rejects.toMatchObject({ kind: 'argument' });
  });

  it('does not depend on .index.json or on the file naming convention', async () => {
    const [profile] = syntheticIgResources();
    const entries = [
      { name: 'package/package.json', content: JSON.stringify(SYNTHETIC_IG) },
      // an index that claims the package is empty, as real packages ship it
      { name: 'package/.index.json', content: '{"index-version":2,"files":[]}' },
      { name: 'package/some-unconventional-name.json', content: JSON.stringify(profile) },
      // resourceType not among the first keys
      { name: 'package/late-type.json', content: JSON.stringify({ text: { div: 'x'.repeat(5000) }, ...syntheticIgResources()[1] }) },
      { name: 'package/StructureDefinition-misnamed.json', content: JSON.stringify({ resourceType: 'ValueSet', id: 'v' }) },
      { name: 'package/damaged.json', content: '{"resourceType":"StructureDefinition",' },
      { name: 'package/example/StructureDefinition-example.json', content: JSON.stringify(structureDefinition({ id: 'in-subfolder' })) },
      { name: 'other/StructureDefinition-outside.json', content: JSON.stringify(structureDefinition({ id: 'outside' })) }
    ];
    const index = await readFhirPackageArchive(tgz(entries));
    expect(index.definitions.map(definition => definition.name)).toEqual(['SyntheticLabObservation', 'SyntheticOrder']);
  });

  it('falls back to the requested name and version when package.json lacks them', async () => {
    const archive = tgz(packageEntries({ fhirVersions: ['4.0.1'] }, syntheticIgResources()));
    await expect(readFhirPackageArchive(archive)).rejects.toMatchObject({ kind: 'format' });
    const index = await readFhirPackageArchive(archive, { name: 'example.fallback', version: '0.1.0' });
    expect(index).toMatchObject({ name: 'example.fallback', version: '0.1.0', fhirVersion: '4.0.1' });
  });

  it('tolerates a missing package.json when name and version are supplied', async () => {
    const index = await readFhirPackageArchive(tgz(packageEntries(null, syntheticIgResources())), {
      name: 'example.fallback', version: '0.1.0'
    });
    expect(index.fhirVersion).toBe('4.0.1'); // from the definitions
    expect(index.definitions).toHaveLength(4);
  });

  it('rejects an archive without a package folder and a broken package.json', async () => {
    await expect(readFhirPackageArchive(tgz([{ name: 'README.md', content: 'x' }])))
      .rejects.toMatchObject({ kind: 'format', message: expect.stringContaining('"package" folder') });
    await expect(readFhirPackageArchive(tgz([{ name: 'package/package.json', content: '{' }])))
      .rejects.toMatchObject({ kind: 'format' });
  });

  it('keeps a deviating fhirVersion on the definition and removes duplicates', async () => {
    const resources = [
      structureDefinition({ id: 'a', fhirVersion: '4.0.0' }),
      structureDefinition({ id: 'b' }),
      structureDefinition({ id: 'b', name: 'Duplicate' })
    ];
    const index = await readFhirPackageArchive(tgz([
      { name: 'package/package.json', content: JSON.stringify(SYNTHETIC_IG) },
      { name: 'package/a.json', content: JSON.stringify(resources[0]) },
      { name: 'package/b.json', content: JSON.stringify(resources[1]) },
      { name: 'package/c.json', content: JSON.stringify(resources[2]) }
    ]));
    expect(index.definitions.map(definition => definition.fhirVersion)).toEqual(['4.0.0', undefined]);
  });
});

describe('createFhirPackageIndex / getPackageFhirVersion', () => {
  it('builds the same index from parsed resources', async () => {
    const fromArchive = await readFhirPackageArchive(syntheticIgTarball());
    expect(createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources())).toEqual(fromArchive);
  });

  it.each([
    [{ fhirVersions: ['4.3.0'] }, '4.3.0'],
    [{ 'fhir-version-list': ['4.0.1'] }, '4.0.1'],
    [{ name: 'hl7.fhir.r5.core' }, '5.0.0'],
    [{ dependencies: { 'hl7.terminology.r4': '7.0.0', 'hl7.fhir.r4b.core': '4.3.0' } }, '4.3.0'],
    [{ name: 'example.unknown' }, ''],
    [undefined, '']
  ])('derives the FHIR version of %j', (manifest, expected) => {
    expect(getPackageFhirVersion(manifest)).toBe(expected);
  });

  it('recognises package indexes', () => {
    expect(isFhirPackageIndex({ formatVersion: 1, name: 'a', version: '1', definitions: [] })).toBe(true);
    expect(isFhirPackageIndex({ formatVersion: 2, name: 'a', version: '1', definitions: [] })).toBe(false);
    expect(isFhirPackageIndex(null)).toBe(false);
  });
});

describe('readFhirPackageArchive – review regressions', () => {
  it('reads a StructureDefinition whose resourceType comes after a contained resource', async () => {
    const { resourceType, ...rest } = structureDefinition({ id: 'sorted', name: 'Sorted' });
    const sorted = JSON.stringify({ contained: [{ resourceType: 'ValueSet', id: 'vs' }], ...rest, resourceType });
    const nestedOnly = JSON.stringify({ contained: [{ resourceType: 'StructureDefinition' }], id: 'x', resourceType: 'ValueSet' });
    const archive = tgz([
      { name: 'package/package.json', content: JSON.stringify(SYNTHETIC_IG) },
      { name: 'package/StructureDefinition-sorted.json', content: sorted },
      { name: 'package/ValueSet-x.json', content: nestedOnly },
      { name: 'package/ValueSet-y.json', content: '{ "resourceType" : "ValueSet", "url": "http://example.org/fhir/ValueSet/y", "broken' }
    ]);
    const index = await readFhirPackageArchive(archive);
    expect(index.definitions.map(definition => definition.name)).toEqual(['Sorted']);
  });
});
