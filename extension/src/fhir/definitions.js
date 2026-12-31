/**
 * Turning StructureDefinitions into compact catalog definitions.
 *
 * A FHIR package holds full StructureDefinitions with snapshots of several
 * hundred kilobytes each. The catalog needs a few facts per definition, so
 * everything else is dropped as soon as a file has been read.
 *
 * @module fhir/definitions
 */

import { normalizeCategory, readWorkflowPatterns } from './classification.js';
import { normalizeFhirVersion } from './versions.js';

/** @typedef {'resource'|'profile'|'extension'} FhirCatalogKind - What a catalog entry is. */

/**
 * The facts kept from one StructureDefinition. This is the serialisable form
 * stored in a {@link FhirPackageIndex}; the catalog turns it into a
 * `FhirCatalogEntry` by adding the package, the FHIR version and the
 * classification.
 *
 * @typedef {object} FhirDefinition - Compact form of a StructureDefinition.
 * @property {FhirCatalogKind} kind - `resource`, `profile` or `extension`.
 * @property {string} name - `StructureDefinition.name`.
 * @property {string} type - `StructureDefinition.type`.
 * @property {string} url - Canonical URL.
 * @property {string} [title] - `StructureDefinition.title`.
 * @property {string} [description] - `StructureDefinition.description`, shortened.
 * @property {string} [baseDefinition] - Canonical URL of the base definition.
 * @property {string} [fhirVersion] - Release of `StructureDefinition.fhirVersion`, kept only when it differs from the package's.
 * @property {string} [category] - Resource-list category (`structuredefinition-category`), for example `Clinical.Diagnostics`.
 * @property {string} [maturity] - FHIR Maturity Model level (`structuredefinition-fmm`), for example `3`.
 * @property {string} [standardsStatus] - `structuredefinition-standards-status`, for example `normative`.
 * @property {string[]} [workflowPatterns] - Workflow patterns the definition maps its root element to, for example `request`.
 * @property {string[]} [contexts] - For an extension: the element paths it may be used on.
 * @category FHIR packages
 */

const EXT = 'http://hl7.org/fhir/StructureDefinition/structuredefinition-';
const MAX_CONTEXTS = 24;

/**
 * Default maximum length of a kept description.
 *
 * @type {number}
 * @category FHIR packages
 */
