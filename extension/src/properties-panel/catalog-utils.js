/**
 * Pure helpers of the catalog search: what results can be filtered and
 * grouped by, query building, and the choice of the FHIR versions to map.
 *
 * No value is listed here. The values and their numbers come from the catalog
 * (`facets()`), which reads them from the loaded packages; a value nobody has
 * seen before is offered like any other. A chosen entry is converted to
 * mapping data by the catalog layer (`toFhirMappingData`,
 * `toFhirExtensionData`).
 *
 * @module catalog-utils
 */

import { getFhirVersionName } from '../diagram/generated-comment.js';
import { CATALOG_KINDS } from '../fhir/catalog-search.js';
import { compareWorkflowPatterns, splitCategory } from '../fhir/classification.js';
import { isSameFhirRelease } from '../fhir/versions.js';

/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirCatalogFacets} FhirCatalogFacets */
/** @typedef {import('../core/types.js').FhirCatalogFacetValue} FhirCatalogFacetValue */
/** @typedef {import('../core/types.js').FhirCatalogMatch} FhirCatalogMatch */
/** @typedef {import('../core/types.js').FhirCatalogQuery} FhirCatalogQuery */
/** @typedef {(template: string, replacements?: object) => string} Translate */

/**
 * Chosen filter values by criterion; a criterion without values does not restrict.
 *
 * @typedef {Record<string, Array<string | null>>} CatalogFilters
 */

const collator = new Intl.Collator('en', { numeric: true });
const capitalise = text => text.charAt(0).toUpperCase() + text.slice(1);
/** A word of the packages; a host can translate those it knows. */
const word = (value, translate) => translate(capitalise(value));

/**
 * What the results can be filtered and grouped by, in display order. `name` is
 * the criterion of the query and of the facets, `valueOf` the value an entry
 * is grouped under, `textOf` how a value is shown, `compare` the order of the
 * groups (alphabetical when omitted).
 *
 * @type {ReadonlyArray<{ name: string, label: string, valueOf: (entry: FhirCatalogMatch) => string | null | undefined,
 *   textOf?: (value: string, translate: Translate) => string, compare?: (a: string, b: string) => number }>}
 */
export const CATALOG_CRITERIA = Object.freeze([
  {
    name: 'kinds',
    label: 'Kind',
    valueOf: entry => entry.kind,
    textOf: word,
    compare: (a, b) => CATALOG_KINDS.indexOf(/** @type {any} */ (a)) - CATALOG_KINDS.indexOf(/** @type {any} */ (b))
  },
  {
    name: 'workflowPatterns',
    label: 'Workflow pattern',
    valueOf: entry => entry.workflowPattern,
    textOf: word,
    compare: compareWorkflowPatterns
  },
  {
    name: 'categories',
    label: 'Category',
    valueOf: entry => entry.category,
    textOf(value, translate) {
      const { group, subgroup } = /** @type {{ group: string, subgroup?: string }} */ (splitCategory(value));
      return subgroup ? `${translate(group)} · ${translate(subgroup)}` : translate(group);
    }
  },
  { name: 'types', label: 'Resource type', valueOf: entry => entry.type },
  {
    name: 'maturities',
    label: 'Maturity',
    valueOf: entry => entry.maturity,
    textOf: (value, translate) => translate('FMM {level}', { level: value })
  },
  { name: 'standardsStatuses', label: 'Standards status', valueOf: entry => entry.standardsStatus },
  { name: 'packages', label: 'Package', valueOf: entry => entry.package?.name },
  {
    name: 'fhirVersions',
    label: 'FHIR version',
    // A result that several versions define is listed once, under all of them.
    valueOf: entry => getReleases(entry).map(release => release.fhirVersion).filter(Boolean).join(' '),
    textOf: value => value.split(' ').map(getFhirVersionName).join(', ')
  }
]);

/**
 * How a filter value or a group is shown.
 *
 * @param {string} name - Name of the criterion.
 * @param {string | null | undefined} value - The value; nothing or `null` for "not stated".
 * @param {Translate} translate - The `translate` service.
 * @returns {string} Display text.
 */
