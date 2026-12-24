#!/usr/bin/env node
/**
 * Validate FHIR XML against the official FHIR XML schema: exported and
 * published resources, and the ConceptMaps that hold the mappings in BPMN files.
 *
 * SCOPE: the W3C schema checks structure, element order, cardinality and the
 * lexical form of primitives. It does NOT check FHIR invariants, terminology
 * bindings, profiles or extension definitions. A green result means "schema
 * valid", not "valid FHIR" — `tools/validate-fhir-hl7.mjs` runs the HL7 validator.
 *
 * The schema is not part of this repository. On first use the tool downloads
 * `fhir-all-xsd.zip` for the release from hl7.org into a cache directory
 * outside the working tree and unpacks it into a new, empty directory. The
 * archive is treated as data: nothing in it is executed, and xmllint runs with
 * `--nonet`. Because of the download, this check is NOT part of
 * `npm run verify`; run it with `npm run check:fhir-xml`. CI runs it after
 * `verify` and keeps the schema in a cache (`.github/workflows/validate.yml`).
 *
 * Usage:
 *   node tools/validate-fhir-xml.mjs [--release r4|r4b|r5] [--offline] [file.xml|file.bpmn ...]
 *
 * Without files, validates the golden files, `examples/export/*.xml` against
 * R4, `examples/export/r4b/*.xml` against R4B and `examples/export/r5/*.xml`
 * against R5, and against R4 the FHIR resources published on the documentation
 * site and the ConceptMaps in `examples/valid/*.bpmn` and
 * `demo/src/examples/*.bpmn`. With files, validates them against `--release`
 * (default r4).
 *
 * A stored ConceptMap has the form of R4 whatever FHIR version it points to
 * (ADR-0009). A BPMN file without one fails: it is an example of a mapping, so
 * finding none means that the mapping is not where it should be.
 *
 * Environment:
 *   FHIR_XSD_CACHE  cache directory (default: $XDG_CACHE_HOME or ~/.cache,
 *                   then bpmn-extension-fhir-mapping/fhir-xsd)
 *
 * Exit codes: 0 everything schema-valid; 1 at least one document invalid or a
 * BPMN file without ConceptMap; 2 the check could not run (xmllint or unzip
 * missing, no files, no cached schema with --offline, an archive that cannot
 * be unpacked); 3 a schema is not in the cache and could not be downloaded, and
 * every document that could be validated is schema-valid. The documents of
 * that release were not checked then, for a reason outside the repository: CI
 * reports 3 as a warning and fails on 1 and 2. An invalid document always
 * gives 1: the documents of the releases whose schema is at hand are validated
 * whether or not another schema is missing.
 *
 * Requires: xmllint (libxml2) and unzip on PATH; network access on first use.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FHIR_NAMESPACE } from '../extension/src/concept-map/vocabulary.js';
import { extractElement, readElements } from './lib/xml-elements.mjs';

const RELEASES = {
  r4: 'https://hl7.org/fhir/R4/fhir-all-xsd.zip',
  r4b: 'https://hl7.org/fhir/R4B/fhir-all-xsd.zip',
  r5: 'https://hl7.org/fhir/R5/fhir-all-xsd.zip'
};
const SCHEMA_FILE = 'fhir-single.xsd';
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Exit code when a schema is not in the cache and could not be downloaded, and nothing else is wrong. */
const NO_SCHEMA = 3;

function abort(message, code = 2) {
  console.error(`validate-fhir-xml: ${message}`);
  process.exit(code);
}

function hasCommand(command, args) {
  const result = spawnSync(command, args, { stdio: 'ignore' });
  return !result.error;
}

function cacheRoot() {
  if (process.env.FHIR_XSD_CACHE) return resolve(process.env.FHIR_XSD_CACHE);
  const base = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(base, 'bpmn-extension-fhir-mapping', 'fhir-xsd');
}

/** The schema file is at the top of the archive (R4, R5) or one directory down (R4B). */
function findSchema(directory) {
  if (!existsSync(directory)) return undefined;
  const candidates = [directory, ...readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => join(directory, entry.name))];
  return candidates.map(candidate => join(candidate, SCHEMA_FILE)).find(file => existsSync(file));
}

/**
 * The schema file of a release, downloaded when it is not in the cache.
 * Nothing when the download fails: the caller goes on with the other releases.
 */
