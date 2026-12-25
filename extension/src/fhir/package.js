/**
 * The compact index of a FHIR package: building it from an archive or from
 * parsed resources, and checking one that comes from elsewhere.
 *
 * @module fhir/package
 */

import { CATALOG_KINDS, isKindSelection } from '../core/kinds.js';
import { FhirPackageError } from './FhirPackageError.js';
import { readTarArchive } from './tar.js';
import { sortDefinitions, summarizeStructureDefinition } from './definitions.js';
import { SCANNED_RESOURCE_TYPES, StructureCollector } from './structures.js';
import { isSupportedFhirVersion, normalizeFhirVersion, readCorePackageVersion } from './versions.js';

/** @typedef {import('./definitions.js').FhirDefinition} FhirDefinition */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */
/** @typedef {import('./structures.js').FhirTypeStructure} FhirTypeStructure */
/** @typedef {import('./structures.js').FhirValueSetCodes} FhirValueSetCodes */
/** @typedef {import('./tar.js').ArchiveSource} ArchiveSource */

/**
 * Version of the index format. An index of another version is rejected: it
 * lacks facts this version reads, or holds them in another form.
 *
 * - `1` — definitions only.
 * - `2` — adds `structures` and `valueSets`.
 *
 * @type {2}
 * @category FHIR packages
 */
export const FHIR_PACKAGE_INDEX_FORMAT = 2;

