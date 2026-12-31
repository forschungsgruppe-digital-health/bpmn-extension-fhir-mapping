/**
 * bpmn-js module that keeps the mappings, and the extension data of other
 * tools, when an element is copied, pasted or changed into another type.
 *
 * bpmn-js copies extension elements it has a descriptor for and leaves generic
 * ones behind. The ConceptMap of a mapping is generic (see `fhir-nodes.js`),
 * and so is everything of a namespace that no descriptor is registered for. This
 * module copies every generic entry of `bpmn:extensionElements` as it is. Only
 * the ConceptMap of this extension changes: it names the type of the new
 * element.
 *
 * @module concept-map/copy-module
 */

import { copyConceptMap, isMappingConceptMap } from './concept-map.js';
import { fromPlainNode, toPlainNode } from './fhir-nodes.js';

/** After bpmn-js, which copies the business objects at 750 and pastes them at 1000. */
const AFTER_BPMN_JS = 500;

/** Above the default priority (1000), at which other modules copy generic extension elements. */
const BEFORE_OTHER_MODULES = 1500;

/** Where a copied element keeps its business objects; `processRef` is the process of a participant. */
const BUSINESS_OBJECTS = [ 'businessObject', 'processRef' ];

/**
 * Property of a copied element with the generic extension elements taken out of
 * its business objects. The names of the property and of `conceptMap` in its
 * entries are from the time when it held ConceptMaps only; they stay, so that
 * an older version of this module in another window can paste what this one
 * copied, and the other way round.
 */
const TAKEN = 'fhirConceptMaps';

/** Whether a model element is one that bpmn-moddle has no descriptor for. */
const isGeneric = node => node?.$descriptor?.isGeneric === true;

/**
 * Copy a generic entry of `bpmn:extensionElements` for another BPMN element.
 *
 * @param {import('../core/types.js').Moddle} moddle - The `moddle` service.
 * @param {any} node - Generic model element.
 * @param {string | undefined} bpmnType - Type of the other element.
 * @returns {any} The copy, without parent.
 */
function copyGeneric(moddle, node, bpmnType) {
  return isMappingConceptMap(node)
    ? copyConceptMap(moddle, node, bpmnType)
    : fromPlainNode(moddle, toPlainNode(node));
}

/**
 * @param {{ on: (event: string, priority: any, callback?: (context: any) => any) => void }} eventBus - The `eventBus` service.
 * @param {import('../core/types.js').Moddle} moddle - The `moddle` service.
 */
function MappingCopyBehavior(eventBus, moddle) {
  // `parent` is the new bpmn:ExtensionElements, which already belongs to the new element.
  // The first listener that returns a copy decides, so the own ConceptMap is
  // handled before any module that copies generic entries as they are.
  eventBus.on('moddleCopy.canCopyProperty', BEFORE_OTHER_MODULES, ({ parent, property }) => {
    if (parent?.$type !== 'bpmn:ExtensionElements' || !isMappingConceptMap(property)) return undefined;
    return copyConceptMap(moddle, property, parent.$parent?.$type);
  });

  eventBus.on('moddleCopy.canCopyProperty', ({ parent, property }) => {
    if (parent?.$type !== 'bpmn:ExtensionElements' || !isGeneric(property)) return undefined;
    return copyGeneric(moddle, property, parent.$parent?.$type);
  });

  // An application can pass the clipboard on as JSON, for example to another
  // browser window. What reads it creates every model element by its type,
  // which is impossible for a generic one: it is lost, or nothing is pasted at
  // all. So the clipboard holds the generic elements beside the business
  // objects. A root element that an event or task refers to, such as a message,
  // is not copied by bpmn-js but put there as it is; what is in it stays.

  eventBus.on('copyPaste.copyElement', AFTER_BPMN_JS, ({ descriptor }) => {
    const taken = BUSINESS_OBJECTS.flatMap(owner => takeGenerics(descriptor[owner], [ owner ]));
    if (taken.length) descriptor[TAKEN] = taken;
  });

  eventBus.on('copyPaste.pasteElement', AFTER_BPMN_JS, ({ descriptor }) => {
    // In ascending order, so that each element gets the position it had.
    for (const { path, index, conceptMap } of descriptor[TAKEN] || []) {
      const bo = path.reduce((parent, key) => parent?.[key], descriptor);
      if (bo) insertGeneric(moddle, bo, index, conceptMap);
    }
    delete descriptor[TAKEN];
  });
}

/**
 * Take the generic extension elements out of a copied business object and of
 * what it contains, for example the data inputs of a task.
 *
 * @param {any} bo - The copy, not an element of the diagram.
 * @param {Array<string | number>} path - Keys that lead from the copied element to it.
 * @returns {Array<{ path: Array<string | number>, index: number, conceptMap: object }>} The
 *   elements as plain data, each with the way to its element and the position in the extension elements.
 */
function takeGenerics(bo, path) {
  if (!bo) return [];
  const { extensionElements, ...properties } = bo;
  const values = extensionElements?.values || [];
  const own = values.flatMap((value, index) =>
    (isGeneric(value) ? [ { path, index, conceptMap: toPlainNode(value) } ] : []));
  if (own.length) extensionElements.values = values.filter(value => !isGeneric(value));

  // A property can also refer to an element of the diagram, which must not change.
  const contained = Object.entries(properties).flatMap(([ key, value ]) => (Array.isArray(value)
    ? value.map((item, index) => ({ item, itemPath: [ ...path, key, index ] }))
    : [ { item: value, itemPath: [ ...path, key ] } ]))
    .filter(({ item }) => item?.$parent === bo);
  return [ ...own, ...contained.flatMap(({ item, itemPath }) => takeGenerics(item, itemPath)) ];
}

function insertGeneric(moddle, bo, index, plain) {
  if (!bo.extensionElements) {
    bo.extensionElements = moddle.create('bpmn:ExtensionElements', { values: [] });
    bo.extensionElements.$parent = bo;
  }
  const { extensionElements } = bo;
  const copy = copyGeneric(moddle, fromPlainNode(moddle, plain), bo.$type);
  copy.$parent = extensionElements;
  extensionElements.values = [
    ...extensionElements.values.slice(0, index), copy, ...extensionElements.values.slice(index)
  ];
}

MappingCopyBehavior.$inject = [ 'eventBus', 'moddle' ];

/**
 * bpmn-js module that keeps FHIR mappings on copy, paste and change of the
 * element type, and with them the extension data of other tools that bpmn-js
 * has no descriptor for. The modules for the properties panel and the diagram
 * include it; add it to `additionalModules` yourself only when you use neither.
 *
 * @type {{ __init__: string[], [service: string]: unknown }}
 * @example
 * ```js
 * new BpmnModeler({
 *   additionalModules: [ FhirMappingCopyModule ],
 *   moddleExtensions: { fm: FhirMappingModdleDescriptor }
 * });
 * ```
 * @category Mappings
 */
export const FhirMappingCopyModule = {
  __init__: [ 'fhirMappingCopyBehavior' ],
  fhirMappingCopyBehavior: [ 'type', MappingCopyBehavior ]
};
