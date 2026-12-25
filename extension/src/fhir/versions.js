/**
 * The FHIR releases the extension knows, and the one place that understands
 * how a FHIR version is written.
 *
 * Wherever a FHIR version is accepted — configuration, catalog, services,
 * export — `R4`, `4.0` and `4.0.1` mean the same. {@link normalizeFhirVersion}
 * brings every spelling into the form that is stored and compared. The module
 * imports nothing, so that every other module can use it.
 *
 * @module fhir/versions
 */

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

/**
 * The release table. `series` lists the major.minor numbers that belong to a
 * release; the first is its own, the others are those of its ballots.
 */
const RELEASES = /** @type {Array<FhirRelease & { series: string[] }>} */ ([
  { release: 'R4', fhirVersion: '4.0.1', corePackage: 'hl7.fhir.r4.core', specUrl: 'https://hl7.org/fhir/R4/', series: ['4.0'] },
  { release: 'R4B', fhirVersion: '4.3.0', corePackage: 'hl7.fhir.r4b.core', specUrl: 'https://hl7.org/fhir/R4B/', series: ['4.3', '4.1'] },
  { release: 'R5', fhirVersion: '5.0.0', corePackage: 'hl7.fhir.r5.core', specUrl: 'https://hl7.org/fhir/R5/', series: ['5.0'] }
]);

const VERSION_PATTERN = /^(\d+\.\d+)(\.\d+(?:-[0-9A-Za-z.-]+)?)?$/;

/** How HL7 names the core package of a release, also of one that is not in the table. */
const CORE_PACKAGE_PATTERN = /^hl7\.fhir\.r(\d+)[a-z]?\.core$/;

/**
 * The supported FHIR releases, oldest first; `4.0.1` (R4) is the default. The
 * table names the core package of each release. What a release contains is
 * read from that package.
 *
 * @type {ReadonlyArray<Readonly<FhirRelease>>}
 * @category FHIR packages
 */
export const FHIR_RELEASES = Object.freeze(RELEASES.map(({ series, ...release }) => Object.freeze(release)));

/**
 * Versions of the supported FHIR releases: `['4.0.1', '4.3.0', '5.0.0']`.
 *
 * @type {ReadonlyArray<string>}
 * @category FHIR packages
 */
export const SUPPORTED_FHIR_VERSIONS = Object.freeze(FHIR_RELEASES.map(release => release.fhirVersion));

/**
 * Bring a FHIR version into the form in which it is stored and compared.
 *
 * Every spelling of a supported release gives the version of that release:
 * the label in any case (`R4`, `r4b`), major.minor (`4.0`), any patch or
 * ballot version (`4.0.0`, `5.0.0-ballot`). Another release has no label and no
 * short form here: its full version (`3.0.2`, `6.0.0-ballot3`) is returned as it is.
 *
 * @param {unknown} value - Version or release label.
 * @returns {string | undefined} The full version, or `undefined` when the value names no FHIR version.
 * @example
 * ```js
 * normalizeFhirVersion('R4');       // '4.0.1'
 * normalizeFhirVersion('4.0');      // '4.0.1'
 * normalizeFhirVersion('3.0.2');    // '3.0.2'
 * normalizeFhirVersion('latest');   // undefined
 * ```
 * @category FHIR packages
 */
export function normalizeFhirVersion(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  const [, series, patch] = VERSION_PATTERN.exec(text) || [];
  const known = RELEASES.find(release => release.release === text.toUpperCase() || release.series.includes(series));
  return known ? known.fhirVersion : patch && text;
}

/**
 * Normalise a list of FHIR versions and drop repeated releases.
 *
 * @param {unknown} values - Versions or release labels, at least one.
 * @param {string} [name] - What the list is called in the error message.
 * @returns {string[]} The full versions, in the given order.
 * @throws {TypeError} When the value is not a list of FHIR versions.
 */