/**
 * The compact, JSON-serialisable content of one FHIR package: its identity,
 * the resource types, profiles and extensions it defines, and the structure of
 * its types. This is what {@link loadFhirPackage} returns, what a package cache
 * and the build-time tools store, and what a catalog accepts in `addPackage()`.
 *
 * @typedef {object} FhirPackageIndex - Compact index of a FHIR package.
 * @property {2} formatVersion - Version of this format, see {@link FHIR_PACKAGE_INDEX_FORMAT}.
 * @property {string} name - Package name, for example `hl7.fhir.r4.core`.
 * @property {string} version - Package version.
 * @property {string} fhirVersion - FHIR version the package is written for; empty when unknown.
 * @property {string} [title] - Package title.
 * @property {string} [canonical] - Canonical base URL of the package.
 * @property {string} [license] - The licence the `package.json` of the package declares, as written
 *   there (usually an SPDX identifier such as `CC0-1.0`); empty when it declares none. Absent in an
 *   index created before the licence was recorded.
 * @property {Record<string, string>} [dependencies] - Package dependencies as declared.
 * @property {ReadonlyArray<FhirCatalogKind>} kinds - Definition kinds that were read; other kinds are absent, not empty.
 * @property {ReadonlyArray<FhirDefinition>} definitions - The definitions, sorted by URL.
 * @property {ReadonlyArray<FhirTypeStructure>} structures - The structure of every resource type and
 *   complex data type the package defines, sorted by name; empty for a package of profiles. Read it
 *   through {@link createFhirReleaseFacts}.
 * @property {ReadonlyArray<FhirValueSetCodes>} valueSets - The codes of the value sets `code`
 *   elements of these types are bound to, as far as the package enumerates them.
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

const PACKAGE_FILE = /^package\/[^/]+\.json$/i;
const SNIFF_BYTES = 2048;
/** Longest licence declaration that is kept; an SPDX expression is far shorter. */
const MAX_LICENSE_LENGTH = 200;
const decoder = new TextDecoder();

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function resolveKinds(kinds) {
  if (kinds === undefined) return [...CATALOG_KINDS];
  if (!isKindSelection(kinds)) {
    throw new FhirPackageError(`kinds must be a non-empty array of ${CATALOG_KINDS.join(', ')}.`, { kind: 'argument' });
  }
  return CATALOG_KINDS.filter(kind => kinds.includes(kind));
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

/**
 * Test from the head of a resource file whether the scanner has to read it.
 *
 * @param {string} head - The first characters of a JSON file.
 * @returns {boolean} `false` for a resource of a type the scanner ignores.
 */
export function isScannedFile(head) {
  const type = sniffResourceType(head);
  return type === undefined || SCANNED_RESOURCE_TYPES.includes(type);
}

/**
 * Derive the FHIR version of a package from its `package.json`: `fhirVersions`
 * (or the older `fhir-version-list`), else that of the package itself when it
 * is a core package, else that of a core package it depends on.
 *
 * The version of a core package is the FHIR version it defines, also for a
 * release other than R4, R4B and R5: `hl7.fhir.r3.core` 3.0.2 gives `3.0.2`.
 * When its version does not say it (`latest`, `3.0.x`), the FHIR version is not
 * known.
 *
 * @param {object} manifest - Parsed `package.json` of a FHIR package.
 * @returns {string} The FHIR version, or an empty string when undeterminable.
 * @category FHIR packages
 */
export function getPackageFhirVersion(manifest) {
  const listed = manifest?.fhirVersions ?? manifest?.['fhir-version-list'];
  const first = Array.isArray(listed) ? listed.find(value => normalizeFhirVersion(value)) : undefined;
  if (first) return /** @type {string} */ (normalizeFhirVersion(first));
  const own = readCorePackageVersion(manifest?.name, manifest?.version);
  if (own) return own;
  const dependencies = manifest?.dependencies && typeof manifest.dependencies === 'object' ? manifest.dependencies : {};
  const versions = /** @type {string[]} */ (Object.entries(dependencies)
    .map(([name, version]) => readCorePackageVersion(name, version)).filter(Boolean));
  // Of several core packages, one of a supported release speaks for the package.
  return versions.find(isSupportedFhirVersion) ?? versions[0] ?? '';
}

/**
 * Build a package index from a `package.json` and parsed resources. Use this
 * when the files are already at hand. StructureDefinitions, ValueSets and
 * CodeSystems are read; other resources are ignored.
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
  const scanner = createPackageScanner(options);
  for (const resource of resources) scanner.add(resource);
  return scanner.finish(manifest);
}

/**
 * The scan of one package. The archive reader, the directory reader and
 * {@link createFhirPackageIndex} hand it the parsed resources one by one; only
 * reduced forms are kept, so a snapshot can be garbage-collected at once.
 *
 * @param {object} [options] - Options.
 * @param {FhirCatalogKind[]} [options.kinds] - Kinds to keep; all three when omitted.
 * @param {number} [options.descriptionLength] - Maximum description length.
 * @param {string} [options.name] - Package name to use when the manifest has none.
 * @param {string} [options.version] - Package version to use when the manifest has none.
 * @returns {{ add: (resource: object) => void, finish: (manifest: object) => FhirPackageIndex }} The scan.
 */
export function createPackageScanner(options = {}) {
  const kinds = resolveKinds(options.kinds);
  /** @type {FhirDefinition[]} */
  const definitions = [];
  const structures = new StructureCollector();
  return {
    add(resource) {
      const definition = summarizeStructureDefinition(resource, { kinds, descriptionLength: options.descriptionLength });
      if (definition) definitions.push(definition);
      structures.add(resource);
    },
    finish: manifest => buildIndex(manifest, definitions, structures.finish(), { ...options, kinds })
  };
}

/** Assemble the index from a manifest and what the scan kept. */
function buildIndex(manifest, definitions, { structures, valueSets }, options) {
  const name = text(manifest?.name) || text(options.name);
  const version = text(manifest?.version) || text(options.version);
  if (!name || !version) {
    throw new FhirPackageError('The FHIR package does not state its name and version.', { kind: 'format' });
  }
  let fhirVersion = getPackageFhirVersion({ ...manifest, name, version });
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

  /** @type {any} */
  const index = { formatVersion: FHIR_PACKAGE_INDEX_FORMAT, name, version, fhirVersion };
  const title = text(manifest?.title);
  if (title) index.title = title;
  const canonical = text(manifest?.canonical);
  if (canonical) index.canonical = canonical;
  // Always stated, so that "declares none" differs from "not recorded".
  index.license = (text(manifest?.license) || '').slice(0, MAX_LICENSE_LENGTH);
  if (manifest?.dependencies && typeof manifest.dependencies === 'object') {
    const dependencies = Object.fromEntries(
      Object.entries(manifest.dependencies).filter(([, value]) => typeof value === 'string')
    );
    if (Object.keys(dependencies).length) index.dependencies = dependencies;
  }
  index.kinds = options.kinds;
  index.definitions = sortDefinitions(definitions);
  index.structures = structures;
  index.valueSets = valueSets;
  return freezePackageIndex(index);
}

/** Indexes known to be complete and deeply frozen: built or checked here. */
const checked = new WeakSet();

/**
 * Freeze an index and everything in it, so that catalogs can share it.
 *
 * @param {FhirPackageIndex} index - The index.
 * @returns {FhirPackageIndex} The same index.
 */
export function freezePackageIndex(index) {
  if (checked.has(index)) return index;
  const stack = [/** @type {any} */ (index)];
  while (stack.length) {
    const value = stack.pop();
    Object.freeze(value);
    for (const child of Object.values(value)) {
      if (child && typeof child === 'object') stack.push(child);
    }
  }
  checked.add(index);
  return index;
}

/**
 * Return a package index restricted to some kinds of definitions. The
 * structures stay: they are what the export needs, whatever is selectable.
 *
 * @param {FhirPackageIndex} index - The index.
 * @param {ReadonlyArray<FhirCatalogKind>} [kinds] - Kinds to keep; all when omitted.
 * @returns {FhirPackageIndex} The index itself when nothing is left out, otherwise a new one.
 */
export function selectKinds(index, kinds) {
  if (kinds === undefined) return index;
  const kept = resolveKinds(kinds);
  if (index.kinds.every(kind => kept.includes(kind))) return index;
  return freezePackageIndex({
    ...index,
    kinds: index.kinds.filter(kind => kept.includes(kind)),
    definitions: index.definitions.filter(definition => kept.includes(definition.kind))
  });
}

/**
 * Read a FHIR package archive (`.tgz`) into a {@link FhirPackageIndex}.
 *
 * The archive is unpacked in memory with `DecompressionStream` and a small
 * tar reader; nothing is written to disk and nothing from the package is
 * executed. Only `package/package.json` and the JSON files directly inside
 * `package/` are looked at. The `resourceType` of every such file decides
 * whether it is read, so the result does not depend on the file naming
 * convention or on `package/.index.json` (which real packages ship empty or
 * without `derivation`, and which is therefore not used).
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
  const scanner = createPackageScanner(options);
  let manifest;
  let packageFiles = 0;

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
      if (!isScannedFile(decoder.decode(bytes.subarray(0, SNIFF_BYTES)))) return;
      let resource;
      try {
        resource = JSON.parse(decoder.decode(bytes));
      } catch {
        return; // a damaged resource file does not invalidate the package
      }
      scanner.add(resource);
    }
  });

  if (!packageFiles) {
    throw new FhirPackageError('The archive has no "package" folder; it is not a FHIR package.', { kind: 'format' });
  }
  return scanner.finish(manifest || {});
}

const isText = value => typeof value === 'string';
const isTextList = value => Array.isArray(value) && value.every(isText);
const OPTIONAL_TEXTS = ['title', 'description', 'baseDefinition', 'fhirVersion', 'category', 'maturity', 'standardsStatus'];
const OPTIONAL_LISTS = ['workflowPatterns', 'contexts'];

function isDefinition(value) {
  return Boolean(value) && CATALOG_KINDS.includes(value.kind)
    && isText(value.name) && isText(value.type) && isText(value.url)
    && OPTIONAL_TEXTS.every(key => value[key] === undefined || isText(value[key]))
    && OPTIONAL_LISTS.every(key => value[key] === undefined || isTextList(value[key]));
}

function isRow(value) {
  return Array.isArray(value) && isText(value[0])
    && (isText(value[1]) || (Array.isArray(value[1]) && value[1].every(type => isText(type) || (isTextList(type) && type.length > 0))))
    && value.slice(2).every(isText);
}

function isStructure(value) {
  return Boolean(value) && isText(value.type) && Array.isArray(value.elements) && value.elements.every(isRow);
}

function isValueSet(value) {
  return Boolean(value) && isText(value.url) && Array.isArray(value.systems)
    && value.systems.every(entry => Array.isArray(entry) && isText(entry[0]) && isTextList(entry[1]));
}

/**
 * What is wrong with a value that should be a package index, or `undefined`.
 * An index can come from a file, a cache or another version of this package,
 * so everything the catalog relies on is looked at.
 */
function findProblem(value) {
  const index = /** @type {any} */ (value);
  if (!index || typeof index !== 'object' || !isText(index.name) || !index.name || !isText(index.version) || !index.version) {
    return 'A FHIR package index was expected, as loadFhirPackage(), the fdh-fhir-index command and the Vite plugin create it.';
  }
  const label = `The index of ${index.name}@${index.version}`;
  if (index.formatVersion !== FHIR_PACKAGE_INDEX_FORMAT) {
    return `${label} has format ${index.formatVersion ?? 'unknown'}; this version of the extension reads format ${FHIR_PACKAGE_INDEX_FORMAT}. `
      + 'Create the index again with the fdh-fhir-index command or the Vite plugin of the installed version.';
  }
  if (!isText(index.fhirVersion) || !isTextList(index.kinds)
    || (index.license !== undefined && !isText(index.license))
    || !Array.isArray(index.definitions) || !index.definitions.every(isDefinition)
    || !Array.isArray(index.structures) || !index.structures.every(isStructure)
    || !Array.isArray(index.valueSets) || !index.valueSets.every(isValueSet)) {
    return `${label} is damaged. Create it again.`;
  }
  return undefined;
}

/**
 * Test whether a value is a complete {@link FhirPackageIndex} of the format
 * this version reads.
 *
 * @param {unknown} value - Value to test.
 * @returns {boolean} `true` for a usable package index.
 * @category FHIR packages
 */
export function isFhirPackageIndex(value) {
  return checked.has(/** @type {any} */ (value)) || findProblem(value) === undefined;
}

/**
 * Reject a value that is not a usable package index, and say why — in
 * particular when it was created by an older version of the extension.
 *
 * @param {unknown} value - Value to test.
 * @returns {asserts value is FhirPackageIndex}
 * @throws {FhirPackageError} Of kind `format`.
 */
export function assertFhirPackageIndex(value) {
  if (checked.has(/** @type {any} */ (value))) return;
  const problem = findProblem(value);
  if (!problem) return;
  const index = /** @type {any} */ (value);
  throw new FhirPackageError(problem, {
    kind: 'format',
    packageName: isText(index?.name) ? index.name : undefined,
    packageVersion: isText(index?.version) ? index.version : undefined
  });
}
