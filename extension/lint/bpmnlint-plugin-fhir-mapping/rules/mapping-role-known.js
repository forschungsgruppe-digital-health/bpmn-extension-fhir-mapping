const { getMappings, text, describe } = require('../lib/mappings');

/**
 * The role vocabulary. The same tokens as `extension/src/core/roles.js`, which
 * a CommonJS module cannot load in every supported environment; a test
 * compares the two.
 */
const ROLES = ['input', 'output', 'performs', 'creates', 'updates', 'reads', 'subject'];

/**
 * The `role` of an `fm:Mapping` must be one of the known roles. The XML format
 * accepts any text, but the FHIR export reads only these. A mapping without
 * role is fine.
 */
module.exports = function () {
  function check(node, reporter) {
    getMappings(node).forEach(mapping => {
      const role = text(mapping.role);
      if (role && !ROLES.includes(mapping.role)) {
        reporter.report(node.id, `${describe(mapping)} has an unknown "role" "${mapping.role}" (expected ${ROLES.join(', ')})`);
      }
    });
  }

  return { check };
};
