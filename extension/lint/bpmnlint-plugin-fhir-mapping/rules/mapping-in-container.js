const { is } = require('bpmnlint-utils');

const MISPLACED = ['fm:Mapping', 'fm:FhirExtension', 'fm:ElementMapping'];

/**
 * `fm:Mapping` belongs in an `fm:Mappings` container, and `fm:FhirExtension`
 * and `fm:ElementMapping` belong in an `fm:Mapping`. Placed directly under
 * `bpmn:extensionElements` they parse and round-trip, but no other rule, no
 * helper and no export reads them, so the data would be silently ignored.
 */
module.exports = function () {
  function check(node, reporter) {
    const values = node && node.extensionElements && node.extensionElements.values;
    if (!Array.isArray(values)) {
      return;
    }

    values.forEach(value => {
      const type = MISPLACED.find(candidate => is(value, candidate));
      if (!type) {
        return;
      }
      const parent = type === 'fm:Mapping' ? 'fm:Mappings' : 'fm:Mapping';
      reporter.report(
        node.id,
        `${type} must be nested in ${parent}, not placed directly in bpmn:extensionElements`
      );
    });
  }

  return { check };
};
