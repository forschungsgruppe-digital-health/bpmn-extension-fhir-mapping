/**
 * The elements of a FHIR type and their data types, from what a FHIR package states.
 *
 * @module fhir/element-types
 */

/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */
/** @typedef {import('../core/types.js').FhirElementFacts} FhirElementFacts */

/** Data types whose value is a code of a code system; `CodeableReference` exists since FHIR R4B. */
export const CODING_TYPES = Object.freeze(['Coding', 'CodeableConcept', 'CodeableReference']);

/**
 * The data types an element can have. Follows the path into the data types:
 * the `code` in `ActivityDefinition.code.coding.code` is that of `Coding`.
 *
 * @param {(name: string) => FhirTypeFacts | undefined} getType - Lookup of a
 *   resource or data type, for example `getType` of the release facts.
 * @param {string} path - Element path, for example `ActivityDefinition.code`. `[x]`
 *   may be left out; `ofType(<type>)` chooses one of several types. The name of
 *   a slice (`Observation.component:systolic.code`) does not change the type.
 * @returns {string[]} The types; several for an element with a choice of
 *   types, none when the packages do not know the element.
 * @example
 * ```js
 * getElementTypes(facts.getType, 'ActivityDefinition.status'); // [ 'code' ]
 * getElementTypes(facts.getType, 'ActivityDefinition.timing'); // [ 'Timing', 'dateTime', … ]
 * ```
 * @internal
 */
export function getElementTypes(getType, path) {
  const [type, ...names] = String(path).split('.');
  let types = [type];
  /** @type {FhirElementFacts | undefined} */
  let element;
  for (const step of names) {
    // A slice has the types of the element it slices.
    const name = withoutSlices(step);
    const [, chosen] = /^ofType\((\w+)\)$/.exec(name) || [];
    if (chosen) {
      types = [chosen];
      continue;
    }
    // Children are defined below the element, below the one it refers to, or in its data type.
    const parents = [element?.path ?? type, element?.contentReference, ...(types.length === 1 ? types : [])];
    element = parents.filter(parent => parent !== undefined)
      .map(parent => findElement(getType, `${parent}.${name}`))
      .find(Boolean);
    if (!element) return [];
    types = element.types.map(({ code }) => code);
  }
  return names.length ? types : [];
}

/**
 * Whether a path names no element of a FHIR type. `false` also means that
 * nobody knows: the type is not loaded, or the path has a part, such as the
 * function `resolve()`, whose result the packages do not state.
 *
 * @param {(name: string) => FhirTypeFacts | undefined} getType - Lookup of a
 *   resource or data type, as for {@link getElementTypes}.
 * @param {string | undefined} type - Resource type the path belongs to.
 * @param {string} path - Element path, with or without the type at the beginning.
 * @returns {boolean} `true` when the loaded type has no such element.
 * @internal
 */
export function lacksElement(getType, type, path) {
  /** Whether the packages state all children of a place: a type, or an element of one. */
  const isKnown = place => {
    const facts = getType(place.split('.')[0]);
    // A primitive type is not in the packages. An abstract resource type stands for any resource.
    return Boolean(facts?.elements?.length) && !(facts?.abstract && facts.kind === 'resource');
  };
  if (!type || !isKnown(type)) return false;

  const steps = path.split('.');
  const start = getType(steps[0]);
  if (steps[0] === type || start?.abstract) steps.shift();
  else if (start) return true; // an element of another type
  else if (/^[A-Z]/.test(steps[0])) return false; // a type that is not loaded

  let places = [type];
  for (const step of steps) {
    const name = withoutSlices(step).replace(/\[x\]$/, '');
    const [, chosen] = /^ofType\((\w+)\)$/.exec(name) || [];
    if (chosen) {
      places = [chosen];
      continue;
    }
    if (!/^\w*$/.test(name)) return false;
    const element = places.map(place => findElement(getType, `${place}.${name}`)).find(Boolean);
    if (!element) return places.every(isKnown);
    places = [element.path, element.contentReference, ...element.types.map(({ code }) => code)]
      .filter(place => place !== undefined);
  }
  return false;
}

/**
 * A path without the names of its slices: `component:systolic.code` → `component.code`.
 *
 * @param {string} path - Element path, or one step of it.
 * @returns {string} The path of element names.
 * @internal
 */
export function withoutSlices(path) {
  return String(path).replace(/:[^.]*/g, '');
}

function findElement(getType, path) {
  const plain = path.replace(/\[x\]$/, '');
  return getType(plain.split('.')[0])?.elements
    .find(element => element.path === plain || element.path === `${plain}[x]`);
}
