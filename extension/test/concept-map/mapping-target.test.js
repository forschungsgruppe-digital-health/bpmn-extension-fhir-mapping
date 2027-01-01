import { describe, expect, it } from 'vitest';
import { cloneFhirNode, createFhirNode } from '../../src/concept-map/fhir-nodes.js';
import { changeMappingData, isUriReference, normalizeMappingData, readTarget, toTarget, writeTarget } from '../../src/concept-map/mapping-target.js';
import { EXTENSION_URLS, ROLE_SYSTEM, getTargetSystem } from '../../src/concept-map/vocabulary.js';
import { createModdle } from '../helpers/moddle.js';

const moddle = createModdle();
const EXTENSION = 'https://example.invalid/fhir/StructureDefinition/synthetic-extension';
const PROFILE = 'https://example.invalid/fhir/StructureDefinition/synthetic-observation';

/** Store and read a mapping without a BPMN file. */
const store = data => createFhirNode(moddle, 'target', toTarget(data));
const roundTrip = data => readTarget(store(data), data.fhirVersion);

const full = {
  id: 'fm-map-1',
  resourceType: 'Observation',
  profile: PROFILE,
  fhirVersion: '4.0.1',
  packageName: 'example.synthetic',
  packageVersion: '0.0.1',
  label: 'Synthetic observation',
  role: 'output',
  extensions: [
    { url: EXTENSION, label: 'Synthetic', packageName: '@scope/example', packageVersion: '1.0.0-ballot' },
    { url: `${EXTENSION}-2` }
  ],
  elements: [
    { path: 'Observation.status', value: 'final' },
    { path: 'Observation.code', system: 'https://example.invalid/fhir/CodeSystem/synthetic', value: 'SYN-001' },
    { path: 'Observation.value', value: '5', valueType: 'integer' },
    { path: 'Observation.category', annotationRef: 'mt-ann-1' },
    { path: 'Observation.subject' }
  ]
};

describe('normalizeMappingData', () => {
  it('trims texts and leaves out what is empty', () => {
    expect(normalizeMappingData({
      id: ' fm-map-1 ', resourceType: ' Observation ', profile: '', label: null, role: undefined, elements: null,
      extensions: [{ url: ` ${EXTENSION} `, label: ' ' }]
    })).toEqual({ id: 'fm-map-1', resourceType: 'Observation', extensions: [{ url: EXTENSION }], elements: [] });
  });

  it('writes FHIR versions in full and keeps one it does not know', () => {
    expect(['R4', '4.0', 'r5', '9.9.9-draft'].map(fhirVersion => normalizeMappingData({ fhirVersion }).fhirVersion))
      .toEqual(['4.0.1', '4.0.1', '5.0.0', '9.9.9-draft']);
  });

  it.each([
    [{ path: 'Observation.value[x]' }, { path: 'Observation.value' }],
    [{ path: 'Observation.value.ofType(Quantity)' }, { path: 'Observation.value', valueType: 'Quantity' }],
    [{ path: 'Observation.value[x].ofType(Quantity)' }, { path: 'Observation.value', valueType: 'Quantity' }],
    [{ path: 'Observation.value.ofType(Quantity)', valueType: 'integer' }, { path: 'Observation.value', valueType: 'integer' }],
    [{ path: 'Observation.component.value[x].unit' }, { path: 'Observation.component.value.unit' }]
  ])('brings the element path of %j into one form', (statement, expected) => {
    expect(normalizeMappingData({ elements: [statement] }).elements).toEqual([expected]);
  });

  it.each([
    [{ extensions: [{}] }, /needs a "url"/],
    [{ extensions: [null] }, /needs a "url"/],
    [{ elements: [{ path: ' ' }] }, /needs a "path"/],
    [{ elements: [{ path: '[x]' }] }, /needs a "path"/],
    [{ elements: {} }, /"elements" of a mapping must be an array/]
  ])('rejects %j', (data, message) => {
    expect(() => normalizeMappingData(data)).toThrow(message);
  });
});

