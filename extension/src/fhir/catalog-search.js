/**
 * Filtering and ranking of catalog records. A pure function of the records
 * and the query: it knows nothing about packages or how they were loaded.
 *
 * @module fhir/catalog-search
 */

import { sameRelease } from './catalog-entries.js';
import { normalizeFhirVersion } from './versions.js';

/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {import('./catalog-entries.js').CatalogRecord} CatalogRecord */

const KIND_ORDER = { resource: 0, profile: 1, extension: 2 };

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

/**
 * Find the records that match a query, most relevant first.
 *
 * Every criterion of the query narrows the result and every word of `text`
 * has to match. Ties are ordered resource before profile before extension,
 * then by name and URL.
 *
 * @param {Iterable<CatalogRecord>} records - The records to search.
 * @param {FhirCatalogQuery} [query] - Text and filters; everything when omitted.
 * @returns {{ entries: any[], total: number }} The entries up to `limit`, and
 *   the number of matches before `limit`.
 */
export function searchRecords(records, query = {}) {
  const kinds = Array.isArray(query.kinds) ? new Set(query.kinds) : null;
  const levels = Array.isArray(query.levels) ? new Set(query.levels.map(Number)) : null;
  const patterns = Array.isArray(query.workflowPatterns) ? new Set(query.workflowPatterns) : null;
  const packageFilter = Array.isArray(query.packages) ? new Set(query.packages) : null;
  const fhirVersion = typeof query.fhirVersion === 'string' && query.fhirVersion.trim()
    ? normalizeFhirVersion(query.fhirVersion) || query.fhirVersion.trim()
    : null;
  const tokens = typeof query.text === 'string'
    ? query.text.toLowerCase().split(/\s+/).filter(Boolean)
    : [];

  const matches = [];
  for (const record of records) {
    const { entry } = record;
    if (kinds && !kinds.has(entry.kind)) continue;
    if (levels && !levels.has(entry.level)) continue;
    if (patterns && !(record.patterns.length
      ? record.patterns.some(pattern => patterns.has(pattern))
      : patterns.has('other'))) continue;
    if (fhirVersion && !sameRelease(entry.fhirVersion, fhirVersion)) continue;
    if (packageFilter && !packageFilter.has(entry.package.name)
      && !packageFilter.has(`${entry.package.name}@${entry.package.version}`)) continue;

    let score = 0;
    let matched = true;
    for (const token of tokens) {
      const tokenScore = scoreToken(record, token);
      if (!tokenScore) {
        matched = false;
        break;
      }
      score += tokenScore;
    }
    if (matched) matches.push({ record, score });
  }

  matches.sort((a, b) => b.score - a.score
    || KIND_ORDER[a.record.entry.kind] - KIND_ORDER[b.record.entry.kind]
    || (a.record.name < b.record.name ? -1 : a.record.name > b.record.name ? 1 : 0)
    || (a.record.url < b.record.url ? -1 : a.record.url > b.record.url ? 1 : 0));

  const limit = Number.isInteger(query.limit) && query.limit >= 0 ? query.limit : matches.length;
  return {
    entries: matches.slice(0, limit).map(match => match.record.entry),
    total: matches.length
  };
}
