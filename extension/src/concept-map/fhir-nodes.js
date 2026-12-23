/**
 * FHIR XML inside a BPMN model.
 *
 * bpmn-moddle keeps XML of a namespace it has no descriptor for as generic
 * elements: `$type` is the tag, attributes are properties, children are in
 * `$children`. FHIR content is stored that way on purpose. A descriptor for the
 * FHIR namespace would drop whatever it does not declare, and with it the FHIR
 * XML of other tools (ADR-0009).
 *
 * This module reads, creates and copies such elements. It knows nothing about
 * mappings.
 *
 * @module concept-map/fhir-nodes
 */

import { localName } from '../core/terminology.js';
import { escapeXmlAttribute } from '../core/xml.js';
import { FHIR_NAMESPACE } from './vocabulary.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').Moddle} Moddle */

/**
 * Prefix of the elements created here. It does not show in the file: the root
 * element declares FHIR as its default namespace.
 */
const PREFIX = 'fhir';

/**
 * Whether a model element is a FHIR element with a given name, whatever prefix
 * the file uses.
 *
 * @param {ModdleElement | undefined} node - Model element.
 * @param {string} name - FHIR element or resource name.
 * @returns {boolean} `true` when name and namespace match.
 * @internal
 */
export function isFhirNode(node, name) {
  if (localName(node?.$type) !== name) return false;
  const uri = node.$descriptor?.ns?.uri;
  if (uri) return uri === FHIR_NAMESPACE;
  // bpmn-moddle does not resolve a prefix that is declared on the element
  // itself when the document uses the namespace with another one before.
  return Object.entries(node).some(([key, value]) => /^xmlns(:|$)/.test(key) && value === FHIR_NAMESPACE);
}

/**
 * Child elements with a given name.
 *
 * @param {ModdleElement | undefined} node - Parent.
 * @param {string} [name] - Local name; all children when omitted.
 * @returns {ModdleElement[]} The children in document order.
 * @internal
 */
export function childrenOf(node, name) {
  const children = node?.$children || [];
  return name === undefined ? children : children.filter(child => localName(child.$type) === name);
}

/**
 * The `value` of a primitive child element.
 *
 * @param {ModdleElement | undefined} node - Parent.
 * @param {string} name - Local name of the child.
 * @returns {string | undefined} The trimmed value; `undefined` when it is missing or empty.
 * @internal
 */
export function valueOf(node, name) {
  return textOf(childrenOf(node, name)[0]?.value);
}

/**
 * Trim a text; an empty one counts as missing.
 *
 * @param {unknown} value - Any value.
 * @returns {string | undefined} The text.
 * @internal
 */
export function textOf(value) {
  if (value === undefined || value === null) return undefined;
  return String(value).trim() || undefined;
}

/**
 * The value of an `extension` child: the `value` of a primitive, or the
 * element itself for a value of a data type.
 *
 * @param {ModdleElement | undefined} node - Element that carries the extension.
 * @param {string} url - URL of the extension.
 * @returns {{ text?: string, node: ModdleElement } | undefined} The value of the first extension with this URL.
 * @internal
 */
export function extensionValueOf(node, url) {
  const extension = childrenOf(node, 'extension').find(candidate => candidate.url === url);
  const value = childrenOf(extension).find(child => /^value[A-Z]/.test(localName(child.$type)));
  return value && { text: textOf(value.value), node: value };
}

/**
 * Create a FHIR element for the model from its JSON form.
 *
 * The children are written in the order of the keys, so the caller builds the
 * object in the order FHIR defines. `_name` holds the extensions of the
 * primitive `name` and comes after it, as in FHIR JSON.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {string} name - Element name.
 * @param {any} value - JSON form: a primitive, or an object.
 * @returns {ModdleElement} The generic model element, without parent.
 * @internal
 */
export function createFhirNode(moddle, name, value) {
  const { attributes, children } = toTree(name, value);
  return createNode(moddle, name, attributes, children.map(child => createFhirNode(moddle, ...child)));
}

function createNode(moddle, name, attributes, children) {
  const node = moddle.createAny(`${PREFIX}:${name}`, FHIR_NAMESPACE, attributes);
  return setChildren(node, children);
}

/**
 * Replace the children of an element.
 *
 * @template {ModdleElement} T
 * @param {T} node - Element to change; it must not be part of the model yet.
 * @param {ModdleElement[]} children - The new children.
 * @returns {T} The element.
 * @internal
 */