export function normalizeFhirVersions(values, name = 'fhirVersions') {
  const versions = Array.isArray(values) ? values.map(normalizeFhirVersion) : [];
  if (!versions.length || versions.includes(undefined)) {
    const labels = RELEASES.map(({ release }) => release).join(', ');
    throw new TypeError(
      `${name} must be a non-empty array of FHIR versions such as "4.0.1" or "R4". `
        + `A release other than ${labels} needs its full version, for example "6.0.0-ballot3".`
    );
  }
  return /** @type {string[]} */ (versions)
    .filter((version, position) => versions.findIndex(other => isSameFhirRelease(other, version)) === position);
}

/**
 * A key that is equal for all versions of one FHIR release.
 *
 * @param {string | undefined} fhirVersion - FHIR version in any spelling.
 * @returns {string} Major.minor of the release, or the value itself when it names no FHIR version.
 */
export function getFhirReleaseKey(fhirVersion) {
  const version = normalizeFhirVersion(fhirVersion);
  return version ? version.split('.').slice(0, 2).join('.') : String(fhirVersion ?? '');
}

/**
 * Test whether two FHIR versions belong to the same release, however they are
 * written. A patch does not make another release: `4.0.0` and `R4` are the same.
 *
 * @param {string | undefined} a - FHIR version or release label.
 * @param {string | undefined} b - FHIR version or release label.
 * @returns {boolean} `true` for versions of one release; `false` when either names no FHIR version.
 * @category FHIR packages
 */
export function isSameFhirRelease(a, b) {
  return normalizeFhirVersion(a) !== undefined && getFhirReleaseKey(a) === getFhirReleaseKey(b);
}

/**
 * Release label of a FHIR version: `R4` for `4.0.1`, `R4B` for `4.3.0`,
 * `R5` for `5.0.0`.
 *
 * @param {string} fhirVersion - Version in any spelling accepted by {@link normalizeFhirVersion}.
 * @returns {string | undefined} The label, which {@link normalizeFhirVersion} accepts as well;
 *   `undefined` for a release that is not in {@link FHIR_RELEASES}: show its version number.
 * @category FHIR packages
 */
export function getFhirReleaseLabel(fhirVersion) {
  return getFhirRelease(fhirVersion)?.release;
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
  return FHIR_RELEASES.find(release => release.corePackage === packageName)?.fhirVersion;
}

/**
 * Test whether a package is the core package of a FHIR release, by its name.
 * The release does not have to be in {@link FHIR_RELEASES}.
 *
 * @param {string} packageName - For example `hl7.fhir.r6.core`.
 * @returns {boolean} `true` for a name of the form `hl7.fhir.r<n>.core`.
 */
export function isFhirCorePackageName(packageName) {
  return CORE_PACKAGE_PATTERN.test(packageName);
}

/**
 * The FHIR version a core package defines, from its name and version. For a
 * release that is not in the table it is the version of the package. This is
 * the one place that reads it, for the configuration and for package indexes.
 *
 * @param {string} packageName - For example `hl7.fhir.r3.core`.
 * @param {unknown} version - Version of the package, for example `3.0.2`.
 * @returns {string | undefined} The FHIR version; `undefined` for any other package, and for a
 *   core package whose version does not say it (`latest`, a wildcard, a version of another release).
 */
export function readCorePackageVersion(packageName, version) {
  const known = getFhirVersionOfCorePackage(packageName);
  if (known || !isFhirCorePackageName(packageName)) return known;
  const stated = normalizeFhirVersion(version);
  return isSupportedFhirVersion(/** @type {string} */ (stated)) ? undefined : stated;
}

/**
 * Whether a FHIR version can be the one of a core package, as far as the name
 * of the package tells: `hl7.fhir.r6.core` can be of any `6.` version.
 *
 * @param {string} packageName - Name of a core package.
 * @param {string} fhirVersion - Full FHIR version.
 * @returns {boolean} `false` when the two contradict each other.
 */
export function isPossibleCoreVersion(packageName, fhirVersion) {
  const release = getFhirRelease(fhirVersion);
  if (release) return release.corePackage === packageName;
  const number = Number(CORE_PACKAGE_PATTERN.exec(packageName)?.[1]);
  // The versions before R3 are one behind: R2 is 1.0.2.
  return Number(fhirVersion.split('.')[0]) === (number < 3 ? number - 1 : number);
}
