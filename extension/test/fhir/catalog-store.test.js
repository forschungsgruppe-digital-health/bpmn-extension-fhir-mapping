import { describe, expect, it } from 'vitest';
import { createFhirPackageIndex } from '../../src/fhir/index.js';
import { CATALOG_KINDS, createCatalogStore } from '../../src/fhir/catalog-store.js';
import { SYNTHETIC_IG, resourceDefinition, structureDefinition, syntheticIgResources } from './helpers/packages.js';

const SD = 'http://example.org/fhir/StructureDefinition';
const CORE = 'http://hl7.org/fhir/StructureDefinition';
const ig = () => createFhirPackageIndex(SYNTHETIC_IG, syntheticIgResources());
const types = (name, overrides, fhirVersion = '4.0.1') => createFhirPackageIndex(
  { name, version: '1.0.0', fhirVersions: [fhirVersion] },
  [resourceDefinition('SyntheticThing', { fhirVersion, ...overrides })]
);
const thingProfile = () => createFhirPackageIndex(
  { name: 'example.synthetic.profiles', version: '0.0.1', fhirVersions: ['4.0.1'] },
  [structureDefinition({ id: 'thing-profile', name: 'ThingProfile', type: 'SyntheticThing' })]
);
const store = (kinds = ['resource', 'profile']) => createCatalogStore({ fhirVersion: '4.0.1', kinds });
const snapshot = held => ({ packages: held.list(), entries: held.search().entries });

