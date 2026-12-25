/**
 * The kinds of definitions a FHIR catalog offers: resource types, profiles and
 * extensions.
 *
 * This is the one place that lists them, so that the configuration, the package
 * scanner, the catalog and the command line cannot drift apart. What to do with
 * a wrong list is up to each of them; only the check is shared.
 *
 * @module core/kinds
 */

/** The kinds, in display order; the catalog ranks them in this order at equal relevance. */
export const CATALOG_KINDS = Object.freeze(/** @type {const} */ (['resource', 'profile', 'extension']));

/**
 * Test whether a value is a list of kinds that selects something.
 *
 * @param {unknown} kinds - Candidate.
 * @returns {kinds is Array<'resource' | 'profile' | 'extension'>} `true` for a
 *   non-empty array of known kinds; a kind may be repeated.
 * @internal
 */
export function isKindSelection(kinds) {
  return Array.isArray(kinds) && kinds.length > 0 && kinds.every(kind => CATALOG_KINDS.includes(kind));
}