export function setChildren(node, children) {
  for (const child of children) child.$parent = node;
  if (children.length) node.$children = children;
  else delete node.$children;
  return node;
}

/**
 * Put children into the order FHIR defines. Names that are not listed come last.
 *
 * @param {ModdleElement[]} children - Child elements.
 * @param {readonly string[]} names - Element names in order.
 * @returns {ModdleElement[]} The children, those with the same name in the given order.
 * @internal
 */
export function inOrder(children, names) {
  const position = child => {
    const index = names.indexOf(localName(child.$type));
    return index < 0 ? names.length : index;
  };
  return [...children].sort((a, b) => position(a) - position(b));
}

/**
 * Copy an element with everything in it, including content this extension does
 * not know.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {ModdleElement} node - Generic model element.
 * @returns {ModdleElement} The copy, without parent.
 * @internal
 */
export function cloneFhirNode(moddle, node) {
  return fromPlainNode(moddle, toPlainNode(node));
}

/**
 * @typedef {object} PlainNode
 * @property {string} name - Tag with prefix.
 * @property {string} [uri] - Namespace.
 * @property {Record<string, any>} attributes - Attributes, and the text as `$body`.
 * @property {PlainNode[]} children - Child elements.
 */

/**
 * Everything an element holds, as data that survives `JSON.stringify()`.
 *
 * @param {ModdleElement} node - Generic model element.
 * @returns {PlainNode} The data; it shares nothing with the model.
 * @internal
 */
export function toPlainNode(node) {
  const { $type: name, $children: children = [], ...attributes } = node;
  return { name, uri: node.$descriptor?.ns?.uri, attributes, children: children.map(toPlainNode) };
}

/**
 * Create the element that {@link toPlainNode} described.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {PlainNode} plain - The data.
 * @returns {ModdleElement} The generic model element, without parent.
 * @internal
 */
export function fromPlainNode(moddle, { name, uri, attributes, children }) {
  return setChildren(moddle.createAny(name, uri, attributes), children.map(child => fromPlainNode(moddle, child)));
}

/**
 * FHIR XML of a resource in JSON form whose keys are in the order FHIR defines.
 *
 * `toFhirXml()` of the export puts the elements in order itself and needs the
 * FHIR core package for that. The ConceptMap is built in order, so that it can
 * be written without loading one.
 *
 * @param {{ resourceType: string }} resource - The resource.
 * @returns {string} The XML document, ending with a line break.
 * @internal
 */
export function writeOrderedFhirXml(resource) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  function write(name, value, depth, xmlns = '') {
    const { attributes, children } = toTree(name, value);
    const pad = '  '.repeat(depth);
    const written = Object.entries(attributes).map(([key, text]) => ` ${key}="${escapeXmlAttribute(text)}"`).join('');
    if (!children.length) {
      lines.push(`${pad}<${name}${xmlns}${written}/>`);
      return;
    }
    lines.push(`${pad}<${name}${xmlns}${written}>`);
    for (const [childName, child] of children) write(childName, child, depth + 1);
    lines.push(`${pad}</${name}>`);
  }
  write(resource.resourceType, resource, 0, ` xmlns="${FHIR_NAMESPACE}"`);
  return `${lines.join('\n')}\n`;
}

/**
 * One level of the XML form of a JSON value: `id`, the `url` of an extension
 * and the value of a primitive are attributes, everything else is a child.
 *
 * @returns {{ attributes: Record<string, string>, children: Array<[string, any]> }}
 */
function toTree(name, value) {
  if (value === null || typeof value !== 'object') {
    return { attributes: { value: String(value) }, children: [] };
  }
  const attributes = {};
  /** @type {Array<[string, any]>} */
  const children = [];
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined || key === 'resourceType') continue;
    if (key === '$value') attributes.value = String(item);
    else if ((key === 'id' && !value.resourceType) || (key === 'url' && name === 'extension')) attributes[key] = String(item);
    else if (key.startsWith('_')) children.push([key.slice(1), { $value: value[key.slice(1)], ...item }]);
    // written with its extensions
    else if (value[`_${key}`] === undefined) children.push(...[].concat(item).map(entry => /** @type {[string, any]} */ ([key, entry])));
  }
  return { attributes, children };
}
