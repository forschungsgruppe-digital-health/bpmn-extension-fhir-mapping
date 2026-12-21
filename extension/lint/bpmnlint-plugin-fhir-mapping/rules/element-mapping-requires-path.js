const { is } = require('bpmnlint-utils');
const { getMappings, text, describe } = require('../lib/mappings');

/**
 * Every `fm:ElementMapping` needs a non-empty `path`: without the FHIR element
 * path there is nothing its value or annotation reference could apply to.
 */
module.exports = function () {
  function check(node, reporter) {
    getMappings(node).forEach(mapping => {
      (mapping.elements || [])
        .filter(element => is(element, 'fm:ElementMapping'))
        .forEach(element => {
          if (!text(element.path)) {
            reporter.report(node.id, `fm:ElementMapping in ${describe(mapping)} requires a non-empty "path" attribute`);
          }
        });
    });
  }

  return { check };
};
