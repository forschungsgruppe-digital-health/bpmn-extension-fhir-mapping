/**
 * Reading the annotations of bpmn-extension-medical-terminology (`mt:`) on a
 * BPMN node. That package is not a dependency: its data is recognised as
 * `extension/src/core/terminology.js` does it, by the namespace URI, whatever
 * prefix the diagram uses, and by the prefix `mt` where an element states no
 * namespace. The elements are typed when the descriptor of that extension is
 * registered (`moddleExtensions` in `.bpmnlintrc`) and generic otherwise; both
 * are read. A test compares the result with that of the properties panel.
 */

const { nameOf, namespaceOf } = require('./concept-map');

const MT_NAMESPACE_HINT = 'bpmn-extension-medical-terminology';
const MT_DEFAULT_PREFIX = 'mt';

function prefixOf(node) {
  const index = node.$type.indexOf(':');
  return index < 0 ? '' : node.$type.slice(0, index);
}

function isAnnotations(node) {
  if (!node || typeof node.$type !== 'string' || nameOf(node).toLowerCase() !== 'annotations') {
    return false;
  }
  const uri = namespaceOf(node);
  return typeof uri === 'string' ? uri.includes(MT_NAMESPACE_HINT) : prefixOf(node).toLowerCase() === MT_DEFAULT_PREFIX;
}

/**
 * The ids of the terminology annotations of a BPMN node.
 *
 * @param {object} node - Moddle element visited by bpmnlint.
 * @returns {string[]} The ids in document order; an annotation without id has none.
 */
function getAnnotationIds(node) {
  const values = (node && node.extensionElements && node.extensionElements.values) || [];
  return values
    .filter(isAnnotations)
    .flatMap(container => (Array.isArray(container.values) ? container.values : container.$children || []))
    .filter(child => child && typeof child.$type === 'string' && nameOf(child).toLowerCase() === 'annotation')
    .map(annotation => annotation.id)
    .filter(id => typeof id === 'string' && id !== '');
}

module.exports = { getAnnotationIds };
