/**
 * Build-time helpers for Node.js (`…/fhir/node`): turning FHIR packages that
 * are installed in `node_modules` (or unpacked anywhere on disk) into compact
 * package indexes for `createFhirCatalog({ indexes })`.
 *
 * FHIR packages are npm packages, so an application can pin an
 * implementation guide as a dependency
 * (`"de.basisprofil.r4": "https://packages.simplifier.net/de.basisprofil.r4/1.5.0"`)
 * and index it at build time instead of downloading it in the browser. The
 * `fdh-fhir-index` command and the Vite plugin (`…/vite`) are built on this
 * module.
 *
 * This module imports `node:fs` and must not be bundled for the browser.
 * Package content is treated as data: only JSON is parsed.
 *
 * @module fhir/node
 */

import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { summarizeStructureDefinition } from './definitions.js';
import { buildIndex, sniffResourceType } from './package.js';
import { getFhirVersionOfCorePackage } from './versions.js';

/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./definitions.js').FhirCatalogKind} FhirCatalogKind */

/**
 * A FHIR package found on disk.
 *
 * @typedef {object} DiscoveredFhirPackage - Result entry of {@link discoverFhirPackages}.
 * @property {string} name - Package name.
 * @property {string} version - Package version.
 * @property {string} directory - Absolute path of the folder that holds `package.json` and the resources.
 * @category FHIR packages
 */

const SNIFF_BYTES = 2048;
const ALL_KINDS = /** @type {FhirCatalogKind[]} */ (['resource', 'profile', 'extension']);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function readHead(file) {
  const descriptor = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(SNIFF_BYTES);
    return buffer.toString('utf8', 0, readSync(descriptor, buffer, 0, SNIFF_BYTES, 0));
  } finally {
    closeSync(descriptor);
  }
}

/** Resolve the folder with the resources: the directory itself or its `package/` subfolder (FHIR cache layout). */
function resolveContentDirectory(directory) {
  const nested = join(directory, 'package');
  return !existsSync(join(directory, 'package.json')) && existsSync(join(nested, 'package.json'))
    ? nested
    : directory;
}

/**
 * Test whether a `package.json` describes a FHIR package: it lists FHIR
 * versions (`fhirVersions` or `fhir-version-list`), declares a FHIR package
 * type, or is a FHIR core package.
 *
 * @param {object} manifest - Parsed `package.json`.
 * @returns {boolean} `true` for a FHIR package.
 * @category FHIR packages
 */
export function isFhirPackageManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || typeof manifest.name !== 'string') return false;
  return Array.isArray(manifest.fhirVersions)
    || Array.isArray(manifest['fhir-version-list'])
    || (typeof manifest.type === 'string' && /^(?:fhir\.|ig$|core$|conformance$)/i.test(manifest.type))
    || Boolean(getFhirVersionOfCorePackage(manifest.name));
}

/**
 * Read an unpacked FHIR package from a directory into a package index. Every
 * JSON file directly in the folder is checked for
 * `resourceType: "StructureDefinition"`; sub-folders (examples, schemas) are
 * ignored.
 *
 * @param {string} directory - Package folder: an installed package
 *   (`node_modules/<name>`) or a FHIR cache entry (`~/.fhir/packages/<name>#<version>`).
 * @param {object} [options] - Options.
 * @param {FhirCatalogKind[]} [options.kinds] - Kinds to keep; all three when omitted.
 * @param {number} [options.descriptionLength] - Maximum description length.
 * @returns {FhirPackageIndex} The package index.
 * @throws {Error} When the folder has no readable `package.json`.
 * @category FHIR packages
 */
