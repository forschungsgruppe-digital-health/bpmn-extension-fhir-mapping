/**
 * Reading the FHIR mappings of a BPMN node: the targets of a FHIR ConceptMap in
 * its `bpmn:extensionElements`. bpmn-moddle keeps FHIR XML as generic elements:
 * `$type` is the tag with any prefix, attributes are properties, children are
 * in `$children`.
 */

const {
  BPMN_ELEMENT_TYPE_SYSTEM, ELEMENT_SOURCE_URL, EXTENSION_PATH, FHIR_NAMESPACE, PROFILE_PATH, TARGET_PROPERTY_URL
} = require('./vocabulary');

/** @returns {string} Name of an element without its prefix. */
function nameOf(node) {
  return node.$type.slice(node.$type.indexOf(':') + 1);
}

/** @returns {string | undefined} Namespace of an element; `undefined` when bpmn-moddle did not resolve it. */
function namespaceOf(node) {
  return node.$descriptor && node.$descriptor.ns && node.$descriptor.ns.uri;
}

function isConceptMap(node) {
  if (nameOf(node) !== 'ConceptMap') {
    return false;
  }
  const uri = namespaceOf(node);
  if (uri) {
    return uri === FHIR_NAMESPACE;
  }
  // The prefix is declared on the element itself, and the document uses the
  // namespace with another one before.
  return Object.entries(node).some(([key, value]) => /^xmlns(:|$)/.test(key) && value === FHIR_NAMESPACE);
}

/**
 * @param {object | undefined} node - Generic element.
 * @param {string} [name] - Name without prefix; all children when omitted.
 * @returns {object[]} Child elements in document order.
 */
function childrenOf(node, name) {
  const children = (node && node.$children) || [];
  return name ? children.filter(child => nameOf(child) === name) : children;
}

/** @returns {string} The trimmed text; empty when there is none. */
function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** @returns {string} The `value` of the first child with a name; empty when there is none. */
function valueOf(node, name) {
  const [child] = childrenOf(node, name);
  return child ? text(child.value) : '';
}

/** @returns {object[]} The groups of a ConceptMap that hold mappings. */
function getGroups(conceptMap) {
  return childrenOf(conceptMap, 'group').filter(group => valueOf(group, 'source') === BPMN_ELEMENT_TYPE_SYSTEM);
}

/**
 * The ConceptMaps of a BPMN node that hold its mappings. Every other one is
 * foreign data, which no rule reports.
 *
 * @param {object} node - Moddle element visited by bpmnlint.
 * @returns {object[]} Generic elements in document order.
 */
function getConceptMaps(node) {
  const values = node && node.extensionElements && node.extensionElements.values;
  return (values || []).filter(value => isConceptMap(value) && getGroups(value).length > 0);
}

/**
 * The mappings of a BPMN node.
 *
 * @param {object} node - Moddle element visited by bpmnlint.
 * @returns {Array<{ target: object, group: object }>} Each target with its group, in document order.
 */
function getMappings(node) {
  return getConceptMaps(node).flatMap(getGroups).flatMap(group =>
    childrenOf(group, 'element').flatMap(element =>
      childrenOf(element, 'target').map(target => ({ target, group }))));
}

/** Whether a property is a path below the target itself: below its type, or a type it is based on. */
function isAbout(property, path, type) {
  const start = property.slice(0, -path.length);
  return property.endsWith(path) && (start === type || /^[A-Za-z]\w*$/.test(start));
}

/**
 * What a mapping says about its target.
 *
 * @param {object} target - Mapping.
 * @returns {Array<{ product: object, property: string, value: string, source: string, isProfile: boolean, isExtension: boolean }>}
 *   The rows in document order; `source` says where the value comes from. A row names the profile, an
 *   extension the target uses, or one of its elements.
 */
function getRows(target) {
  const type = valueOf(target, 'code');
  return childrenOf(target, 'product').map(product => {
    const property = valueOf(product, 'property');
    const value = valueOf(product, 'value');
    const [valueNode] = childrenOf(product, 'value');
    const source = text((extensionValueOf(valueNode, ELEMENT_SOURCE_URL) || {}).value);
    // With an annotation, or with a reason for having no value, it is about the element of that name.
    const isPlain = value ? !/^#\s*\S/.test(source) : childrenOf(valueNode).length === 0;
    return {
      product,
      property,
      value,
      source,
      isProfile: isPlain && isAbout(property, PROFILE_PATH, type),
      isExtension: isPlain && isAbout(property, EXTENSION_PATH, type)
    };
  });
}

/** @returns {object | undefined} The `value[x]` element of an extension with a URL. */
function extensionValueOf(node, url) {
  const extension = childrenOf(node, 'extension').find(candidate => candidate.url === url);
  return childrenOf(extension).find(child => /^value[A-Z]/.test(nameOf(child)));
}

/**
 * @param {object} target - Mapping.
 * @param {string} code - Code of the property, for example `role`.
 * @returns {Array<object | undefined>} The value element of each property with this code.
 */
function getProperties(target, code) {
  return childrenOf(target, 'extension')
    .filter(extension => extension.url === TARGET_PROPERTY_URL)
    .filter(extension => text((extensionValueOf(extension, 'code') || {}).value) === code)
    .map(extension => extensionValueOf(extension, 'value'));
}

/** @returns {string} A short reference to a mapping for lint messages. */
function describe(target) {
  return target.id ? `FHIR mapping "${target.id}"` : 'FHIR mapping';
}

module.exports = {
  childrenOf,
  describe,
  getConceptMaps,
  getGroups,
  getMappings,
  getProperties,
  getRows,
  nameOf,
  namespaceOf,
  text,
  valueOf
};
