/**
 * FHIR extensions as catalog entries, cross-version extensions and R5
 * backports.
 *
 * ## Using R5 content in an R4 model
 *
 * There are three ways to refer to something that only exists in a newer FHIR
 * release while the mapping targets R4 (or R4B):
 *
 * 1. **Cross-version extension for one element.** Every element of every FHIR
 *    release has an extension URL that is derived, not registered:
 *    `http://hl7.org/fhir/{version}/StructureDefinition/extension-{Path}`,
 *    where `{version}` is the major.minor of the release that *defines* the
 *    element — `http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId`
 *    carries the R5 element `PlanDefinition.action.linkId` in an R4
 *    `PlanDefinition`. {@link buildCrossVersionExtensionUrl} and
 *    {@link parseCrossVersionExtensionUrl} construct and recognise these URLs
 *    without any package. The definitions are published in the
 *    `hl7.fhir.uv.xver-r5.r4` package (see {@link FHIR_EXTENSION_PACKAGES});
 *    load it to pick them from the catalog as entries of kind `extension`.
 * 2. **R5 resource type that R4 lacks.** The same package holds a profile on
 *    `Basic` per R5-only resource type
 *    (`http://hl7.org/fhir/5.0/StructureDefinition/profile-Transport`). Such a
 *    target is a catalog entry of kind `profile` with `type: 'Basic'`; a
 *    mapping stores `resourceType: 'Basic'` and the profile URL.
 * 3. **Purpose-built backport guide.** Some R5 features have their own
 *    implementation guide with regular canonical URLs, for example
 *    `hl7.fhir.uv.subscriptions-backport.r4` for topic-based subscriptions.
 *
 * Besides these, `hl7.fhir.uv.extensions.r4` (the FHIR Extensions Pack) holds
 * the current versions of HL7's general-purpose extensions; R4 and R4B core
 * also carry the extensions that were current at their publication
 * (`kinds: ['extension']`).
 *
 * In a diagram, extensions are stored as `fm:FhirExtension` children of an
 * `fm:Mapping`; {@link toFhirExtensionData} converts a catalog entry.
 *
 * @module fhir/extensions
 */

import { getFhirReleaseLabel, normalizeFhirVersion } from './versions.js';

/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirExtensionData} FhirExtensionData */

const XVER_URL = /^http:\/\/hl7\.org\/fhir\/(\d+\.\d+)\/StructureDefinition\/(extension|profile)-([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9[\]_-]+)*)$/;
const ELEMENT_PATH = /^[A-Z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*(?:\[x\])?)*$/;

/**
 * A recognised cross-version URL.
 *
 * @typedef {object} CrossVersionReference - Parts of a cross-version extension or profile URL.
 * @property {'extension'|'profile'} kind - `extension` for an element, `profile` for a whole resource type.
 * @property {string} sourceVersion - Major.minor of the release that defines the content, for example `5.0`.
 * @property {string} [sourceRelease] - Release label of that version, for example `R5`;
 *   absent for a release that is not in `FHIR_RELEASES`.
 * @property {string} path - Element path (`PlanDefinition.action.linkId`) or, for a profile, the resource type.
 * @property {string} resourceType - First segment of the path.
 * @category FHIR extensions
 */

/**
 * A package that supplies extension definitions or backports.
 *
 * @typedef {object} FhirExtensionPackage - Known extension package for a FHIR release.
 * @property {string} name - Package name.
 * @property {string} version - Version verified to be in the default registry.
 * @property {'extensions-pack'|'cross-version'|'backport'} purpose - What the package provides.
 * @property {string} description - One-line description.
 * @property {string} [sourceRelease] - For `cross-version`: the release whose content is made available.
 * @category FHIR extensions
 */

