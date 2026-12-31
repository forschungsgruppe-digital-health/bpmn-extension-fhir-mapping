/**
 * Error type of the FHIR package layer.
 *
 * @module fhir/FhirPackageError
 */

/**
 * Why loading or reading a FHIR package failed.
 *
 * - `network` — the registry could not be reached, or its answer did not arrive completely.
 * - `not-found` — the registry does not know the package or the version (HTTP 404).
 * - `http` — the registry answered with another error status.
 * - `aborted` — the caller cancelled the request.
 * - `timeout` — the request ran into the configured timeout.
 * - `too-large` — a size guard stopped the download or the unpacking.
 * - `integrity` — the downloaded archive does not match the checksum the registry states for it.
 * - `format` — the archive is not a readable FHIR package, or a package index is
 *   damaged or was created by another version of this extension.
 * - `argument` — the request itself was malformed (package name, version, registry).
 * - `unsupported` — the runtime lacks a required capability (for example `DecompressionStream`).
 * - `missing-package` — a core package is needed and the catalog does not hold
 *   it; `packageName` and `packageVersion` say which one to load.
 *
 * @typedef {'network'|'not-found'|'http'|'aborted'|'timeout'|'too-large'|'integrity'|'format'|'argument'|'unsupported'|'missing-package'} FhirPackageErrorKind - What went wrong in the FHIR package layer.
 * @category FHIR packages
 */

/**
 * Error thrown by {@link loadFhirPackage}, {@link readFhirPackageArchive}, the
 * registry helpers and the release facts of a catalog. Use `kind` to decide how to react; `message` is an
 * English sentence suitable for a log or a developer-facing notice.
 *
 * @category FHIR packages
 */
export class FhirPackageError extends Error {

  /**
   * @param {string} message - English description of the failure.
   * @param {object} [details] - Machine-readable details.
   * @param {FhirPackageErrorKind} [details.kind] - Failure category; `network` when omitted.
   * @param {string} [details.packageName] - Package the failure relates to.
   * @param {string} [details.packageVersion] - Version of that package.
   * @param {string} [details.url] - Requested URL.
   * @param {number} [details.status] - HTTP status, when the registry answered.
   * @param {unknown} [details.cause] - Underlying error.
   */
  constructor(message, { kind, packageName, packageVersion, url, status, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'FhirPackageError';
    /** @type {FhirPackageErrorKind} */
    this.kind = kind || 'network';
    /** @type {string | undefined} */
    this.packageName = packageName;
    /** @type {string | undefined} */
    this.packageVersion = packageVersion;
    /** @type {string | undefined} */
    this.url = url;
    /** @type {number | undefined} */
    this.status = status;
  }
}

/**
 * Test whether a value is a {@link FhirPackageError}, optionally of one kind.
 * Works across duplicated copies of the package, where `instanceof` fails.
 *
 * @param {unknown} error - Value to test.
 * @param {FhirPackageErrorKind} [kind] - Required kind.
 * @returns {boolean} `true` for a matching FHIR package error.
 * @category FHIR packages
 */
export function isFhirPackageError(error, kind) {
  return Boolean(error)
    && /** @type {any} */ (error).name === 'FhirPackageError'
    && (kind === undefined || /** @type {any} */ (error).kind === kind);
}
