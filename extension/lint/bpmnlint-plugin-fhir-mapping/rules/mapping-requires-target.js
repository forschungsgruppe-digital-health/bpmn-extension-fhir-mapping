const { childrenOf, describe, getConceptMaps, getGroups, getMappings, getRows, valueOf } = require('../lib/concept-map');
const { getTargetSystem } = require('../lib/vocabulary');

/**
 * Every mapping needs a target: a resource type, one profile, or both. The code
 * system the resource types come from must be the one of the FHIR version the
 * group points to, otherwise the code means nothing.
 */
module.exports = function () {
  function check(node, reporter) {
    getMappings(node).forEach(({ target }) => {
      const profiles = getRows(target).filter(({ isProfile, value }) => isProfile && value);

      if (!valueOf(target, 'code') && !profiles.length) {
        reporter.report(node.id, `${describe(target)} requires a resource type ("code") or a profile`);
      }
      if (profiles.length > 1) {
        reporter.report(node.id, `${describe(target)} must not state more than one profile; add a mapping for each`);
      }
    });

    getConceptMaps(node).flatMap(getGroups).forEach(group => {
      const version = valueOf(group, 'targetVersion');
      const expected = getTargetSystem(version);
      const [target] = childrenOf(group, 'element').flatMap(element => childrenOf(element, 'target'));

      if (target && valueOf(group, 'target') !== expected) {
        reporter.report(
          node.id,
          `The group of ${describe(target)} requires the "target" "${expected}" for ${version ? `FHIR ${version}` : 'a mapping without FHIR version'}`
        );
      }
    });
  }

  return { check };
};