describe('changeMappingData', () => {
  const path = 'Observation.code';
  const check = data => () => changeMappingData(data);

  it('accepts what a ConceptMap can hold', () => {
    expect(check(full)).not.toThrow();
    expect(check({ resourceType: 'Observation' })).not.toThrow();
    expect(check({ elements: [{ path, value: 'two words, 100 %' }, { path, value: '1', system: 'https://example.invalid/a%20b' }] })).not.toThrow();
  });

  it.each([
    [{ elements: [{ path: 'Observation.a b' }] }, /path "Observation\.a b" must not contain spaces/],
    [{ elements: [{ path: "Patient.extension('https://example.invalid/e').value" }] }, /":" other than before a slice name/],
    [{ elements: [{ path: "Observation.component.where(code='a:b').value" }] }, /":" other than before a slice name/],
    [{ elements: [{ path: 'Observation.component[0].code' }] }, /must not contain spaces, square brackets/],
    [{ elements: [{ path: '%resource.code' }] }, /"%", or/],
    [{ elements: [{ path: 'Observation. ' }] }, /path "Observation\." must not end with a dot/],
    [{ elements: [{ path: 'Observation.code.', valueType: 'Quantity', value: '1' }] }, /must not end with a dot/],
    [{ elements: [{ path, valueType: 'x)' }] }, /not the name of a FHIR data type/],
    [{ elements: [{ path, value: '1', system: 'https://example.invalid/cs|Version 1' }] }, /code system .* is not a valid URI/],
    [{ elements: [{ path, annotationRef: 'a b' }] }, /annotation id "a b" must not contain spaces/],
    [{ elements: [{ path, annotationRef: 'a#b' }] }, /annotation id "a#b" must not contain/],
    [{ resourceType: 'Observation', elements: [{ path: 'Observation.meta.profile', value: PROFILE }] }, /as the profile of the mapping/],
    [{ resourceType: 'Observation', elements: [{ path: 'Observation.extension.url', value: EXTENSION }] }, /as an extension of the mapping/],
    [{ resourceType: 'Blood Pressure', profile: PROFILE }, /"Blood Pressure" is not the name of a FHIR type/],
    [{ profile: 'not a url' }, /profile URL "not a url" must not contain spaces/],
    [{ resourceType: 'My-Model', elements: [{ path: 'My-Model.extension.url', value: EXTENSION }] }, /as an extension of the mapping/],
    [{ extensions: [{ url: 'https://example.invalid/a b' }] }, /extension URL .* must not contain spaces/],
    [{ extensions: [{ url: EXTENSION, packageName: 'my package' }] }, /package of the extension .* must not contain spaces/],
    [{ extensions: [{ url: EXTENSION, packageVersion: '1 beta' }] }, /package of the extension .* must not contain spaces/],
    [{ extensions: [{ url: EXTENSION }, { url: EXTENSION, label: 'Again' }] }, /listed more than once/]
  ])('rejects %j', (data, message) => {
    expect(check(data)).toThrow(message);
  });

  it('changes what the change names, and nothing else', () => {
    // Values as a file can have them; none of them could be added.
    const stored = {
      id: ' a', resourceType: 'My Type', profile: 'not a url', fhirVersion: '4.0', role: 'reviewer', label: 'L',
      extensions: [{ url: EXTENSION }, { url: EXTENSION }, { url: 'a b' }],
      elements: [{ path: 'Observation.value[x]', value: '1' }, { path: 'Observation.component[0].code' }]
    };
    expect(changeMappingData({}, stored)).toEqual(stored);
    expect(changeMappingData({ label: ' New ' }, stored)).toEqual({ ...stored, label: 'New' });
    expect(changeMappingData({ label: '', role: undefined, profile: null }, stored))
      .toEqual({ ...stored, label: undefined, role: undefined, profile: undefined });
    expect(changeMappingData({ label: 'New', profile: stored.profile }, stored)).toEqual({ ...stored, label: 'New' });
    expect(changeMappingData({ profile: PROFILE }, stored)).toEqual({ ...stored, profile: PROFILE });
    expect(() => changeMappingData({ profile: 'no url either' }, stored)).toThrow(/profile URL "no url either"/);
    expect(changeMappingData({ extensions: undefined, elements: null }, stored)).toEqual({ ...stored, extensions: [], elements: [] });

    // Unchanged items of a list stay, whatever their order and that of their keys; new ones are checked.
    const [first, second] = stored.elements;
    expect(changeMappingData({ elements: [second, { value: '1', path: first.path, system: undefined }, { path: ' Observation.code[x] ' }] }, stored).elements)
      .toEqual([second, first, { path: 'Observation.code' }]);
    expect(() => changeMappingData({ elements: [{ ...second, value: 'x' }] }, stored)).toThrow(/square brackets/);
    const [one, two, three] = stored.extensions;
    expect(changeMappingData({ extensions: [three, two] }, stored).extensions).toEqual([three, two]);
    expect(changeMappingData({ extensions: [{ ...one, label: 'E' }, two] }, stored).extensions).toEqual([{ ...one, label: 'E' }, two]);
    expect(() => changeMappingData({ extensions: [one, two, one] }, stored)).toThrow(/more than once/);
  });
});

