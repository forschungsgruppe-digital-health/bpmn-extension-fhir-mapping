/**
 * Editing `fm:Mappings` on BPMN elements through the bpmn-js command stack.
 *
 * Every function performs exactly one `modeling.updateModdleProperties` call,
 * so one edit is one undo step. Existing arrays are never mutated — the
 * command stack keeps them for undo — and foreign extension elements (for
 * example `mt:Annotations`) are never touched.
 *
 * @module MappingModeling
 */

import {
  ELEMENT_MAPPING_ATTRIBUTES,
  FHIR_EXTENSION_ATTRIBUTES,
  FM_TYPES,
  MAPPING_ATTRIBUTES,
  collectModelMappingIds,
  createMappingId,
  getBusinessObject,
  getMappingsContainer,
  getMappingsContainers,
  getUsedMappingIds,
  isValidMappingId
} from './MappingHelper.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */
/** @typedef {import('../core/types.js').MappingContext} MappingContext */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */

const KINDS = ['resource', 'profile'];

function clean(value) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text === '' ? undefined : text;
}

function requireContext(ctx, needsModdle) {
  if (typeof ctx?.modeling?.updateModdleProperties !== 'function') {
    throw new TypeError('ctx.modeling (the bpmn-js "modeling" service) is required.');
  }
  if (needsModdle && typeof ctx?.moddle?.create !== 'function') {
    throw new TypeError('ctx.moddle (the bpmn-js "moddle" service) is required.');
  }
}

function requireElement(element) {
  const bo = getBusinessObject(element);
  if (!element?.businessObject || !bo) {
    throw new TypeError('A bpmn-js diagram element with a businessObject is required.');
  }
  return bo;
}

/** Find a mapping and the `fm:Mappings` container that owns it. */
function resolveMapping(element, mappingOrId) {
  for (const container of getMappingsContainers(element)) {
    const mapping = (container.values || []).find(value =>
      typeof mappingOrId === 'string' ? value.id === mappingOrId : value === mappingOrId
    );
    if (mapping) return { container, mapping };
  }
  return { container: undefined, mapping: undefined };
}

/**
 * @param {object} properties - The attributes the mapping will have.
 * @param {string} [storedKind] - The `kind` already stored on the mapping. A
 *   stored value that the edit leaves unchanged is tolerated even when it is
 *   not a known kind, so that a diagram loaded with such a value stays
 *   editable; the lint rule `mapping-requires-target` reports it.
 */
function validateTarget(properties, storedKind) {
  if (!properties.resourceType && !properties.profile) {
    throw new TypeError('A mapping needs a resourceType or a profile.');
  }
  if (properties.kind !== undefined && !KINDS.includes(properties.kind)
    && properties.kind !== storedKind) {
    throw new TypeError(`kind must be one of ${KINDS.join(', ')}.`);
  }
  if (properties.kind === 'profile' && !properties.profile) {
    throw new TypeError('A mapping of kind "profile" needs a profile URL.');
  }
}

/**
 * Build child moddle elements from plain data. An existing child whose
 * attributes are all equal is reused, so that unchanged children keep their
 * identity (and any foreign attributes they carry).
 */
function buildChildren(moddle, type, attributes, requiredKey, items, existing, parent) {
  if (!Array.isArray(items)) {
    throw new TypeError(`${type} data must be an array.`);
  }
  const reusable = [...(existing || [])];
  return items.map(item => {
    const properties = {};
    for (const key of attributes) properties[key] = clean(item?.[key]);
    if (!properties[requiredKey]) {
      throw new TypeError(`${type} needs a "${requiredKey}".`);
    }
    const index = reusable.findIndex(candidate =>
      attributes.every(key => (candidate[key] ?? undefined) === properties[key])
    );
    if (index >= 0) return reusable.splice(index, 1)[0];

    const child = moddle.create(type, properties);
    child.$parent = parent;
    return child;
  });
}