export function getValueText(name, value, translate) {
  if (!value) return translate('Not stated');
  const criterion = CATALOG_CRITERIA.find(candidate => candidate.name === name);
  return criterion?.textOf ? criterion.textOf(value, translate) : value;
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
 * What of a mapping the loaded packages do not cover. Such a mapping stays
 * valid and editable: the diagram is the record, the catalog only helps to
 * pick. The panel says so instead of dropping or changing it.
 *
 * Nothing is unresolved while the load state is `loading`, that is while a
 * package the catalog loads by itself is under way: the package may still
 * arrive. A package that is loaded by name (`loadPackage()`) or that was not
 * requested yet (`autoLoad: false`) is not part of that state; a mapping to it
 * is unresolved until the package is there. A mapping that names a package is
 * judged by the name alone, as a newer version of the package describes the
 * same types.
 *
 * @param {{ packageName?: string, fhirVersion?: string }} mapping - Mapping of a BPMN element.
 * @param {ReadonlyArray<{ name: string, fhirVersion?: string }>} packages - The loaded packages
 *   (`listPackages()`).
 * @param {{ status?: string }} [loadState] - Load state of the catalog.
 * @returns {'package' | 'fhirVersion' | undefined} `package` when the package of the mapping is
 *   not loaded; `fhirVersion` when the mapping names no package and no loaded package is written
 *   for its FHIR version; nothing otherwise.
 */
export function getUnresolvedPart(mapping, packages, loadState) {
  if (loadState?.status === 'loading') return undefined;
  if (mapping.packageName) {
    const name = mapping.packageName.toLowerCase();
    return packages.some(pkg => pkg.name.toLowerCase() === name) ? undefined : 'package';
  }
  // A catalog may list packages without their FHIR version; then nobody can tell.
  if (!mapping.fhirVersion || packages.some(pkg => !pkg.fhirVersion)) return undefined;
  return packages.some(pkg => isSameFhirRelease(pkg.fhirVersion, mapping.fhirVersion)) ? undefined : 'fhirVersion';
}

/**
 * Build a catalog query. Empty criteria are left out, so that an empty filter
 * means "no restriction".
 *
 * @param {object} criteria - Search state.
 * @param {string} [criteria.text] - Search text.
 * @param {ReadonlyArray<string>} criteria.kinds - Kinds the search may return.
 * @param {CatalogFilters} [criteria.filters] - Chosen filter values.
 * @param {ReadonlyArray<string>} [criteria.fhirVersions] - FHIR versions to search instead of the active ones.
 * @param {number} [criteria.limit] - Maximum number of results.
 * @returns {FhirCatalogQuery} The query.
 */
export function buildCatalogQuery({ text = '', kinds, filters = {}, fhirVersions, limit }) {
  /** @type {Record<string, any>} */
  const query = {};
  if (text.trim()) query.text = text.trim();
  if (fhirVersions?.length) query.fhirVersions = [ ...fhirVersions ];
  for (const [ name, values ] of Object.entries(filters)) {
    if (values.length) query[name] = [ ...values ];
  }
  query.kinds = kinds.filter(kind => !query.kinds || query.kinds.includes(kind));
  if (limit) query.limit = limit;
  return query;
}

/** The values of a facet with the subgroups behind their group. */
function flatten(values = []) {
  return values.flatMap(facet => [ facet, ...(facet.values || []) ]);
}

/**
 * The filter values that can still be chosen. When a package or a FHIR version
 * goes away, a filter on it would hide everything without being visible.
 *
 * @param {CatalogFilters} filters - Chosen filter values.
 * @param {ReadonlyArray<string>} fhirVersions - The active FHIR versions.
 * @param {FhirCatalogFacets} [facets] - What the catalog offers; omitted while that is incomplete.
 * @returns {CatalogFilters} The same object when every value can be chosen.
 */
export function keepOfferedValues(filters, fhirVersions, facets) {
  const isOffered = (name, value) => (name === 'fhirVersions'
    ? fhirVersions.some(fhirVersion => isSameFhirRelease(fhirVersion, value))
    : !facets || flatten(facets[name]).some(facet => facet.value === value));
  const names = Object.keys(filters);
  if (names.every(name => filters[name].every(value => isOffered(name, value)))) return filters;
  return Object.fromEntries(names.map(name => [ name, filters[name].filter(value => isOffered(name, value)) ]));
}

/**
 * Group catalog entries for display. Entries keep their order within a group.
 *
 * @param {ReadonlyArray<FhirCatalogMatch>} entries - Search results, the best match first.
 * @param {string} groupBy - Name of a criterion, or `none`.
 * @param {Translate} translate - The `translate` service.
 * @param {object} [options] - Order of the groups.
 * @param {boolean} [options.byRelevance=false] - The group with the best match first. Otherwise
 *   in the order of the criterion, and what does not state a value last.
 * @returns {Array<{ label: string, entries: FhirCatalogMatch[] }>} Non-empty groups.
 */
export function groupCatalogEntries(entries, groupBy, translate, { byRelevance = false } = {}) {
  const criterion = CATALOG_CRITERIA.find(candidate => candidate.name === groupBy);
  if (!criterion) return entries.length ? [ { label: '', entries: [ ...entries ] } ] : [];

  /** @type {Map<string, FhirCatalogMatch[]>} */
  const groups = new Map();
  for (const entry of entries) {
    const value = criterion.valueOf(entry) || '';
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value)?.push(entry);
  }
  const compare = criterion.compare || collator.compare;
  const ordered = [ ...groups ];
  if (!byRelevance) ordered.sort(([ a ], [ b ]) => (!a ? 1 : !b ? -1 : compare(a, b)));
  return ordered.map(([ value, members ]) => ({ label: getValueText(groupBy, value, translate), entries: members }));
}

/**
 * The definitions behind a search result, one per FHIR version. A catalog that
 * does not merge versions returns results without this list.
 *
 * @param {FhirCatalogMatch} match - Search result.
 * @returns {ReadonlyArray<FhirCatalogEntry>} At least one entry.
 */
export function getReleases(match) {
  return match.releases?.length ? match.releases : [ match ];
}

/**
 * The definitions of a search result that are mapped: those of the chosen FHIR
 * versions or, when none of them has the result, the first one.
 *
 * @param {FhirCatalogMatch} match - Search result.
 * @param {ReadonlyArray<string>} fhirVersions - The chosen FHIR versions.
 * @returns {FhirCatalogEntry[]} At least one entry.
 */
export function getTargetReleases(match, fhirVersions) {
  const releases = getReleases(match);
  const chosen = releases.filter(release =>
    fhirVersions.some(fhirVersion => isSameFhirRelease(fhirVersion, release.fhirVersion))
  );
  return chosen.length ? chosen : releases.slice(0, 1);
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
