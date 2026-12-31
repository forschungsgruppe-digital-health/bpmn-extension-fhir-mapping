/**
 * Build-time helpers for Node.js (`…/fhir/node`): turning FHIR packages into
 * compact package indexes for `createFhirCatalog({ indexes })`, so that the
 * browser does not have to contact a registry.
 *
 * Packages come from two places:
 *
 * - **Installed packages.** FHIR packages are npm packages, so an application
 *   can pin one as a dependency
 *   (`"de.basisprofil.r4": "https://packages.simplifier.net/de.basisprofil.r4/1.5.0"`).
 *   Everything found in `node_modules` is scanned.
 * - **Packages fetched at build time.** Packages named with a version are
 *   fetched from a registry and kept, as compact indexes, in a local cache directory.
 *
 * The `fdh-fhir-index` command and the Vite plugin (`…/vite`) are built on
 * this module.
 *
 * This module imports `node:fs` and must not be bundled for the browser.
 * Package content is treated as data: only JSON is parsed.
 *
 * @module fhir/node
 */

import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isFhirPackageError } from './FhirPackageError.js';
import { createPackageScanner, isScannedFile, selectKinds } from './package.js';
import { readPackageReference } from './package-reference.js';
import { DEFAULT_FHIR_REGISTRY, loadFhirPackage } from './registry.js';
import { getFhirVersionOfCorePackage } from './versions.js';

// Imported, not passed on: the declaration file of this entry point does not export them.
/** @import { FhirPackageCache } from '../core/types.js' */
/** @import { FhirPackageIndex } from './package.js' */
/** @import { FhirCatalogKind } from './definitions.js' */

/**
 * Where to look for installed FHIR packages, and for which.
 *
 * @typedef {import('./node.d.ts').FhirPackageDiscoveryOptions} FhirPackageDiscoveryOptions
 */

/**
 * What to keep when a package directory is indexed.
 *
 * @typedef {import('./node.d.ts').FhirPackageDirectoryOptions} FhirPackageDirectoryOptions
 */

/**
 * Options of `loadFhirPackageIndexes()`.
 *
 * @typedef {import('./node.d.ts').LoadFhirPackageIndexesOptions} LoadFhirPackageIndexesOptions
 */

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
/** How often a failed download is repeated at build time. */
const DEFAULT_RETRIES = 3;
/** Time limit for fetching one package at build time, in milliseconds. */
const DEFAULT_TIMEOUT = 300000;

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
 * Read an unpacked FHIR package from a directory into a package index. The
 * `resourceType` of every JSON file directly in the folder decides whether it
 * is read; sub-folders (examples, schemas) are ignored.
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

  const scanner = createPackageScanner(options);
  for (const fileName of readdirSync(content).sort()) {
    if (!fileName.endsWith('.json') || fileName === 'package.json' || fileName === '.index.json') continue;
    const file = join(content, fileName);
    if (!statSync(file).isFile() || !isScannedFile(readHead(file))) continue;
    const resource = readJson(file);
    if (resource) scanner.add(resource);
  }
  return scanner.finish(manifest);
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

/**
 * A package cache that keeps every index as a JSON file in a directory.
 *
 * @param {string} directory - The directory; created when the first index is stored.
 * @returns {FhirPackageCache} The cache.
 * @category FHIR packages
 */
