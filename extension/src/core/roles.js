/**
 * The role tokens of a mapping that the package knows.
 *
 * `fm:Mapping.role` is a free token. This table is the one place that says
 * which tokens the properties panel suggests and how the FHIR export reads
 * them, so that the two cannot drift apart.
 *
 * @module core/roles
 */

/**
 * Known role tokens and the direction of the data flow they stand for, seen
 * from the BPMN element: `input` — the element consumes the resource,
 * `output` — the element produces, records or changes it.
 *
 * @type {Readonly<Record<string, 'input' | 'output'>>}
 * @internal
 */
export const MAPPING_ROLE_DIRECTIONS = Object.freeze({
  input: 'input',
  output: 'output',
  performs: 'output',
  creates: 'output',
  updates: 'output',
  reads: 'input',
  subject: 'input'
});

/**
 * The role tokens offered as suggestions, in display order.
 *
 * @type {readonly string[]}
 * @internal
 */
export const MAPPING_ROLES = Object.freeze(Object.keys(MAPPING_ROLE_DIRECTIONS));

/**
 * Direction of a role token.
 *
 * @param {string | undefined} role - Role token of a mapping.
 * @returns {'input' | 'output' | undefined} The direction; `output` for a
 *   mapping without role, `undefined` for a token outside the table.
 * @internal
 */
export function getRoleDirection(role) {
  if (!role) return 'output';
  return Object.hasOwn(MAPPING_ROLE_DIRECTIONS, role) ? MAPPING_ROLE_DIRECTIONS[role] : undefined;
}
