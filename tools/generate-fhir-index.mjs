#!/usr/bin/env node
/**
 * Generates the bundled offline indexes of the FHIR core packages
 * (extension/src/fhir/index-data/).
 *
 * For each FHIR release with a bundled index (R4 4.0.1, R4B 4.3.0, R5 5.0.0)
 * the tool takes the core package tarball, reads it with the package's own
 * loader (`readFhirPackageArchive`) and writes two compact JSON files:
 *
 *   <package>.json             resource types and profiles
 *   <package>.extensions.json  extension definitions (omitted when there are none)
 *
 * Tarballs are downloaded once into a cache directory outside version control
 * (default: <repo>/.cache/fhir-packages, ignored by git; override with
 * --cache-dir or FHIR_PACKAGE_CACHE). Downloaded content is untrusted data:
 * the tool only parses JSON from it and never executes anything.
 *
 * Usage:
 *   node tools/generate-fhir-index.mjs            regenerate the index files
 *   node tools/generate-fhir-index.mjs --check    exit 1 when the committed files differ
 *
 * Options:
 *   --cache-dir <dir>   tarball cache directory
 *   --registry <url>    registry to download from (default: the configured default registry)
 *   --offline           fail instead of downloading a missing tarball
 *
 * `--check` needs the tarballs (44 MB download on first use), so it is NOT part
 * of `npm run verify`. The offline consistency of the committed files is
 * covered by extension/test/fhir/bundled-index.test.js instead.
 *
 * FHIR specification content is published under CC0; see
 * extension/THIRD_PARTY_NOTICES.md.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_FHIR_REGISTRY,
  FHIR_RELEASES,
  getFhirPackageUrl,
  readFhirPackageArchive
} from '../extension/src/fhir/index.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(repoRoot, 'extension', 'src', 'fhir', 'index-data');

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

/** One definition per line: stable, compact and reviewable in a diff. */
export function serializeIndex(index) {
  const { definitions, ...header } = index;
  const head = JSON.stringify(header, null, 1).replace(/\n\}$/, '');
  const lines = definitions.map(definition => `  ${JSON.stringify(definition)}`);
  return `${head},\n "definitions": [\n${lines.join(',\n')}\n ]\n}\n`;
}

function split(index) {
  const pick = kinds => ({
    ...index,
    kinds,
    definitions: index.definitions.filter(definition => kinds.includes(definition.kind))
  });
  return { main: pick(['resource', 'profile']), extensions: pick(['extension']) };
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  let drift = 0;
  for (const release of FHIR_RELEASES) {
    const { corePackage: name, fhirVersion: version } = release;
    console.log(`${release.release}: ${name}@${version}`);
    const tarball = await getTarball(name, version, options);
    const index = await readFhirPackageArchive(tarball, { name, version });
    if (index.name !== name || index.version !== version) {
      throw new Error(`The tarball contains ${index.name}@${index.version}, expected ${name}@${version}.`);
    }
    const { main: mainIndex, extensions } = split(index);
    const outputs = [[`${name}.json`, mainIndex]];
    if (extensions.definitions.length) outputs.push([`${name}.extensions.json`, extensions]);

    for (const [fileName, content] of outputs) {
      const file = join(outDir, fileName);
      const next = serializeIndex(content);
      const counts = content.kinds
        .map(kind => `${content.definitions.filter(definition => definition.kind === kind).length} ${kind}`)
        .join(', ');
      if (options.check) {
        const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
        if (current !== next) {
          drift += 1;
          console.log(`  ✖ ${fileName} differs from the generated index`);
        } else {
          console.log(`  ✔ ${fileName} (${counts})`);
        }
      } else {
        mkdirSync(outDir, { recursive: true });
        writeFileSync(file, next);
        console.log(`  wrote ${fileName} (${counts}, ${Buffer.byteLength(next)} bytes)`);
      }
    }
  }
  if (drift) {
    console.error(`\ngenerate-fhir-index: ${drift} file(s) out of date. Run "npm run fhir:index".`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`generate-fhir-index: ${error.message}`);
    process.exit(1);
  });
}