async function ensureSchema(release, offline) {
  const releaseDir = join(cacheRoot(), release);
  const schemaDir = join(releaseDir, 'xsd');
  const schema = findSchema(schemaDir);
  if (schema) return schema;

  const inside = relative(repoRoot, releaseDir);
  if (!inside.startsWith('..') && !isAbsolute(inside)) {
    abort(`the cache directory ${releaseDir} is inside the repository; set FHIR_XSD_CACHE to a directory outside it.`);
  }
  if (offline) abort(`no cached schema for ${release} in ${schemaDir} and --offline is set.`);

  const url = RELEASES[release];
  console.log(`validate-fhir-xml: downloading ${url}`);
  let bytes;
  try {
    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    console.error(`validate-fhir-xml: download failed (${error.message}). Network access is needed on first use.`);
    return undefined;
  }
  if (bytes.length > MAX_ARCHIVE_BYTES || bytes.subarray(0, 2).toString('latin1') !== 'PK') {
    console.error(`validate-fhir-xml: unexpected download (${bytes.length} bytes); not a zip archive of the expected size.`);
    return undefined;
  }

  mkdirSync(releaseDir, { recursive: true });
  const archive = join(releaseDir, 'fhir-all-xsd.zip');
  writeFileSync(archive, bytes);

  // Unpack into a new, empty directory; move it into place only when complete.
  const staging = join(releaseDir, `xsd.tmp-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging);
  try {
    execFileSync('unzip', ['-q', archive, '-d', staging], { stdio: ['ignore', 'ignore', 'inherit'] });
  } catch {
    rmSync(staging, { recursive: true, force: true });
    abort('could not unpack the schema archive.');
  }
  if (!findSchema(staging)) {
    rmSync(staging, { recursive: true, force: true });
    abort(`the archive does not contain ${SCHEMA_FILE}.`);
  }
  rmSync(schemaDir, { recursive: true, force: true });
  renameSync(staging, schemaDir);
  console.log(`validate-fhir-xml: schema cached at ${schemaDir}`);
  return findSchema(schemaDir);
}

/** The files of a directory of this repository. An empty list would be a check of nothing. */
function listFiles(directory, extension) {
  const path = join(repoRoot, directory);
  const names = existsSync(path) ? readdirSync(path).filter(name => name.endsWith(extension)).sort() : [];
  if (!names.length) abort(`no ${extension} files in ${directory}.`);
  return names.map(name => join(path, name));
}

/** The FHIR documents of a file: an XML file is one, a BPMN file has one for each ConceptMap. */
function readDocuments(file) {
  const label = relative(repoRoot, file);
  if (!file.endsWith('.bpmn')) return [{ label, xml: readFileSync(file) }];
  const xml = readFileSync(file, 'utf8');
  return readElements(xml)
    .filter(({ name, namespace }) => name === 'ConceptMap' && namespace === FHIR_NAMESPACE)
    .map(element => ({
      label: `${label}, ConceptMap in line ${xml.slice(0, element.start).split('\n').length}`,
      xml: extractElement(xml, element)
    }));
}

const args = process.argv.slice(2);
const offline = args.includes('--offline');
let release = 'r4';
const files = [];
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--offline') continue;
  if (arg === '--release') {
    release = String(args[index + 1] || '').toLowerCase();
    index += 1;
  } else if (arg.startsWith('--')) {
    abort(`unknown option ${arg}`);
  } else {
    if (!existsSync(arg)) abort(`file not found: ${arg}`);
    files.push(resolve(arg));
  }
}
if (!RELEASES[release]) abort(`unknown release "${release}"; expected r4, r4b or r5.`);

if (!hasCommand('xmllint', ['--version'])) {
  abort('xmllint (libxml2) not found. Install it: apt-get install libxml2-utils / brew install libxml2.');
}
if (!hasCommand('unzip', ['-v'])) abort('unzip not found.');

const jobs = files.length
  ? [{ release, files }]
  : [
    {
      release: 'r4',
      files: [
        ...listFiles('examples/export', '.xml'),
        ...listFiles('docs-site/public/StructureDefinition', '.xml'),
        ...listFiles('docs-site/public/CodeSystem', '.xml'),
        ...listFiles('examples/valid', '.bpmn'),
        ...listFiles('demo/src/examples', '.bpmn')
      ]
    },
    { release: 'r4b', files: listFiles('examples/export/r4b', '.xml') },
    { release: 'r5', files: listFiles('examples/export/r5', '.xml') }
  ];

let failed = 0;
let total = 0;
/** The releases whose schema could not be downloaded. */
const missing = [];
for (const job of jobs) {
  const schema = await ensureSchema(job.release, offline);
  if (!schema) {
    missing.push(job.release.toUpperCase());
    continue;
  }
  console.log(`validate-fhir-xml: validating ${job.files.length} file(s) against FHIR ${job.release.toUpperCase()} ${SCHEMA_FILE}`);
  for (const file of job.files) {
    const documents = readDocuments(file);
    if (!documents.length) {
      failed += 1;
      console.log(`✖ ${relative(repoRoot, file)}\n    no ConceptMap in the namespace ${FHIR_NAMESPACE} found`);
    }
    for (const { label, xml } of documents) {
      total += 1;
      const result = spawnSync('xmllint', ['--noout', '--nonet', '--schema', schema, '-'], { input: xml, encoding: 'utf8' });
      if (result.status === 0) {
        console.log(`✓ ${label}`);
      } else {
        failed += 1;
        console.log(`✖ ${label}`);
        console.log(String(result.stderr || '').split('\n').filter(Boolean).slice(0, 12).map(line => `    ${line}`).join('\n'));
      }
    }
  }
}

console.log();
// An invalid document counts before a missing schema: exit code 3 is only a warning in CI.
const notValidated = missing.length
  ? `not validated: FHIR ${missing.join(', ')}, the schema is not in the cache and could not be downloaded.`
  : '';
if (failed) {
  console.log(`validate-fhir-xml: ${failed} problem(s) in ${total} document(s).${notValidated && ` Also ${notValidated}`}`);
  process.exit(1);
}
if (missing.length) {
  console.error(`validate-fhir-xml: ${notValidated} ${total} other document(s) are schema-valid.`);
  process.exit(NO_SCHEMA);
}
console.log(`validate-fhir-xml: OK — ${total} document(s) are schema-valid (structure only; not a full FHIR validation).`);
