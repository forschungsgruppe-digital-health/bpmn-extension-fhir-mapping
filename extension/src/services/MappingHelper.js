/**
 * Reading the FHIR mappings of BPMN elements.
 *
 * The mappings of an element are stored as a FHIR `ConceptMap` in its
 * `bpmn:extensionElements` (ADR-0009). These functions return them as plain
 * data and are read-only. To change mappings, use the functions in
 * `MappingModeling.js`, which route every edit through the bpmn-js command
 * stack.
 *
 * Every function accepts either a bpmn-js diagram element (anything with a
 * `businessObject`) or the business object itself.
 *
 * @module MappingHelper
 */

import { isMappingConceptMap, readConceptMap } from '../concept-map/concept-map.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */

/** Namespaced moddle type names of the `fm:` extension. */
export const FM_TYPES = Object.freeze({
  GENERATED_COMMENT: 'fm:GeneratedComment'
});

const DEFAULT_ID_PREFIX = 'fm-map';
const ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Where a mapping that was read is stored. It lets the editing functions take
 * the mapping itself, also when it has no id. `hasUniqueId` says whether the
 * id was the only one of its value on the element when the mapping was read.
 *
 * @type {WeakMap<FhirMappingData, { bo: ModdleElement | undefined, conceptMap: ModdleElement, index: number, hasUniqueId: boolean }>}
 */
const sources = new WeakMap();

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
 * Return the ConceptMaps that hold the mappings of a BPMN element.
 *
 * The functions of this package write one per element, but hand-authored or
 * merged XML can carry several. Reading therefore always covers all of them. A
 * ConceptMap that does not map BPMN element types belongs to another tool and
 * is not returned.
 *
 * Use {@link getMappings} to read mappings. This function is for code that
 * works on the FHIR XML itself.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {ModdleElement[]} The ConceptMaps as generic moddle elements in
 *   document order; empty when the element carries none.
 * @category Mappings
 */
export function getConceptMaps(element) {
  const values = getBusinessObject(element)?.extensionElements?.values;
  return Array.isArray(values) ? values.filter(isMappingConceptMap) : [];
}

/**
 * Read all FHIR mappings of a BPMN element.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {FhirMappingData[]} The mappings in document order. They contain
 *   only what is set; `extensions` and `elements` are always arrays. They
 *   share nothing with the model: changing them has no effect, pass them or
 *   parts of them to `updateMapping()` or `addMapping()`. An element without
 *   mappings yields an empty array.
 * @example
 * ```js
 * import { getMappings } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 *
 * for (const mapping of getMappings(element)) {
 *   console.log(mapping.resourceType, mapping.fhirVersion);
 * }
 * ```
 * @category Mappings
 */
export function getMappings(element) {
  const bo = getBusinessObject(element);
  const found = getConceptMaps(bo).flatMap(conceptMap =>
    readConceptMap(conceptMap).map((mapping, index) => ({ mapping, conceptMap, index })));
  return found.map(({ mapping, conceptMap, index }) => {
    const hasUniqueId = mapping.id !== undefined && found.filter(other => other.mapping.id === mapping.id).length === 1;
    sources.set(mapping, { bo, conceptMap, index, hasUniqueId });
    return mapping;
  });
}

/**
 * Find one mapping of a BPMN element by its id.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @param {string} id - Mapping id.
 * @returns {FhirMappingData | undefined} The mapping, or `undefined`.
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
 * @returns {boolean} `true` when the element has one or more mappings.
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
  return getMappings(element).flatMap(({ id }) => (id ? [id] : []));
}

/**
 * Find the stored form of a mapping.
 *
 * @param {ModdleElement} bo - Business object.
 * @param {FhirMappingData | string} mappingOrId - A mapping read from the element, or its id.
 * @returns {{ conceptMap: ModdleElement, index: number, mapping: FhirMappingData } | undefined}
 *   The ConceptMap, the position in it and the mapping as it is now;
 *   `undefined` when the element does not carry it.
 * @internal
 */
export function locateMapping(bo, mappingOrId) {
  let mapping;
  if (typeof mappingOrId === 'string') {
    mapping = getMapping(bo, mappingOrId);
  } else {
    const read = sources.get(mappingOrId);
    if (read?.bo !== bo) return undefined;
    mapping = getMappingAt(bo, read) || findAgain(getMappings(bo), mappingOrId, read.hasUniqueId);
  }
  const source = mapping && sources.get(mapping);
  return source && { conceptMap: source.conceptMap, index: source.index, mapping };
}

/**
 * An edit replaces the ConceptMap. A mapping read before it is found by its id
 * or, when the id was missing or not unique, by what it says.
 */
function findAgain(mappings, stale, hasUniqueId) {
  if (hasUniqueId) return mappings.find(({ id }) => id === stale.id);
  const content = JSON.stringify(stale);
  return mappings.find(mapping => JSON.stringify(mapping) === content);
}

/**
 * The mapping at a position of a ConceptMap of a BPMN element.
 *
 * @param {ModdleElement} bo - Business object.
 * @param {{ conceptMap: ModdleElement, index: number }} position - ConceptMap and position in it.
 * @returns {FhirMappingData | undefined} The mapping; `undefined` when the element does not carry the ConceptMap.
 * @internal
 */
export function getMappingAt(bo, { conceptMap, index }) {
  return getMappings(bo).find(mapping => {
    const source = sources.get(mapping);
    return source?.conceptMap === conceptMap && source.index === index;
  });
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
