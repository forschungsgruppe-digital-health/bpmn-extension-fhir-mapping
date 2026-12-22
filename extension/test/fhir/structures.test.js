import { describe, expect, it } from 'vitest';
import {
  STRUCTURE_LIMITS,
  StructureCollector,
  summarizeTypeStructure
} from '../../src/fhir/structures.js';
import { codeSystem, structureDefinition, typeDefinition, valueSet } from './helpers/packages.js';

const VS = 'http://example.org/fhir/ValueSet';
const CS = 'http://example.org/fhir/CodeSystem';

/** The value sets kept when an element is bound to each of `bound`. */
function enumerate(resources, bound) {
  const collector = new StructureCollector();
  collector.add(typeDefinition('SyntheticThing', bound.map((id, position) => ({
    path: `code${position}`, type: [{ code: 'code' }], binding: { strength: 'required', valueSet: `${VS}/${id}|1.0.0` }
  }))));
  for (const resource of resources) collector.add(resource);
  return Object.fromEntries(collector.finish().valueSets.map(({ url, systems }) => [url.slice(VS.length + 1), systems]));
}

describe('summarizeTypeStructure', () => {
  it('reduces the snapshot to one row per element, in its order', () => {
    expect(summarizeTypeStructure(typeDefinition('SyntheticThing', [
      { path: 'id', type: [{ code: 'http://hl7.org/fhirpath/System.String' }] },
      { path: 'status', type: [{ code: 'code' }], binding: { strength: 'required', valueSet: `${VS}/status|4.0.1` } },
      { path: 'definition[x]', type: [
        { code: 'canonical', targetProfile: ['http://hl7.org/fhir/StructureDefinition/SyntheticOther', 'http://example.org/fhir/StructureDefinition/own'] },
        { code: 'uri' }
      ] },
      { path: 'action', max: '*', type: [{ code: 'BackboneElement' }] },
      { path: 'action.id', representation: ['xmlAttr'], type: [{ code: 'http://hl7.org/fhirpath/System.String' }] },
      { path: 'action.action', max: '*', contentReference: '#SyntheticThing.action' },
      { path: 'action.contained', max: '0', type: [{ code: 'Resource' }] }
    ]))).toEqual({
      type: 'SyntheticThing',
      kind: 'resource',
      elements: [
        ['id', ['id']],
        ['status', ['code'], '', `${VS}/status`, 'required'],
        ['definition[x]', [['canonical', 'SyntheticOther', 'http://example.org/fhir/StructureDefinition/own'], 'uri']],
        ['action', ['BackboneElement'], '*'],
        ['action.id', ['string'], '@'],
        ['action.action', '#SyntheticThing.action', '*'],
        ['action.contained', ['Resource']]
      ]
    });
  });

  it('keeps data types and says when a type is abstract', () => {
    expect(summarizeTypeStructure(typeDefinition('SyntheticType', [{ path: 'id' }], { kind: 'complex-type', abstract: true })))
      .toMatchObject({ kind: 'complex-type', abstract: true });
  });

  it.each([
    ['a profile', structureDefinition()],
    ['a primitive type', typeDefinition('string', [{ path: 'value' }], { kind: 'primitive-type' })],
    ['a logical model', typeDefinition('SyntheticModel', [{ path: 'x' }], { kind: 'logical' })],
    ['a definition without snapshot', typeDefinition('SyntheticThing', [], { snapshot: undefined })],
    ['a definition without elements', typeDefinition('SyntheticThing', [])],
    ['a type name that is none', typeDefinition('Synthetic Thing', [{ path: 'id' }])],
    ['another resource', valueSet('x')],
    ['nothing', null]
  ])('passes over %s', (_label, resource) => {
    expect(summarizeTypeStructure(resource)).toBeUndefined();
  });

  it('survives malformed elements and skips an absurdly large type', () => {
    const structure = summarizeTypeStructure(typeDefinition('SyntheticThing', [
      { path: 'a', type: 'code' }, { path: 'b', type: [null, { code: 5 }] }, { path: 'c', type: [{ code: 'code' }], binding: { valueSet: 7 } },
      { path: 'd', type: [{ code: 'code' }], binding: { valueSet: `${VS}/x`, strength: 'bogus' } }
    ]));
    expect(structure.elements).toEqual([['a', []], ['b', []], ['c', ['code']], ['d', ['code'], '', `${VS}/x`, 'example']]);
    const many = Array.from({ length: STRUCTURE_LIMITS.maxElements + 1 }, (_, position) => ({ path: `e${position}` }));
    expect(summarizeTypeStructure(typeDefinition('SyntheticThing', many))).toBeUndefined();
  });
});