/**
 * Known extension and backport packages per FHIR version of the model.
 * Names and versions were checked against `https://packages2.fhir.org/packages`
 * and `https://packages.fhir.org` on 2026-12-22. None of them is loaded by
 * default: add one with `catalog.loadPackage()` or list it in the
 * configuration's `packages`. The cross-version packages are about as large as
 * a core package (12 MB).
 *
 * @type {Readonly<Record<string, ReadonlyArray<Readonly<FhirExtensionPackage>>>>}
 * @category FHIR extensions
 */
export const FHIR_EXTENSION_PACKAGES = Object.freeze({
  '4.0.1': Object.freeze([
    Object.freeze({ name: 'hl7.fhir.uv.extensions.r4', version: '5.4.1', purpose: 'extensions-pack', description: 'FHIR Extensions Pack built for R4' }),
    Object.freeze({ name: 'hl7.fhir.uv.xver-r5.r4', version: '0.1.0', purpose: 'cross-version', sourceRelease: 'R5', description: 'R5 elements and resource types for use in R4' }),
    Object.freeze({ name: 'hl7.fhir.uv.subscriptions-backport.r4', version: '1.1.0', purpose: 'backport', description: 'R5 topic-based subscriptions backported to R4' })
  ]),
  '4.3.0': Object.freeze([
    Object.freeze({ name: 'hl7.fhir.uv.extensions.r4b', version: '5.4.1', purpose: 'extensions-pack', description: 'FHIR Extensions Pack built for R4B' }),
    Object.freeze({ name: 'hl7.fhir.uv.xver-r5.r4b', version: '0.1.0', purpose: 'cross-version', sourceRelease: 'R5', description: 'R5 elements and resource types for use in R4B' }),
    Object.freeze({ name: 'hl7.fhir.uv.subscriptions-backport', version: '1.1.0', purpose: 'backport', description: 'R5 topic-based subscriptions backported to R4B' })
  ]),
  '5.0.0': Object.freeze([
    Object.freeze({ name: 'hl7.fhir.uv.extensions.r5', version: '5.4.1', purpose: 'extensions-pack', description: 'FHIR Extensions Pack built for R5' }),
    Object.freeze({ name: 'hl7.fhir.uv.xver-r4.r5', version: '0.1.0', purpose: 'cross-version', sourceRelease: 'R4', description: 'R4 elements removed or changed in R5, for use in R5' })
  ])
});

/**
 * Known extension and backport packages for a FHIR version.
 *
 * @param {string} fhirVersion - FHIR version or release label of the model (`4.0.1`, `R4`).
 * @param {object} [filter] - Filter.
 * @param {'extensions-pack'|'cross-version'|'backport'} [filter.purpose] - Restrict to one purpose.
 * @returns {ReadonlyArray<Readonly<FhirExtensionPackage>>} The packages; empty for an unknown version.
 * @example
 * ```js
 * const [xver] = getFhirExtensionPackages('R4', { purpose: 'cross-version' });
 * await catalog.loadPackage(xver, { kinds: ['extension', 'profile'] });
 * ```
 * @category FHIR extensions
 */
export function getFhirExtensionPackages(fhirVersion, { purpose } = {}) {
  const packages = FHIR_EXTENSION_PACKAGES[normalizeFhirVersion(fhirVersion) || ''] || [];
  return purpose ? packages.filter(pkg => pkg.purpose === purpose) : packages;
}

/**
 * Recognise a cross-version extension or profile URL
 * (`http://hl7.org/fhir/{version}/StructureDefinition/extension-{Path}`).
 *
 * @param {string} url - Canonical URL, optionally with a `|version` suffix.
 * @returns {CrossVersionReference | null} The parts, or `null` for any other URL.
 * @example
 * ```js
 * parseCrossVersionExtensionUrl('http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId');
 * // { kind: 'extension', sourceVersion: '5.0', sourceRelease: 'R5',
 * //   path: 'PlanDefinition.action.linkId', resourceType: 'PlanDefinition' }
 * ```
 * @category FHIR extensions
 */
