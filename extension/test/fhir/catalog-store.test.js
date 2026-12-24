import { describe, expect, it } from 'vitest';
import { createFhirPackageIndex } from '../../src/fhir/index.js';
import { createCatalogStore } from '../../src/fhir/catalog-store.js';
import { SYNTHETIC_IG, resourceDefinition, structureDefinition, syntheticIgResources } from './helpers/packages.js';

const SD = 'http://example.org/fhir/StructureDefinition';
const CORE = 'http://hl7.org/fhir/StructureDefinition';
const R4 = ['4.0.1'];
const ig = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
const types = (name, overrides, fhirVersion = '4.0.1') => createFhirPackageIndex(
  { name, version: '1.0.0', fhirVersions: [fhirVersion] },
  [resourceDefinition('SyntheticThing', { fhirVersion, ...overrides })]
);
const thingProfile = (fhirVersion = '4.0.1', name = 'example.synthetic.profiles') => createFhirPackageIndex(
  { name, version: '0.0.1', fhirVersions: [fhirVersion] },
  [structureDefinition({ id: 'thing-profile', name: 'ThingProfile', type: 'SyntheticThing', fhirVersion })]
);
const store = (kinds = ['resource', 'profile'], order = []) => createCatalogStore({ fhirVersion: '4.0.1', kinds, order });
const snapshot = (held, versions = R4) => ({
  packages: held.list(), entries: held.search({}, versions).entries, facets: held.facets({}, versions)
});
const permutations = list => (list.length < 2 ? [list] : list.flatMap((item, position) => permutations(
  [...list.slice(0, position), ...list.slice(position + 1)]
).map(rest => [item, ...rest])));