describe('StructureCollector – value sets', () => {
  const colours = codeSystem('colours', ['red', 'green', { code: 'blue', concept: [{ code: 'navy' }] }]);

  it('enumerates listed codes, whole code systems and value sets of value sets', () => {
    expect(enumerate([
      colours,
      valueSet('listed', { include: [{ system: `${CS}/colours|1.0.0`, concept: [{ code: 'green' }, { code: 'red' }] }] }),
      valueSet('system', { include: [{ system: `${CS}/colours` }] }),
      valueSet('nested', { include: [{ valueSet: [`${VS}/listed`] }, { system: 'urn:synthetic', concept: [{ code: 'x' }] }] }),
      valueSet('without', { include: [{ system: `${CS}/colours` }], exclude: [{ system: `${CS}/colours`, concept: [{ code: 'red' }] }] }),
      valueSet('both', { include: [{ system: `${CS}/colours`, valueSet: [`${VS}/listed`] }] })
    ], ['listed', 'system', 'nested', 'without', 'both'])).toEqual({
      listed: [[`${CS}/colours`, ['green', 'red']]],
      system: [[`${CS}/colours`, ['red', 'green', 'blue', 'navy']]],
      nested: [[`${CS}/colours`, ['green', 'red']], ['urn:synthetic', ['x']]],
      without: [[`${CS}/colours`, ['green', 'blue', 'navy']]],
      both: [[`${CS}/colours`, ['red', 'green']]]
    });
  });

  it('leaves out what the package does not enumerate, rather than half of it', () => {
    expect(enumerate([
      colours,
      { ...codeSystem('fragment', ['a']), content: 'fragment' },
      valueSet('unknown-system', { include: [{ system: 'urn:elsewhere' }] }),
      valueSet('incomplete-system', { include: [{ system: `${CS}/fragment` }] }),
      valueSet('filtered', { include: [{ system: `${CS}/colours`, filter: [{ property: 'x', op: '=', value: 'y' }] }] }),
      valueSet('partly', { include: [{ system: `${CS}/colours` }, { system: 'urn:elsewhere' }] }),
      valueSet('missing-part', { include: [{ valueSet: [`${VS}/absent`] }] }),
      valueSet('unknown-exclude', { include: [{ system: `${CS}/colours` }], exclude: [{ system: 'urn:elsewhere' }] }),
      valueSet('itself', { include: [{ valueSet: [`${VS}/itself`] }] }),
      valueSet('empty', {}),
      valueSet('damaged', { include: 'x' })
    ], ['unknown-system', 'incomplete-system', 'filtered', 'partly', 'missing-part', 'unknown-exclude', 'itself', 'empty', 'damaged', 'absent']))
      .toEqual({});
  });

  it('keeps bound value sets only', () => {
    expect(enumerate([colours, valueSet('unbound', { include: [{ system: `${CS}/colours` }] })], [])).toEqual({});
  });

  it('bounds the work untrusted value sets can cause', () => {
    const codes = Array.from({ length: STRUCTURE_LIMITS.maxCodes }, (_, position) => `c${position}`);
    const large = valueSet('large', { include: [{ system: 'urn:large', concept: codes.map(code => ({ code })) }] });
    const copies = Array.from({ length: 300 }, (_, position) => valueSet(`copy${position}`, { include: [{ valueSet: [`${VS}/large`] }] }));
    const kept = Object.keys(enumerate([large, ...copies], ['large', ...copies.map(copy => copy.id)]));
    expect(kept).toContain('copy0');
    expect(kept.length).toBeLessThanOrEqual(STRUCTURE_LIMITS.maxExpansion / STRUCTURE_LIMITS.maxCodes + 1);

    const tooMany = [...codes, 'one-more'].map(code => ({ code }));
    const parts = Array.from({ length: STRUCTURE_LIMITS.maxValueSetParts + 1 }, () => ({ system: 'urn:x', concept: [{ code: 'x' }] }));
    const chain = Array.from({ length: 12 }, (_, position) => valueSet(`chain${position}`, { include: [{ valueSet: [`${VS}/chain${position + 1}`] }] }));
    expect(enumerate([
      valueSet('too-many', { include: [{ system: 'urn:x', concept: tooMany }] }),
      valueSet('too-many-parts', { include: parts }),
      ...chain,
      valueSet('chain12', { include: [{ system: 'urn:x', concept: [{ code: 'x' }] }] })
    ], ['too-many', 'too-many-parts', 'chain0'])).toEqual({});
  });

  it('is not misled by names that mean something to JavaScript', () => {
    const systems = enumerate([valueSet('proto', { include: [{ system: '__proto__', concept: [{ code: 'constructor' }, { code: '__proto__' }] }] })], ['proto']);
    expect(systems.proto).toEqual([['__proto__', ['constructor', '__proto__']]]);
  });

  it('walks deeply nested concepts without recursion', () => {
    let concept = { code: 'c0' };
    for (let depth = 1; depth < 4000; depth += 1) concept = { code: `c${depth}`, concept: [concept] };
    const systems = enumerate([codeSystem('deep', [concept]), valueSet('deep', { include: [{ system: `${CS}/deep` }] })], ['deep']);
    expect(systems.deep[0][1]).toHaveLength(4000);
  });
});
