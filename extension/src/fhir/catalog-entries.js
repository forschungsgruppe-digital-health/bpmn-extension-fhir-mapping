/**
 * From a definition of a package index to a classified catalog entry.
 *
 * Everything here is a pure function of its arguments: the definition, the
 * package it comes from and the facts about resource types that the packages
 * of a catalog provide. The catalog store calls these functions; they hold no
 * state of their own, so they can be tested without a catalog.
 *
 * @module fhir/catalog-entries
 */

import { getLevelOfCategory } from './classification.js';
import { parseCrossVersionExtensionUrl } from './extensions.js';
import { FHIR_RELEASES, getFhirReleaseLabel } from './versions.js';

/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirDefinition} FhirDefinition */

/**
 * What a package says about a resource type it defines; profiles and
 * extensions on that type inherit it.
 *
 * @typedef {object} ResourceTypeFacts
 * @property {string | undefined} category - Resource-list category of the type.
 * @property {ReadonlyArray<string>} workflowPatterns - Workflow patterns of the type; empty for none.
 */

/**
 * The part of a fact table that classifying an entry reads: whether a
 * resource type is known, and what is known about it. A `Map` by resource
 * type name is one.
 *
 * @typedef {Pick<ReadonlyMap<string, ResourceTypeFacts>, 'has' | 'get'>} TypeFactLookup
 */

/**
 * A catalog entry with the lower-cased fields the search matches against.
 *
 * @typedef {object} CatalogRecord
 * @property {any} entry - The frozen catalog entry.
 * @property {string} name - Lower-cased name.
 * @property {string} type - Lower-cased resource type.
 * @property {string} title - Lower-cased title, or an empty string.
 * @property {string} url - Lower-cased canonical URL.
 * @property {string} tail - Lower-cased last segment of the URL.
 * @property {string} description - Lower-cased description, or an empty string.
 * @property {ReadonlyArray<string>} patterns - Workflow patterns of the entry.
 */

/**
 * The version a package's FHIR version is shown as: the version of the
 * supported release it belongs to (`4.0.0` → `4.0.1`), otherwise unchanged.
 *
 * @param {string} fhirVersion - FHIR version as a package states it.
 * @returns {string} The version of the release.
 */
export function releaseVersion(fhirVersion) {
  const label = getFhirReleaseLabel(fhirVersion);
  return FHIR_RELEASES.find(release => release.release === label)?.fhirVersion || fhirVersion;
}

/**
 * A key that is equal for FHIR versions of the same release.
 *
 * @param {string} fhirVersion - FHIR version.
 * @returns {string} The release label, or the version itself for an unknown release.
 */
export function releaseKey(fhirVersion) {
  return getFhirReleaseLabel(fhirVersion) || fhirVersion || '';
}

/**
 * Test whether two FHIR versions belong to the same release.
 *
 * @param {string} a - FHIR version.
 * @param {string} b - FHIR version.
 * @returns {boolean} `true` for equal versions and for versions of one release.
 */
export function sameRelease(a, b) {
  if (a === b) return true;
  const left = getFhirReleaseLabel(a);
  return Boolean(left) && left === getFhirReleaseLabel(b);
}

/**
 * Collect the facts about resource types from package indexes. When several
 * packages define a type, the first one in the given order speaks for it.
 * A package contributes its resource definitions whatever kinds the catalog
 * shows of it.
 *
 * @param {Iterable<FhirPackageIndex>} indexes - Package indexes, in precedence order.
 * @returns {Map<string, ResourceTypeFacts>} Facts by resource type name.
 */
export function collectTypeFacts(indexes) {
  const facts = new Map();
  for (const index of indexes) {
    for (const definition of index.definitions) {
      if (definition.kind === 'resource' && !facts.has(definition.type)) {
        facts.set(definition.type, {
          category: definition.category,
          workflowPatterns: definition.workflowPatterns || []
        });
      }
    }
  }
  return facts;
}

/**
 * The resource types two fact tables disagree about: a type only one of them
 * knows, or one they describe differently. An entry that was classified
 * without asking about any of these types comes out the same with either
 * table.
 *
 * @param {ReadonlyMap<string, ResourceTypeFacts>} a - Facts by resource type name.
 * @param {ReadonlyMap<string, ResourceTypeFacts>} b - Facts by resource type name.
 * @returns {string[]} The names of the types; empty when the tables say the same.
 */
