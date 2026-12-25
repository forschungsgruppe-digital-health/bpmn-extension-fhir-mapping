import { describe, expect, it } from 'vitest';
import defaults from '../../src/config/mapping-config.json';
import {
  DEFAULT_MAPPING_CONFIG,
  FHIR_CORE_PACKAGES,
  createMappingConfig,
  isMappingTarget,
  withFhirVersions
} from '../../src/config/mapping-config.js';
import { createModdle } from '../helpers/moddle.js';

describe('default mapping configuration', () => {
  it('targets FHIR R4 with the core package, resource types and profiles', () => {
    expect(DEFAULT_MAPPING_CONFIG.fhirVersions).toEqual(['4.0.1']);
    expect(DEFAULT_MAPPING_CONFIG.fhirVersion).toBe('4.0.1');
    expect(DEFAULT_MAPPING_CONFIG.packages).toEqual([{ name: 'hl7.fhir.r4.core', version: '4.0.1' }]);
    expect(DEFAULT_MAPPING_CONFIG.kinds).toEqual(['resource', 'profile']);
    expect(DEFAULT_MAPPING_CONFIG.registry).toBe('https://packages2.fhir.org/packages');
    expect(DEFAULT_MAPPING_CONFIG.excludeTypes).toEqual([]);
    expect(createMappingConfig()).toEqual(DEFAULT_MAPPING_CONFIG);
  });

  it('covers the annotation targets of the terminology extension plus the FHIR-specific ones', () => {
    const types = DEFAULT_MAPPING_CONFIG.targetTypes;
    expect(types).toEqual(defaults.targetTypes);
    expect(new Set(types).size).toBe(types.length);
    for (const type of [
      'bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:SendTask', 'bpmn:ReceiveTask',
      'bpmn:ManualTask', 'bpmn:ScriptTask', 'bpmn:BusinessRuleTask', 'bpmn:SubProcess',
      'bpmn:ExclusiveGateway', 'bpmn:ParallelGateway', 'bpmn:InclusiveGateway',
      'bpmn:EventBasedGateway', 'bpmn:ComplexGateway', 'bpmn:DataObjectReference',
      'bpmn:DataStoreReference', 'bpmn:IntermediateThrowEvent', 'bpmn:IntermediateCatchEvent',
      'bpmn:StartEvent', 'bpmn:EndEvent', 'bpmn:SequenceFlow',
      'bpmn:Process', 'bpmn:Participant', 'bpmn:Lane', 'bpmn:CallActivity',
      'bpmn:BoundaryEvent', 'bpmn:DataInput', 'bpmn:DataOutput'
    ]) {
      expect(types, type).toContain(type);
    }
    expect(types).not.toContain('bpmn:Message');
  });

  it('lists only types that exist in the BPMN metamodel', () => {
    const moddle = createModdle();
    for (const type of DEFAULT_MAPPING_CONFIG.targetTypes) {
      expect(() => moddle.getType(type), type).not.toThrow();
    }
  });

  it('is deeply frozen', () => {
    expect(Object.isFrozen(DEFAULT_MAPPING_CONFIG)).toBe(true);
    expect(Object.isFrozen(DEFAULT_MAPPING_CONFIG.fhirVersions)).toBe(true);
    expect(Object.isFrozen(DEFAULT_MAPPING_CONFIG.packages)).toBe(true);
    expect(Object.isFrozen(DEFAULT_MAPPING_CONFIG.packages[0])).toBe(true);
    expect(Object.isFrozen(DEFAULT_MAPPING_CONFIG.targetTypes)).toBe(true);
    expect(Object.isFrozen(createMappingConfig({ includeTypes: ['bpmn:Message'] }).targetTypes)).toBe(true);
  });
});

