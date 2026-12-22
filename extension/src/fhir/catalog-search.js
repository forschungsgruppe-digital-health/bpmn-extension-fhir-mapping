/**
 * Filtering, ranking and counting of catalog content. Pure functions of the
 * content and the query: they know nothing about packages or how they were
 * loaded.
 *
 * What is searched is a list of *matches*: one per canonical URL, with one
 * record for every FHIR release that defines it. A core resource type has the
 * same URL in every release and is therefore one result, whatever number of
 * releases is searched.
 *
 * @module fhir/catalog-search
 */

import { compareWorkflowPatterns, splitCategory } from './classification.js';
import { getFhirReleaseKey, getFhirReleaseLabel } from './versions.js';

/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirCatalogFacets} FhirCatalogFacets */
/** @typedef {import('../core/types.js').FhirCatalogMatch} FhirCatalogMatch */
/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('./catalog-entries.js').CatalogRecord} CatalogRecord */

/** The kinds of entries a catalog can hold, in the order they rank at equal relevance. */
export const CATALOG_KINDS = /** @type {ReadonlyArray<'resource'|'profile'|'extension'>} */ (
  Object.freeze(['resource', 'profile', 'extension']));

/**
 * The definitions of one canonical URL, one record per FHIR release, in the
 * order of the releases searched.
 *
 * @typedef {ReadonlyArray<CatalogRecord>} CatalogRecordGroup
 */

const collator = new Intl.Collator('en', { numeric: true });

const list = value => (value === undefined ? [] : [value]);

function categoryValues({ category }) {
  const parts = splitCategory(category);
  if (!parts) return [];
  return parts.subgroup ? [parts.group, category] : [parts.group];
}

/**
 * What a catalog can be filtered by, except for the FHIR version. The names are
 * those of the query and of the facets; `valuesOf` gives the values an entry has,
 * `compare` their display order (alphabetical when omitted).
 *
 * @type {Record<string, { valuesOf: (entry: FhirCatalogEntry) => ReadonlyArray<string>, compare?: (a: string, b: string) => number }>}
 */
const CRITERIA = {
  kinds: {
    valuesOf: entry => [entry.kind],
    compare: (a, b) => CATALOG_KINDS.indexOf(/** @type {any} */ (a)) - CATALOG_KINDS.indexOf(/** @type {any} */ (b))
  },
  categories: { valuesOf: categoryValues },
  workflowPatterns: { valuesOf: entry => entry.workflowPatterns || [], compare: compareWorkflowPatterns },
  maturities: { valuesOf: entry => list(entry.maturity) },
  standardsStatuses: { valuesOf: entry => list(entry.standardsStatus) },
  types: { valuesOf: entry => [entry.type] },
  packages: { valuesOf: entry => [entry.package.name] }
};

/** The values an entry has for a criterion; `null` stands for "not stated". */
function readValues(criterion, entry) {
  const values = criterion.valuesOf(entry);
  return values.length ? values : [null];
}

/** The criteria a query uses, each with the values it asks for. */
function readFilters(query, criteria) {
  return Object.keys(criteria).filter(name => Array.isArray(query[name])).map(name => {
    const wanted = new Set(query[name].map(value => (value === null || value === undefined ? null : String(value))));
    return { name, accepts: entry => readValues(criteria[name], entry).some(value => wanted.has(value)) };
  });
}

// ─── Text ───────────────────────────────────────────────────

function readTokens(query) {
  return typeof query.text === 'string' ? query.text.toLowerCase().split(/\s+/).filter(Boolean) : [];
}

function isWordStart(name, index) {
  if (index === 0) return true;
  const current = name[index];
  const previous = name[index - 1];
  return /[^A-Za-z0-9]/.test(previous) || (current !== current.toLowerCase() && previous === previous.toLowerCase());
}

/** Relevance of one search token for one record; 0 means no match. */
function scoreToken(record, token) {
  let score = 0;
  const inName = record.name.indexOf(token);
  if (inName === 0) score = record.name.length === token.length ? 100 : 80;
  else if (inName > 0) score = isWordStart(record.entry.name, inName) ? 65 : 50;

  if (score < 45 && record.type !== record.name) {
    const inType = record.type.indexOf(token);
    if (inType === 0) score = Math.max(score, record.type.length === token.length ? 45 : 40);
    else if (inType > 0) score = Math.max(score, 30);
  }
  if (score < 40 && record.title) {
    const inTitle = record.title.indexOf(token);
    if (inTitle === 0) score = Math.max(score, 40);
    else if (inTitle > 0) score = Math.max(score, 30);
  }
  if (score < 25 && record.url.includes(token)) score = Math.max(score, record.tail.includes(token) ? 25 : 15);
  if (score < 10 && record.description.includes(token)) score = 10;
  return score;
}

/** Relevance of a record for all tokens; `undefined` when one of them does not match. */
function scoreText(record, tokens) {
  let total = 0;
  for (const token of tokens) {
    const score = scoreToken(record, token);
    if (!score) return undefined;
    total += score;
  }
  return total;
}

// ─── Search ─────────────────────────────────────────────────

/** @returns {FhirCatalogMatch} */
function toMatch({ entry }, group) {
  return Object.freeze({ ...entry, releases: Object.freeze(group.map(record => record.entry)) });
}