export function createFilePackageCache(directory) {
  // A readable name, made unique by a hash of the whole key.
  const fileOf = key => {
    const label = key.split('|').slice(-2).join('@').replace(/[^A-Za-z0-9@._-]/g, '_');
    return join(directory, `${label}-${createHash('sha256').update(key).digest('hex').slice(0, 12)}.json`);
  };
  return {
    async get(key) {
      try {
        return JSON.parse(await readFile(fileOf(key), 'utf8'));
      } catch {
        return undefined; // not there, or damaged
      }
    },
    async set(key, index) {
      const file = fileOf(key);
      await mkdir(directory, { recursive: true });
      // Written aside and renamed, so that a parallel build never reads half a file.
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(index));
        await rename(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  };
}

function parseFetchReference(reference) {
  const { name, version } = readPackageReference(String(reference));
  if (!version) {
    throw new Error(`"${reference}" does not say which package to fetch; expected name@version, for example hl7.fhir.r4.core@4.0.1.`);
  }
  return { name, version };
}

function describeFailure({ name, version }, registry, retries, error) {
  const hint = {
    'not-found': 'Check the package name and the version.',
    network: 'Check the network and proxy settings, use another registry, or install the package with npm.',
    timeout: 'Check the network, use another registry, or install the package with npm.',
    integrity: 'Try again; if it stays, the registry serves another file than it describes.'
  }[error?.kind] || '';
  const attempts = isFhirPackageError(error, 'network') || isFhirPackageError(error, 'http') && error.status >= 500
    ? ` (${retries + 1} attempts)`
    : '';
  return `Could not fetch the FHIR package ${name}@${version} from ${registry}${attempts}: ${error?.message || error} ${hint}`.trim();
}

/**
 * Index the installed FHIR packages of a project and fetch further ones from a
 * registry.
 *
 * Without `fetchPackages` nothing is requested. A package to fetch that is
 * installed in exactly that version is read from disk; an installed package of
 * another version gives way to the fetched one.
 *
 * @param {object} [options] - Options.
 * @param {string} [options.root] - Project root; the current working directory when omitted.
 * @param {string[]} [options.packages] - Restrict the installed packages to these names;
 *   `[]` for none. Every installed FHIR package when omitted.
 * @param {string[]} [options.exclude] - Names of installed packages to leave out.
 * @param {string[]} [options.fetchPackages] - Packages to fetch, as `name@version`.
 * @param {string} [options.registry] - Registry base URL; `https://packages2.fhir.org/packages` when omitted.
 * @param {string} [options.cacheDirectory] - Where fetched indexes are kept;
 *   `node_modules/.cache/fdh-fhir-packages` when omitted. With an own `fetch`, nothing is kept
 *   unless a directory is given.
 * @param {typeof fetch} [options.fetch] - Fetch implementation, for example one that signs in to a private registry.
 * @param {number} [options.retries] - How often to repeat a failed download. Default 3.
 * @param {number} [options.timeout] - Time limit for one package in milliseconds. Default 300000.
 * @param {FhirCatalogKind[]} [options.kinds] - Kinds to keep; all three when omitted.
 * @returns {Promise<FhirPackageIndex[]>} One index per package, sorted by package name.
 * @throws {Error} When a package is missing or cannot be fetched; the message says what to do.
 * @example
 * ```js
 * import { loadFhirPackageIndexes } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir/node';
 *
 * const indexes = await loadFhirPackageIndexes({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] });
 * ```
 * @category FHIR packages
 */
export async function loadFhirPackageIndexes(options = {}) {
  const {
    root = process.cwd(), packages, exclude, fetchPackages = [], registry = DEFAULT_FHIR_REGISTRY,
    fetch: fetchImpl, retries = DEFAULT_RETRIES, timeout = DEFAULT_TIMEOUT, kinds
  } = options;
  const wanted = fetchPackages.map(parseFetchReference);
  const cacheDirectory = options.cacheDirectory
    || (fetchImpl ? undefined : join(listNodeModules(root).find(existsSync) || join(resolve(root), 'node_modules'), '.cache', 'fdh-fhir-packages'));
  const cache = cacheDirectory ? createFilePackageCache(resolve(root, cacheDirectory)) : false;

  const installed = discoverFhirPackages({ root, packages, exclude });
  const found = wanted.length ? discoverFhirPackages({ root }) : [];
  /** @type {Map<string, FhirPackageIndex>} */
  const indexes = new Map();
  for (const pkg of installed) {
    if (wanted.some(reference => reference.name === pkg.name)) continue;
    indexes.set(pkg.name, readFhirPackageDirectory(pkg.directory, { kinds }));
  }
  for (const reference of wanted) {
    const local = found.find(pkg => pkg.name === reference.name && pkg.version === reference.version);
    if (local) {
      indexes.set(reference.name, readFhirPackageDirectory(local.directory, { kinds }));
      continue;
    }
    try {
      const index = await loadFhirPackage({
        ...reference, registry, fetch: fetchImpl, cache, retries, signal: AbortSignal.timeout(timeout)
      });
      indexes.set(reference.name, selectKinds(index, kinds));
    } catch (cause) {
      throw new Error(describeFailure(reference, registry, retries, cause), { cause });
    }
  }
  return [...indexes.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Write a package index as an ES module with a default export. The content is
 * a JSON string that is parsed when the module is evaluated, which is faster
 * than an object literal of this size and works in every bundler.
 *
 * @param {FhirPackageIndex} index - The index.
 * @returns {string} Source text of the module.
 * @category FHIR packages
 */
export function toIndexModule(index) {
  return `export default JSON.parse(${JSON.stringify(JSON.stringify(index))});\n`;
}

/**
 * Write a module whose default export lists package indexes as references that
 * load each index on demand, see `FhirPackageIndexReference`.
 *
 * @param {ReadonlyArray<FhirPackageIndex>} indexes - The indexes.
 * @param {(index: FhirPackageIndex) => string} specifierOf - Module specifier of the module with an index.
 * @returns {string} Source text of the module.
 * @category FHIR packages
 */
export function toReferenceModule(indexes, specifierOf) {
  const references = indexes.map(index => '  { '
    + `name: ${JSON.stringify(index.name)}, version: ${JSON.stringify(index.version)}, fhirVersion: ${JSON.stringify(index.fhirVersion)}, `
    + `load: () => import(${JSON.stringify(specifierOf(index))}).then(module => module.default) }`);
  return `export default [\n${references.join(',\n')}\n];\n`;
}
