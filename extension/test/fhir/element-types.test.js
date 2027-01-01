import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getElementTypes, lacksElement } from '../../src/fhir/element-types.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { readReleaseFacts } from '../helpers/fhir-fixtures.js';
import { createModdle } from '../helpers/moddle.js';

/** The types of an element, from the real core package of a release. */
const typesOf = (path, release = 'R4') => getElementTypes(readReleaseFacts(release).getType, path);

describe('getElementTypes', () => {
  it('returns the type of an element of a resource', () => {
    expect(typesOf('Observation.status')).toEqual([ 'code' ]);
    expect(typesOf('Observation.referenceRange.low')).toEqual([ 'Quantity' ]);
    expect(typesOf('Patient.id')).toEqual([ 'id' ]);
  });

  it('returns every type of an element with a choice, with or without [x]', () => {
    const types = [ 'dateTime', 'Period', 'Timing', 'instant' ];
    expect(typesOf('Observation.effective')).toEqual(types);
    expect(typesOf('Observation.effective[x]')).toEqual(types);
    // the name FHIR JSON and XML use is not a path
    expect(typesOf('Observation.effectiveDateTime')).toEqual([]);
  });

  it('follows the path into data types and repeated content', () => {
    expect(typesOf('Observation.code.coding.code')).toEqual([ 'code' ]);
    expect(typesOf('Observation.meta.profile')).toEqual([ 'canonical' ]);
    expect(typesOf('Observation.component.referenceRange.low')).toEqual([ 'Quantity' ]); // contentReference
    expect(typesOf('PlanDefinition.action.action.action.title')).toEqual([ 'string' ]);
  });

  it('goes on below a choice only when ofType() chooses', () => {
    expect(typesOf('Observation.value.unit')).toEqual([]);
    expect(typesOf('Observation.value.ofType(Quantity).unit')).toEqual([ 'string' ]);
    expect(typesOf('Observation.value[x].ofType(CodeableConcept)')).toEqual([ 'CodeableConcept' ]);
  });

  it('gives a slice the types of the element it slices', () => {
    expect(typesOf('Observation.component:systolic.code')).toEqual(typesOf('Observation.component.code'));
    expect(typesOf('Observation.component:systolic.code')).toEqual([ 'CodeableConcept' ]);
    expect(typesOf('Observation.component:systolic')).toEqual([ 'BackboneElement' ]);
    expect(typesOf('Observation.value:quantity.ofType(Quantity).unit')).toEqual([ 'string' ]);
    expect(typesOf('Observation.nope:systolic.code')).toEqual([]);
  });

  it('reads the release it is given', () => {
    expect(typesOf('ServiceRequest.code', 'R4')).toEqual([ 'CodeableConcept' ]);
    expect(typesOf('ServiceRequest.code', 'R5')).toEqual([ 'CodeableReference' ]);
  });

  it('returns nothing for what the packages do not know', () => {
    for (const path of [ '', 'Observation', 'Observation.', 'Observation.nope', 'Observation.status.nope', 'Nope.status', 'constructor.name' ]) {
      expect(typesOf(path), path).toEqual([]);
    }
  });
});

describe('lacksElement', () => {
  const lacks = (path, type = 'Observation', release = 'R4') => lacksElement(readReleaseFacts(release).getType, type, path);

  it.each([
    'Observation.statsu', 'Observation.nonexistent', 'Patient.name', 'Patient',
    'statsu', 'component.nope', 'Observation.component:systolic.nope', 'Observation.nope:systolic.code',
    'Observation.code.coding.nope', 'Observation.component.referenceRange.nope', 'Observation.value.ofType(Quantity).nope',
    'Observation.subjekt.resolve().name', 'Observation.subject.name', 'DomainResource.nope', 'Observation.',
    // the name in FHIR JSON and XML is not a path
    'Observation.valueQuantity'
  ])('is true for %s', path => expect(lacks(path)).toBe(true));

  it.each([
    'Observation', 'Observation.status', 'status', 'code.coding.code', 'Observation.value', 'Observation.value[x]',
    // elements without a data type of their own
    'Observation.component.referenceRange', 'Observation.component.referenceRange.low.value',
    // slices, with and without the type
    'Observation.component:systolic', 'Observation.component:systolic.code', 'component:systolic.value', 'Observation.extension:synthetic.value',
    // one of several types has the element
    'Observation.value.unit', 'Observation.value.ofType(Quantity).unit',
    // a type the resource is based on
    'Resource.meta.profile', 'DomainResource.text',
    // what a function returns, and whatever else is no plain name, is not known
    'Observation.subject.resolve().name', "Observation.component.where(code='a.b').nope", 'Observation.component[0].nope', '%resource.nope',
    // the elements of a primitive type, and a resource of any type
    'Observation.status.extension', 'Observation.contained.name'
  ])('is false for %s', path => expect(lacks(path)).toBe(false));

  it('follows an element that contains itself', () => {
    expect(lacks('Questionnaire.item.item', 'Questionnaire')).toBe(false);
    expect(lacks('Questionnaire.item.item.item.linkId', 'Questionnaire')).toBe(false);
    expect(lacks('Questionnaire.item.item.item.nope', 'Questionnaire')).toBe(true);
  });

  it('asks the FHIR version of the mapping', () => {
    expect(lacks('PlanDefinition.actor', 'PlanDefinition', 'R4')).toBe(true);
    expect(lacks('PlanDefinition.actor', 'PlanDefinition', 'R5')).toBe(false);
  });

  it('is false for what is not loaded', () => {
    const { getType } = readReleaseFacts('R4');
    expect(lacksElement(getType, undefined, 'Observation.nope')).toBe(false);
    expect(lacks('SyntheticType.nope', 'SyntheticType')).toBe(false);
    expect(lacks('SyntheticBase.nope')).toBe(false);
    expect(lacksElement(() => undefined, 'Observation', 'Observation.nope')).toBe(false);
    // the resource type comes from another package than the data types
    const only = name => (name === 'Observation' ? getType(name) : undefined);
    expect(lacksElement(only, 'Observation', 'Observation.nope')).toBe(true);
    expect(lacksElement(only, 'Observation', 'Observation.code.nope')).toBe(false);
    // a definition without a snapshot names no elements
    expect(lacksElement(() => ({ elements: [] }), 'Observation', 'Observation.nope')).toBe(false);
  });

  it.each([ 'R4', 'R4B', 'R5' ])('is false for every element of every type of %s', release => {
    const { getType, resourceTypes } = readReleaseFacts(release);
    const wrong = resourceTypes.flatMap(type => getType(type).elements
      .flatMap(({ path }) => [ path, path.slice(type.length + 1) ])
      .filter(path => lacksElement(getType, type, path)));
    expect(wrong).toEqual([]);
  });

  it('is false for every path in the examples', async () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
    const files = [ 'examples/valid', 'demo/src/examples' ].flatMap(folder => readdirSync(join(root, folder))
      .filter(name => name.endsWith('.bpmn')).map(name => join(root, folder, name)));
    const paths = [];
    for (const file of files) {
      const { elementsById } = await createModdle().fromXML(readFileSync(file, 'utf8'));
      for (const mapping of Object.values(elementsById).flatMap(getMappings)) {
        const { getType } = readReleaseFacts(mapping.fhirVersion);
        for (const { path } of mapping.elements) paths.push([ path, lacksElement(getType, mapping.resourceType, path) ]);
      }
    }
    expect(paths.length).toBeGreaterThan(5);
    expect(paths.filter(([ , isLacking ]) => isLacking)).toEqual([]);
  });
});
