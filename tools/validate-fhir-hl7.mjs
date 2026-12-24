#!/usr/bin/env node
/**
 * Validate FHIR XML with the HL7 FHIR validator: exported and published
 * resources, and the ConceptMaps that hold the mappings in BPMN files.
 *
 * SCOPE: beyond the XML schema (`tools/validate-fhir-xml.mjs`) the validator
 * checks the invariants of the specification, the extensions against their
 * definitions, and codes against the value sets that are in a FHIR package.
 * It runs without a terminology server, so the result does not depend on
 * tx.fhir.org: codes of other code systems are not checked. Profiles that a
 * mapping names are not loaded, and no instance of a mapped resource exists
 * here to be checked against one. A green result means "the validator reports
 * no error for these files", not "the mapping is right".
 *
 * The validator is not part of this repository. On first use the tool
 * downloads the release that `tools/lib/hl7-validator.mjs` pins (200 MB) into
 * a cache directory outside the working tree, and runs it only if its SHA-256
 * is the pinned one. The validator then downloads the FHIR packages it needs
 * from the FHIR package registry into the same directory. Because of the
 * downloads and of Java, this check is NOT part of `npm run verify`; run it
 * with `npm run check:fhir-hl7`. CI runs it after `verify` and keeps the
 * directory in a cache (`.github/workflows/validate.yml`).
 *
 * Usage:
 *   node tools/validate-fhir-hl7.mjs [--release r4|r4b|r5] [--offline] [file.xml|file.bpmn ...]
 *
 * Without files, validates what `validate-fhir-xml.mjs` validates: the golden
 * files `examples/export/*.xml` as R4, `examples/export/r4b/*.xml` as R4B and
 * `examples/export/r5/*.xml` as R5, and as R4 the FHIR resources published on
 * the documentation site and the ConceptMaps in `examples/valid/*.bpmn` and
 * `demo/src/examples/*.bpmn`. With files, validates them as `--release`
 * (default r4). The validator always gets the published resources of this
 * project as definitions, so it knows the extensions and the code system of
 * the BPMN element types.
 *
 * An error or a fatal issue fails a file, unless it is an accepted finding
 * (`ACCEPTED_FINDINGS` in `tools/lib/hl7-validator.mjs`, each with its
 * reason). Warnings are listed and do not fail.
 *
 * Environment:
 *   HL7_VALIDATOR_CACHE  cache directory (default: $XDG_CACHE_HOME or ~/.cache,
 *                        then bpmn-extension-fhir-mapping/hl7-validator)
 *
 * Exit codes: 0 no error; 1 at least one file with an error, a BPMN file
 * without ConceptMap, or an accepted finding that no longer occurs; 2 the
 * check could not run (no Java, no files, a validator file with another
 * SHA-256, nothing cached with --offline, a validator run without a result);
 * 3 the validator or, on the first run for a release, its FHIR packages could
 * not be downloaded, and everything that could be validated has no error.
 * Those files were not checked then, for a reason outside the repository: CI
 * reports 3 as a warning and fails on 1 and 2.
 *
 * Requires: java on PATH; network access on first use.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync,
  rmSync, writeFileSync
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { FHIR_NAMESPACE } from '../extension/src/concept-map/vocabulary.js';
import { ACCEPTED_FINDINGS, FHIR_VERSIONS, VALIDATOR, judge, readOutcomes, validatorArguments } from './lib/hl7-validator.mjs';
import { extractElement, readElements } from './lib/xml-elements.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Exit code when something could not be downloaded and nothing else is wrong. */
const NOT_LOADED = 3;
/** A run loads some thousand resources before it validates; this is far above what it takes. */
const RUN_TIMEOUT_MS = 20 * 60 * 1000;

function abort(message, code = 2) {
  console.error(`validate-fhir-hl7: ${message}`);
  process.exit(code);
}

function cacheRoot() {
  if (process.env.HL7_VALIDATOR_CACHE) return resolve(process.env.HL7_VALIDATOR_CACHE);
  const base = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(base, 'bpmn-extension-fhir-mapping', 'hl7-validator');
}

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/**
 * The validator file, downloaded when it is not in the cache. Nothing when the
 * download fails. A file with another digest than the pinned one is never
 * returned: a cached one aborts the check, a downloaded one is thrown away.
 */
