/**
 * Reading what a host gives as a FHIR package or as a registry: the one place
 * that says what is well-formed.
 *
 * The configuration, the catalog and the registry client use it, so that none
 * of them reads a value differently from another one. What they do with a
 * malformed one differs: the configuration throws a `TypeError`, the FHIR
 * modules a `FhirPackageError`. The module imports nothing, so that every other
 * module can use it.
 *
 * @module fhir/package-reference
 */

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+_-]*$/;

/**
 * Whether a value is the name of a FHIR package that a registry can be asked for.
 *
 * @param {unknown} name - Any value, for example `hl7.fhir.r4.core`.
 * @returns {name is string} `true` for a package name.
 * @internal
 */
export function isPackageName(name) {
  return typeof name === 'string' && NAME_PATTERN.test(name);
}

/**
 * Whether a registry can be asked for a version: an exact one, a wildcard such
 * as `5.4.x`, or a tag such as `latest`.
 *
 * Only what builds a URL needs this. The configuration does not know where a
 * package will come from, and an index the application supplies may have any
 * version; so it takes every version that is not blank.
 *
 * @param {unknown} version - Any value.
 * @returns {version is string} `true` for a version that fits into a package URL.
 * @internal
 */
export function isPackageVersion(version) {
  return typeof version === 'string' && VERSION_PATTERN.test(version);
}

/**
 * Read a package reference: `{ name, version }` or `name@version`. Blanks
 * around the version are dropped. Nothing is checked.
 *
 * @param {unknown} reference - What the host gave.
 * @returns {{ name: any, version: any }} Name and version; `undefined` for what is missing.
 * @internal
 */
export function readPackageReference(reference) {
  let { name, version } = /** @type {any} */ (reference ?? {});
  if (typeof reference === 'string') {
    // The "@" of a scoped npm name is not the one before the version.
    const at = reference.lastIndexOf('@');
    [ name, version ] = at > 0 ? [ reference.slice(0, at), reference.slice(at + 1) ] : [ reference, undefined ];
  }
  return { name, version: typeof version === 'string' ? version.trim() : version };
}

/**
 * Read the base URL of a registry. Package paths are appended to it, as in
 * `{registry}/{name}/{version}`, so it must end with its path.
 *
 * @param {unknown} value - What the host gave.
 * @returns {{ url: string, problem?: undefined } | { url?: undefined, problem: string }}
 *   The URL without a slash at the end, or what is wrong with it.
 * @internal
 */
export function readRegistryUrl(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  let url;
  try {
    url = new URL(text);
  } catch {
    url = undefined;
  }
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    return { problem: 'registry must be an http(s) URL.' };
  }
  // An empty query or fragment is not in `url`, only in the text.
  if (url.username || url.password || /[?#]/.test(text)) {
    return { problem: 'registry must be a base URL without query string, fragment or credentials.' };
  }
  return { url: `${url.origin}${url.pathname}`.replace(/\/+$/, '') };
}