/**
 * Find what matches a query, most relevant first.
 *
 * Every criterion of the query narrows the result and every word of `text` has
 * to match. A canonical URL is found when its definition in at least one of the
 * releases meets all criteria; the result is that definition, with the
 * definitions of all releases searched in `releases`. Ties are ordered resource
 * before profile before extension, then by name and URL.
 *
 * @param {Iterable<CatalogRecordGroup>} groups - What is searched.
 * @param {FhirCatalogQuery} [query] - Text and filters; everything when omitted. `fhirVersions`
 *   is not looked at: the caller chooses the releases.
 * @returns {{ entries: FhirCatalogMatch[], total: number }} The results up to
 *   `limit`, and their number before `limit`.
 */
export function searchRecords(groups, query = {}) {
  const tokens = readTokens(query);
  const filters = readFilters(query, CRITERIA);

  const matches = [];
  for (const group of groups) {
    let found;
    let best = 0;
    for (const record of group) {
      const score = filters.every(filter => filter.accepts(record.entry)) ? scoreText(record, tokens) : undefined;
      if (score === undefined) continue;
      found ||= record;
      best = Math.max(best, score);
    }
    if (found) matches.push({ record: found, group, score: best });
  }

  matches.sort((a, b) => b.score - a.score
    || CRITERIA.kinds.compare(a.record.entry.kind, b.record.entry.kind)
    || (a.record.name < b.record.name ? -1 : a.record.name > b.record.name ? 1 : 0)
    || (a.record.url < b.record.url ? -1 : a.record.url > b.record.url ? 1 : 0));

  const limit = Number.isInteger(query.limit) && query.limit >= 0 ? query.limit : matches.length;
  return {
    entries: matches.slice(0, limit).map(({ record, group }) => toMatch(record, group)),
    total: matches.length
  };
}

// ─── Facets ─────────────────────────────────────────────────

/** Values with their counts in display order; "not stated" comes last. */
function toFacetValues(counts, compare = collator.compare) {
  return [...counts]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : compare(a, b)))
    .map(([value, count]) => ({ value, count }));
}

/** Put the subgroups of a category below their group. */
function nestCategories(values) {
  const isSubgroup = ({ value }) => Boolean(splitCategory(value)?.subgroup);
  return values.filter(facet => !isSubgroup(facet)).map(facet => {
    const subgroups = values
      .filter(other => isSubgroup(other) && splitCategory(other.value).group === facet.value)
      .map(other => ({ ...other, label: splitCategory(other.value).subgroup }));
    return subgroups.length ? { ...facet, values: subgroups } : facet;
  });
}

/**
 * Count the results per filter value.
 *
 * Offered is every value that occurs in the content, also with the count 0.
 * The count of a value is the number of results a search finds when the filter
 * it belongs to is set to this value alone and all other criteria of the query
 * stay — so the numbers next to a filter do not change with that filter itself.
 *
 * @param {Iterable<CatalogRecordGroup>} groups - The content of the releases offered.
 * @param {FhirCatalogQuery} query - Text and filters.
 * @param {ReadonlyArray<string>} fhirVersions - The FHIR versions offered, in display order.
 * @returns {FhirCatalogFacets} The facets.
 */
export function countFacets(groups, query, fhirVersions) {
  const byRelease = new Map(fhirVersions.map(version => [getFhirReleaseKey(version), version]));
  const criteria = {
    ...CRITERIA,
    fhirVersions: {
      valuesOf: entry => list(byRelease.get(getFhirReleaseKey(entry.fhirVersion))),
      compare: (a, b) => fhirVersions.indexOf(a) - fhirVersions.indexOf(b)
    }
  };
  const tokens = readTokens(query);
  const filters = readFilters({
    ...query,
    fhirVersions: query.fhirVersions?.map(version => byRelease.get(getFhirReleaseKey(version)) ?? version)
  }, criteria);
  const names = Object.keys(criteria);
  const counts = new Map(names.map(name => [name, new Map()]));
  for (const version of fhirVersions) counts.get('fhirVersions').set(version, 0);

  let total = 0;
  for (const group of groups) {
    const counted = new Map(names.map(name => [name, new Set()]));
    let found = false;
    for (const record of group) {
      const hasText = scoreText(record, tokens) !== undefined;
      const failed = filters.filter(filter => !filter.accepts(record.entry)).map(filter => filter.name);
      found ||= hasText && !failed.length;
      for (const name of names) {
        for (const value of readValues(criteria[name], record.entry)) {
          if (!counts.get(name).has(value)) counts.get(name).set(value, 0);
          if (hasText && failed.every(other => other === name)) counted.get(name).add(value);
        }
      }
    }
    if (found) total += 1;
    for (const name of names) {
      for (const value of counted.get(name)) counts.get(name).set(value, counts.get(name).get(value) + 1);
    }
  }

  const facets = Object.fromEntries(names.map(name => [name, toFacetValues(counts.get(name), criteria[name].compare)]));
  return /** @type {any} */ ({
    total,
    ...facets,
    categories: nestCategories(facets.categories),
    fhirVersions: facets.fhirVersions.map(facet => {
      const label = getFhirReleaseLabel(/** @type {string} */ (facet.value));
      return label ? { ...facet, label } : facet;
    })
  });
}
