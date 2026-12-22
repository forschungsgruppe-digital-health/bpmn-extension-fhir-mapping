/**
 * Reading a FHIR package archive into a compact package index.
 *
 * @module fhir/package
 */

import { FhirPackageError } from './FhirPackageError.js';
import { readTarArchive } from './tar.js';
import { sortDefinitions, summarizeStructureDefinition } from './definitions.js';
import { getFhirVersionOfCorePackage, normalizeFhirVersion } from './versions.js';

/** @typedef {import('./definitions.js').FhirDefinition} FhirDefinition */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('./tar.js').ArchiveSource} ArchiveSource */

/**
 * The compact, JSON-serialisable content of one FHIR package: its identity and
 * the resource types, profiles and extensions it defines. This is what
 * {@link loadFhirPackage} returns, what the bundled offline indexes and the
 * build-time tools store, and what a catalog accepts in `addPackage()`.
 *
 * @typedef {object} FhirPackageIndex - Compact index of a FHIR package.
 * @property {1} formatVersion - Version of this format.
 * @property {string} name - Package name, for example `hl7.fhir.r4.core`.
 * @property {string} version - Package version.
 * @property {string} fhirVersion - FHIR version the package is written for; empty when unknown.
 * @property {string} [title] - Package title.
 * @property {string} [canonical] - Canonical base URL of the package.
 * @property {Record<string, string>} [dependencies] - Package dependencies as declared.
 * @property {FhirCatalogKind[]} kinds - Definition kinds that were read; other kinds are absent, not empty.
 * @property {FhirDefinition[]} definitions - The definitions, sorted by URL.
 * @category FHIR packages
 */

/**
 * Size guards applied while reading an archive.
 *
 * @type {Readonly<{ maxBytes: number, maxUnpackedBytes: number, maxFileBytes: number }>}
 * @category FHIR packages
 */
export const DEFAULT_PACKAGE_LIMITS = Object.freeze({
  /** Archive (download) size: 64 MiB. The R5 core package is 16.3 MiB. */
  maxBytes: 64 * 1024 * 1024,
  /** Sum of all file sizes in the archive: 512 MiB. The R5 core package unpacks to 90 MB. */
  maxUnpackedBytes: 512 * 1024 * 1024,
  /** One JSON file: 32 MiB. */
  maxFileBytes: 32 * 1024 * 1024
});

const ALL_KINDS = /** @type {FhirCatalogKind[]} */ (['resource', 'profile', 'extension']);
const PACKAGE_FILE = /^package\/[^/]+\.json$/i;
const SNIFF_BYTES = 2048;
const decoder = new TextDecoder();

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function resolveKinds(kinds) {
  if (kinds === undefined) return [...ALL_KINDS];
  if (!Array.isArray(kinds) || !kinds.length || kinds.some(kind => !ALL_KINDS.includes(kind))) {
    throw new FhirPackageError(`kinds must be a non-empty array of ${ALL_KINDS.join(', ')}.`, { kind: 'argument' });
  }
  return ALL_KINDS.filter(kind => kinds.includes(kind));
}

/**
 * Resource type stated at the head of a resource file, without parsing the
 * file: the first `"resourceType"` key, provided nothing is nested before it.
 * After a nested object or array (`contained` in key-sorted JSON) the key may
 * belong to another resource, and the head does not tell.
 *
 * @param {string} head - The first characters of a JSON file.
 * @returns {string | undefined} The resource type, or `undefined` when the head does not tell.
 */