describe('createMappingConfig', () => {
  it('selects the core package of a known FHIR version', () => {
    for (const [fhirVersion, name] of Object.entries(FHIR_CORE_PACKAGES)) {
      expect(createMappingConfig({ fhirVersion }).packages).toEqual([{ name, version: fhirVersion }]);
    }
  });

  it('accepts every spelling of a FHIR version, and one or several of them', () => {
    for (const spelling of ['R4', ' r4 ', '4.0', '4.0.0', '4.0.1']) {
      expect(createMappingConfig({ fhirVersion: spelling })).toEqual(DEFAULT_MAPPING_CONFIG);
      expect(createMappingConfig({ fhirVersions: [spelling] })).toEqual(DEFAULT_MAPPING_CONFIG);
    }
    // the first one is the default; each has its core package
    const several = createMappingConfig({ fhirVersions: ['R5', '4.0', 'R4B', '4.0.1'] });
    expect(several.fhirVersions).toEqual(['5.0.0', '4.0.1', '4.3.0']);
    expect(several.fhirVersion).toBe('5.0.0');
    expect(several.packages.map(pkg => pkg.name)).toEqual(['hl7.fhir.r5.core', 'hl7.fhir.r4.core', 'hl7.fhir.r4b.core']);
  });

  it('comes out the same when a resolved configuration is passed again', () => {
    for (const overrides of [
      {},
      { fhirVersions: ['R5', 'R4'], packages: ['example.synthetic.ig@1.2.3', 'hl7.fhir.r4.core@latest'], excludeTypes: ['bpmn:Task'] },
      { fhirVersion: '6.0.0-ballot2', packages: ['hl7.fhir.r6.core@6.0.0-ballot2'] }
    ]) {
      const config = createMappingConfig(overrides);
      expect(createMappingConfig(config)).toEqual(config);
      expect(createMappingConfig({ ...config, kinds: ['extension'] }).kinds).toEqual(['extension']);
    }
  });

  it('loads the core package of every active version besides what is listed', () => {
    const names = overrides => createMappingConfig(overrides).packages.map(pkg => `${pkg.name}@${pkg.version}`);
    expect(names({ packages: [] })).toEqual(['hl7.fhir.r4.core@4.0.1']);
    expect(names({ packages: ['example.synthetic.ig@1.2.3'] })).toEqual(['hl7.fhir.r4.core@4.0.1', 'example.synthetic.ig@1.2.3']);
    // a listed core package keeps its place and its version
    expect(names({ fhirVersions: ['R4', 'R5'], packages: ['example.synthetic.ig@1.2.3', 'hl7.fhir.r4.core@latest'] }))
      .toEqual(['hl7.fhir.r5.core@5.0.0', 'example.synthetic.ig@1.2.3', 'hl7.fhir.r4.core@latest']);
    // one of another version is loaded as well, but its version is not active
    expect(createMappingConfig({ fhirVersion: 'R4', packages: ['hl7.fhir.r5.core@5.0.0'] })).toMatchObject({
      fhirVersions: ['4.0.1'], packages: [{ name: 'hl7.fhir.r4.core' }, { name: 'hl7.fhir.r5.core' }]
    });
  });

  it('switches the FHIR versions and keeps everything else', () => {
    const config = createMappingConfig({ fhirVersions: ['R4', 'R4B'], packages: ['example.synthetic.ig@1.2.3'], kinds: ['profile'] });
    const switched = withFhirVersions(config, ['R5', '4.3']);
    expect(switched.packages.map(pkg => pkg.name)).toEqual(['hl7.fhir.r5.core', 'hl7.fhir.r4b.core', 'example.synthetic.ig']);
    expect(switched).toMatchObject({ fhirVersions: ['5.0.0', '4.3.0'], fhirVersion: '5.0.0', kinds: ['profile'] });
    expect(Object.isFrozen(switched)).toBe(true);
    expect(withFhirVersions(switched, config.fhirVersions)).toEqual(config);
    expect(() => withFhirVersions(config, [])).toThrow(TypeError);
    expect(() => withFhirVersions(config, ['four'])).toThrow(TypeError);
  });

  it('requires packages for a version without a known core package', () => {
    expect(() => createMappingConfig({ fhirVersion: '6.0.0-ballot2' })).toThrow(/configure "packages"/);
    expect(createMappingConfig({
      fhirVersion: '6.0.0-ballot2',
      packages: ['hl7.fhir.r6.core@6.0.0-ballot2']
    }).packages).toEqual([{ name: 'hl7.fhir.r6.core', version: '6.0.0-ballot2' }]);
  });

  it('accepts packages as objects or name@version strings and replaces the defaults', () => {
    const config = createMappingConfig({
      packages: [
        { name: 'hl7.fhir.r4.core', version: '4.0.1' },
        'example.synthetic.ig@1.2.3'
      ],
      kinds: ['resource', 'profile', 'extension', 'profile'],
      registry: 'https://registry.example.invalid/fhir/'
    });
    expect(config.packages).toEqual([
      { name: 'hl7.fhir.r4.core', version: '4.0.1' },
      { name: 'example.synthetic.ig', version: '1.2.3' }
    ]);
    expect(config.kinds).toEqual(['resource', 'profile', 'extension']);
    expect(config.registry).toBe('https://registry.example.invalid/fhir');
    expect(config.fhirVersion).toBe('4.0.1');
  });

  it('takes the FHIR versions from the listed core packages when none is given', () => {
    const r5 = createMappingConfig({ packages: ['hl7.fhir.r5.core@5.0.0'] });
    expect(r5.fhirVersion).toBe('5.0.0');
    expect(r5.packages).toEqual([{ name: 'hl7.fhir.r5.core', version: '5.0.0' }]);

    expect(createMappingConfig({ packages: ['hl7.fhir.r4b.core@4.3.0', 'hl7.fhir.r4.core@4.0.1'] }).fhirVersions).toEqual(['4.3.0', '4.0.1']);

    // without a core package the default version stays
    expect(createMappingConfig({ packages: ['example.synthetic.ig@0.0.1'] }).fhirVersion).toBe('4.0.1');
    expect(createMappingConfig({ fhirVersion: '5.0.0', packages: ['example.synthetic.ig@0.0.1'] }).fhirVersion).toBe('5.0.0');
  });

  it('reads the FHIR version of a core package of another release from its reference', () => {
    // The version of a core package is the FHIR version it defines.
    expect(createMappingConfig({ packages: ['hl7.fhir.r6.core@6.0.0-ballot3'] })).toMatchObject({
      fhirVersions: ['6.0.0-ballot3'], fhirVersion: '6.0.0-ballot3', packages: [{ name: 'hl7.fhir.r6.core', version: '6.0.0-ballot3' }]
    });
    expect(createMappingConfig({ packages: [{ name: 'hl7.fhir.r3.core', version: '3.0.2' }] }).fhirVersions).toEqual(['3.0.2']);
    // in the order in which they are listed, as for the releases of the table
    const several = createMappingConfig({ packages: ['hl7.fhir.r6.core@6.0.0-ballot3', 'example.synthetic.ig@1.2.3', 'hl7.fhir.r4.core@4.0.1'] });
    expect(several.fhirVersions).toEqual(['6.0.0-ballot3', '4.0.1']);
    expect(several.packages).toHaveLength(3);
    // the same as naming the version
    expect(createMappingConfig({ packages: ['hl7.fhir.r6.core@6.0.0-ballot3'] }))
      .toEqual(createMappingConfig({ fhirVersions: ['6.0.0-ballot3'], packages: ['hl7.fhir.r6.core@6.0.0-ballot3'] }));
  });

  it('never guesses the FHIR version of a core package', () => {
    for (const reference of [
      'hl7.fhir.r6.core@latest', 'hl7.fhir.r6.core@6.x', 'hl7.fhir.r6.core@current', 'hl7.fhir.r6.core@6.0',
      'hl7.fhir.r6.core@5.0.0' // the version of another release
    ]) {
      const listed = { packages: ['hl7.fhir.r4.core@4.0.1', reference] };
      expect(() => createMappingConfig(listed), reference).toThrow(TypeError);
      expect(() => createMappingConfig(listed), reference).toThrow(`The FHIR version of the core package ${reference} is not known. Name it in fhirVersions`);
      // the way out the message names
      expect(createMappingConfig({ ...listed, fhirVersions: ['6.0.0-ballot3'] }).fhirVersions).toEqual(['6.0.0-ballot3']);
    }
    // what is given explicitly wins, as for every other release
    expect(createMappingConfig({ fhirVersion: 'R4', packages: ['hl7.fhir.r6.core@6.0.0-ballot3'] })).toMatchObject({
      fhirVersions: ['4.0.1'], packages: [{ name: 'hl7.fhir.r4.core' }, { name: 'hl7.fhir.r6.core' }]
    });
    // packages that only look similar are no core packages
    expect(createMappingConfig({ packages: ['hl7.fhir.r6.examples@6.0.0-ballot3', 'example.hl7.fhir.r6.core@1.0.0'] }).fhirVersions).toEqual(['4.0.1']);
  });

  it('normalises the registry to a trimmed base URL without trailing slash', () => {
    expect(createMappingConfig({ registry: ' https://registry.example.invalid/a/ ' }).registry)
      .toBe('https://registry.example.invalid/a');
    expect(createMappingConfig({ registry: 'HTTPS://Registry.Example.invalid//' }).registry)
      .toBe('https://registry.example.invalid');
    expect(createMappingConfig({ registry: 'http://localhost:4873/fhir' }).registry)
      .toBe('http://localhost:4873/fhir');
  });

  it('applies targetTypes, includeTypes and excludeTypes in that order', () => {
    expect(createMappingConfig({ targetTypes: ['bpmn:Task', 'bpmn:Task'] }).targetTypes).toEqual(['bpmn:Task']);

    const config = createMappingConfig({
      includeTypes: ['bpmn:MessageFlow', 'custom:Element'],
      excludeTypes: ['bpmn:SequenceFlow', 'bpmn:UserTask']
    });
    expect(config.targetTypes).toContain('bpmn:MessageFlow');
    expect(config.targetTypes).toContain('custom:Element');
    expect(config.targetTypes).not.toContain('bpmn:SequenceFlow');
    expect(config.targetTypes).not.toContain('bpmn:UserTask');
    expect(config.excludeTypes).toEqual(['bpmn:SequenceFlow', 'bpmn:UserTask']);
    expect(config.targetTypes).toHaveLength(DEFAULT_MAPPING_CONFIG.targetTypes.length);

    expect(createMappingConfig({ targetTypes: ['bpmn:Task'], includeTypes: ['bpmn:Lane'], excludeTypes: ['bpmn:Task'] }).targetTypes)
      .toEqual(['bpmn:Lane']);
  });

  it('does not let callers change the defaults through the result', () => {
    const overrides = { targetTypes: ['bpmn:Task'], packages: [{ name: 'a.b', version: '1.0.0' }] };
    const config = createMappingConfig(overrides);
    overrides.targetTypes.push('bpmn:Lane');
    overrides.packages[0].version = '2.0.0';
    expect(config.targetTypes).toEqual(['bpmn:Task']);
    expect(config.packages).toContainEqual({ name: 'a.b', version: '1.0.0' });
  });

  it.each([
    ['a non-object', 'R4', /must be an object/],
    ['an array', [], /must be an object/],
    ['unknown keys', { fhirversions: ['4.0.1'], level: 1 }, /Unknown mapping configuration key\(s\): fhirversions, level/],
    ['a fhirVersion that names no version', { fhirVersion: 'latest' }, /fhirVersion must be/],
    ['a release nobody knows', { fhirVersions: ['R4', 'R9'] }, /fhirVersions must be/],
    ['a single version as fhirVersions', { fhirVersions: '4.0.1' }, /fhirVersions must be a non-empty array/],
    ['an empty list of versions', { fhirVersions: [] }, /non-empty array/],
    ['a fhirVersion that is not the first of fhirVersions', { fhirVersion: 'R5', fhirVersions: ['R4', 'R5'] }, /not the first of fhirVersions/],
    ['packages that are not an array', { packages: 'a.b@1.0.0' }, /must be an array/],
    ['a package without version', { packages: ['hl7.fhir.r4.core'] }, /name@version/],
    ['a package object without name', { packages: [{ version: '1.0.0' }] }, /name@version/],
    ['a duplicate package', { packages: ['a.b@1.0.0', 'a.b@2.0.0'] }, /same package twice/],
    ['a registry that is not a URL', { registry: 'packages.fhir.org' }, /http\(s\) URL/],
    ['a registry that is not a string', { registry: new URL('https://example.invalid') }, /http\(s\) URL/],
    ['a registry with a query string', { registry: 'https://example.invalid/?a=1' }, /without query string/],
    ['a registry with a fragment', { registry: 'https://example.invalid/fhir#f' }, /without query string/],
    ['a registry with an empty query', { registry: 'https://example.invalid/fhir?' }, /without query string/],
    ['a registry with credentials', { registry: 'https://user:secret@example.invalid' }, /credentials/],
    ['a registry with another scheme', { registry: 'ftp://example.invalid' }, /http\(s\) URL/],
    ['unknown kinds', { kinds: ['valueset'] }, /kinds must be/],
    ['empty kinds', { kinds: [] }, /kinds must be/],
    ['unqualified target types', { targetTypes: ['Task'] }, /targetTypes must be an array of qualified/],
    ['include types that are not an array', { includeTypes: 'bpmn:Task' }, /includeTypes must be/],
    ['malformed exclude types', { excludeTypes: [42] }, /excludeTypes must be/]
  ])('rejects %s', (_name, overrides, message) => {
    expect(() => createMappingConfig(overrides)).toThrow(TypeError);
    expect(() => createMappingConfig(overrides)).toThrow(message);
  });
});

