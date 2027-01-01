/**
 * Editing the FHIR mappings of BPMN elements through the bpmn-js command stack.
 *
 * Every function performs exactly one `modeling.updateModdleProperties` call,
 * so one edit is one undo step. A ConceptMap in the model is never changed: an
 * edit puts a changed copy in its place, and the command stack keeps the
 * original for undo. Foreign extension elements (for example `mt:Annotations`)
 * and foreign content of the ConceptMap are never touched.
 *
 * @module MappingModeling
 */

import { addMappings, createConceptMap, dropMapping, replaceMapping } from '../concept-map/concept-map.js';
import { changeMappingData } from '../concept-map/mapping-target.js';
import { MAPPING_ROLES, hasMappingRole, isMappingRole } from '../core/roles.js';
import {
  collectModelMappingIds,
  createMappingId,
  getBusinessObject,
  getConceptMaps,
  getMappingAt,
  getMappings,
  getUsedMappingIds,
  isValidMappingId,
  locateMapping
} from './MappingHelper.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */
/** @typedef {import('../core/types.js').MappingContext} MappingContext */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */

function requireContext(ctx) {
  if (typeof ctx?.modeling?.updateModdleProperties !== 'function') {
    throw new TypeError('ctx.modeling (the bpmn-js "modeling" service) is required.');
  }
  if (typeof ctx?.moddle?.create !== 'function' || typeof ctx.moddle.createAny !== 'function') {
    throw new TypeError('ctx.moddle (the bpmn-js "moddle" service) is required.');
  }
}

/**
 * The moddle element that carries the mappings: the business object of the
 * diagram element, or `ctx.target` — for example the process of a pool, which
 * has no diagram element of its own.
 */
function requireElement(element, ctx) {
  const bo = getBusinessObject(element);
  if (!element?.businessObject || !bo) {
    throw new TypeError('A bpmn-js diagram element with a businessObject is required.');
  }
  const target = ctx?.target;
  if (target === undefined || target === null) return bo;
  if (typeof target !== 'object' || typeof target.$type !== 'string') {
    throw new TypeError('ctx.target must be a moddle element, for example the process of a pool.');
  }
  return target;
}

/**
 * @param {ModdleElement} bo - Business object that carries the mapping.
 * @param {FhirMappingData} data - The complete mapping, normalised.
 * @param {string} [storedRole] - The role already stored on the mapping. One
 *   that is not allowed is tolerated while an edit leaves it unchanged, so that
 *   a diagram loaded with such a value stays editable; the lint rule
 *   `mapping-role-known` reports it.
 * @returns {FhirMappingData} The data.
 */
function validate(bo, data, storedRole) {
  if (!data.resourceType && !data.profile) {
    throw new TypeError('A mapping needs a resourceType or a profile.');
  }
  if (data.role !== undefined && data.role !== storedRole) {
    if (!isMappingRole(data.role)) {
      throw new TypeError(`The role of a mapping must be one of ${MAPPING_ROLES.join(', ')}.`);
    }
    if (!hasMappingRole(bo)) {
      throw new TypeError(`A mapping of ${bo.$type} has no role; only those of activities and events have one.`);
    }
  }
  return data;
}

/** The ids of new mappings: as given, otherwise unused in the whole model and in the list itself. */
function assignIds(bo, items) {
  const onElement = new Set(getUsedMappingIds(bo));
  for (const { id } of items) {
    if (id === undefined) continue;
    if (!isValidMappingId(id)) {
      throw new TypeError(`Invalid mapping id "${id}": use letters, digits, ".", "_" and "-".`);
    }
    if (onElement.has(id)) {
      throw new TypeError(`Mapping id "${id}" is already used on this element.`);
    }
    onElement.add(id);
  }
  if (items.every(({ id }) => id !== undefined)) return items;

  const taken = new Set([...collectModelMappingIds(bo), ...onElement]);
  return items.map(item => {
    if (item.id !== undefined) return item;
    const id = createMappingId(taken);
    taken.add(id);
    return { ...item, id };
  });
}

/**
 * Put a ConceptMap in the place of another one, add it, or take one away — in
 * one step, together with `bpmn:extensionElements` when that is new or empty.
 */
function exchange(element, bo, { moddle, modeling }, before, after) {
  const { extensionElements } = bo;
  if (!extensionElements) {
    const created = moddle.create('bpmn:ExtensionElements', { values: [after] });
    created.$parent = bo;
    after.$parent = created;
    modeling.updateModdleProperties(element, bo, { extensionElements: created });
    return;
  }

  if (after) after.$parent = extensionElements;
  const present = extensionElements.values || [];
  const values = before
    ? present.flatMap(value => (value !== before ? [value] : after ? [after] : []))
    : [...present, after];
  if (values.length) modeling.updateModdleProperties(element, extensionElements, { values });
  else modeling.updateModdleProperties(element, bo, { extensionElements: undefined });
}

