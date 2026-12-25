import { describe, expect, it } from 'vitest';
import { assertFhirPackageIndex, freezePackageIndex, selectKinds } from '../../src/fhir/package.js';
import {
  FHIR_PACKAGE_INDEX_FORMAT,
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
  tgz,
  codeSystem,
  typeDefinition,
  valueSet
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

  it('states no workflow pattern the package does not name', () => {
    expect(summarizeStructureDefinition(resourceDefinition('MeasureReport')).workflowPatterns).toBeUndefined();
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
      formatVersion: 2,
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
    // a guide defines no types of its own
    expect(index.structures).toEqual([]);
    expect(index.valueSets).toEqual([]);
    // compact: the snapshot is reduced, and the package's FHIR version is not repeated
    expect(JSON.stringify(index)).not.toMatch(/snapshot|differential|"element"/);
    expect(index.definitions.every(definition => definition.fhirVersion === undefined)).toBe(true);
  });

  it('records the licence the package declares, and that a package declares none', async () => {
    const declared = await readFhirPackageArchive(tgz(packageEntries({ ...SYNTHETIC_IG, license: ' CC0-1.0 ' }, [])));
    expect(declared.license).toBe('CC0-1.0');
    // no declaration is a fact of its own: it is not a permission
    expect((await readFhirPackageArchive(syntheticIgTarball())).license).toBe('');
    expect((await readFhirPackageArchive(tgz(packageEntries({ ...SYNTHETIC_IG, license: { type: 'MIT' } }, [])))).license).toBe('');
    // the text is untrusted: it is kept as text and cut
    const long = await readFhirPackageArchive(tgz(packageEntries({ ...SYNTHETIC_IG, license: 'x'.repeat(5000) }, [])));
    expect(long.license).toHaveLength(200);

    // an index created before the licence was recorded is still read; a licence that is no text is not
    const { license, ...older } = JSON.parse(JSON.stringify(declared));
    expect(license).toBe('CC0-1.0');
    expect(isFhirPackageIndex(older)).toBe(true);
    expect(isFhirPackageIndex({ ...older, license: 7 })).toBe(false);
  });

  it('reads the structure of the types a package defines, with the codes of bound value sets', async () => {
    const resources = [
      typeDefinition('SyntheticThing', [
        { path: 'status', type: [{ code: 'code' }], binding: { strength: 'required', valueSet: 'http://example.org/fhir/ValueSet/status|1.0.0' } }
      ]),
      valueSet('status', { include: [{ system: 'http://example.org/fhir/CodeSystem/status' }] }),
      codeSystem('status', ['open', 'closed'])
    ];
    const index = await readFhirPackageArchive(tgz(packageEntries(SYNTHETIC_IG, resources)));
    expect(index.structures).toEqual([{
      type: 'SyntheticThing',
      kind: 'resource',
      elements: [['status', ['code'], '', 'http://example.org/fhir/ValueSet/status', 'required']]
    }]);
    expect(index.valueSets).toEqual([{
      url: 'http://example.org/fhir/ValueSet/status', systems: [['http://example.org/fhir/CodeSystem/status', ['open', 'closed']]]
    }]);
    // whatever kinds are kept
    expect((await readFhirPackageArchive(tgz(packageEntries(SYNTHETIC_IG, resources)), { kinds: ['profile'] })).structures).toHaveLength(1);
  });

  it('applies the size guards to value sets and code systems as well', async () => {
    const large = codeSystem('large', Array.from({ length: 2000 }, (_, position) => `code-${position}`));
    const archive = tgz(packageEntries(SYNTHETIC_IG, [large]));
    await expect(readFhirPackageArchive(archive, { maxFileBytes: 4096 })).rejects.toMatchObject({ kind: 'too-large' });
    await expect(readFhirPackageArchive(archive, { maxUnpackedBytes: 4096 })).rejects.toMatchObject({ kind: 'too-large' });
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
      structureDefinition({ id: 'a', fhirVersion: '5.0.0-ballot' }),
      structureDefinition({ id: 'b', fhirVersion: '4.0.0' }), // the release of the package
      structureDefinition({ id: 'b', name: 'Duplicate' })
    ];
    const index = await readFhirPackageArchive(tgz([
      { name: 'package/package.json', content: JSON.stringify(SYNTHETIC_IG) },
      { name: 'package/a.json', content: JSON.stringify(resources[0]) },
      { name: 'package/b.json', content: JSON.stringify(resources[1]) },
      { name: 'package/c.json', content: JSON.stringify(resources[2]) }
    ]));
    expect(index.definitions.map(definition => definition.fhirVersion)).toEqual(['5.0.0', undefined]);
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
    // the version of a core package outside the release table is its FHIR version
    [{ dependencies: { 'hl7.fhir.r3.core': '3.0.2' } }, '3.0.2'],
    [{ name: 'hl7.fhir.r6.core', version: '6.0.0-ballot3' }, '6.0.0-ballot3'],
    [{ dependencies: { 'hl7.fhir.r3.core': '3.0.x', 'hl7.fhir.r6.core': '6.0.0-ballot3' } }, '6.0.0-ballot3'],
    [{ fhirVersions: ['3.0.1'], dependencies: { 'hl7.fhir.r3.core': '3.0.2' } }, '3.0.1'],
    // a release of the table comes first, as before
    [{ dependencies: { 'hl7.fhir.r3.core': '3.0.2', 'hl7.fhir.r4.core': '4.0.1' } }, '4.0.1'],
    // nothing is made up when the version does not say it, or contradicts the name
    [{ dependencies: { 'hl7.fhir.r3.core': 'latest' } }, ''],
    [{ dependencies: { 'hl7.fhir.r3.core': '3.0.x' } }, ''],
    [{ dependencies: { 'hl7.fhir.r3.core': '4.0.1' } }, ''],
    [{ dependencies: { 'hl7.fhir.r3.core': null, 'hl7.fhir.r3.corexml': '3.0.2' } }, ''],
    [{ name: 'hl7.fhir.r6.core', version: 'current' }, ''],
    [{ name: 'example.unknown' }, ''],
    [undefined, '']
  ])('derives the FHIR version of %j', (manifest, expected) => {
    expect(getPackageFhirVersion(manifest)).toBe(expected);
  });

  it('recognises complete package indexes of its own format', () => {
    const index = { formatVersion: 2, name: 'a', version: '1', fhirVersion: '', kinds: ['resource'], definitions: [], structures: [], valueSets: [] };
    expect(FHIR_PACKAGE_INDEX_FORMAT).toBe(2);
    expect(isFhirPackageIndex(index)).toBe(true);
    const definition = { kind: 'resource', name: 'A', type: 'A', url: 'http://example.org/A' };
    for (const [label, change] of Object.entries({
      format: { formatVersion: 1 },
      name: { name: '' },
      version: { version: undefined },
      kinds: { kinds: undefined },
      definitions: { definitions: undefined },
      'definition kind': { definitions: [{ ...definition, kind: 'datatype' }] },
      'definition url': { definitions: [{ ...definition, url: undefined }] },
      'definition patterns': { definitions: [{ ...definition, workflowPatterns: 'event' }] },
      structures: { structures: undefined },
      'structure rows': { structures: [{ type: 'A', kind: 'resource', elements: [['id', 5]] }] },
      'value sets': { valueSets: [{ url: 'http://example.org/v', systems: [['urn:x', 'a']] }] }
    })) {
      expect(isFhirPackageIndex({ ...index, ...change }), label).toBe(false);
    }
    expect(isFhirPackageIndex(null)).toBe(false);
    expect(isFhirPackageIndex([])).toBe(false);
  });

  it('says what is wrong with an index it rejects', () => {
    expect(() => assertFhirPackageIndex({ formatVersion: 1, name: 'example.old', version: '1.0.0', definitions: [] })).toThrow(expect.objectContaining({
      name: 'FhirPackageError',
      kind: 'format',
      packageName: 'example.old',
      packageVersion: '1.0.0',
      message: expect.stringMatching(/example\.old@1\.0\.0 has format 1; .* reads format 2\. Create the index again with the fdh-fhir-index command or the Vite plugin/)
    }));
    expect(() => assertFhirPackageIndex({ formatVersion: 2, name: 'a', version: '1' })).toThrow(/a@1 is damaged/);
    expect(() => assertFhirPackageIndex(undefined)).toThrow(/A FHIR package index was expected/);
    // not a second package index that looks the same, but a changed one that was checked before
    const index = JSON.parse(JSON.stringify(createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources())));
    expect(isFhirPackageIndex(index)).toBe(true);
    delete index.definitions[0].url;
    expect(isFhirPackageIndex(index)).toBe(false);
  });

  it('freezes an index with everything in it', () => {
    const index = createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
    const everything = value => [value, ...Object.values(value).filter(child => child && typeof child === 'object').flatMap(everything)];
    expect(everything(index).every(Object.isFrozen)).toBe(true);
    const parsed = JSON.parse(JSON.stringify(index));
    expect(freezePackageIndex(parsed)).toBe(parsed);
    expect(everything(parsed).every(Object.isFrozen)).toBe(true);
  });

  it('restricts an index to some kinds and keeps the structures', () => {
    const index = createFhirPackageIndex(SYNTHETIC_IG, [...syntheticIgResources(), typeDefinition('SyntheticThing', [{ path: 'id', type: [{ code: 'id' }] }])]);
    const profiles = selectKinds(index, ['profile']);
    expect(profiles.kinds).toEqual(['profile']);
    expect(profiles.definitions.map(definition => definition.kind)).toEqual(['profile', 'profile']);
    expect(profiles.structures).toEqual(index.structures);
    expect(profiles.structures).toHaveLength(1);
    expect(selectKinds(index)).toBe(index);
    expect(selectKinds(index, ['extension', 'profile', 'resource'])).toBe(index);
    expect(() => selectKinds(index, ['datatype'])).toThrow(expect.objectContaining({ kind: 'argument' }));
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
