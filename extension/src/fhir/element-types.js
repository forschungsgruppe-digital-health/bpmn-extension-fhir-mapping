/**
 * The data type of a FHIR element, from what a FHIR package states.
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
