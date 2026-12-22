/**
 * Pure helpers of the catalog search: filter vocabulary, query building,
 * and grouping of results. A chosen entry is converted to mapping data by
 * the catalog layer (`toFhirMappingData`, `toFhirExtensionData`).
 *
 * @module catalog-utils
 */

/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */

/**
 * The five module levels of the FHIR specification's front page, with the
 * English label of each level.
 */
export const FHIR_LEVELS = Object.freeze([
  Object.freeze({ level: 1, label: 'Foundation' }),
  Object.freeze({ level: 2, label: 'Implementation support' }),
  Object.freeze({ level: 3, label: 'Administration' }),
  Object.freeze({ level: 4, label: 'Record-keeping and data exchange' }),
  Object.freeze({ level: 5, label: 'Clinical reasoning' })
]);

/** Patterns of the FHIR Workflow module; `other` selects entries without a pattern. */
export const WORKFLOW_PATTERNS = Object.freeze([
  Object.freeze({ pattern: 'request', label: 'Request' }),
  Object.freeze({ pattern: 'definition', label: 'Definition' }),
  Object.freeze({ pattern: 'event', label: 'Event' }),
  Object.freeze({ pattern: 'other', label: 'Other' })
]);

/** Catalog entry kinds. */
export const ENTRY_KINDS = Object.freeze([
  Object.freeze({ kind: 'resource', label: 'Resource' }),
  Object.freeze({ kind: 'profile', label: 'Profile' }),
  Object.freeze({ kind: 'extension', label: 'Extension' })
]);

/** Ways to group search results. */
export const GROUP_BY_OPTIONS = Object.freeze([
  Object.freeze({ value: 'level', label: 'Level' }),
  Object.freeze({ value: 'workflowPattern', label: 'Workflow pattern' }),
  Object.freeze({ value: 'kind', label: 'Kind' }),
  Object.freeze({ value: 'none', label: 'No grouping' })
]);

/**
 * Workflow pattern of an entry as a filter key.
 *
 * @param {FhirCatalogEntry} entry - Catalog entry.
 * @returns {'request'|'definition'|'event'|'other'} The pattern, `other` without one.
 */
export function getWorkflowPatternKey(entry) {
  return WORKFLOW_PATTERNS.some(({ pattern }) => pattern === entry?.workflowPattern)
    ? entry.workflowPattern
    : 'other';
}

/**
 * Display text of a catalog entry: its title, else its name.
 *
 * @param {FhirCatalogEntry} entry - Catalog entry.
 * @returns {string} Display text.
 */
export function getEntryLabel(entry) {
  return entry?.title || entry?.name || entry?.type || '';
}

/**
 * Build a catalog query. Empty criteria are left out, so that an empty filter
 * means "no restriction".
 *
 * @param {object} criteria - Search state.
 * @param {string} [criteria.text] - Search text.
 * @param {string[]} [criteria.kinds] - Selected kinds.
 * @param {string[]} [criteria.availableKinds] - Kinds the search may return;
 *   used when no kind is selected.
 * @param {number[]} [criteria.levels] - Selected levels.
 * @param {string[]} [criteria.workflowPatterns] - Selected workflow patterns.
 * @param {string} [criteria.fhirVersion] - FHIR version to restrict to.
 * @param {number} [criteria.limit] - Maximum number of results.
 * @returns {FhirCatalogQuery} The query.
 */
export function buildCatalogQuery({
  text, kinds, availableKinds, levels, workflowPatterns, fhirVersion, limit
} = {}) {
  /** @type {FhirCatalogQuery} */
  const query = {};
  const trimmed = (text || '').trim();
  if (trimmed) query.text = trimmed;

  const allowed = availableKinds?.length ? availableKinds : ENTRY_KINDS.map(({ kind }) => kind);
  const selectedKinds = (kinds || []).filter(kind => allowed.includes(kind));
  query.kinds = /** @type {FhirCatalogQuery['kinds']} */ (selectedKinds.length ? selectedKinds : [ ...allowed ]);

  if (levels?.length) query.levels = [ ...levels ].sort((first, second) => first - second);
  if (workflowPatterns?.length) {
    // the catalog calls "without a pattern" null
    query.workflowPatterns = workflowPatterns.map(pattern => (pattern === 'other' ? null : pattern));
  }
  if (fhirVersion) query.fhirVersions = [ fhirVersion ];
  if (Number.isSafeInteger(limit) && limit > 0) query.limit = limit;
  return query;
}

/**
 * Group catalog entries for display. Groups follow the order of the filter
 * vocabulary; entries keep their order within a group.
 *
 * @param {FhirCatalogEntry[]} entries - Search results.
 * @param {'level'|'workflowPattern'|'kind'|'none'} [groupBy] - Grouping criterion.
 * @returns {Array<{ key: string, label: string, replacements?: object, entries: FhirCatalogEntry[] }>}
 *   Non-empty groups. `label` is a `translate()` template, `replacements` its values.
 */
export function groupCatalogEntries(entries, groupBy = 'level') {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return [];

  if (groupBy === 'workflowPattern') {
    return WORKFLOW_PATTERNS
      .map(({ pattern, label }) => ({
        key: `workflowPattern-${pattern}`,
        label,
        entries: list.filter(entry => getWorkflowPatternKey(entry) === pattern)
      }))
      .filter(group => group.entries.length);
  }

  if (groupBy === 'kind') {
    const known = ENTRY_KINDS.map(({ kind }) => kind);
    return [
      ...ENTRY_KINDS.map(({ kind, label }) => ({
        key: `kind-${kind}`,
        label,
        entries: list.filter(entry => entry.kind === kind)
      })),
      { key: 'kind-unknown', label: 'Other', entries: list.filter(entry => !known.includes(entry.kind)) }
    ].filter(group => group.entries.length);
  }

  if (groupBy === 'level') {
    const known = FHIR_LEVELS.map(({ level }) => level);
    return [
      ...FHIR_LEVELS.map(({ level, label }) => ({
        key: `level-${level}`,
        label: `Level {level}: ${label}`,
        replacements: { level },
        entries: list.filter(entry => entry.level === level)
      })),
      { key: 'level-none', label: 'No level', entries: list.filter(entry => !known.includes(entry.level)) }
    ].filter(group => group.entries.length);
  }

  return [ { key: 'all', label: '', entries: list } ];
}

/**
 * Describe how many results are shown.
 *
 * @param {number} displayed - Number of entries shown.
 * @param {number} [total] - Number of matches before the limit.
 * @returns {{ template: string, replacements: object } | undefined} A
 *   `translate()` template, or `undefined` when nothing is shown.
 */
export function getResultSummary(displayed, total) {
  if (!Number.isSafeInteger(displayed) || displayed <= 0) return undefined;
  if (Number.isSafeInteger(total) && total > displayed) {
    return { template: 'Showing {count} of {total} results', replacements: { count: displayed, total } };
  }
  return { template: '{count} result(s)', replacements: { count: displayed } };
}
