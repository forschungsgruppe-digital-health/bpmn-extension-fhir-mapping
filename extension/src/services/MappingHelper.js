/**
 * Reading `fm:Mappings` from BPMN elements.
 *
 * These functions are read-only. To change mappings, use the functions in
 * `MappingModeling.js`, which route every edit through the bpmn-js command
 * stack.
 *
 * Every function accepts either a bpmn-js diagram element (anything with a
 * `businessObject`) or the business object itself.
 *
 * @module MappingHelper
 */

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */

/** Namespaced moddle type names of the `fm:` extension. */
export const FM_TYPES = Object.freeze({
  MAPPINGS: 'fm:Mappings',
  MAPPING: 'fm:Mapping',
  FHIR_EXTENSION: 'fm:FhirExtension',
  ELEMENT_MAPPING: 'fm:ElementMapping',
  GENERATED_COMMENT: 'fm:GeneratedComment'
});

/** Scalar attributes of `fm:Mapping`, in descriptor order (without `id`). */
export const MAPPING_ATTRIBUTES = Object.freeze([
  'resourceType', 'profile', 'kind', 'fhirVersion',
  'packageName', 'packageVersion', 'label', 'role'
]);

/** Attributes of `fm:FhirExtension`, in descriptor order. */
export const FHIR_EXTENSION_ATTRIBUTES = Object.freeze([
  'url', 'label', 'packageName', 'packageVersion'
]);

/** Attributes of `fm:ElementMapping`, in descriptor order. */
export const ELEMENT_MAPPING_ATTRIBUTES = Object.freeze([
  'path', 'value', 'valueType', 'annotationRef'
]);

const DEFAULT_ID_PREFIX = 'fm-map';
const ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Resolve the business object of a diagram element.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {ModdleElement | undefined} The business object.
 * @internal
 */
export function getBusinessObject(element) {
  return element?.businessObject || element || undefined;
}

/**
 * Return every `fm:Mappings` container of a BPMN element.
 *
 * The helpers of this package write at most one container per element, but
 * hand-authored or merged XML can carry several. Reading therefore always
 * covers all of them.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {ModdleElement[]} The containers in document order; empty when the
 *   element carries none.
 * @category Mappings
 */
export function getMappingsContainers(element) {
  const bo = getBusinessObject(element);
  const values = bo?.extensionElements?.values;
  return Array.isArray(values) ? values.filter(value => value?.$type === FM_TYPES.MAPPINGS) : [];
}

/**
 * Return the first `fm:Mappings` container of a BPMN element, if it has one.
 * New mappings are appended to this container. To read mappings use
 * {@link getMappings}, which covers every container of the element.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {ModdleElement | undefined} The container, or `undefined` when the
 *   element carries no mappings.
 * @category Mappings
 */
export function getMappingsContainer(element) {
  return getMappingsContainers(element)[0];
}

/**
 * Read all FHIR mappings of a BPMN element.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {ModdleElement[]} The `fm:Mapping` elements of all `fm:Mappings`
 *   containers in document order. The array is a copy; an element without
 *   mappings yields an empty array.
 * @example
 * ```js
 * import { getMappings, toMappingData } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 *
 * for (const mapping of getMappings(element)) {
 *   console.log(toMappingData(mapping).resourceType);
 * }
 * ```
 * @category Mappings
 */
export function getMappings(element) {
  return getMappingsContainers(element).flatMap(container => container.values || []);
}

/**
 * Find one mapping of a BPMN element by its id.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @param {string} id - Mapping id.
 * @returns {ModdleElement | undefined} The `fm:Mapping`, or `undefined`.
 * @category Mappings
 */
export function getMapping(element, id) {
  if (typeof id !== 'string' || !id) return undefined;
  return getMappings(element).find(mapping => mapping.id === id);
}

/**
 * Test whether a BPMN element carries at least one mapping.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {boolean} `true` when the element has one or more `fm:Mapping`.
 * @category Mappings
 */
export function hasMappings(element) {
  return getMappings(element).length > 0;
}

/**
 * Collect the mapping ids used on one BPMN element.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {string[]} Non-empty ids in document order.
 * @category Mappings
 */
export function getUsedMappingIds(element) {
  return getMappings(element).map(mapping => mapping.id).filter(Boolean);
}

/**
 * Collect the mapping ids used anywhere in the model the element belongs to,
 * by walking up the `$parent` links to the root and down again. For a detached
 * business object this is the same as {@link getUsedMappingIds}.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {string[]} Mapping ids found in the model.
 * @internal
 */
export function collectModelMappingIds(element) {
  let root = getBusinessObject(element);
  while (root?.$parent) {
    root = root.$parent;
  }

  const visited = new Set();
  const ids = [];

  function walk(node) {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);
    ids.push(...getUsedMappingIds(node));

    for (const [key, value] of Object.entries(node)) {
      if (key === '$parent' || key === 'extensionElements') continue;
      if (Array.isArray(value)) {
        value.forEach(walk);
      } else if (value && typeof value === 'object' && typeof value.$type === 'string') {
        walk(value);
      }
    }
  }

  walk(root);
  return ids;
}

/**
 * Test whether a string is acceptable as a mapping id: letters, digits, dot,
 * underscore and hyphen. Surrounding whitespace is not accepted.
 *
 * @param {unknown} id - Candidate id.
 * @returns {boolean} `true` when the value matches the allowed pattern.
 * @category Mappings
 */
export function isValidMappingId(id) {
  return typeof id === 'string' && ID_PATTERN.test(id);
}

/**
 * Mint a mapping id that does not collide with existing ones. Ids follow the
 * pattern `fm-map-<n>`, counting up from 1.
 *
 * @param {Iterable<string>} [existingIds] - Ids already in use.
 * @returns {string} An id not contained in `existingIds`.
 * @category Mappings
 */
export function createMappingId(existingIds = []) {
  const used = new Set(existingIds);
  let sequence = 1;
  while (used.has(`${DEFAULT_ID_PREFIX}-${sequence}`)) {
    sequence += 1;
  }
  return `${DEFAULT_ID_PREFIX}-${sequence}`;
}

function pick(source, keys) {
  const result = {};
  for (const key of keys) {
    const value = source?.[key];
    if (value !== undefined && value !== null && value !== '') {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Convert an `fm:Mapping` moddle element into plain data.
 *
 * The result contains only attributes that are set. `extensions` and
 * `elements` are always arrays, empty when the mapping has none. The result
 * shares nothing with the model and can be passed back to `addMapping()` or
 * `updateMapping()`.
 *
 * @param {ModdleElement} mapping - An `fm:Mapping` element.
 * @returns {FhirMappingData} Plain-data form of the mapping.
 * @category Mappings
 */
export function toMappingData(mapping) {
  if (!mapping || mapping.$type !== FM_TYPES.MAPPING) {
    throw new TypeError('toMappingData() expects an fm:Mapping element.');
  }
  return /** @type {FhirMappingData} */ ({
    ...pick(mapping, ['id', ...MAPPING_ATTRIBUTES]),
    extensions: (mapping.extensions || []).map(extension => pick(extension, FHIR_EXTENSION_ATTRIBUTES)),
    elements: (mapping.elements || []).map(element => pick(element, ELEMENT_MAPPING_ATTRIBUTES))
  });
}
