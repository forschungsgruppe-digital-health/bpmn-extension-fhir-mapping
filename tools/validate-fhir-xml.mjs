#!/usr/bin/env node
/**
 * Validate exported FHIR XML against the official FHIR XML schema.
 *
 * SCOPE: the W3C schema checks structure, element order, cardinality and the
 * lexical form of primitives. It does NOT check FHIR invariants, terminology
 * bindings, profiles or extension definitions. A green result means "schema
 * valid", not "valid FHIR" — use the HL7 validator for that.
 *
 * The schema is not part of this repository. On first use the tool downloads
 * `fhir-all-xsd.zip` for the release from hl7.org into a cache directory
 * outside the working tree and unpacks it into a new, empty directory. The
 * archive is treated as data: nothing in it is executed, and xmllint runs with
 * `--nonet`. Because of the download, this check is NOT part of
 * `npm run verify`; run it with `npm run check:fhir-xml`.
 *
 * Usage:
 *   node tools/validate-fhir-xml.mjs [--release r4|r4b|r5] [--offline] [file.xml ...]
 *
 * Without files, validates the golden files, `examples/export/*.xml` against
 * R4 and `examples/export/r5/*.xml` against R5, and the FHIR resources
 * published on the documentation site against R4. With files, validates them
 * against `--release` (default r4).
 *
 * Environment:
 *   FHIR_XSD_CACHE  cache directory (default: $XDG_CACHE_HOME or ~/.cache,
 *                   then bpmn-extension-fhir-mapping/fhir-xsd)
 *
 * Exit codes: 0 all files schema-valid; 1 at least one file invalid;
 * 2 the check could not run (xmllint or unzip missing, download failed).
 *
 * Requires: xmllint (libxml2) and unzip on PATH; network access on first use.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RELEASES = {
  r4: 'https://hl7.org/fhir/R4/fhir-all-xsd.zip',
  r4b: 'https://hl7.org/fhir/R4B/fhir-all-xsd.zip',
  r5: 'https://hl7.org/fhir/R5/fhir-all-xsd.zip'
};
const SCHEMA_FILE = 'fhir-single.xsd';
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function abort(message) {
  console.error(`validate-fhir-xml: ${message}`);
  process.exit(2);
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
    abort(`download failed (${error.message}). Network access is needed on first use.`);
  }
  if (bytes.length > MAX_ARCHIVE_BYTES || bytes.subarray(0, 2).toString('latin1') !== 'PK') {
    abort(`unexpected download (${bytes.length} bytes); not a zip archive of the expected size.`);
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

function listXml(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter(name => name.endsWith('.xml'))
    .sort()
    .map(name => join(directory, name));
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
    files.push(resolve(arg));
  }
}
if (!RELEASES[release]) abort(`unknown release "${release}"; expected r4, r4b or r5.`);

if (!hasCommand('xmllint', ['--version'])) {
  abort('xmllint (libxml2) not found. Install it: apt-get install libxml2-utils / brew install libxml2.');
}
if (!hasCommand('unzip', ['-v'])) abort('unzip not found.');

const exportDir = join(repoRoot, 'examples', 'export');
const publicDir = join(repoRoot, 'docs-site', 'public');
const published = ['StructureDefinition', 'CodeSystem'].flatMap(type => listXml(join(publicDir, type)));
const jobs = files.length
  ? [{ release, files }]
  : [
    { release: 'r4', files: [...listXml(exportDir), ...published] },
    { release: 'r5', files: listXml(join(exportDir, 'r5')) }
  ].filter(job => job.files.length);

if (!jobs.length) {
  console.log('validate-fhir-xml: no XML files found — nothing to validate.');
  process.exit(0);
}

let failed = 0;
let total = 0;
for (const job of jobs) {
  const schema = await ensureSchema(job.release, offline);
  console.log(`validate-fhir-xml: validating ${job.files.length} file(s) against FHIR ${job.release.toUpperCase()} ${SCHEMA_FILE}`);
  for (const file of job.files) {
    total += 1;
    const result = spawnSync('xmllint', ['--noout', '--nonet', '--schema', schema, file], { encoding: 'utf8' });
    const label = relative(repoRoot, file);
    if (result.status === 0) {
      console.log(`✓ ${label}`);
    } else {
      failed += 1;
      console.log(`✖ ${label}`);
      console.log(String(result.stderr || '').split('\n').filter(Boolean).slice(0, 12).map(line => `    ${line}`).join('\n'));
    }
  }
}

console.log();
if (failed) {
  console.log(`validate-fhir-xml: ${failed} of ${total} file(s) are not schema-valid.`);
  process.exit(1);
}
console.log(`validate-fhir-xml: OK — ${total} file(s) are schema-valid (structure only; not a full FHIR validation).`);