export function sniffResourceType(head) {
  const match = /"resourceType"\s*:\s*"([^"]*)"/.exec(head);
  if (!match) return undefined;
  const before = head.slice(0, match.index).replace(/^[^{]*\{/, '');
  return /[{[]/.test(before) ? undefined : match[1];
}

/** `true`, `false`, or `undefined` when the head of the file does not tell. */
function sniffStructureDefinition(bytes) {
  const type = sniffResourceType(decoder.decode(bytes.subarray(0, SNIFF_BYTES)));
  return type === undefined ? undefined : type === 'StructureDefinition';
}

/**
 * Derive the FHIR version of a package from its `package.json`: `fhirVersions`
 * (or the older `fhir-version-list`), else the version of a core package
 * dependency, else the package's own name when it is a core package.
 *
 * @param {object} manifest - Parsed `package.json` of a FHIR package.
 * @returns {string} The FHIR version, or an empty string when undeterminable.
 * @category FHIR packages
 */
export function getPackageFhirVersion(manifest) {
  const listed = manifest?.fhirVersions ?? manifest?.['fhir-version-list'];
  const first = Array.isArray(listed) ? listed.find(value => normalizeFhirVersion(value)) : undefined;
  if (first) return /** @type {string} */ (normalizeFhirVersion(first));
  const own = getFhirVersionOfCorePackage(manifest?.name);
  if (own) return own;
  const dependencies = manifest?.dependencies && typeof manifest.dependencies === 'object' ? manifest.dependencies : {};
  for (const name of Object.keys(dependencies)) {
    const version = getFhirVersionOfCorePackage(name);
    if (version) return version;
  }
  return '';
}

/**
 * Build a package index from a `package.json` and parsed StructureDefinitions.
 * Use this when the files are already at hand, for example from an installed
 * package directory; resources that are not selectable StructureDefinitions
 * are ignored.
 *
 * @param {object} manifest - Parsed `package.json` (`name`, `version`, `fhirVersions`, …).
 * @param {Iterable<object>} resources - Parsed resources of the package.
 * @param {object} [options] - Options.
 * @param {FhirCatalogKind[]} [options.kinds] - Kinds to keep; all three when omitted.
 * @param {number} [options.descriptionLength] - Maximum description length.
 * @param {string} [options.name] - Package name to use when the manifest has none.
 * @param {string} [options.version] - Package version to use when the manifest has none.
 * @returns {FhirPackageIndex} The index.
 * @throws {FhirPackageError} `format` when neither manifest nor options name the package.
 * @category FHIR packages
 */
export function createFhirPackageIndex(manifest, resources, options = {}) {
  const kinds = resolveKinds(options.kinds);
  const definitions = [];
  for (const resource of resources) {
    const definition = summarizeStructureDefinition(resource, {
      kinds,
      descriptionLength: options.descriptionLength
    });
    if (definition) definitions.push(definition);
  }
  return buildIndex(manifest, definitions, { ...options, kinds });
}

/**
 * Assemble a package index from a manifest and already summarised
 * definitions. Internal; shared with the Node helpers.
 *
 * @param {object} manifest - Parsed `package.json`.
 * @param {FhirDefinition[]} definitions - Summarised definitions.
 * @param {{ kinds: FhirCatalogKind[], name?: string, version?: string }} options - Kinds and fallbacks.
 * @returns {FhirPackageIndex} The index.
 */
export function buildIndex(manifest, definitions, options) {
  const name = text(manifest?.name) || text(options.name);
  const version = text(manifest?.version) || text(options.version);
  if (!name || !version) {
    throw new FhirPackageError('The FHIR package does not state its name and version.', { kind: 'format' });
  }
  let fhirVersion = getPackageFhirVersion({ ...manifest, name });
  if (!fhirVersion) {
    // Last resort: the version most definitions were written for.
    const votes = new Map();
    for (const { fhirVersion: voted } of definitions) {
      if (voted) votes.set(voted, (votes.get(voted) || 0) + 1);
    }
    if (votes.size) fhirVersion = [...votes].sort((a, b) => b[1] - a[1])[0][0];
  }
  for (const definition of definitions) {
    if (definition.fhirVersion === fhirVersion) delete definition.fhirVersion;
  }

  /** @type {FhirPackageIndex} */
  const index = { formatVersion: 1, name, version, fhirVersion };
  const title = text(manifest?.title);
  if (title) index.title = title;
  const canonical = text(manifest?.canonical);
  if (canonical) index.canonical = canonical;
  if (manifest?.dependencies && typeof manifest.dependencies === 'object') {
    const dependencies = Object.fromEntries(
      Object.entries(manifest.dependencies).filter(([, value]) => typeof value === 'string')
    );
    if (Object.keys(dependencies).length) index.dependencies = dependencies;
  }
  index.kinds = options.kinds;
  index.definitions = sortDefinitions(definitions);
  return index;
}

/**
 * Read a FHIR package archive (`.tgz`) into a {@link FhirPackageIndex}.
 *
 * The archive is unpacked in memory with `DecompressionStream` and a small
 * tar reader; nothing is written to disk and nothing from the package is
 * executed. Only `package/package.json` and the JSON files directly inside
 * `package/` are looked at. Every such file is checked for
 * `resourceType: "StructureDefinition"`, so the result does not depend on the
 * file naming convention or on `package/.index.json` (which real packages
 * ship empty or without `derivation`, and which is therefore not used).
 *
 * @param {ArchiveSource} source - The archive: a `Response`, a byte stream, a `Blob`/`File`, an `ArrayBuffer` or a `Uint8Array`.
 * @param {object} [options] - Options.
 * @param {FhirCatalogKind[]} [options.kinds] - Kinds to keep; all three when omitted.
 * @param {string} [options.name] - Package name to use when `package.json` has none.
 * @param {string} [options.version] - Package version to use when `package.json` has none.
 * @param {number} [options.descriptionLength] - Maximum description length.
 * @param {number} [options.maxBytes] - Archive size guard; see {@link DEFAULT_PACKAGE_LIMITS}.
 * @param {number} [options.maxUnpackedBytes] - Unpacked size guard.
 * @param {number} [options.maxFileBytes] - Size guard for one file.
 * @param {AbortSignal} [options.signal] - Cancels reading.
 * @returns {Promise<FhirPackageIndex>} The package index.
 * @throws {FhirPackageError} `format`, `too-large`, `aborted` or `unsupported`.
 * @example
 * ```js
 * // A package file the user picked in an <input type="file">
 * const index = await readFhirPackageArchive(file, { kinds: ['profile'] });
 * catalog.addPackage(index);
 * ```
 * @category FHIR packages
 */
export async function readFhirPackageArchive(source, options = {}) {
  const kinds = resolveKinds(options.kinds);
  let manifest;
  let packageFiles = 0;
  const definitions = [];

  await readTarArchive(source, {
    maxBytes: options.maxBytes ?? DEFAULT_PACKAGE_LIMITS.maxBytes,
    maxUnpackedBytes: options.maxUnpackedBytes ?? DEFAULT_PACKAGE_LIMITS.maxUnpackedBytes,
    maxFileBytes: options.maxFileBytes ?? DEFAULT_PACKAGE_LIMITS.maxFileBytes,
    signal: options.signal,
    accept(name) {
      if (name.startsWith('package/')) packageFiles += 1;
      return PACKAGE_FILE.test(name) && name !== 'package/.index.json';
    },
    onFile(name, bytes) {
      if (name === 'package/package.json') {
        try {
          manifest = JSON.parse(decoder.decode(bytes));
        } catch (cause) {
          throw new FhirPackageError('The package.json of the FHIR package is not valid JSON.', { kind: 'format', cause });
        }
        return;
      }
      if (sniffStructureDefinition(bytes) === false) return;
      let resource;
      try {
        resource = JSON.parse(decoder.decode(bytes));
      } catch {
        return; // a damaged resource file does not invalidate the package
      }
      // Summarise at once so that the snapshot can be garbage-collected.
      const definition = summarizeStructureDefinition(resource, {
        kinds,
        descriptionLength: options.descriptionLength
      });
      if (definition) definitions.push(definition);
    }
  });

  if (!packageFiles) {
    throw new FhirPackageError('The archive has no "package" folder; it is not a FHIR package.', { kind: 'format' });
  }
  return buildIndex(manifest || {}, definitions, { ...options, kinds });
}

/**
 * Test whether a value has the shape of a {@link FhirPackageIndex}.
 *
 * @param {unknown} value - Value to test.
 * @returns {boolean} `true` for a package index of a supported format version.
 * @category FHIR packages
 */
export function isFhirPackageIndex(value) {
  const index = /** @type {any} */ (value);
  return Boolean(index)
    && index.formatVersion === 1
    && typeof index.name === 'string'
    && typeof index.version === 'string'
    && Array.isArray(index.definitions);
}