describe('isMappingTarget', () => {
  const moddle = createModdle();
  const bo = type => moddle.create(type, { id: 'Element_1' });

  it('matches listed types on business objects and diagram elements', () => {
    expect(isMappingTarget(bo('bpmn:UserTask'))).toBe(true);
    expect(isMappingTarget({ businessObject: bo('bpmn:Participant') })).toBe(true);
    expect(isMappingTarget(bo('bpmn:TextAnnotation'))).toBe(false);
    expect(isMappingTarget(bo('bpmn:Message'))).toBe(false);
    expect(isMappingTarget(undefined)).toBe(false);
    expect(isMappingTarget({})).toBe(false);
  });

  it('matches specialisations of a listed type unless they are excluded', () => {
    expect(isMappingTarget(bo('bpmn:Transaction'))).toBe(true);
    expect(isMappingTarget(bo('bpmn:AdHocSubProcess'))).toBe(true);
    expect(isMappingTarget(bo('bpmn:Transaction'), createMappingConfig({ excludeTypes: ['bpmn:Transaction'] }))).toBe(false);
    expect(isMappingTarget(bo('bpmn:UserTask'), createMappingConfig({ excludeTypes: ['bpmn:UserTask'] }))).toBe(false);
    expect(isMappingTarget(bo('bpmn:UserTask'), createMappingConfig({ targetTypes: ['bpmn:Task'] }))).toBe(true);
  });

  it('honours custom configurations, including types of unregistered packages', () => {
    const config = createMappingConfig({ targetTypes: ['bpmn:Message', 'custom:Element'] });
    expect(isMappingTarget(bo('bpmn:Message'), config)).toBe(true);
    expect(isMappingTarget(bo('bpmn:Task'), config)).toBe(false);
    expect(isMappingTarget({ $type: 'custom:Element' }, config)).toBe(true);
  });
});
