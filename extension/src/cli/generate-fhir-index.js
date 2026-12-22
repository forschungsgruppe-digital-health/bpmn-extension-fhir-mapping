#!/usr/bin/env node
/**
 * `fdh-fhir-index` — index FHIR packages at build time.
 *
 * Scans the FHIR packages installed in `node_modules`, fetches further ones
 * from a registry when asked to, and writes their compact indexes for
 * `createFhirCatalog({ indexes })`: to one file, or to a directory with one
 * module per package that the application loads on demand.
 */

import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFhirPackageIndexes, toIndexModule, toReferenceModule } from '../fhir/node.js';

const KINDS = ['resource', 'profile', 'extension'];

const USAGE = `Usage:
  fdh-fhir-index --out <file> [options]
  fdh-fhir-index --out-dir <directory> [options]

Indexes FHIR packages (resource types, profiles, extensions and the structure
of the types) for createFhirCatalog({ indexes }). Packages installed in
node_modules are found automatically; --fetch adds packages from a registry.

Output:
  --out <file>               One file with all indexes; ".js"/".mjs" writes an ES module, anything else JSON
  --out-dir <directory>      index.js and one module per package, which is loaded only when it is needed

Packages:
  --root <directory>         Project root (default: current directory)
  --package <name>           Installed package to include (repeatable; default: every installed FHIR package)
  --exclude-package <name>   Installed package to leave out (repeatable)
  --fetch <name@version>     Package to fetch from the registry (repeatable)
  --kinds <list>             Comma-separated kinds: resource,profile,extension (default: all)

Registry (used with --fetch only):
  --registry <url>           Registry base URL (default: https://packages2.fhir.org/packages)
  --cache-dir <directory>    Where fetched indexes are kept (default: node_modules/.cache/fdh-fhir-packages)
  --retries <number>         How often to repeat a failed download (default: 3)

  --help                     Show this help
`;

/** Options that take a value, with the function that puts the value into the result. */
const OPTIONS = {
  '--out': (options, value) => { options.out = resolve(value); },
  '--out-dir': (options, value) => { options.outDir = resolve(value); },
  '--root': (options, value) => { options.root = resolve(value); },
  '--package': (options, value) => { options.packages.push(value); },
  '--exclude-package': (options, value) => { options.exclude.push(value); },
  '--fetch': (options, value) => { options.fetchPackages.push(value); },
  '--registry': (options, value) => { options.registry = value; },
  '--cache-dir': (options, value) => { options.cacheDirectory = resolve(value); },
  '--retries': (options, value) => {
    options.retries = Number(value);
    if (!/^\d+$/.test(value)) throw new Error('--retries expects a number.');
  },
  '--kinds': (options, value) => {
    options.kinds = value.split(',').map(kind => kind.trim()).filter(Boolean);
    if (!options.kinds.length || options.kinds.some(kind => !KINDS.includes(kind))) {
      throw new Error(`--kinds expects a comma-separated list of ${KINDS.join(', ')}.`);
    }
  }
};

/**
 * @typedef {object} FhirIndexArguments
 * @property {string} root - Project root.
 * @property {string} [out] - Output file.
 * @property {string} [outDir] - Output directory.
 * @property {string[]} packages - Installed packages to include; empty for all.
 * @property {string[]} exclude - Installed packages to leave out.
 * @property {string[]} fetchPackages - Packages to fetch, as `name@version`.
 * @property {string} [registry] - Registry base URL.
 * @property {string} [cacheDirectory] - Cache directory.
 * @property {number} [retries] - Number of retries.
 * @property {string[]} [kinds] - Kinds to keep.
 */

/**
 * Parse the command line of `fdh-fhir-index`.
 *
 * @param {string[]} argv - Arguments without `node` and the script name.
 * @returns {{ help: true } | FhirIndexArguments} The options.
 * @throws {Error} For an unknown option, a missing value or a missing output.
 */
export function parseArguments(argv) {
  /** @type {FhirIndexArguments} */
  const options = { root: process.cwd(), packages: [], exclude: [], fetchPackages: [] };
  for (let index = 0; index < argv.length; index += 2) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') return { help: true };
    const apply = Object.hasOwn(OPTIONS, argument) ? OPTIONS[argument] : undefined;
    if (!apply) throw new Error(`Unknown option: ${argument}\n\n${USAGE}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${argument}.\n\n${USAGE}`);
    apply(options, value);
  }
  if (!options.out && !options.outDir) throw new Error(`Missing --out or --out-dir.\n\n${USAGE}`);
  if (options.out && options.outDir) throw new Error('Use either --out or --out-dir.');
  return options;
}

/**
 * Serialise package indexes as JSON or as an ES module with a default export.
 *
 * @param {import('../fhir/package.js').FhirPackageIndex[]} indexes - The indexes.
 * @param {'json'|'esm'} format - Output format.
 * @returns {string} File content.
 */
export function serializeIndexes(indexes, format) {
  const json = JSON.stringify(indexes);
  return format === 'esm'
    ? `// Generated by fdh-fhir-index. Do not edit.\nexport default ${json};\n`
    : `${json}\n`;
}

/** Write `index.js` and one module per package; returns the path of `index.js`. */
function writeDirectory(directory, indexes) {
  const header = '// Generated by fdh-fhir-index. Do not edit.\n';
  const fileOf = index => `${index.name}-${index.version}.js`.replace(/[^A-Za-z0-9._-]/g, '_');
  mkdirSync(directory, { recursive: true });
  for (const index of indexes) writeFileSync(join(directory, fileOf(index)), header + toIndexModule(index));
  const entry = join(directory, 'index.js');
  writeFileSync(entry, header + toReferenceModule(indexes, index => `./${fileOf(index)}`));
  writeFileSync(join(directory, 'index.d.ts'), `${header}declare const indexes: Array<{
  name: string;
  version: string;
  fhirVersion: string;
  load(): Promise<any>;
}>;
export default indexes;
`);
  return entry;
}

/**
 * Run `fdh-fhir-index`.
 *
 * @param {string[]} argv - Arguments without `node` and the script name.
 * @param {{ log?: (message: string) => void, fetch?: typeof fetch }} [io] - Output sink and, for tests, a `fetch`.
 * @returns {Promise<number>} Number of indexed packages.
 */
export async function run(argv, { log = console.log, fetch: fetchImpl } = {}) {
  const options = parseArguments(argv);
  if ('help' in options) {
    log(USAGE);
    return 0;
  }
  const { out, outDir, packages, kinds, ...rest } = options;
  const indexes = await loadFhirPackageIndexes({
    ...rest,
    packages: packages.length ? packages : undefined,
    kinds: /** @type {any} */ (kinds),
    fetch: fetchImpl
  });
  let target = out;
  if (outDir) {
    target = writeDirectory(outDir, indexes);
  } else {
    mkdirSync(dirname(/** @type {string} */ (out)), { recursive: true });
    writeFileSync(/** @type {string} */ (out), serializeIndexes(indexes, /\.m?js$/.test(/** @type {string} */ (out)) ? 'esm' : 'json'));
  }
  for (const index of indexes) {
    log(`${index.name}@${index.version} (FHIR ${index.fhirVersion || 'unknown'}): ${index.definitions.length} definitions, ${index.structures.length} types`);
  }
  if (!indexes.length) {
    log(`Warning: no FHIR package is installed in the node_modules folders of ${options.root} or its parent directories.`);
  }
  log(`Wrote ${indexes.length} package index(es) to ${target}`);
  return indexes.length;
}

function isMain() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    await run(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