async function ensureValidator(cache, offline) {
  const jar = join(cache, `validator_cli-${VALIDATOR.version}.jar`);
  if (existsSync(jar)) {
    const digest = await sha256(jar);
    if (digest !== VALIDATOR.sha256) {
      abort(`${jar} has the SHA-256 ${digest}, not the pinned ${VALIDATOR.sha256}. It was not run; remove it.`);
    }
    return jar;
  }
  if (offline) abort(`no cached validator ${VALIDATOR.version} in ${cache} and --offline is set.`);

  console.log(`validate-fhir-hl7: downloading ${VALIDATOR.url} (${Math.round(VALIDATOR.bytes / 1e6)} MB)`);
  mkdirSync(cache, { recursive: true });
  const partial = `${jar}.tmp-${process.pid}`;
  try {
    const response = await fetch(VALIDATOR.url, { redirect: 'follow' });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    let received = 0;
    const limit = new Transform({
      transform(chunk, _encoding, done) {
        received += chunk.length;
        done(received > VALIDATOR.bytes ? new Error('more bytes than the release has') : null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(partial));
    const digest = await sha256(partial);
    if (digest !== VALIDATOR.sha256) throw new Error(`SHA-256 ${digest} instead of the pinned ${VALIDATOR.sha256}`);
  } catch (error) {
    rmSync(partial, { force: true });
    console.error(`validate-fhir-hl7: download failed (${error.message}). Network access is needed on first use.`);
    return undefined;
  }
  renameSync(partial, jar);
  // An older release in the cache is of no use any more, and CI saves the whole directory.
  for (const name of readdirSync(cache)) {
    if (/^validator_cli-.*\.jar$/.test(name) && join(cache, name) !== jar) rmSync(join(cache, name), { force: true });
  }
  console.log(`validate-fhir-hl7: validator cached at ${jar}`);
  return jar;
}

/** The files of a directory of this repository. An empty list would be a check of nothing. */
function listFiles(directory, extension) {
  const path = join(repoRoot, directory);
  const names = existsSync(path) ? readdirSync(path).filter(name => name.endsWith(extension)).sort() : [];
  if (!names.length) abort(`no ${extension} files in ${directory}.`);
  return names.map(name => join(path, name));
}

/**
 * The FHIR documents of a file, each as a file the validator can read: an XML
 * file is one, a BPMN file has one for each ConceptMap, written to `scratch`.
 */
function readDocuments(file, scratch) {
  const label = relative(repoRoot, file);
  if (!file.endsWith('.bpmn')) return [ { label, path: file } ];
  const xml = readFileSync(file, 'utf8');
  return readElements(xml)
    .filter(({ name, namespace }) => name === 'ConceptMap' && namespace === FHIR_NAMESPACE)
    .map((element, index) => {
      const path = join(scratch, `${basename(file, '.bpmn')}.ConceptMap-${index + 1}.xml`);
      writeFileSync(path, extractElement(xml, element));
      return { label: `${label}, ConceptMap in line ${xml.slice(0, element.start).split('\n').length}`, path };
    });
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
if (!FHIR_VERSIONS[release]) abort(`unknown release "${release}"; expected r4, r4b or r5.`);

if (spawnSync('java', [ '-version' ], { stdio: 'ignore' }).status !== 0) {
  abort('java not found. The HL7 validator needs a Java runtime on PATH.');
}

const cache = cacheRoot();
const inside = relative(repoRoot, cache);
if (!inside.startsWith('..') && !isAbsolute(inside)) {
  abort(`the cache directory ${cache} is inside the repository; set HL7_VALIDATOR_CACHE to a directory outside it.`);
}

const ownFiles = !files.length;
/** What the files refer to: the extensions and the code system this project publishes. */
const published = [
  ...listFiles('docs-site/public/CodeSystem', '.json'),
  ...listFiles('docs-site/public/StructureDefinition', '.json')
];
const jobs = files.length
  ? [ { release, files, definitions: published } ]
  : [
    {
      release: 'r4',
      files: [
        ...listFiles('examples/export', '.xml'),
        ...listFiles('examples/valid', '.bpmn'),
        ...listFiles('demo/src/examples', '.bpmn')
      ],
      definitions: published
    },
    { release: 'r4b', files: listFiles('examples/export/r4b', '.xml'), definitions: published },
    { release: 'r5', files: listFiles('examples/export/r5', '.xml'), definitions: published },
    // In a run of their own: as definitions of the same run the validator would have each of them twice.
    {
      release: 'r4',
      files: [
        ...listFiles('docs-site/public/StructureDefinition', '.xml'),
        ...listFiles('docs-site/public/CodeSystem', '.xml')
      ],
      definitions: []
    }
  ];

const jar = await ensureValidator(cache, offline);
const home = join(cache, 'home');
mkdirSync(home, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), 'fhir-mapping-hl7-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));

let failed = 0;
let total = 0;
/** The releases that were not validated because something could not be downloaded. */
const missing = [];
/** The accepted findings that occurred. */
const seen = new Set();
/** The distinct warnings with the number of files they occur in. */
const warnings = new Map();

for (const job of jobs) {
  const name = job.release.toUpperCase();
  if (!jar) {
    if (!missing.includes(name)) missing.push(name);
    continue;
  }
  const documents = [];
  for (const file of job.files) {
    const found = readDocuments(file, scratch);
    if (!found.length) {
      failed += 1;
      console.log(`✖ ${relative(repoRoot, file)}\n    no ConceptMap in the namespace ${FHIR_NAMESPACE} found`);
    }
    documents.push(...found);
  }
  if (!documents.length) continue;

  // Written after the first run for a release that gave a result: from then on
  // the packages are in the cache, and a run without a result is not the network.
  const loaded = join(cache, `packages-${job.release}-${VALIDATOR.version}.ok`);
  const output = join(scratch, `result-${jobs.indexOf(job)}.json`);
  console.log(`validate-fhir-hl7: validating ${documents.length} document(s) as FHIR ${name} with the HL7 validator ${VALIDATOR.version}`);
  const run = spawnSync('java', validatorArguments({
    jar, home, release: job.release, files: documents.map(document => document.path), definitions: job.definitions, output
  }), { cwd: scratch, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: RUN_TIMEOUT_MS });

  // The exit code of the validator is not the result: the output file is.
  let outcomes;
  try {
    outcomes = readOutcomes(JSON.parse(readFileSync(output, 'utf8')));
  } catch (error) {
    const log = `${run.stdout ?? ''}${run.stderr ?? ''}`.split('\n').filter(line => line.trim() && !/^\s+at /.test(line));
    console.error(log.slice(-25).map(line => `    ${line}`).join('\n'));
    const reason = run.error?.message ?? (existsSync(output) ? error.message : 'it wrote no result');
    if (existsSync(loaded) || offline) abort(`the validator run for FHIR ${name} failed: ${reason}.`);
    console.error(`validate-fhir-hl7: the validator run for FHIR ${name} failed: ${reason}. It was the first run for this release with this cache, in which the validator downloads its FHIR packages.`);
    if (!missing.includes(name)) missing.push(name);
    continue;
  }
  writeFileSync(loaded, '');

  for (const { label, path } of documents) {
    total += 1;
    const issues = outcomes.get(path);
    if (!issues) abort(`the validator gave no result for ${label}.`);
    const result = judge(issues);
    result.accepted.forEach(({ finding }) => seen.add(finding));
    for (const text of new Set(result.warnings.map(issue => issue.text))) warnings.set(text, (warnings.get(text) ?? 0) + 1);
    const counts = `${result.warnings.length} warning(s), ${result.notes} note(s)`;
    if (result.errors.length) {
      failed += 1;
      console.log(`✖ ${label} — ${result.errors.length} error(s), ${counts}`);
      for (const issue of result.errors) {
        const where = [ issue.line && `line ${issue.line}`, issue.expression ].filter(Boolean).join(', ');
        console.log(`    ${issue.severity}: ${issue.text}${where && ` (${where})`}${issue.messageId ? ` [${issue.messageId}]` : ''}`);
      }
    } else {
      console.log(`✓ ${label} — ${counts}${result.accepted.length ? `, ${result.accepted.length} accepted error(s)` : ''}`);
    }
  }
}

console.log();
if (warnings.size) {
  console.log('validate-fhir-hl7: warnings (they do not fail the check), with the number of documents:');
  for (const [ text, count ] of warnings) console.log(`    ${count} × ${text}`);
}
for (const finding of seen) {
  console.log(`validate-fhir-hl7: accepted error: ${finding.text}\n    Reason: ${finding.reason}.`);
}
// Only a run over the repository's own files of every release shows that a finding is gone.
if (ownFiles && !missing.length) {
  for (const finding of ACCEPTED_FINDINGS.filter(entry => !seen.has(entry))) {
    failed += 1;
    console.log(`✖ the accepted finding "${finding.text}" did not occur; remove it from ACCEPTED_FINDINGS in tools/lib/hl7-validator.mjs.`);
  }
}

// An error counts before a failed download: exit code 3 is only a warning in CI.
const notValidated = missing.length
  ? `not validated: FHIR ${missing.join(', ')}, the validator or its FHIR packages could not be downloaded.`
  : '';
if (failed) {
  console.log(`validate-fhir-hl7: ${failed} problem(s) in ${total} document(s).${notValidated && ` Also ${notValidated}`}`);
  process.exit(1);
}
if (missing.length) {
  console.error(`validate-fhir-hl7: ${notValidated} ${total} other document(s) have no error.`);
  process.exit(NOT_LOADED);
}
console.log(`validate-fhir-hl7: OK — the HL7 validator ${VALIDATOR.version} reports no error for ${total} document(s) (without a terminology server and without profiles of other packages).`);