export const DEFAULT_DESCRIPTION_LENGTH = 240;

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function shorten(value, maxLength) {
  const clean = text(value)?.replace(/\s+/g, ' ');
  if (!clean || maxLength <= 0) return undefined;
  if (clean.length <= maxLength) return clean;
  const cut = clean.slice(0, maxLength - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > maxLength * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

function extensionValue(resource, name) {
  const extension = Array.isArray(resource.extension)
    ? resource.extension.find(candidate => candidate?.url === EXT + name)
    : undefined;
  return extension?.valueString ?? extension?.valueInteger ?? extension?.valueCode;
}

function rootWorkflowPatterns(resource) {
  const root = resource.snapshot?.element?.[0] || resource.differential?.element?.[0];
  if (!root || !Array.isArray(root.mapping) || String(root.path || '').includes('.')) return [];
  return readWorkflowPatterns(root.mapping
    .filter(mapping => mapping?.identity === 'workflow' && typeof mapping.map === 'string')
    .map(mapping => mapping.map));
}

function contextsOf(resource) {
  if (!Array.isArray(resource.context)) return undefined;
  const contexts = resource.context
    .map(context => (typeof context === 'string' ? context : context?.expression))
    .filter(expression => typeof expression === 'string' && expression.trim())
    .map(expression => expression.trim());
  return contexts.length ? [...new Set(contexts)].slice(0, MAX_CONTEXTS) : undefined;
}

/**
 * How a StructureDefinition relates to its base: `StructureDefinition.derivation`,
 * or, for older definitions without it, `specialization` when the id equals the
 * type and `constraint` otherwise.
 *
 * @param {object} resource - A parsed StructureDefinition.
 * @returns {string | undefined} The derivation; `undefined` for a root type.
 */
export function getDerivation(resource) {
  const id = text(resource.id) || text(resource.url)?.split('/').pop();
  return text(resource.derivation)
    || (resource.baseDefinition ? (id === text(resource.type) ? 'specialization' : 'constraint') : undefined);
}

/**
 * Decide what a StructureDefinition is for the catalog.
 *
 * - **resource** — `kind = resource`, `derivation = specialization`, not abstract.
 * - **profile** — `kind = resource`, `derivation = constraint`.
 * - **extension** — `type = Extension`, `derivation = constraint`.
 *
 * Data types, data type profiles, primitive types, logical models, abstract
 * resources and the `Extension` type itself are none of these.
 *
 * @param {object} resource - A parsed StructureDefinition.
 * @returns {FhirCatalogKind | undefined} The kind, or `undefined` when the definition is not selectable.
 * @category FHIR packages
 */
export function getStructureDefinitionKind(resource) {
  if (!resource || resource.resourceType !== 'StructureDefinition') return undefined;
  const type = text(resource.type);
  const derivation = getDerivation(resource);
  if (resource.kind === 'resource') {
    if (derivation === 'constraint') return 'profile';
    return derivation === 'specialization' && resource.abstract !== true ? 'resource' : undefined;
  }
  if (type === 'Extension' && derivation === 'constraint' && resource.kind === 'complex-type') return 'extension';
  return undefined;
}

/**
 * Reduce a StructureDefinition to the facts the catalog needs. The snapshot
 * and the differential are not retained.
 *
 * @param {object} resource - A parsed StructureDefinition.
 * @param {object} [options] - Options.
 * @param {ReadonlyArray<FhirCatalogKind>} [options.kinds] - Kinds to keep; all three when omitted.
 * @param {number} [options.descriptionLength] - Maximum description length; `0` drops descriptions.
 * @param {string} [options.packageFhirVersion] - FHIR version of the package; a `fhirVersion` of the same release is not stored.
 * @returns {FhirDefinition | undefined} The compact definition, or `undefined`
 *   when the resource is not a selectable StructureDefinition or not of a requested kind.
 * @category FHIR packages
 */
export function summarizeStructureDefinition(resource, options = {}) {
  const {
    kinds,
    descriptionLength = DEFAULT_DESCRIPTION_LENGTH,
    packageFhirVersion
  } = options;
  const kind = getStructureDefinitionKind(resource);
  const url = text(resource?.url);
  const type = text(resource?.type);
  const name = text(resource?.name) || text(resource?.id);
  if (!kind || !url || !type || !name || (kinds && !kinds.includes(kind))) return undefined;

  /** @type {FhirDefinition} */
  const definition = { kind, name, type, url };
  const title = text(resource.title);
  if (title && title !== name) definition.title = title;
  const description = shorten(resource.description, descriptionLength);
  if (description) definition.description = description;
  const baseDefinition = text(resource.baseDefinition);
  if (baseDefinition) definition.baseDefinition = baseDefinition;
  const fhirVersion = normalizeFhirVersion(resource.fhirVersion);
  if (fhirVersion && fhirVersion !== normalizeFhirVersion(packageFhirVersion)) definition.fhirVersion = fhirVersion;

  const category = normalizeCategory(extensionValue(resource, 'category'));
  if (category) definition.category = category;
  // an integer in the core packages, a string in some guides
  const maturity = text(String(extensionValue(resource, 'fmm') ?? ''));
  if (maturity) definition.maturity = maturity;
  const status = text(extensionValue(resource, 'standards-status'));
  if (status) definition.standardsStatus = status;

  if (kind !== 'extension') {
    const patterns = rootWorkflowPatterns(resource);
    if (patterns.length) definition.workflowPatterns = patterns;
  } else {
    const contexts = contextsOf(resource);
    if (contexts) definition.contexts = contexts;
  }
  return definition;
}

function compareDefinitions(a, b) {
  return a.url < b.url ? -1 : a.url > b.url ? 1 : 0;
}

/**
 * Sort definitions by canonical URL and drop repeated URLs, keeping the first.
 *
 * @param {FhirDefinition[]} definitions - Definitions in any order.
 * @returns {FhirDefinition[]} A new, deterministic list.
 * @category FHIR packages
 */
export function sortDefinitions(definitions) {
  const seen = new Set();
  return [...definitions].sort(compareDefinitions).filter(definition => {
    if (seen.has(definition.url)) return false;
    seen.add(definition.url);
    return true;
  });
}
