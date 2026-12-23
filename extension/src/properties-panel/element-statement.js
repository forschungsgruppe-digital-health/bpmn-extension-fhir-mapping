/**
 * An element statement as the form of the properties panel enters it: what the
 * packages say about the data type of the element, and a coded value as one text.
 *
 * @module element-statement
 */

import { changeMappingData, normalizeMappingData } from '../concept-map/mapping-target.js';
import { CODING_TYPES, getElementTypes } from '../fhir/element-types.js';

/** @typedef {import('../core/types.js').ElementMappingData} ElementMappingData */
/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */

/**
 * Split a coded value written as `system|code`. The last `|` separates the
 * code, because a code system can carry its version the same way.
 *
 * @param {string} text - Text of the value field.
 * @returns {{ system: string, value: string }} Code system and code; an empty text for a missing part.
 */
export function splitCodedValue(text) {
  const position = text.lastIndexOf('|');
  return { system: text.slice(0, Math.max(position, 0)), value: text.slice(position + 1) };
}

/** The data layer knows how a path is written; one that cannot be stored stays as it is. */
function parsePath(path) {
  try {
    return normalizeMappingData({ elements: [ { path } ] }).elements[0];
  } catch {
    return { path };
  }
}

/**
 * What is known about the element a form names.
 *
 * @param {{ path: string, valueType?: string }} form - Path as typed, and the
 *   chosen type. The path can name the type as well, with `ofType()`.
 * @param {(name: string) => FhirTypeFacts | undefined} getType - Lookup of a FHIR type.
 * @returns {{ path: string, types: string[], valueType: string, isCoded: boolean }} The path
 *   without the type; the types the element can have, none when the packages do
 *   not know it; the type the statement has to name, empty when the element has
 *   one type only or does not have the chosen one; whether the value is a coding.
 */
export function describeElement({ path, valueType = '' }, getType) {
  const parsed = parsePath(path);
  const types = getElementTypes(getType, parsed.path);
  const [ type = '' ] = types.length === 1 ? types : [ valueType.trim(), parsed.valueType ]
    .filter(candidate => candidate && (!types.length || types.includes(candidate)));
  return {
    path: parsed.path,
    types,
    valueType: types.length === 1 ? '' : type,
    isCoded: CODING_TYPES.includes(type)
  };
}

/**
 * The statement a form makes.
 *
 * @param {{ mode: string, path: string, value: string, valueType: string, annotationRef: string }} form -
 *   Fields of the form; `mode` says whether the value is typed in (`value`) or
 *   comes from a terminology annotation (`annotation`).
 * @param {(name: string) => FhirTypeFacts | undefined} getType - Lookup of a FHIR type.
 * @returns {ElementMappingData} The statement in the form it is stored in.
 * @throws {TypeError} When the path or the type cannot be stored.
 */
export function toStatement({ mode, path, value, valueType, annotationRef }, getType) {
  const isBound = mode === 'annotation';
  const element = describeElement(isBound ? { path } : { path, valueType }, getType);
  const binding = isBound ? { annotationRef } : element.isCoded ? splitCodedValue(value) : { value };
  const { elements } = changeMappingData({
    elements: [ { path: element.path, valueType: element.valueType, ...binding } ]
  });
  return elements[0];
}
