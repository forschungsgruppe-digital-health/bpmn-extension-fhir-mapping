const { is } = require('bpmnlint-utils');
const { describe, getMappings, getProperties, text, valueOf } = require('../lib/concept-map');
const { ROLES, ROLE_SYSTEM } = require('../lib/vocabulary');

const EXPECTED = Object.entries(ROLES).map(([code, name]) => `"${code}" for ${name}`).join(' or ');

/**
 * The role of a mapping is the direction of the data: input or output. Only
 * activities and events have one; for a data object the arrow gives the
 * direction. A mapping without role is fine.
 */
module.exports = function () {
  function check(node, reporter) {
    const canHaveRole = is(node, 'bpmn:Activity') || is(node, 'bpmn:Event');

    getMappings(node).forEach(({ target }) => {
      getProperties(target, 'role').forEach(value => {
        const code = value && (text(value.value) || valueOf(value, 'code'));

        if (!canHaveRole) {
          reporter.report(node.id, `${describe(target)} has a role, but only activities and events can have one; remove it`);
        } else if (!Object.hasOwn(ROLES, code || '')) {
          reporter.report(node.id, `${describe(target)} has an unknown role "${code || ''}" (expected ${EXPECTED})`);
        } else if (valueOf(value, 'system') !== ROLE_SYSTEM) {
          reporter.report(node.id, `${describe(target)} requires the "system" "${ROLE_SYSTEM}" for its role`);
        }
      });
    });
  }

  return { check };
};