describe('createCatalogStore', () => {
  it('holds packages and answers synchronously', () => {
    const held = store();
    expect(held.list()).toEqual([]);
    expect(held.search({}, R4)).toEqual({ entries: [], total: 0 });
    expect(held.get(`${SD}/synthetic-order`, R4)).toBeUndefined();

    expect(held.add(ig())).toEqual({ name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1', entries: 2, license: '', source: 'added' });
    expect(held.find('example.synthetic.ig')).toMatchObject({ version: '1.2.3' });
    expect(held.search({ text: 'order' }, R4).entries.map(entry => entry.name)).toEqual(['SyntheticOrder']);
    expect(held.get(`${SD}/synthetic-order|1.2.3`, R4)).toMatchObject({ name: 'SyntheticOrder', type: 'ServiceRequest' });
    expect(held.get(42, R4)).toBeUndefined();

    // what the store hands out is a copy
    held.list()[0].entries = 99;
    held.find('example.synthetic.ig').entries = 99;
    expect(held.list()[0].entries).toBe(2);

    expect(held.remove('example.synthetic.ig')).toBe(true);
    expect(held.remove('example.synthetic.ig')).toBe(false);
    expect(held.find('example.synthetic.ig')).toBeUndefined();
    expect(held.search({}, R4).total).toBe(0);
  });

  it('applies the kinds of the store unless a package states its own, and records the source', () => {
    const held = store(['resource']);
    expect(held.add(ig()).entries).toBe(0);
    expect(held.add(ig(), { kinds: ['extension', 'profile'], source: 'registry' })).toMatchObject({ entries: 4, source: 'registry' });
    expect(held.list()).toHaveLength(1);
    expect(held.search({}, R4).entries.map(entry => entry.kind)).toEqual(['profile', 'profile', 'extension', 'extension']);
    expect(() => held.add({ name: 'x' })).toThrow(expect.objectContaining({ kind: 'format' }));
    expect(() => held.add(ig(), { kinds: ['datatype'] })).toThrow(/kinds must be an array of resource, profile, extension/);
    expect(() => held.add(ig(), { kinds: 'profile' })).toThrow(TypeError);
    expect(held.list()).toHaveLength(1); // a rejected package changes nothing
  });

  it('answers for the FHIR versions asked for, one result per URL', () => {
    const held = store();
    held.add(types('example.r4', { description: 'R4.' }));
    held.add(types('example.r5', { description: 'R5.' }, '5.0.0'));
    const released = versions => held.search({ text: 'SyntheticThing' }, versions).entries
      .map(entry => entry.releases.map(({ fhirVersion }) => fhirVersion));
    expect(released(['4.0.1'])).toEqual([['4.0.1']]);
    expect(released(['4.0.1', '5.0.0'])).toEqual([['4.0.1', '5.0.0']]);
    expect(released(['R5', '4.0'])).toEqual([['5.0.0', '4.0.1']]); // any spelling, in this order
    expect(released(['R5', '5.0.0', 'R9'])).toEqual([['5.0.0']]);
    expect(released([])).toEqual([]);

    const url = `${CORE}/SyntheticThing`;
    expect(held.get(url, ['R5', 'R4']).description).toBe('R5.');
    expect(held.get(url, ['4.3.0', 'R4']).description).toBe('R4.');
    expect(held.get(url, ['4.3.0'])).toBeUndefined();
  });

  it('shows the definition of the first package for a URL, whatever order the packages came in', () => {
    const packages = [
      types('hl7.fhir.r4.core', { description: 'Core.' }),
      types('example.listed', { description: 'Listed.' }),
      types('example.a', { description: 'A.' }),
      types('example.b', { description: 'B.' })
    ];
    for (const order of permutations(packages)) {
      const held = store(['resource'], ['example.listed']);
      for (const index of order) held.add(index);
      // the core package, the listed ones, the others by name
      expect(held.list().map(pkg => pkg.name)).toEqual(['hl7.fhir.r4.core', 'example.listed', 'example.a', 'example.b']);
      expect(held.search({}, R4).entries.map(entry => entry.description)).toEqual(['Core.']);
      held.remove('hl7.fhir.r4.core');
      expect(held.get(`${CORE}/SyntheticThing`, R4).description).toBe('Listed.');
    }
    // a core package that is listed keeps the place it has there
    const held = store(['resource'], ['example.listed', 'hl7.fhir.r4.core']);
    for (const index of packages) held.add(index);
    expect(held.get(`${CORE}/SyntheticThing`, R4).description).toBe('Listed.');
  });

  it('compares package names without case, as registries do', () => {
    const held = store();
    held.add(types('Example.First'));
    held.add(types('example.first', { description: 'Again.' }));
    expect(held.list().map(pkg => pkg.name)).toEqual(['example.first']);
    expect(held.find('EXAMPLE.first')).toBeDefined();
    expect(held.remove('EXAMPLE.first')).toBe(true);
  });

  it('finds the first package index with a property', () => {
    const held = store();
    held.add(types('example.r5', {}, '5.0.0'));
    held.add(types('example.first'));
    expect(held.findIndex(index => index.fhirVersion === '5.0.0').name).toBe('example.r5');
    expect(held.findIndex(() => true).name).toBe('example.first');
    expect(held.findIndex(() => false)).toBeUndefined();
  });

  it('derives inherited classification from the packages it holds, in precedence order', () => {
    const held = store();
    const profile = () => held.get(`${SD}/thing-profile`, R4);
    held.add(thingProfile());
    const before = profile();
    expect(before.workflowPattern).toBeNull();
    expect(before).not.toHaveProperty('category');

    // a package that defines the resource type arrives: the profile inherits
    held.add(types('example.request', { workflow: 'Request', category: 'Synthetic.One' }));
    expect(profile()).toMatchObject({ category: 'Synthetic.One', workflowPattern: 'request' });
    // the definition that is visible speaks for the type
    held.add(types('example.event', { workflow: 'Event' }));
    expect(profile()).toMatchObject({ workflowPattern: 'event' });
    // and nothing is left of either once both are gone
    held.remove('example.event');
    expect(profile()).toMatchObject({ workflowPattern: 'request' });
    held.remove('example.request');
    expect(profile()).toEqual(before);
  });

  it('keeps apart what the releases say, in every loading order', () => {
    const packages = [
      types('hl7.fhir.r4.core', { workflow: 'Request', category: 'Synthetic.Four' }, '4.0.1'),
      types('hl7.fhir.r5.core', { workflow: 'Event', category: 'Synthetic.Five' }, '5.0.0'),
      thingProfile('4.0.1', 'example.profiles.r4'),
      thingProfile('5.0.0', 'example.profiles.r5'),
      thingProfile('4.3.0', 'example.profiles.r4b')
    ];
    const versions = ['4.0.1', '4.3.0', '5.0.0'];
    const snapshots = permutations(packages).map(order => {
      const held = store();
      for (const index of order) held.add(index);
      return snapshot(held, versions);
    });
    expect(snapshots).toHaveLength(120);
    const profile = snapshots[0].entries.find(entry => entry.name === 'ThingProfile');
    expect(profile.releases.map(entry => [entry.fhirVersion, entry.category, entry.workflowPattern])).toEqual([
      ['4.0.1', 'Synthetic.Four', 'request'],
      ['4.3.0', undefined, null], // no package says what the type is in R4B
      ['5.0.0', 'Synthetic.Five', 'event']
    ]);
    for (const other of snapshots) expect(other).toEqual(snapshots[0]);
  });

  it('sorts definitions of another release in a package to that release', () => {
    const held = store();
    held.add(createFhirPackageIndex({ name: 'example.mixed', version: '1.0.0', fhirVersions: ['4.0.1'] }, [
      structureDefinition({ id: 'a', fhirVersion: '4.0.0' }), structureDefinition({ id: 'b', fhirVersion: '5.0.0' })
    ]));
    expect(held.search({}, R4).entries.map(entry => [entry.url, entry.fhirVersion])).toEqual([[`${SD}/a`, '4.0.1']]);
    expect(held.search({}, ['5.0.0']).entries.map(entry => entry.url)).toEqual([`${SD}/b`]);
  });

  it('answers alike for the same packages, whatever happened before', () => {
    const used = store(['resource', 'profile', 'extension']);
    used.add(types('example.request', { workflow: 'Request' }));
    used.add(ig());
    used.search({}, R4);
    used.add(thingProfile());
    used.facets({}, R4);
    used.remove('example.request');
    used.remove('example.synthetic.ig');
    used.add(ig());

    const fresh = store(['resource', 'profile', 'extension']);
    fresh.add(thingProfile());
    fresh.add(ig());
    expect(snapshot(used)).toEqual(snapshot(fresh));
  });

  it('is left as it was by a package that cannot be turned into entries', () => {
    const held = store();
    held.add(types('example.request', { workflow: 'Request' }));
    held.add(thingProfile());
    held.add(ig());
    const before = snapshot(held);

    // hand-made indexes in which one definition is damaged
    const broken = (name, damaged) => ({
      ...ig(),
      name,
      definitions: [
        // would change what the profile above inherits, if it were taken
        { kind: 'resource', name: 'SyntheticThing', type: 'SyntheticThing', url: `${CORE}/SyntheticThing`, workflowPatterns: ['event'] },
        { kind: 'profile', name: 'SyntheticBroken', type: 'Observation', url: `${SD}/broken`, ...damaged }
      ]
    });
    for (const damaged of [{ url: undefined }, { category: 7 }, { maturity: 3 }, { standardsStatus: {} }, { workflowPatterns: [null] }]) {
      // as a new package, and in place of one that is held
      expect(() => held.add(broken('example.broken', damaged))).toThrow(expect.objectContaining({ kind: 'format' }));
      expect(() => held.add(broken('example.request', damaged))).toThrow(expect.objectContaining({ kind: 'format' }));
    }
    expect(snapshot(held)).toEqual(before);
    expect(held.find('example.broken')).toBeUndefined();

    // and it goes on working
    expect(held.add(types('example.later')).entries).toBe(1);
    expect(held.remove('example.later')).toBe(true);
    expect(snapshot(held)).toEqual(before);
  });
});