export function parseCrossVersionExtensionUrl(url) {
  if (typeof url !== 'string') return null;
  const match = XVER_URL.exec(url.split('|')[0].trim());
  if (!match) return null;
  const [, sourceVersion, kind, path] = match;
  /** @type {CrossVersionReference} */
  const reference = {
    kind: /** @type {'extension'|'profile'} */ (kind),
    sourceVersion,
    path,
    resourceType: path.split('.')[0]
  };
  const sourceRelease = getFhirReleaseLabel(sourceVersion);
  if (sourceRelease) reference.sourceRelease = sourceRelease;
  return reference;
}

/**
 * Test whether a URL is a cross-version *extension* URL.
 *
 * @param {string} url - Canonical URL.
 * @returns {boolean} `true` for `http://hl7.org/fhir/{version}/StructureDefinition/extension-…`.
 * @category FHIR extensions
 */
export function isCrossVersionExtensionUrl(url) {
  return parseCrossVersionExtensionUrl(url)?.kind === 'extension';
}

/**
 * Build the cross-version extension URL of an element.
 *
 * @param {object} options - What to refer to.
 * @param {string} options.path - Element path in the defining release, for example `PlanDefinition.action.linkId`.
 * @param {string} options.sourceVersion - Release that defines the element: `5.0.0`, `5.0` or `R5`.
 * @returns {string} The extension URL.
 * @throws {TypeError} For a malformed path or an unknown version.
 * @category FHIR extensions
 */
export function buildCrossVersionExtensionUrl({ path, sourceVersion } = {}) {
  if (typeof path !== 'string' || !ELEMENT_PATH.test(path)) {
    throw new TypeError('path must be a FHIR element path such as "PlanDefinition.action.linkId".');
  }
  const version = /^\d+\.\d+$/.test(String(sourceVersion))
    ? `${sourceVersion}.0`
    : normalizeFhirVersion(sourceVersion);
  if (!version) throw new TypeError('sourceVersion must be a FHIR version such as "5.0" or "R5".');
  const [major, minor] = version.split('.');
  return `http://hl7.org/fhir/${major}.${minor}/StructureDefinition/extension-${path}`;
}

/**
 * Test whether an extension entry may be used on a resource type, judged by
 * the contexts its definition declares. An extension without declared
 * contexts, or with the context `Element` or `Resource`/`DomainResource`,
 * applies everywhere.
 *
 * @param {FhirCatalogEntry} entry - Catalog entry of kind `extension`.
 * @param {string} resourceType - FHIR resource type name, for example `PlanDefinition`.
 * @returns {boolean} `true` when the extension can appear in that resource type.
 * @category FHIR extensions
 */
export function extensionAppliesTo(entry, resourceType) {
  if (entry?.kind !== 'extension') return false;
  const contexts = entry.contexts || [];
  if (!contexts.length) return true;
  return contexts.some(context => {
    const root = context.split('.')[0];
    return root === resourceType || root === 'Element' || root === 'Resource' || root === 'DomainResource';
  });
}

/**
 * Convert a catalog entry of kind `extension` to the plain-data form of an
 * `fm:FhirExtension`, ready for the `extensions` of a mapping.
 *
 * @param {FhirCatalogEntry} entry - Catalog entry of kind `extension`.
 * @returns {FhirExtensionData} URL, label and package of the extension.
 * @throws {TypeError} When the entry is not an extension.
 * @category FHIR extensions
 */
export function toFhirExtensionData(entry) {
  if (entry?.kind !== 'extension' || typeof entry.url !== 'string') {
    throw new TypeError('toFhirExtensionData expects a catalog entry of kind "extension".');
  }
  /** @type {FhirExtensionData} */
  const data = { url: entry.url, label: entry.title || entry.name };
  if (entry.package?.name) data.packageName = entry.package.name;
  if (entry.package?.version) data.packageVersion = entry.package.version;
  return data;
}
