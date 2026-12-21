const { is } = require('bpmnlint-utils');

/**
 * Collect the `fm:Mapping` elements carried by a BPMN node.
 *
 * @param {object} node - Moddle element visited by bpmnlint.
 * @returns {object[]} The mappings in document order; empty when there are none.
 */
function getMappings(node) {
  const values = node && node.extensionElements && node.extensionElements.values;
  if (!Array.isArray(values)) {
    return [];
  }
  return values
    .filter(value => is(value, 'fm:Mappings') && Array.isArray(value.values))
    .flatMap(value => value.values)
    .filter(mapping => is(mapping, 'fm:Mapping'));
}

/**
 * @param {unknown} value
 * @returns {string} The trimmed string, or an empty string for anything else.
 */
function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * A short reference to a mapping for lint messages.
 *
 * @param {object} mapping
 * @returns {string}
 */
function describe(mapping) {
  const id = text(mapping.id);
  return id ? `fm:Mapping "${id}"` : 'fm:Mapping';
}

module.exports = { getMappings, text, describe };