function buildProperties(moddle, data, target, existing) {
  const properties = {};
  for (const key of MAPPING_ATTRIBUTES) {
    if (Object.hasOwn(data, key)) properties[key] = clean(data[key]);
  }
  if (Object.hasOwn(data, 'extensions')) {
    properties.extensions = buildChildren(
      moddle, FM_TYPES.FHIR_EXTENSION, FHIR_EXTENSION_ATTRIBUTES, 'url',
      data.extensions ?? [], existing?.extensions, target
    );
  }
  if (Object.hasOwn(data, 'elements')) {
    properties.elements = buildChildren(
      moddle, FM_TYPES.ELEMENT_MAPPING, ELEMENT_MAPPING_ATTRIBUTES, 'path',
      data.elements ?? [], existing?.elements, target
    );
  }
  return properties;
}

/** The ids of new mappings: as given, otherwise unused in the whole model and in the list itself. */
function resolveMappingIds(bo, items) {
  const onElement = new Set(getUsedMappingIds(bo));
  const given = items.map(item => clean(item.id));
  for (const id of given) {
    if (id === undefined) continue;
    if (!isValidMappingId(id)) {
      throw new TypeError(`Invalid mapping id "${id}": use letters, digits, ".", "_" and "-".`);
    }
    if (onElement.has(id)) {
      throw new TypeError(`Mapping id "${id}" is already used on this element.`);
    }
    onElement.add(id);
  }
  if (!given.includes(undefined)) return given;

  const taken = new Set([...collectModelMappingIds(bo), ...onElement]);
  return given.map(id => {
    if (id !== undefined) return id;
    const minted = createMappingId(taken);
    taken.add(minted);
    return minted;
  });
}

function createMapping(moddle, id, data) {
  const mapping = moddle.create(FM_TYPES.MAPPING);
  const properties = { id, ...buildProperties(moddle, data, mapping, null) };
  validateTarget(properties);
  for (const [key, value] of Object.entries(properties)) {
    if (value !== undefined) mapping.set(key, value);
  }
  return mapping;
}

/**
 * Add one FHIR mapping, or several at once, to a BPMN element.
 *
 * A list is added in **one** undo step and only as a whole: when one of its
 * mappings is invalid, nothing is added. Use it to map an element for several
 * FHIR versions — every version is a mapping of its own.
 *
 * Creates the `fm:Mappings` container and the `bpmn:extensionElements` when
 * they are missing; existing extension elements stay in place. A mapping
 * without `id` gets one that is unused in the whole model.
 *
 * @template {FhirMappingData | ReadonlyArray<FhirMappingData>} Data
 * @param {DiagramElement} element - bpmn-js diagram element to annotate.
 * @param {Data} data - The mapping, or a list with at least one. Each needs a `resourceType` or a `profile`.
 * @param {MappingContext} ctx - The bpmn-js `moddle` and `modeling` services.
 * @returns {Data extends ReadonlyArray<FhirMappingData> ? ModdleElement[] : ModdleElement} The
 *   created `fm:Mapping` element; for a list the created elements in its order.
 * @throws {TypeError} When the data is incomplete, an id is malformed or an
 *   id is already used on the element.
 * @example
 * ```js
 * import { addMapping } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 *
 * addMapping(element, {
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
  const bo = requireElement(element);
  requireContext(ctx, true);
  const items = Array.isArray(data) ? data : [data];
  if (!items.length || items.some(item => !item || typeof item !== 'object')) {
    throw new TypeError('Mapping data is required.');
  }
  const { moddle, modeling } = ctx;

  const ids = resolveMappingIds(bo, items);
  const mappings = items.map((item, position) => createMapping(moddle, ids[position], item));
  const result = /** @type {any} */ (Array.isArray(data) ? mappings : mappings[0]);

  const container = getMappingsContainer(bo);
  if (container) {
    for (const mapping of mappings) mapping.$parent = container;
    modeling.updateModdleProperties(element, container, {
      values: [...(container.values || []), ...mappings]
    });
    return result;
  }

  const extensionElements = bo.extensionElements || moddle.create('bpmn:ExtensionElements');
  const newContainer = moddle.create(FM_TYPES.MAPPINGS, { values: [...mappings] });
  newContainer.$parent = extensionElements;
  for (const mapping of mappings) mapping.$parent = newContainer;

  if (bo.extensionElements) {
    modeling.updateModdleProperties(element, extensionElements, {
      values: [...(extensionElements.values || []), newContainer]
    });
  } else {
    extensionElements.$parent = bo;
    extensionElements.set('values', [newContainer]);
    modeling.updateModdleProperties(element, bo, { extensionElements });
  }
  return result;
}

