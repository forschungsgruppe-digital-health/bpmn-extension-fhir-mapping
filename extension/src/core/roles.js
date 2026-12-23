/**
 * The role of a mapping: the direction of the data, seen from the BPMN element.
 *
 * `input` — the element uses the resource, `output` — it creates, records or
 * changes it. Only activities and events have to say this. For a data object
 * the arrow says it, a gateway only reads what it decides on, and for the rest
 * of BPMN there is no direction.
 *
 * This is the one place that knows the roles and their FHIR codes, so that the
 * properties panel, the stored format and the export cannot drift apart.
 *
 * @module core/roles
 */

/** @typedef {import('./types.js').ModdleElement} ModdleElement */
/** @typedef {import('./types.js').DiagramElement} DiagramElement */

/** The roles, in display order. */
export const MAPPING_ROLES = Object.freeze(/** @type {const} */ (['input', 'output']));

/** Codes of the roles in the FHIR code system `operation-parameter-use`. */
const CODES = Object.freeze({ input: 'in', output: 'out' });

const TYPES_WITH_ROLE = Object.freeze(['bpmn:Activity', 'bpmn:Event']);

/**
 * Test whether a value is a role.
 *
 * @param {unknown} role - Candidate.
 * @returns {role is 'input' | 'output'} `true` for `input` and `output`.
 * @internal
 */
export function isMappingRole(role) {
  return MAPPING_ROLES.includes(/** @type {any} */ (role));
}

/**
 * Whether a mapping of a BPMN element can have a role.
 *
 * @param {DiagramElement | ModdleElement | undefined} element - Diagram element or business object.
 * @returns {boolean} `true` for activities and events.
 * @category Configuration
 */
export function hasMappingRole(element) {
  const businessObject = element?.businessObject || element;
  return typeof businessObject?.$instanceOf === 'function'
    && TYPES_WITH_ROLE.some(type => businessObject.$instanceOf(type));
}

/**
 * FHIR code of a role.
 *
 * @param {'input' | 'output'} role - Role.
 * @returns {string} `in` or `out`.
 * @internal
 */
export function toRoleCode(role) {
  return CODES[role];
}

/**
 * Role for a FHIR code.
 *
 * @param {string | undefined} code - Code from a file.
 * @returns {string | undefined} The role; a code that stands for none as it
 *   is, so that it stays visible; `undefined` without code.
 * @internal
 */
export function fromRoleCode(code) {
  return MAPPING_ROLES.find(role => CODES[role] === code) ?? code;
}
