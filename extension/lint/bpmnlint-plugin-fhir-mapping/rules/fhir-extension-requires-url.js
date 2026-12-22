const { is } = require('bpmnlint-utils');
const { getMappings, text, describe } = require('../lib/mappings');

/**
 * Every `fm:FhirExtension` needs a non-empty `url`: the canonical URL of the
 * extension's StructureDefinition is its identity.
 */
module.exports = function () {
  function check(node, reporter) {
    getMappings(node).forEach(mapping => {
      (mapping.extensions || [])
        .filter(extension => is(extension, 'fm:FhirExtension'))
        .forEach(extension => {
          if (!text(extension.url)) {
            reporter.report(node.id, `fm:FhirExtension in ${describe(mapping)} requires a non-empty "url" attribute`);
          }
        });
    });
  }

  return { check };
};
