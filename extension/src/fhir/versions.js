/**
 * FHIR releases the package knows about and helpers to name them.
 *
 * @module fhir/versions
 */

import { FHIR_CORE_PACKAGES } from '../config/mapping-config.js';

/**
 * A FHIR release whose core package the extension knows by name.
 *
 * @typedef {object} FhirRelease - One supported FHIR release.
 * @property {'R4'|'R4B'|'R5'} release - Release label.
 * @property {string} fhirVersion - Full version, for example `4.0.1`.
 * @property {string} corePackage - Name of the core package, for example `hl7.fhir.r4.core`.
 * @property {string} specUrl - Base URL of the published specification.
 * @category FHIR packages
 */

const RELEASE_LABELS = { '4.0': 'R4', '4.3': 'R4B', '5.0': 'R5', '3.0': 'STU3', '1.0': 'DSTU2', '6.0': 'R6' };
const RELEASES = [
  ['R4', '4.0.1', 'https://hl7.org/fhir/R4/'],
  ['R4B', '4.3.0', 'https://hl7.org/fhir/R4B/'],
  ['R5', '5.0.0', 'https://hl7.org/fhir/R5/']
];

/**
 * The supported FHIR releases, oldest first; `4.0.1` (R4) is the default. The
 * table names the core package of each release. What a release contains is
 * read from that package. Consistent with `FHIR_CORE_PACKAGES` of the configuration.
 *
 * @type {ReadonlyArray<Readonly<FhirRelease>>}
 * @category FHIR packages
 */
export const FHIR_RELEASES = Object.freeze(RELEASES.map(([release, fhirVersion, specUrl]) => Object.freeze({
  release: /** @type {'R4'|'R4B'|'R5'} */ (release),
  fhirVersion,
  corePackage: FHIR_CORE_PACKAGES[fhirVersion],
  specUrl
})));

/**
 * Versions of the supported FHIR releases: `['4.0.1', '4.3.0', '5.0.0']`. To switch the FHIR version, create a catalog
 * with another `fhirVersion` in its configuration.
 *
 * @type {ReadonlyArray<string>}
 * @category FHIR packages
 */
export const SUPPORTED_FHIR_VERSIONS = Object.freeze(FHIR_RELEASES.map(release => release.fhirVersion));

/**
 * Resolve a FHIR version given in any common spelling to a full version.
 * Accepts a full version (`4.0.1`), a major.minor (`4.0`) and a release label
 * (`R4`, `r4b`, `R5`), each for the supported releases; any other
 * full version (for example `3.0.2`) is returned unchanged.
 *
 * @param {string} value - Version or release label.
 * @returns {string | undefined} The full version, or `undefined` when the value names no FHIR version.
 * @category FHIR packages
 */
export function normalizeFhirVersion(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  const upper = text.toUpperCase();
  const known = FHIR_RELEASES.find(release => release.release === upper
    || release.fhirVersion === text
    || release.fhirVersion.startsWith(`${text}.`) && /^\d+\.\d+$/.test(text));
  if (known) return known.fhirVersion;
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(text) ? text : undefined;
}

/**
 * Release label of a FHIR version: `R4` for `4.0.1`, `R4B` for `4.3.0`,
 * `R5` for `5.0.0`; also `STU3`, `DSTU2` and `R6` by major.minor.
 *
 * @param {string} fhirVersion - Version in any spelling accepted by {@link normalizeFhirVersion}.
 * @returns {string | undefined} The release label, or `undefined` when unknown.
 * @category FHIR packages
 */
export function getFhirReleaseLabel(fhirVersion) {
  const version = normalizeFhirVersion(fhirVersion) || '';
  const [major, minor] = version.split('.');
  return RELEASE_LABELS[`${major}.${minor}`];
}

/**
 * Look up a supported FHIR release.
 *
 * @param {string} fhirVersion - Version or release label.
 * @returns {Readonly<FhirRelease> | undefined} The release, or `undefined` when it is not supported.
 * @category FHIR packages
 */
export function getFhirRelease(fhirVersion) {
  const version = normalizeFhirVersion(fhirVersion);
  return FHIR_RELEASES.find(release => release.fhirVersion === version);
}

/**
 * Test whether a FHIR version belongs to a supported release.
 *
 * @param {string} fhirVersion - Version or release label.
 * @returns {boolean} `true` for R4, R4B and R5.
 * @category FHIR packages
 */
export function isSupportedFhirVersion(fhirVersion) {
  return Boolean(getFhirRelease(fhirVersion));
}

/**
 * FHIR version a core package belongs to, by package name.
 *
 * @param {string} packageName - For example `hl7.fhir.r4.core`.
 * @returns {string | undefined} The FHIR version, or `undefined` for a non-core package.
 * @category FHIR packages
 */
export function getFhirVersionOfCorePackage(packageName) {
  return Object.keys(FHIR_CORE_PACKAGES).find(version => FHIR_CORE_PACKAGES[version] === packageName);
}
