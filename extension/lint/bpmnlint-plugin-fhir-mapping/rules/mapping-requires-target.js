const { getMappings, text, describe } = require('../lib/mappings');

const KINDS = ['resource', 'profile'];

/**
 * Every `fm:Mapping` needs a mapping target: a `resourceType`, a `profile`,
 * or both. If `kind` is set it must be `resource` or `profile`, and a mapping
 * of kind `profile` must name its profile.
 */
module.exports = function () {
  function check(node, reporter) {
    getMappings(node).forEach(mapping => {
      const resourceType = text(mapping.resourceType);
      const profile = text(mapping.profile);
      const kind = text(mapping.kind);

      if (!resourceType && !profile) {
        reporter.report(node.id, `${describe(mapping)} requires a "resourceType" or a "profile" attribute`);
        return;
      }

      if (kind && !KINDS.includes(kind)) {
        reporter.report(node.id, `${describe(mapping)} has an unknown "kind" "${kind}" (expected resource or profile)`);
        return;
      }

      if (kind === 'profile' && !profile) {
        reporter.report(node.id, `${describe(mapping)} of kind "profile" requires a "profile" attribute`);
      }
    });
  }

  return { check };
};