/**
 * Add one FHIR mapping, or several at once, to a BPMN element.
 *
 * A list is added in **one** undo step and only as a whole: when one of its
 * mappings is invalid, nothing is added. Use it to map an element for several
 * FHIR versions — every version is a mapping of its own.
 *
 * Creates the ConceptMap and the `bpmn:extensionElements` when they are
 * missing; existing extension elements stay in place. A mapping without `id`
 * gets one that is unused in the whole model.
 *
 * The mappings belong to the business object of `element`. With `ctx.target`
 * they belong to that moddle element instead, and `element` is the diagram
 * element that is redrawn: `{ moddle, modeling, target: pool.businessObject.processRef }`
 * edits the mappings of the process of a pool. {@link updateMapping} and
 * {@link removeMapping} take it in the same way.
 *
 * @template {FhirMappingData | ReadonlyArray<FhirMappingData>} Data
 * @param {DiagramElement} element - bpmn-js diagram element to annotate.
 * @param {Data} data - The mapping, or a list with at least one. Each needs a `resourceType` or a `profile`.
 * @param {MappingContext} ctx - The bpmn-js `moddle` and `modeling` services, and optionally `target`.
 * @returns {Data extends ReadonlyArray<FhirMappingData> ? Array<FhirMappingData & { id: string }> : FhirMappingData & { id: string }}
 *   The mapping as it is stored, with its id; for a list the mappings in its order.
 * @throws {TypeError} When the data is incomplete, a value cannot be stored,
 *   the element cannot have a role, an id is malformed or already used on the
 *   element.
 * @example
 * ```js
 * import { addMapping } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 *
 * const { id } = addMapping(element, {
 *   resourceType: 'Observation',
 *   fhirVersion: '4.0.1',
 *   packageName: 'hl7.fhir.r4.core',
 *   packageVersion: '4.0.1',
 *   role: 'output'
 * }, { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });
 *
 * // the same resource type for every active FHIR version, in one undo step
 * const { entries: [ found ] } = await catalog.search({ text: 'Observation', limit: 1 });
 * addMapping(element, found.releases.map(toFhirMappingData), { moddle, modeling });
 * ```
 * @category Mappings
 */
export function addMapping(element, data, ctx) {
  const bo = requireElement(element, ctx);
  requireContext(ctx);
  const items = Array.isArray(data) ? data : [data];
  if (!items.length || items.some(item => !item || typeof item !== 'object')) {
    throw new TypeError('Mapping data is required.');
  }

  const mappings = assignIds(bo, items.map(item => validate(bo, changeMappingData(item))));
  const conceptMap = getConceptMaps(bo).at(-1);
  exchange(element, bo, ctx, conceptMap, conceptMap
    ? addMappings(ctx.moddle, conceptMap, bo.$type, mappings)
    : createConceptMap(ctx.moddle, bo.$type, mappings));

  const added = getMappings(bo).slice(-mappings.length);
  return /** @type {any} */ (Array.isArray(data) ? added : added[0]);
}

/**
 * Change a FHIR mapping of a BPMN element.
 *
 * `data` is a patch: only the keys it contains are changed. A key set to
 * `undefined`, `null` or an empty string removes that value; `extensions` and
 * `elements` replace the whole list when present. A mapping that gets another
 * `fhirVersion` can move to the end of the list.
 *
 * @param {DiagramElement} element - bpmn-js diagram element that carries the mapping.
 * @param {FhirMappingData | string} mappingOrId - The mapping as {@link getMappings} returned it, or its id.
 * @param {Partial<FhirMappingData>} data - The values to change.
 * @param {MappingContext} ctx - The bpmn-js `moddle` and `modeling` services, and optionally `target`.
 * @returns {FhirMappingData} The mapping after the change.
 * @throws {TypeError} When the element does not carry the mapping or the
 *   result would be invalid. Values loaded from XML that could not be added —
 *   a role, a profile, an extension or an element statement — do not block
 *   patches that leave them unchanged.
 * @category Mappings
 */
export function updateMapping(element, mappingOrId, data, ctx) {
  const bo = requireElement(element, ctx);
  requireContext(ctx);
  if (!data || typeof data !== 'object') {
    throw new TypeError('Mapping data is required.');
  }
  const located = locateMapping(bo, mappingOrId);
  if (!located) {
    throw new TypeError('The mapping is not attached to this element.');
  }
  const { conceptMap, index, mapping } = located;

  const changed = validate(bo, changeMappingData(data, mapping), mapping.role);
  if (Object.hasOwn(data, 'id')) {
    if (!isValidMappingId(changed.id)) {
      throw new TypeError(`Invalid mapping id "${changed.id ?? ''}": use letters, digits, ".", "_" and "-".`);
    }
    if (changed.id !== mapping.id && getUsedMappingIds(bo).includes(/** @type {string} */ (changed.id))) {
      throw new TypeError(`Mapping id "${changed.id}" is already used on this element.`);
    }
  }

  const next = replaceMapping(ctx.moddle, conceptMap, bo.$type, index, changed);
  exchange(element, bo, ctx, conceptMap, next.conceptMap);
  return /** @type {FhirMappingData} */ (getMappingAt(bo, next));
}

/**
 * Remove a FHIR mapping from a BPMN element.
 *
 * Removing the last mapping of a ConceptMap also removes the ConceptMap, and
 * the `bpmn:extensionElements` if nothing else is left in it. Other extension
 * elements, including further ConceptMaps, are kept.
 *
 * @param {DiagramElement} element - bpmn-js diagram element that carries the mapping.
 * @param {FhirMappingData | string} mappingOrId - The mapping as {@link getMappings} returned it, or its id.
 * @param {MappingContext} ctx - The bpmn-js `moddle` and `modeling` services, and optionally `target`.
 * @returns {boolean} `true` when a mapping was removed, `false` when the
 *   element does not carry it.
 * @category Mappings
 */
export function removeMapping(element, mappingOrId, ctx) {
  const bo = requireElement(element, ctx);
  requireContext(ctx);
  const located = locateMapping(bo, mappingOrId);
  if (!located) return false;
  exchange(element, bo, ctx, located.conceptMap, dropMapping(ctx.moddle, located.conceptMap, located.index));
  return true;
}
