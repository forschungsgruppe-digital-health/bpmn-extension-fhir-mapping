import { describe, expect, it } from 'vitest';
import { getElementTypes } from '../../src/fhir/element-types.js';
import { readReleaseFacts } from '../helpers/fhir-fixtures.js';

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
