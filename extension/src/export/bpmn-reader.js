/**
 * Read access to the parts of a BPMN model the export needs.
 *
 * All functions work on bpmn-moddle elements and never change the model. They
 * read `mt:` data (bpmn-extension-medical-terminology) both when the `mt`
 * moddle is registered (typed elements) and when it is not (generic
 * any-elements with `$children`).
 *
 * @module export/bpmn-reader
 */

import { getTerminologyAnnotationElements, terminologyChildren } from '../core/terminology.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */

/**
 * Test a moddle element against a BPMN type, honouring inheritance.
 *
 * An element that bpmn-moddle did not create cannot tell what its type
 * inherits from, so only its own type counts; see {@link passesOverElements}.
 *
 * @param {ModdleElement | undefined} element - Element to test.
 * @param {string} type - Namespaced type, for example `bpmn:Task`.
 * @returns {boolean} `true` when the element is of that type.
 * @internal
 */
export function is(element, type) {
  if (!element || typeof element !== 'object') return false;
  if (typeof element.$instanceOf === 'function') return element.$instanceOf(type);
  return element.$type === type;
}

/**
 * Test a moddle element against several BPMN types.
 *
 * @param {ModdleElement | undefined} element - Element to test.
 * @param {string[]} types - Namespaced types.
 * @returns {boolean} `true` when the element is of one of the types.
 * @internal
 */
export function isAny(element, types) {
  return types.some(type => is(element, type));
}

/**
 * Text of the first `bpmn:documentation` of an element.
 *
 * @param {ModdleElement} element - BPMN element.
 * @returns {string | undefined} Trimmed text, or `undefined`.
 * @internal
 */
export function getDocumentation(element) {
  const text = (element.documentation || []).map(entry => entry?.text).find(Boolean);
  return clean(text);
}

/**
 * Trim a string; empty strings become `undefined`.
 *
 * @param {unknown} value - Any value.
 * @returns {string | undefined} Trimmed string or `undefined`.
 * @internal
 */
export function clean(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text || undefined;
}

/**
 * One terminology annotation of a BPMN element.
 *
 * @typedef {object} TerminologyAnnotation - Plain-data form of `mt:Annotation`.
 * @property {string} [id] - Annotation id.
 * @property {string} [text] - Annotation text.
 * @property {Array<{ system?: string, version?: string, code?: string, display?: string }>} codings - Codings.
 */

/**
 * Read the `mt:` annotations of a BPMN element.
 *
 * @param {ModdleElement} element - BPMN element.
 * @returns {TerminologyAnnotation[]} Annotations in document order.
 * @internal
 */
export function readTerminologyAnnotations(element) {
  const annotations = [];
  for (const annotation of getTerminologyAnnotationElements(element)) {
    annotations.push({
      id: clean(annotation.id),
      text: clean(annotation.text),
      codings: terminologyChildren(annotation, 'codings', 'coding')
        .map(coding => {
          const result = {};
          for (const key of ['system', 'version', 'code', 'display']) {
            const value = clean(coding[key]);
            if (value) result[key] = value;
          }
          return result;
        })
        .filter(coding => coding.code)
    });
  }
  return annotations;
}

/**
 * Walk every BPMN element below a root, depth first, in document order.
 * Extension elements, references and diagram interchange are not followed.
 *
 * @param {ModdleElement} root - Start element, usually `bpmn:Definitions`.
 * @param {(element: ModdleElement) => void} visit - Called once per element.
 * @returns {void}
 * @internal
 */
export function walkBpmn(root, visit) {
  const containment = [
    'rootElements', 'flowElements', 'artifacts', 'participants', 'messageFlows', 'laneSets', 'lanes',
    'childLaneSet', 'dataInputAssociations', 'dataOutputAssociations', 'ioSpecification',
    'dataInputs', 'dataOutputs', 'inputSets', 'outputSets', 'properties', 'dataState',
    'eventDefinitions', 'loopCharacteristics', 'resources'
  ];
  const seen = new Set();

  function walk(element) {
    if (!element || typeof element !== 'object' || seen.has(element)) return;
    seen.add(element);
    visit(element);
    for (const key of containment) {
      const value = element[key];
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') walk(value);
    }
  }

  walk(root);
}

/** Whether bpmn-moddle did not create the element, which then has no `$instanceOf`. */
function isPlain(element) {
  return Boolean(element) && typeof element === 'object' && typeof element.$instanceOf !== 'function';
}

/**
 * The elements bpmn-moddle did not create, for example those of a model that
 * went through JSON or `structuredClone()`.
 *
 * @param {ModdleElement} root - Start element, usually `bpmn:Definitions`.
 * @returns {ModdleElement[]} The elements in document order; none for a model of bpmn-moddle.
 * @internal
 */
export function findPlainElements(root) {
  const plain = [];
  walkBpmn(root, element => {
    if (isPlain(element)) plain.push(element);
  });
  return plain;
}

/** The flow elements that are no flow nodes. The export knows them by their own type. */
const NO_FLOW_NODES = ['bpmn:SequenceFlow', 'bpmn:DataObject', 'bpmn:DataObjectReference', 'bpmn:DataStoreReference'];

/** Whether the export would treat a root element in another way if it knew what the type inherits from. */
function isUnknownRoot(element) {
  const type = String(element.$type);
  // Of the types of BPMN, only the global tasks and conversations inherit from one the export asks for.
  return !type.startsWith('bpmn:') || (type.startsWith('bpmn:Global') && type !== 'bpmn:GlobalTask');
}

/**
 * Whether the export passes over elements because bpmn-moddle did not create
 * them: nobody can tell that a `bpmn:UserTask` without `$instanceOf` is an
 * activity. Most other elements, the definitions and the process among them,
 * are known by their own type, and nothing is missing when they are copies.
 *
 * @param {ModdleElement} definitions - The `bpmn:Definitions` of the model.
 * @returns {boolean} `true` when at least one element is missing in the output for that reason.
 * @internal
 */
export function passesOverElements(definitions) {
  let missing = false;
  for (const root of definitions.rootElements) {
    if (isPlain(root) && isUnknownRoot(root)) missing = true;
    if (!is(root, 'bpmn:Process')) continue;
    walkBpmn(root, ({ flowElements }) => {
      if (flowElements?.some(element => isPlain(element) && !NO_FLOW_NODES.includes(element.$type))) missing = true;
    });
  }
  return missing;
}
