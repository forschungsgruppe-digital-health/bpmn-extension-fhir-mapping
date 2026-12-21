const { getMappings } = require('../lib/mappings');

const MAPPING_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Every `fm:Mapping` needs a non-empty, well-formed `id` that is unique among
 * the mappings of the BPMN element that carries it. The id is how the
 * properties panel, generated comments and the FHIR export address a mapping.
 */
module.exports = function () {
  function check(node, reporter) {
    const seenIds = new Set();

    getMappings(node).forEach(mapping => {
      // Test the raw value: the helpers compare ids exactly, so an id with
      // surrounding whitespace is not addressable by its apparent value.
      const id = typeof mapping.id === 'string' ? mapping.id : '';

      if (!MAPPING_ID_PATTERN.test(id)) {
        reporter.report(node.id, 'fm:Mapping requires a non-empty valid "id" attribute');
        return;
      }

      if (seenIds.has(id)) {
        reporter.report(node.id, `Duplicate fm:Mapping "id" attribute "${id}" on this element`);
        return;
      }

      seenIds.add(id);
    });
  }

  return { check };
};