describe('isUriReference', () => {
  it.each([
    'Observation.component:systolic.value', "Patient.name.where(use='official').given", 'https://example.invalid/cs|1.0', 'urn:oid:1.2.3',
    'https://example.invalid/a%20b#c', '#ann-1', 'a/b:c', ''
  ])('accepts %s', text => expect(isUriReference(text)).toBe(true));

  it.each([
    'a b', 'Patient.name[0]', '50%', 'a%2', 'a#b#c', "Patient.extension('https://example.invalid/e').value", ':a', '1a:b'
  ])('refuses %s', text => expect(isUriReference(text)).toBe(false));
});

describe('toTarget', () => {
  it('writes every part of a mapping in the order of FHIR', () => {
    const target = toTarget(full);
    expect(Object.keys(target)).toEqual(['id', 'extension', 'code', 'equivalence', 'product']);
    expect(target.extension.map(({ url, extension: [code, value] }) => {
      expect(url).toBe(EXTENSION_URLS.targetProperty);
      return [code.valueCode, value.valueString ?? value.valueCoding];
    })).toEqual([
      ['role', { system: ROLE_SYSTEM, code: 'out' }],
      ['label', 'Synthetic observation'],
      ['package', 'example.synthetic#0.0.1'],
      ['extension-package', `${EXTENSION} @scope/example#1.0.0-ballot`]
    ]);
    expect(target.product).toEqual([
      { property: 'Observation.meta.profile', value: PROFILE },
      { property: 'Observation.extension.url', value: EXTENSION, display: 'Synthetic' },
      { property: 'Observation.extension.url', value: `${EXTENSION}-2` },
      { property: 'Observation.status', value: 'final' },
      { property: 'Observation.code', system: 'https://example.invalid/fhir/CodeSystem/synthetic', value: 'SYN-001' },
      { property: 'Observation.value.ofType(integer)', value: '5' },
      { property: 'Observation.category', _value: { extension: [{ url: EXTENSION_URLS.elementSource, valueUri: '#mt-ann-1' }] } },
      { property: 'Observation.subject', _value: { extension: [{ url: EXTENSION_URLS.dataAbsentReason, valueCode: 'unknown' }] } }
    ]);
  });

  it('names a base type when the mapping names none', () => {
    expect(toTarget({ profile: PROFILE, extensions: [{ url: EXTENSION }] }).product.map(({ property }) => property))
      .toEqual(['Resource.meta.profile', 'DomainResource.extension.url']);
  });
});

describe('getTargetSystem', () => {
  it.each([
    ['4.0.1', 'resource-types'], ['R4B', 'resource-types'], [undefined, 'resource-types'], ['unknown', 'resource-types'],
    ['R5', 'fhir-types'], ['5.0.0', 'fhir-types'], ['6.0.0-ballot3', 'fhir-types'], ['10.0.0', 'fhir-types']
  ])('knows the code system of the types of %s', (version, name) => {
    expect(getTargetSystem(version)).toBe(`http://hl7.org/fhir/${name}`);
  });
});