export function changedTypes(a, b) {
  const same = (left, right) => left.category === right.category
    && left.workflowPatterns.length === right.workflowPatterns.length
    && left.workflowPatterns.every((pattern, position) => pattern === right.workflowPatterns[position]);
  const changed = [];
  for (const [type, left] of a) {
    const right = b.get(type);
    if (!right || !same(left, right)) changed.push(type);
  }
  for (const type of b.keys()) {
    if (!a.has(type)) changed.push(type);
  }
  return changed;
}

/**
 * The resource type an entry is classified by. A profile inherits from its
 * `type`, an extension from the single resource type its contexts name.
 *
 * Cross-version content is classified by the type its URL names: it may stand
 * in for a resource type the model's release lacks, as a profile on some
 * general-purpose type, and the level of that type says nothing about it.
 *
 * @param {FhirDefinition} definition - Definition to classify.
 * @param {TypeFactLookup} typeFacts - Resource types the packages of the catalog define.
 * @returns {string | undefined} The resource type; `undefined` when no single
 *   type applies or no package of the catalog defines it.
 */
export function classifiedType(definition, typeFacts) {
  const known = type => (typeFacts.has(type) ? type : undefined);
  if (definition.kind === 'resource') return definition.type;
  const reference = parseCrossVersionExtensionUrl(definition.url);
  if (reference) return known(reference.resourceType);
  if (definition.kind === 'profile') return known(definition.type);
  const roots = [...new Set((definition.contexts || []).map(context => context.split('.')[0]))].filter(known);
  return roots.length === 1 ? roots[0] : undefined;
}

/**
 * Turn a definition of a package index into a catalog entry with level and
 * workflow pattern, together with the lower-cased fields the search matches
 * against.
 *
 * @param {FhirDefinition} definition - Definition from `index.definitions`.
 * @param {FhirPackageIndex} index - The package index the definition belongs to.
 * @param {object} context - What the catalog knows beyond the package.
 * @param {string} context.fhirVersion - FHIR version of the catalog, used when
 *   neither the definition nor the package states one.
 * @param {TypeFactLookup} context.typeFacts - Resource
 *   types the packages of the catalog define, see {@link collectTypeFacts}.
 * @returns {CatalogRecord} The frozen entry and its search fields.
 */
export function toCatalogRecord(definition, index, { fhirVersion: catalogFhirVersion, typeFacts }) {
  const fhirVersion = releaseVersion(definition.fhirVersion || index.fhirVersion || catalogFhirVersion);
  const type = classifiedType(definition, typeFacts);
  // A resource type speaks for itself; everything else inherits.
  const facts = type && definition.kind !== 'resource' ? typeFacts.get(type) : undefined;
  const level = getLevelOfCategory(definition.category || facts?.category);
  const patterns = definition.workflowPatterns || facts?.workflowPatterns || [];

  /** @type {any} */
  const entry = { name: definition.name, type: definition.type, url: definition.url, kind: definition.kind };
  if (definition.title) entry.title = definition.title;
  if (definition.description) entry.description = definition.description;
  if (definition.baseDefinition) entry.baseDefinition = definition.baseDefinition;
  if (level) entry.level = level;
  entry.workflowPattern = patterns[0] ?? null;
  if (patterns.length) entry.workflowPatterns = Object.freeze([...patterns]);
  if (definition.maturity) entry.maturity = definition.maturity;
  if (definition.standardsStatus) entry.standardsStatus = definition.standardsStatus;
  if (definition.category) entry.category = definition.category;
  if (definition.contexts) entry.contexts = Object.freeze([...definition.contexts]);
  entry.fhirVersion = fhirVersion;
  entry.package = Object.freeze({ name: index.name, version: index.version });
  Object.freeze(entry);

  return {
    entry,
    name: entry.name.toLowerCase(),
    type: entry.type.toLowerCase(),
    title: (entry.title || '').toLowerCase(),
    url: entry.url.toLowerCase(),
    tail: entry.url.slice(entry.url.lastIndexOf('/') + 1).toLowerCase(),
    description: (entry.description || '').toLowerCase(),
    patterns
  };
}