describe('createCatalogStore', () => {
  it('holds packages and answers synchronously', () => {
    const held = store();
    expect(CATALOG_KINDS).toEqual(['resource', 'profile', 'extension']);
    expect(held.list()).toEqual([]);
    expect(held.search()).toEqual({ entries: [], total: 0 });
    expect(held.get(`${SD}/synthetic-order`)).toBeUndefined();

    expect(held.add(ig())).toEqual({ name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1', entries: 2, source: 'added' });
    expect(held.has('example.synthetic.ig')).toBe(true);
    expect(held.search({ text: 'order' }).entries.map(entry => entry.name)).toEqual(['SyntheticOrder']);
    expect(held.get(`${SD}/synthetic-order|1.2.3`)).toMatchObject({ name: 'SyntheticOrder', type: 'ServiceRequest' });
    expect(held.get(42)).toBeUndefined();

    // what the store hands out is a copy
    held.list()[0].entries = 99;
    expect(held.list()[0].entries).toBe(2);

    expect(held.remove('example.synthetic.ig')).toBe(true);
    expect(held.remove('example.synthetic.ig')).toBe(false);
    expect(held.has('example.synthetic.ig')).toBe(false);
    expect(held.search().total).toBe(0);
  });

  it('applies the kinds of the store unless a package states its own, and records the source', () => {
    const held = store(['resource']);
    expect(held.add(ig()).entries).toBe(0);
    expect(held.add(ig(), { kinds: ['extension', 'profile'], source: 'registry' })).toMatchObject({ entries: 4, source: 'registry' });
    expect(held.list()).toHaveLength(1);
    expect(held.search().entries.map(entry => entry.kind)).toEqual(['profile', 'profile', 'extension', 'extension']);
    expect(() => held.add({ name: 'x' })).toThrow(expect.objectContaining({ kind: 'format' }));
    expect(() => held.add(ig(), { kinds: ['datatype'] })).toThrow(/kinds must be an array of resource, profile, extension/);
    expect(() => held.add(ig(), { kinds: 'profile' })).toThrow(TypeError);
    expect(held.list()).toHaveLength(1); // a rejected package changes nothing
  });

  it('shows the definition of the first package for a URL, within one FHIR release', () => {
    const held = store();
    held.add(types('example.first', { description: 'First.' }));
    held.add(types('example.second', { description: 'Second.' }));
    held.add(types('example.r5', { description: 'R5.' }, '5.0.0'));
    expect(held.search({ text: 'SyntheticThing' }).entries.map(entry => [entry.package.name, entry.fhirVersion])).toEqual([
      ['example.first', '4.0.1'],
      ['example.r5', '5.0.0']
    ]);
    // get() prefers the release of the store
    expect(held.get(`${CORE}/SyntheticThing`).package.name).toBe('example.first');
    expect(createCatalogStore({ fhirVersion: '5.0.0', kinds: ['resource'] }).get(`${CORE}/SyntheticThing`)).toBeUndefined();

    held.prioritize(['example.second', 'example.unknown']);
    expect(held.list().map(pkg => pkg.name)).toEqual(['example.second', 'example.first', 'example.r5']);
    expect(held.get(`${CORE}/SyntheticThing`).package.name).toBe('example.second');
    held.remove('example.second');
    held.remove('example.first');
    expect(held.get(`${CORE}/SyntheticThing`)).toMatchObject({ fhirVersion: '5.0.0' }); // the only one left
  });

  it('compares package names without case, as registries do', () => {
    const held = store();
    held.add(types('Example.First'));
    held.add(types('example.first', { description: 'Again.' }));
    expect(held.list().map(pkg => pkg.name)).toEqual(['example.first']);
    expect(held.has('EXAMPLE.first')).toBe(true);
    expect(held.remove('EXAMPLE.first')).toBe(true);
  });

  it('finds the first package index with a property', () => {
    const held = store();
    held.add(types('example.first'));
    held.add(types('example.r5', {}, '5.0.0'));
    expect(held.findIndex(index => index.fhirVersion === '5.0.0').name).toBe('example.r5');
    expect(held.findIndex(() => true).name).toBe('example.first');
    expect(held.findIndex(() => false)).toBeUndefined();
  });

  it('moves a replaced package to the end', () => {
    const held = store();
    held.add(types('example.first'));
    held.add(types('example.second'));
    held.add(types('example.first', { description: 'Again.' }));
    expect(held.list().map(pkg => pkg.name)).toEqual(['example.second', 'example.first']);
  });

  it('derives inherited classification from the packages it holds, in precedence order', () => {
    const request = { workflow: 'Request', category: 'Clinical.Care Provision' };
    const held = store();
    held.add(thingProfile());
    const before = held.get(`${SD}/thing-profile`);
    expect(before.workflowPattern).toBeNull();

    // a package that defines the resource type arrives: the profile inherits
    held.add(types('example.request', request));
    expect(held.get(`${SD}/thing-profile`)).toMatchObject({ level: 4, workflowPattern: 'request' });
    // a second definition of the type does not speak for it …
    held.add(types('example.event', { workflow: 'Event' }));
    expect(held.get(`${SD}/thing-profile`)).toMatchObject({ workflowPattern: 'request' });
    // … until it comes first
    held.prioritize(['example.event']);
    expect(held.get(`${SD}/thing-profile`)).toMatchObject({ workflowPattern: 'event' });
    expect(held.list().find(pkg => pkg.name === 'example.synthetic.profiles').entries).toBe(1);
    // and nothing is left of either once both are gone
    held.remove('example.event');
    expect(held.get(`${SD}/thing-profile`)).toMatchObject({ workflowPattern: 'request' });
    held.remove('example.request');
    expect(held.get(`${SD}/thing-profile`)).toEqual(before);
  });

  it('answers alike for the same packages, whatever happened before', () => {
    const used = store(['resource', 'profile', 'extension']);
    used.add(types('example.request', { workflow: 'Request' }));
    used.add(ig());
    used.add(thingProfile());
    used.remove('example.request');
    used.remove('example.synthetic.ig');
    used.add(ig());

    const fresh = store(['resource', 'profile', 'extension']);
    fresh.add(thingProfile());
    fresh.add(ig());
    expect(snapshot(used)).toEqual(snapshot(fresh));
  });

  it('keeps the entries of a package when nothing they depend on changed', () => {
    const held = store();
    held.add(thingProfile());
    const entry = held.get(`${SD}/thing-profile`);
    held.add(ig()); // defines no resource type
    held.remove('example.synthetic.ig');
    held.prioritize(['example.synthetic.profiles']);
    expect(held.get(`${SD}/thing-profile`)).toBe(entry);
  });

  it('builds again only the packages that asked about a resource type that changed', () => {
    const held = store(['resource', 'profile', 'extension']);
    held.add(thingProfile());
    held.add(ig()); // profiles on Observation and ServiceRequest, extensions on other types
    const profile = held.get(`${SD}/thing-profile`);
    const order = held.get(`${SD}/synthetic-order`);

    // a resource type nobody asked about: every entry stays the object it was
    held.add(createFhirPackageIndex(
      { name: 'example.unrelated', version: '1.0.0', fhirVersions: ['4.0.1'] },
      [resourceDefinition('SyntheticUnrelated', { workflow: 'Event' })]
    ));
    const unrelated = held.get(`${CORE}/SyntheticUnrelated`);
    expect(held.get(`${SD}/thing-profile`)).toBe(profile);
    expect(held.get(`${SD}/synthetic-order`)).toBe(order);

    // the type of one profile arrives: that package is built again, the others are not
    held.add(types('example.request', { workflow: 'Request' }));
    expect(held.get(`${SD}/thing-profile`)).not.toBe(profile);
    expect(held.get(`${SD}/thing-profile`)).toMatchObject({ workflowPattern: 'request' });
    expect(held.get(`${SD}/synthetic-order`)).toBe(order);
    expect(held.get(`${CORE}/SyntheticUnrelated`)).toBe(unrelated);
  });

  it('is left as it was by a package that cannot be turned into entries', () => {
    const held = store();
    held.add(types('example.request', { workflow: 'Request' }));
    held.add(thingProfile());
    held.add(ig());
    const before = snapshot(held);
    const entry = held.get(`${SD}/thing-profile`);

    // a hand-made index in which one definition has no URL
    const broken = (name, version) => ({
      ...ig(),
      name,
      version,
      fhirVersion: '4.0.1',
      definitions: [
        // would change what the profile above inherits, if it were taken
        { kind: 'resource', name: 'SyntheticThing', type: 'SyntheticThing', url: `${CORE}/SyntheticThing`, workflowPatterns: ['event'] },
        { kind: 'profile', name: 'SyntheticBroken', type: 'Observation' }
      ]
    });
    // as a new package, and in place of one that is held
    expect(() => held.add(broken('example.broken', '1.0.0'))).toThrow(expect.objectContaining({ kind: 'format' }));
    expect(() => held.add(broken('example.request', '2.0.0'))).toThrow(expect.objectContaining({ kind: 'format' }));
    expect(snapshot(held)).toEqual(before);
    expect(held.has('example.broken')).toBe(false);
    expect(held.get(`${SD}/thing-profile`)).toBe(entry);

    // and it goes on working
    expect(held.add(types('example.later')).entries).toBe(1);
    expect(held.remove('example.later')).toBe(true);
    held.prioritize(['example.synthetic.ig']);
    expect(held.remove('example.request')).toBe(true);
    expect(held.get(`${SD}/thing-profile`).workflowPattern).toBeNull();
  });
});