describe('readTarget', () => {
  it('returns what was written', () => {
    expect(roundTrip(full)).toEqual(full);
    const withoutType = { id: 'a', profile: PROFILE, extensions: [{ url: EXTENSION }], elements: [] };
    expect(roundTrip(withoutType)).toEqual(withoutType);
  });

  it('keeps a statement about the profile or the extensions of a target apart from both', () => {
    const elements = [
      { path: 'Observation.meta.profile', annotationRef: 'mt-ann-1' },
      { path: 'Observation.extension.url' },
      { path: 'Observation.component.extension.url', value: EXTENSION }
    ];
    expect(roundTrip({ id: 'a', resourceType: 'Observation', extensions: [], elements }).elements).toEqual(elements);
  });

  it('reads a second profile as a statement about the element', () => {
    const target = store({ id: 'a', resourceType: 'Observation', profile: PROFILE, extensions: [], elements: [
      { path: 'Observation.meta.profile', value: `${PROFILE}-2` }
    ] });
    expect(readTarget(target)).toEqual({
      id: 'a', resourceType: 'Observation', profile: PROFILE, extensions: [],
      elements: [{ path: 'Observation.meta.profile', value: `${PROFILE}-2` }]
    });
  });

  it('ignores what other software adds', () => {
    const target = store({ id: 'a', resourceType: 'Observation', extensions: [], elements: [] });
    const before = readTarget(target);
    const add = (name, value) => target.$children.push(createFhirNode(moddle, name, value));
    add('extension', { url: 'https://example.invalid/other', valueString: 'x' });
    add('extension', { url: EXTENSION_URLS.targetProperty, extension: [{ url: 'code', valueCode: 'other' }, { url: 'value', valueString: 'x' }] });
    add('extension', { url: EXTENSION_URLS.targetProperty });
    add('comment', 'x');
    add('product', { value: 'a row without property' });
    expect(readTarget(target)).toEqual(before);
  });

  /**
   * Any mapping data that can be stored must come back as it was. The values
   * are pseudo-random but the same on every run.
   */
  it('returns any mapping as it was stored', () => {
    let seed = 7;
    const random = n => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >>> 12) % n;
    };
    const pick = list => list[random(list.length)];
    const maybe = make => (random(2) ? make() : undefined);
    const text = () => pick(['x', 'a "b" <d> & e', 'ü € 中', '#1', 'true', '1.50', 'a|b', 'a#b#c', 'http://example.invalid/x#y']);
    const packageName = () => maybe(() => pick(['hl7.fhir.r4.core', '@scope/example']));
    const packageVersion = () => maybe(() => pick(['4.0.1', '1.0.0-ballot', 'current']));
    const paths = ['status', 'code', 'value', 'code.coding.code', 'meta.profile', 'extension.url', "extension.where(url='x').value", 'value.ofType(Quantity).unit'];

    for (let run = 0; run < 2000; run += 1) {
      const resourceType = pick(['Observation', 'DocumentReference', undefined]);
      const data = normalizeMappingData({
        id: maybe(() => 'fm-map-1'),
        resourceType,
        profile: maybe(() => pick([PROFILE, `${PROFILE}|1.0.0`])),
        fhirVersion: pick(['4.0.1', '5.0.0', undefined]),
        packageName: packageName(),
        packageVersion: packageVersion(),
        label: maybe(text),
        role: pick(['input', 'output', undefined]),
        extensions: Array.from({ length: random(3) }, (_, index) => ({
          url: `${EXTENSION}-${index}`, label: maybe(text), packageName: packageName(), packageVersion: packageVersion()
        })),
        elements: Array.from({ length: random(4) }, () => {
          const path = `${resourceType ?? 'Resource'}.${pick(paths)}`;
          const isReserved = /\.(meta\.profile|extension\.url)$/.test(path);
          return {
            path,
            system: maybe(text),
            // A value there means the profile and the extensions, which have fields of their own.
            value: isReserved ? undefined : maybe(text),
            valueType: isReserved ? undefined : pick(['Quantity', 'code', undefined]),
            annotationRef: maybe(() => 'mt-ann-1')
          };
        })
      });
      expect(roundTrip(data)).toEqual(data);
    }
  });
});

describe('writeTarget', () => {
  it('writes the same as a new target when nothing else is there', () => {
    const target = store({ id: 'other', resourceType: 'Encounter', extensions: [], elements: [{ path: 'Encounter.status', value: 'x' }] });
    writeTarget(moddle, target, full);
    expect(JSON.stringify(target)).toBe(JSON.stringify(store(full)));
  });

  it('keeps equal rows apart and drops only the one that is gone', () => {
    const row = { path: 'Observation.category', value: 'a' };
    const data = { id: 'a', resourceType: 'Observation', extensions: [], elements: [row, row, { ...row, value: 'b' }] };
    const target = cloneFhirNode(moddle, store(data));
    writeTarget(moddle, target, { ...data, elements: [row, { ...row, value: 'b' }] });
    expect(readTarget(target).elements).toEqual([row, { ...row, value: 'b' }]);
  });
});

