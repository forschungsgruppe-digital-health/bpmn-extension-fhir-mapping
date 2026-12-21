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

import { FM_TYPES, getMappings, toMappingData } from '../services/MappingHelper.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */

const MT_NAMESPACE_HINT = 'bpmn-extension-medical-terminology';

/**
 * Test a moddle element against a BPMN type, honouring inheritance.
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
 * Plain-data mappings of a BPMN element.
 *
 * @param {ModdleElement} element - BPMN element.
 * @returns {FhirMappingData[]} Mappings in document order.
 * @internal
 */
export function readMappings(element) {
  return getMappings(element)
    .filter(mapping => mapping?.$type === FM_TYPES.MAPPING)
    .map(toMappingData);
}

/**
 * Whether a BPMN element is a generated comment (carries `fm:GeneratedComment`
 * or the equivalent marker of the terminology extension).
 *
 * @param {ModdleElement} element - BPMN element, usually a `bpmn:TextAnnotation`.
 * @returns {boolean} `true` for generated comments.
 * @internal
 */
export function isGeneratedComment(element) {
  return (element?.extensionElements?.values || []).some(
    value => localName(value?.$type).toLowerCase() === 'generatedcomment'
  );
}

function localName(type) {
  const text = typeof type === 'string' ? type : '';
  return text.includes(':') ? text.slice(text.indexOf(':') + 1) : text;
}

function prefixOf(type) {
  const text = typeof type === 'string' ? type : '';
  return text.includes(':') ? text.slice(0, text.indexOf(':')) : '';
}

function isTerminologyContainer(value) {
  if (localName(value?.$type).toLowerCase() !== 'annotations') return false;
  const uri = value.$descriptor?.ns?.uri || value.$model?.getPackage?.(prefixOf(value.$type))?.uri;
  if (typeof uri === 'string') return uri.includes(MT_NAMESPACE_HINT);
  return prefixOf(value.$type) === 'mt';
}

function childrenOf(element, typedProperty, childLocalName) {
  const typed = element?.[typedProperty];
  const children = Array.isArray(typed) ? typed : element?.$children || [];
  return children.filter(child => localName(child?.$type).toLowerCase() === childLocalName);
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
  for (const container of element?.extensionElements?.values || []) {
    if (!isTerminologyContainer(container)) continue;
    for (const annotation of childrenOf(container, 'values', 'annotation')) {
      annotations.push({
        id: clean(annotation.id),
        text: clean(annotation.text),
        codings: childrenOf(annotation, 'codings', 'coding')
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
    'dataInputs', 'dataOutputs'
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
