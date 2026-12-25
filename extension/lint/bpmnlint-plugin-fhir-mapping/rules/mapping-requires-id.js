const { describe, getMappings } = require('../lib/concept-map');
const { MAPPING_ID_PATTERN } = require('../lib/vocabulary');

/**
 * Every mapping needs a well-formed `id` that is unique among the mappings of
 * the BPMN element that carries it. The id is how the properties panel,
 * generated comments and the FHIR export address a mapping.
 */
module.exports = function () {
  function check(node, reporter) {
    const seenIds = new Set();

    getMappings(node).forEach(({ target }) => {
      // Test the raw value: the helpers compare ids exactly, so an id with
      // surrounding whitespace is not addressable by its apparent value.
      const id = target.id || '';

      if (!MAPPING_ID_PATTERN.test(id)) {
        reporter.report(node.id, `${describe(target)} requires a valid "id": letters, digits, ".", "_" and "-"`);
        return;
      }

      if (seenIds.has(id)) {
        reporter.report(node.id, `${describe(target)} has the same "id" as another mapping of this element; change one of them`);
        return;
      }

      seenIds.add(id);
    });
  }

  return { check };
};