/**
 * Change a FHIR mapping of a BPMN element.
 *
 * `data` is a patch: only the keys it contains are changed. A key set to
 * `undefined`, `null` or an empty string removes that attribute; `extensions`
 * and `elements` replace the whole list when present.
 *
 * @param {DiagramElement} element - bpmn-js diagram element that carries the mapping.
 * @param {ModdleElement | string} mappingOrId - The `fm:Mapping` element or its id.
 * @param {Partial<FhirMappingData>} data - The attributes to change.
 * @param {MappingContext} ctx - The bpmn-js `moddle` and `modeling` services.
 * @returns {ModdleElement} The updated `fm:Mapping` element.
 * @throws {TypeError} When the mapping is not attached to the element or the
 *   result would be invalid. A `kind` loaded from XML that is not a known
 *   kind does not block patches that leave it unchanged.
 * @category Mappings
 */
export function updateMapping(element, mappingOrId, data, ctx) {
  const bo = requireElement(element);
  requireContext(ctx, true);
  if (!data || typeof data !== 'object') {
    throw new TypeError('Mapping data is required.');
  }
  const { mapping } = resolveMapping(bo, mappingOrId);
  if (!mapping) {
    throw new TypeError('The mapping is not attached to this element.');
  }

  const properties = buildProperties(ctx.moddle, data, mapping, mapping);
  if (Object.hasOwn(data, 'id')) {
    const id = clean(data.id);
    if (!isValidMappingId(id)) {
      throw new TypeError(`Invalid mapping id "${id ?? ''}": use letters, digits, ".", "_" and "-".`);
    }
    if (id !== mapping.id && getUsedMappingIds(bo).includes(id)) {
      throw new TypeError(`Mapping id "${id}" is already used on this element.`);
    }
    properties.id = id;
  }

  const merged = {};
  for (const key of MAPPING_ATTRIBUTES) {
    merged[key] = Object.hasOwn(properties, key) ? properties[key] : mapping[key];
  }
  validateTarget(merged, mapping.kind);

  ctx.modeling.updateModdleProperties(element, mapping, properties);
  return mapping;
}

/**
 * Remove a FHIR mapping from a BPMN element.
 *
 * Removing the last mapping of an `fm:Mappings` container also removes that
 * then-empty container, and the `bpmn:extensionElements` if nothing else is
 * left in it. Other extension elements, including further `fm:Mappings`
 * containers, are kept.
 *
 * @param {DiagramElement} element - bpmn-js diagram element that carries the mapping.
 * @param {ModdleElement | string} mappingOrId - The `fm:Mapping` element or its id.
 * @param {Pick<MappingContext, 'modeling'>} ctx - The bpmn-js `modeling` service.
 * @returns {boolean} `true` when a mapping was removed, `false` when it was
 *   not attached to the element.
 * @category Mappings
 */
export function removeMapping(element, mappingOrId, ctx) {
  const bo = requireElement(element);
  requireContext(ctx, false);
  const { container, mapping } = resolveMapping(bo, mappingOrId);
  if (!mapping) return false;

  const { modeling } = ctx;
  const remaining = container.values.filter(value => value !== mapping);
  if (remaining.length) {
    modeling.updateModdleProperties(element, container, { values: remaining });
    return true;
  }

  const extensionElements = bo.extensionElements;
  const others = (extensionElements.values || []).filter(value => value !== container);
  if (others.length) {
    modeling.updateModdleProperties(element, extensionElements, { values: others });
  } else {
    modeling.updateModdleProperties(element, bo, { extensionElements: undefined });
  }
  return true;
}
