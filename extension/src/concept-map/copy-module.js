/**
 * bpmn-js module that keeps the mappings when an element is copied, pasted or
 * changed into another type.
 *
 * bpmn-js copies extension elements it has a descriptor for and leaves generic
 * ones behind. The ConceptMap of a mapping is generic (see `fhir-nodes.js`), so
 * this module copies it. It copies no other content.
 *
 * @module concept-map/copy-module
 */

import { copyConceptMap, isMappingConceptMap } from './concept-map.js';
import { fromPlainNode, toPlainNode } from './fhir-nodes.js';

/** After bpmn-js, which copies the business objects at 750 and pastes them at 1000. */
const AFTER_BPMN_JS = 500;

/** Where a copied element keeps its business objects; `processRef` is the process of a participant. */
const BUSINESS_OBJECTS = [ 'businessObject', 'processRef' ];

/** Property of a copied element with the ConceptMaps taken out of its business objects. */
const CONCEPT_MAPS = 'fhirConceptMaps';

/**
 * @param {{ on: (event: string, priority: any, callback?: (context: any) => any) => void }} eventBus - The `eventBus` service.
 * @param {import('../core/types.js').Moddle} moddle - The `moddle` service.
 */
function MappingCopyBehavior(eventBus, moddle) {
  eventBus.on('moddleCopy.canCopyProperty', ({ parent, property }) => {
    if (!isMappingConceptMap(property)) return undefined;
    // `parent` is the new bpmn:ExtensionElements, which already belongs to the new element.
    return copyConceptMap(moddle, property, parent?.$parent?.$type);
  });

  // An application can pass the clipboard on as JSON, for example to another
  // browser window. What reads it creates every model element by its type,
  // which is impossible for a generic one: it is lost, or nothing is pasted at
  // all. So the clipboard holds the ConceptMaps beside the business objects.
  // A root element that an event or task refers to, such as a message, is not
  // copied by bpmn-js but put there as it is; one in it stays.

  eventBus.on('copyPaste.copyElement', AFTER_BPMN_JS, ({ descriptor }) => {
    const taken = BUSINESS_OBJECTS.flatMap(owner => takeConceptMaps(descriptor[owner], [ owner ]));
    if (taken.length) descriptor[CONCEPT_MAPS] = taken;
  });

  eventBus.on('copyPaste.pasteElement', AFTER_BPMN_JS, ({ descriptor }) => {
    for (const { path, index, conceptMap } of descriptor[CONCEPT_MAPS] || []) {
      const bo = path.reduce((parent, key) => parent?.[key], descriptor);
      if (bo) insertConceptMap(moddle, bo, index, conceptMap);
    }
    delete descriptor[CONCEPT_MAPS];
  });
}

/**
 * Take the ConceptMaps out of a copied business object and of what it contains,
 * for example the data inputs of a task.
 *
 * @param {any} bo - The copy, not an element of the diagram.
 * @param {Array<string | number>} path - Keys that lead from the copied element to it.
 * @returns {Array<{ path: Array<string | number>, index: number, conceptMap: object }>} The
 *   ConceptMaps as plain data, each with the way to its element and the position in the extension elements.
 */
function takeConceptMaps(bo, path) {
  if (!bo) return [];
  const { extensionElements, ...properties } = bo;
  const values = extensionElements?.values || [];
  const own = values.flatMap((value, index) =>
    (isMappingConceptMap(value) ? [ { path, index, conceptMap: toPlainNode(value) } ] : []));
  if (own.length) extensionElements.values = values.filter(value => !isMappingConceptMap(value));

  // A property can also refer to an element of the diagram, which must not change.
  const contained = Object.entries(properties).flatMap(([ key, value ]) => (Array.isArray(value)
    ? value.map((item, index) => ({ item, itemPath: [ ...path, key, index ] }))
    : [ { item: value, itemPath: [ ...path, key ] } ]))
    .filter(({ item }) => item?.$parent === bo);
  return [ ...own, ...contained.flatMap(({ item, itemPath }) => takeConceptMaps(item, itemPath)) ];
}

function insertConceptMap(moddle, bo, index, plain) {
  if (!bo.extensionElements) {
    bo.extensionElements = moddle.create('bpmn:ExtensionElements', { values: [] });
    bo.extensionElements.$parent = bo;
  }
  const { extensionElements } = bo;
  const copy = copyConceptMap(moddle, fromPlainNode(moddle, plain), bo.$type);
  copy.$parent = extensionElements;
  extensionElements.values = [
    ...extensionElements.values.slice(0, index), copy, ...extensionElements.values.slice(index)
  ];
}

MappingCopyBehavior.$inject = [ 'eventBus', 'moddle' ];

/**
 * bpmn-js module that keeps FHIR mappings on copy, paste and change of the
 * element type. The modules for the properties panel and the diagram include
 * it; add it to `additionalModules` yourself only when you use neither.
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
