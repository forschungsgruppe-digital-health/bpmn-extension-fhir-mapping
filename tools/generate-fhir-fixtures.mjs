#!/usr/bin/env node
/**
 * Generates the test fixtures with the compact indexes of the FHIR core
 * packages (extension/test/fixtures/fhir/).
 *
 * The extension itself contains no FHIR content: it scans packages at runtime
 * or at build time. The tests run offline, so they need the result of that
 * scan for the core packages of R4, R4B and R5. The fixtures are test data
 * and are not published.
 *
 * Tarballs are downloaded once into a cache directory outside version control
 * (default: <repo>/.cache/fhir-packages, ignored by git; override with
 * --cache-dir or FHIR_PACKAGE_CACHE). Downloaded content is untrusted data:
 * the tool only parses JSON from it and never executes anything.
 *
 * Usage:
 *   node tools/generate-fhir-fixtures.mjs            write the fixtures
 *   node tools/generate-fhir-fixtures.mjs --check    exit 1 when the committed files differ
 *
 * Options:
 *   --cache-dir <dir>   tarball cache directory
 *   --registry <url>    registry to download from (default: the configured default registry)
 *   --offline           fail instead of downloading a missing tarball
 *
 * Run it after a change to the scanner or to the index format. `--check` needs
 * the tarballs (36 MB download on first use), so it is NOT part of
 * `npm run verify`; extension/test/fhir/core-packages.test.js checks the
 * committed files offline instead.
 *
 * FHIR specification content is published under CC0; see
 * extension/test/fixtures/fhir/README.md.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';
import {
  DEFAULT_FHIR_REGISTRY,
  FHIR_RELEASES,
  getFhirPackageUrl,
  readFhirPackageArchive
} from '../extension/src/fhir/index.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(repoRoot, 'extension', 'test', 'fixtures', 'fhir');

function parseArguments(argv) {
  const options = {
    check: false,
    offline: false,
    registry: DEFAULT_FHIR_REGISTRY,
    cacheDir: process.env.FHIR_PACKAGE_CACHE || join(repoRoot, '.cache', 'fhir-packages')
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--check') options.check = true;
    else if (argument === '--offline') options.offline = true;
    else if (argument === '--cache-dir' || argument === '--registry') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${argument}.`);
      if (argument === '--cache-dir') options.cacheDir = resolve(value);
      else options.registry = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

async function getTarball(name, version, { cacheDir, registry, offline }) {
  const file = join(cacheDir, `${name}-${version}.tgz`);
  if (existsSync(file)) return readFileSync(file);
  if (offline) throw new Error(`${file} is missing and --offline was given.`);
  const url = getFhirPackageUrl(name, version, registry);
  console.log(`  downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(`${file}.part`, bytes);
  renameSync(`${file}.part`, file);
  return bytes;
}

/** One definition, type or value set per line: stable, compact and reviewable in a diff. */
export function serializeIndex(index) {
  const { definitions, structures, valueSets, ...header } = index;
  const head = JSON.stringify(header, null, 1).replace(/\n\}$/, '');
  const lists = Object.entries({ definitions, structures, valueSets })
    .map(([name, items]) => ` "${name}": [\n${items.map(item => `  ${JSON.stringify(item)}`).join(',\n')}\n ]`);
  return `${head},\n${lists.join(',\n')}\n}\n`;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  let drift = 0;
  for (const { release, corePackage: name, fhirVersion: version } of FHIR_RELEASES) {
    console.log(`${release}: ${name}@${version}`);
    const tarball = await getTarball(name, version, options);
    const index = await readFhirPackageArchive(tarball, { name, version });
    if (index.name !== name || index.version !== version) {
      throw new Error(`The tarball contains ${index.name}@${index.version}, expected ${name}@${version}.`);
    }
    const fileName = `${name}-${version}.json`;
    const file = join(outDir, fileName);
    const next = serializeIndex(index);
    const counts = [
      ...index.kinds.map(kind => `${index.definitions.filter(definition => definition.kind === kind).length} ${kind}`),
      `${index.structures.length} types`,
      `${index.valueSets.length} value sets`
    ].join(', ');
    if (!options.check) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(file, next);
      console.log(`  wrote ${fileName} (${counts}, ${Buffer.byteLength(next)} bytes)`);
    } else if (existsSync(file) && readFileSync(file, 'utf8') === next) {
      console.log(`  ✔ ${fileName} (${counts})`);
    } else {
      drift += 1;
      console.log(`  ✖ ${fileName} differs from the generated index`);
    }
  }
  if (drift) {
    console.error(`\ngenerate-fhir-fixtures: ${drift} file(s) out of date. Run "npm run fhir:fixtures".`);
    process.exit(1);
  }
}

if (isMain(import.meta.url)) {
  main().catch(error => {
    console.error(`generate-fhir-fixtures: ${error.message}`);
    process.exit(1);
  });
}
