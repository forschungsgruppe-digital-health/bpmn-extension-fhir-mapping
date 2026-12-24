/**
 * From a definition of a package index to a catalog entry.
 *
 * Everything here is a pure function of its arguments: the definition, the
 * package it comes from and what the packages of the same FHIR release say
 * about resource types. The catalog store calls these functions; they hold no
 * state of their own, so they can be tested without a catalog.
 *
 * @module fhir/catalog-entries
 */

import { parseCrossVersionExtensionUrl } from './extensions.js';
import { normalizeFhirVersion } from './versions.js';

/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirDefinition} FhirDefinition */

/**
 * What a FHIR release says about a resource type; the profiles and extensions
 * of that release inherit it.
 *
 * @typedef {object} ResourceTypeFacts
 * @property {string | undefined} category - Resource-list category of the type.
 * @property {ReadonlyArray<string>} workflowPatterns - Workflow patterns of the type; empty for none.
 */

/**
 * A catalog entry with the lower-cased fields the search matches against.
 *
 * @typedef {object} CatalogRecord
 * @property {Readonly<FhirCatalogEntry>} entry - The frozen catalog entry.
 * @property {string} name - Lower-cased name.
 * @property {string} type - Lower-cased resource type.
 * @property {string} title - Lower-cased title, or an empty string.
 * @property {string} url - Lower-cased canonical URL.
 * @property {string} tail - Lower-cased last segment of the URL.
 * @property {string} description - Lower-cased description, or an empty string.
 */

/**
 * The FHIR version a definition is written for: its own, else that of its
 * package, else the assumed one.
 *
 * @param {FhirDefinition} definition - Definition from `index.definitions`.
 * @param {FhirPackageIndex} index - The package index the definition belongs to.
 * @param {string} assumed - Version for a package that states none.
 * @returns {string} The version, for a supported release that of the release (`4.0.0` → `4.0.1`).
 */
export function getDefinitionVersion(definition, index, assumed) {
  const stated = definition.fhirVersion || index.fhirVersion || assumed;
  return normalizeFhirVersion(stated) ?? stated;
}

/**
 * Collect the facts about the resource types of one FHIR release. When several
 * packages define a type, the first definition speaks for it.
 *
 * @param {Iterable<FhirDefinition>} definitions - Definitions written for the release, in precedence order.
 * @returns {Map<string, ResourceTypeFacts>} Facts by resource type name.
 */
export function collectTypeFacts(definitions) {
  const facts = new Map();
  for (const definition of definitions) {
    if (definition.kind === 'resource' && !facts.has(definition.type)) {
      facts.set(definition.type, {
        category: definition.category,
        workflowPatterns: definition.workflowPatterns || []
      });
    }
  }
  return facts;
}

/**
 * The resource type an entry is classified by. A profile inherits from its
 * `type`, an extension from the single resource type its contexts name.
 *
 * Cross-version content is classified by the type its URL names: it may stand
 * in for a resource type the model's release lacks, as a profile on some
 * general-purpose type, and what is known about that type says nothing about it.
 *
 * @param {FhirDefinition} definition - Definition to classify.
 * @param {ReadonlyMap<string, ResourceTypeFacts>} typeFacts - Resource types of the release.
 * @returns {string | undefined} The resource type; `undefined` when no single
 *   type applies or no package of the release defines it.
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
 * Turn a definition of a package index into a catalog entry, together with the
 * lower-cased fields the search matches against.
 *
 * @param {FhirDefinition} definition - Definition from `index.definitions`.
 * @param {FhirPackageIndex} index - The package index the definition belongs to.
 * @param {object} context - What is known beyond the package.
 * @param {string} context.fhirVersion - FHIR version of the definition, see {@link getDefinitionVersion}.
 * @param {ReadonlyMap<string, ResourceTypeFacts>} context.typeFacts - Resource types of that release,
 *   see {@link collectTypeFacts}.
 * @returns {CatalogRecord} The frozen entry and its search fields.
 */
export function toCatalogRecord(definition, index, { fhirVersion, typeFacts }) {
  const type = classifiedType(definition, typeFacts);
  // A resource type speaks for itself; everything else inherits what it does not say itself.
  const inherited = type && definition.kind !== 'resource' ? typeFacts.get(type) : undefined;
  const category = definition.category || inherited?.category;
  const patterns = definition.workflowPatterns || inherited?.workflowPatterns || [];

  /** @type {FhirCatalogEntry} */
  const entry = {
    name: definition.name,
    type: definition.type,
    url: definition.url,
    kind: definition.kind,
    ...(definition.title && { title: definition.title }),
    ...(definition.description && { description: definition.description }),
    ...(definition.baseDefinition && { baseDefinition: definition.baseDefinition }),
    ...(category && { category }),
    workflowPattern: patterns[0] ?? null,
    ...(patterns.length && { workflowPatterns: Object.freeze([...patterns]) }),
    ...(definition.maturity && { maturity: definition.maturity }),
    ...(definition.standardsStatus && { standardsStatus: definition.standardsStatus }),
    ...(definition.contexts && { contexts: Object.freeze([...definition.contexts]) }),
    fhirVersion,
    package: Object.freeze({ name: index.name, version: index.version })
  };

  return {
    entry: Object.freeze(entry),
    name: entry.name.toLowerCase(),
    type: entry.type.toLowerCase(),
    title: (entry.title || '').toLowerCase(),
    url: entry.url.toLowerCase(),
    tail: entry.url.slice(entry.url.lastIndexOf('/') + 1).toLowerCase(),
    description: (entry.description || '').toLowerCase()
  };
}
