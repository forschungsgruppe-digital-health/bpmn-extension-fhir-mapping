/**
 * Classification of FHIR resource types: the level (1–5) and the pattern of
 * the Workflow module (definition, request, event). Both are read from the
 * StructureDefinition; this module holds no list of resource types.
 *
 * ## Level 1–5
 *
 * "Level" means the five module levels of the FHIR specification front page
 * (for example <https://hl7.org/fhir/R4/index.html>). The front page arranges
 * modules, not resource types, and which types belong to a module is not part
 * of any FHIR package. The level is therefore derived from the resource-list
 * category that a resource StructureDefinition carries in the
 * `structuredefinition-category` extension (the rows of `resourcelist.html`):
 *
 * | Category | Level |
 * |---|---|
 * | `Foundation.Conformance`, `Foundation.Terminology`, `Foundation.Security` | 2 |
 * | other `Foundation.*` | 1 |
 * | `Base.Workflow` | 4 |
 * | other `Base.*` | 3 |
 * | `Clinical.*`, `Financial.*` | 4 |
 * | `Specialized.*` | 5 |
 *
 * The table is a derivation of this project, not an HL7 classification. A
 * resource type without a category has no level.
 *
 * ## Workflow pattern
 *
 * The mapping with identity `workflow` on the root element
 * (`snapshot.element[0]`) names `Definition`, `Request` or `Event`. A resource
 * type may follow two patterns.
 *
 * @module fhir/classification
 */

/** @typedef {'definition'|'request'|'event'} FhirWorkflowPattern */

const PATTERN_ORDER = ['definition', 'request', 'event'];

/**
 * The five levels of the FHIR specification front page with the sentence the
 * page uses to describe each.
 *
 * @type {ReadonlyArray<Readonly<{ level: 1|2|3|4|5, description: string }>>}
 * @category FHIR catalog
 */
export const FHIR_LEVELS = Object.freeze(/** @type {const} */ ([
  { level: 1, description: 'Basic framework on which the specification is built' },
  { level: 2, description: 'Supporting implementation and binding to external specifications' },
  { level: 3, description: 'Linking to real-world concepts in the healthcare system' },
  { level: 4, description: 'Record-keeping and data exchange for the healthcare process' },
  { level: 5, description: 'Providing the ability to reason about the healthcare process' }
]).map(level => Object.freeze(level)));

/** Level by category; the first part of a category decides unless the whole category is listed. */
const LEVEL_BY_CATEGORY = /** @type {Map<string, 1|2|3|4|5>} */ (new Map(/** @type {any} */ ([
  ['Foundation', 1],
  ['Foundation.Conformance', 2],
  ['Foundation.Terminology', 2],
  ['Foundation.Security', 2],
  ['Base', 3],
  ['Base.Workflow', 4],
  ['Clinical', 4],
  ['Financial', 4],
  ['Specialized', 5]
])));

/**
 * Bring a resource-list category into its plain form. Some packages carry it
 * with escaped XML characters (`Clinical.Request &amp; Response`).
 *
 * @param {unknown} category - Value of the `structuredefinition-category` extension.
 * @returns {string | undefined} The category, or `undefined` when there is none.
 */
export function normalizeResourceCategory(category) {
  return typeof category === 'string'
    ? category.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim() || undefined
    : undefined;
}

/**
 * Derive the level from the resource-list category of a resource type.
 *
 * @param {string | undefined} category - Category, for example `Clinical.Diagnostics`.
 * @returns {1|2|3|4|5 | undefined} The level, or `undefined` for a missing or unknown category.
 * @example
 * ```js
 * getLevelOfCategory('Base.Workflow');       // 4
 * getLevelOfCategory('Base.Individuals');    // 3
 * ```
 * @category FHIR catalog
 */
export function getLevelOfCategory(category) {
  const normalized = normalizeResourceCategory(category);
  if (!normalized) return undefined;
  return LEVEL_BY_CATEGORY.get(normalized) ?? LEVEL_BY_CATEGORY.get(normalized.split('.')[0]);
}

/**
 * Pick the known workflow patterns and put them in the order definition,
 * request, event.
 *
 * @param {ReadonlyArray<unknown>} patterns - Patterns named by a definition, in any case.
 * @returns {FhirWorkflowPattern[]} The patterns; empty for none.
 */
export function orderWorkflowPatterns(patterns) {
  const named = new Set(patterns.map(pattern => String(pattern).trim().toLowerCase()));
  return /** @type {FhirWorkflowPattern[]} */ (PATTERN_ORDER.filter(pattern => named.has(pattern)));
}