export function readFhirPackageDirectory(directory, options = {}) {
  const content = resolveContentDirectory(resolve(directory));
  const manifest = readJson(join(content, 'package.json'));
  if (!manifest) throw new Error(`No readable package.json in ${content}.`);

  const kinds = ALL_KINDS.filter(kind => (options.kinds || ALL_KINDS).includes(kind));
  const definitions = [];
  for (const fileName of readdirSync(content).sort()) {
    if (!fileName.endsWith('.json') || fileName === 'package.json' || fileName === '.index.json') continue;
    const file = join(content, fileName);
    if (!statSync(file).isFile()) continue;
    const sniffed = sniffResourceType(readHead(file));
    if (sniffed !== undefined && sniffed !== 'StructureDefinition') continue;
    const resource = readJson(file);
    // Summarise at once so that the snapshot can be garbage-collected.
    const definition = resource && summarizeStructureDefinition(resource, {
      kinds,
      descriptionLength: options.descriptionLength
    });
    if (definition) definitions.push(definition);
  }
  return buildIndex(manifest, definitions, { kinds });
}

function listPackageDirectories(nodeModules) {
  const directories = [];
  let names;
  try {
    names = readdirSync(nodeModules);
  } catch {
    return directories;
  }
  for (const name of names.sort()) {
    if (name.startsWith('.')) continue;
    if (name.startsWith('@')) {
      let scoped = [];
      try {
        scoped = readdirSync(join(nodeModules, name));
      } catch {
        // not a directory
      }
      for (const child of scoped.sort()) directories.push(join(nodeModules, name, child));
    } else {
      directories.push(join(nodeModules, name));
    }
  }
  return directories;
}

/** The `node_modules` folders Node.js would search from a directory, nearest first. */
function listNodeModules(root) {
  const folders = [];
  for (let directory = resolve(root); ; directory = dirname(directory)) {
    folders.push(join(directory, 'node_modules'));
    if (dirname(directory) === directory) break;
  }
  return folders;
}

/**
 * Find the FHIR packages installed for a project: in its `node_modules`
 * folder and in the `node_modules` folders of its parent directories, where a
 * workspace hoists dependencies. The nearest installation of a package wins.
 *
 * @param {object} [options] - Options.
 * @param {string} [options.root] - Project root; the current working directory when omitted.
 * @param {string[]} [options.packages] - Restrict to these package names. A listed package that is not installed is an error.
 * @param {string[]} [options.exclude] - Package names to leave out.
 * @returns {DiscoveredFhirPackage[]} The packages, sorted by name.
 * @throws {Error} When a package listed in `packages` is missing or is not a FHIR package.
 * @category FHIR packages
 */
export function discoverFhirPackages({ root = process.cwd(), packages, exclude = [] } = {}) {
  const folders = listNodeModules(root);
  const found = [];
  for (const nodeModules of folders) {
    for (const directory of listPackageDirectories(nodeModules)) {
      const manifest = readJson(join(directory, 'package.json'));
      if (!isFhirPackageManifest(manifest) || typeof manifest.version !== 'string') continue;
      if (exclude.includes(manifest.name) || (packages && !packages.includes(manifest.name))) continue;
      if (found.some(pkg => pkg.name === manifest.name)) continue; // a nearer installation wins
      found.push({ name: manifest.name, version: manifest.version, directory });
    }
  }
  const missing = (packages || []).filter(name => !found.some(pkg => pkg.name === name));
  if (missing.length) {
    throw new Error(`FHIR package(s) not installed in ${folders[0]} or a parent node_modules folder: ${missing.join(', ')}.`);
  }
  return found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Discover the installed FHIR packages of a project and index them.
 *
 * @param {object} [options] - Options of {@link discoverFhirPackages} and {@link readFhirPackageDirectory}.
 * @param {string} [options.root] - Project root.
 * @param {string[]} [options.packages] - Restrict to these package names.
 * @param {string[]} [options.exclude] - Package names to leave out.
 * @param {FhirCatalogKind[]} [options.kinds] - Kinds to keep; all three when omitted.
 * @param {number} [options.descriptionLength] - Maximum description length.
 * @returns {FhirPackageIndex[]} One index per package, sorted by package name.
 * @example
 * ```js
 * import { buildFhirPackageIndexes } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir/node';
 *
 * const indexes = buildFhirPackageIndexes({ packages: ['de.basisprofil.r4'], kinds: ['profile'] });
 * ```
 * @category FHIR packages
 */
export function buildFhirPackageIndexes(options = {}) {
  return discoverFhirPackages(options).map(pkg => readFhirPackageDirectory(pkg.directory, options));
}