describe('a row that a file states in its own way', () => {
  const FOREIGN = { url: 'https://example.invalid/tool', valueString: 'keep' };
  const load = (product, extension = []) => createFhirNode(moddle, 'target', {
    id: 'a', extension, code: 'Observation', equivalence: 'relatedto', product: [].concat(product)
  });
  const edit = (target, change) => writeTarget(moddle, target, changeMappingData(change, readTarget(target)));

  it.each([
    ['the profile, by a base type', { property: 'Resource.meta.profile', value: PROFILE }],
    ['an extension, by a base type', { property: 'DomainResource.extension.url', value: EXTENSION, display: 'E' }],
    ['a path with [x]', { property: 'Observation.value[x]', system: 'https://example.invalid/cs', value: 'Z', display: 'D' }],
    ['a path with [x] and a type', { property: 'Observation.value[x].ofType(Quantity)', value: '1' }],
    ['a path that is only [x]', { property: '[x]', value: '1' }]
  ])('stays as it is when something else changes: %s', (_, row) => {
    const other = { property: 'Observation.code', value: 'c', display: 'keep 2' };
    const target = load([{ extension: [FOREIGN], ...row }, other]);
    const before = JSON.stringify(target);
    expect(JSON.stringify(edit(target, {}))).toBe(before);
    edit(target, { label: 'L' });
    edit(target, { label: undefined, elements: [...readTarget(target).elements, { path: 'Observation.status', value: 'final' }] });
    edit(target, { elements: readTarget(target).elements.filter(({ path }) => path !== 'Observation.status') });
    expect(JSON.stringify(target)).toBe(before);
  });

  it('gets the new type in its path, and keeps the rest', () => {
    const target = load([
      { extension: [FOREIGN], property: 'Resource.meta.profile', value: PROFILE },
      { extension: [FOREIGN], property: 'Observation.extension.url', value: EXTENSION },
      { extension: [FOREIGN], property: 'Observation.code', value: 'c' }
    ]);
    edit(target, { resourceType: 'Condition' });
    const rows = target.$children.filter(({ $type }) => $type === 'fhir:product').map(({ $children }) => $children.map(({ value, url }) => value ?? url));
    expect(rows).toEqual([
      [FOREIGN.url, 'Condition.meta.profile', PROFILE],
      [FOREIGN.url, 'Condition.extension.url', EXTENSION],
      [FOREIGN.url, 'Observation.code', 'c']
    ]);
  });

  it.each(['both', 'in', 'input', 'output'])('keeps a role of another code system: %s', code => {
    const role = { url: EXTENSION_URLS.targetProperty, extension: [
      { url: 'code', valueCode: 'role' },
      { url: 'value', valueCoding: { system: 'https://example.invalid/roles', code, display: 'D' } }
    ] };
    const target = load([], [role]);
    const before = JSON.stringify(target);
    expect(JSON.stringify(edit(target, {}))).toBe(before);
    const other = readTarget(target).role === 'input' ? 'output' : 'input';
    expect(readTarget(edit(target, { role: other })).role).toBe(other);
    expect(JSON.stringify(target)).toContain(ROLE_SYSTEM);
    expect(JSON.stringify(target)).not.toContain('https://example.invalid/roles');
  });
});

describe('mapping data a ConceptMap can hold, although the editing functions refuse some of it', () => {
  const twice = [
    { url: EXTENSION, packageName: 'example.a', packageVersion: '1' }, { url: EXTENSION, packageName: 'example.b', packageVersion: '2' }
  ];

  it.each([
    ['a logical model as type', { resourceType: 'https://example.invalid/StructureDefinition/Model', profile: PROFILE, extensions: [{ url: EXTENSION, label: 'E' }], elements: [] }],
    ['a type with a hyphen', { resourceType: 'My-Model', profile: PROFILE, extensions: [{ url: EXTENSION }], elements: [] }],
    ['the same extension from two packages', { resourceType: 'Observation', extensions: twice, elements: [] }],
    ['a package version with a space', { resourceType: 'Observation', extensions: [{ url: EXTENSION, packageName: 'example.a', packageVersion: '1 beta' }], elements: [] }]
  ])('reads %s as it was written, and an edit keeps it', (_, data) => {
    const target = store(data);
    expect(readTarget(target)).toEqual(data);
    const before = JSON.stringify(target);
    expect(JSON.stringify(writeTarget(moddle, target, data))).toBe(before);
    expect(readTarget(writeTarget(moddle, target, { ...data, profile: `${PROFILE}-2` }))).toEqual({ ...data, profile: `${PROFILE}-2` });
  });
});

describe('getTargetSystem', () => {
  it('is another one since FHIR R5, however the version is written', () => {
    const since5 = ['5.0.0', 'R5', '6.0.0-ballot3', 'R6', 'r6', '10.0.0'];
    expect(new Set(since5.map(getTargetSystem))).toEqual(new Set(['http://hl7.org/fhir/fhir-types']));
    expect(new Set([undefined, '', '3.0.2', '4.0', 'R4B', 'latest'].map(getTargetSystem))).toEqual(new Set(['http://hl7.org/fhir/resource-types']));
  });
});
