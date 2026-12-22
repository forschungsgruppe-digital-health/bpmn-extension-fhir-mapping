/**
 * Classification of FHIR definitions, as the packages state it.
 *
 * The extension has no classification of its own. What a list can be grouped
 * and filtered by is read from the StructureDefinitions:
 *
 * - the **category** of a resource type, from the `structuredefinition-category`
 *   extension — the rows of the resource list of the specification, written as
 *   group and subgroup (`Clinical.Diagnostics`);
 * - the **workflow pattern**, from the mapping with identity `workflow` on the
 *   root element;
 * - the FHIR Maturity Model level and the standards status, which need no
 *   preparation.
 *
 * None of these values is enumerated here: a value the core packages of today
 * do not use works like any other.
 *
 * @module fhir/classification
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** Order of the patterns of the FHIR Workflow module; other values follow them. */
const PATTERN_ORDER = ['definition', 'request', 'event'];

/**
 * Bring a resource-list category into its plain form. The core packages carry
 * some of them with escaped XML characters (`Clinical.Request &amp; Response`).
 *
 * @param {unknown} category - Value of the `structuredefinition-category` extension.
 * @returns {string | undefined} The category, or `undefined` when there is none.
 */
export function normalizeCategory(category) {
  return typeof category === 'string'
    ? category.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]).trim() || undefined
    : undefined;
}

/**
 * Split a category into its group and subgroup at the first dot.
 *
 * @param {string | undefined} category - Category, for example `Clinical.Diagnostics`.
 * @returns {{ group: string, subgroup?: string } | undefined} The parts, for example
 *   `{ group: 'Clinical', subgroup: 'Diagnostics' }`; `undefined` without a category.
 */
export function splitCategory(category) {
  if (!category) return undefined;
  const dot = category.indexOf('.');
  return dot > 0 && dot < category.length - 1
    ? { group: category.slice(0, dot), subgroup: category.slice(dot + 1) }
    : { group: category };
}

/**
 * Compare two workflow patterns: definition, request, event, then any other in
 * alphabetical order.
 *
 * @param {string} a - Pattern.
 * @param {string} b - Pattern.
 * @returns {number} Negative when `a` comes first.
 */
export function compareWorkflowPatterns(a, b) {
  const rank = pattern => (PATTERN_ORDER.includes(pattern) ? PATTERN_ORDER.indexOf(pattern) : PATTERN_ORDER.length);
  return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * The workflow patterns a definition names, in lower case and in a fixed order.
 * A path (`Event.basedOn`) says which part of a pattern an element stands for,
 * not that the definition follows the pattern, and is left out.
 *
 * @param {ReadonlyArray<string>} mappings - Values of the `workflow` mappings of the root element.
 * @returns {string[]} The patterns; empty for none.
 */
export function readWorkflowPatterns(mappings) {
  const named = mappings.flatMap(mapping => mapping.split(/[,\n]/))
    .map(pattern => pattern.trim().toLowerCase())
    .filter(pattern => /^[a-z][a-z0-9 _-]*$/.test(pattern));
  return [...new Set(named)].sort(compareWorkflowPatterns);
}
