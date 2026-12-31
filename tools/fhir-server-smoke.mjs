#!/usr/bin/env node
/**
 * Manual smoke test of the FHIR export against a real FHIR server: store the
 * exported resources, read them back and compare, and search for them. NOT
 * part of `npm run verify` (it needs a running server); run it by hand:
 *
 *   node tools/fhir-server-smoke.mjs <base-url> [--transaction] [file.xml ...]
 *
 * THE SERVER IS WRITTEN TO: every resource is created or replaced under its
 * own id (`PUT <type>/<id>`), and nothing is deleted afterwards. Use a server
 * that holds nothing of value, for example a local container
 * (https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/export/#load-it-into-a-fhir-server).
 *
 * The FHIR version comes from the server (`metadata`). Without files, the
 * tool loads the golden files of that version: `examples/export/*.xml` for
 * 4.0, `examples/export/r4b/*.xml` and the exported ConceptMap for 4.3,
 * `examples/export/r5/*.xml` for 5.0. A ConceptMap always has the form of R4
 * (ADR-0009), so it is not among the files for 5.0.
 *
 * For each file:
 *   - a Bundle is first sent to the base URL as it is. The export writes the
 *     type `collection`, which a server does not process there; what the
 *     server answers is reported and does not count;
 *   - its resources are stored one by one, or with `--transaction` in one
 *     request, as the same Bundle with the type `transaction` and a `PUT` for
 *     every entry. Any other resource is stored as it is;
 *   - each stored resource is read back and compared with what was sent,
 *     element by element. `meta` is left out: it is the server's;
 *   - a resource with a canonical `url` is searched by it, and a ConceptMap
 *     also by the code of its first source element and of its first target.
 *
 * Exit codes: 0 everything was stored, came back unchanged and was found;
 * 1 a resource was refused, came back changed or was not found; 2 the test
 * could not run (no base URL, a file that does not exist, a server that does
 * not answer or has a FHIR version without golden files).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asTransaction, bundleResources, compareResources, conceptMapCodes, readResource } from './lib/fhir-server.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const XML = 'application/fhir+xml';
/** The golden files by the FHIR version a server states, as `major.minor`. */
const GOLDEN = {
  '4.0': [ 'examples/export' ],
  '4.3': [ 'examples/export/r4b', 'examples/export/referral-pathway.conceptmap.xml' ],
  '5.0': [ 'examples/export/r5' ]
};
/** How many lines of a difference are printed. */
const SHOWN = 8;

function abort(message) {
  console.error(`fhir-server-smoke: ${message}`);
  process.exit(2);
}

const args = process.argv.slice(2);
const transaction = args.includes('--transaction');
const unknown = args.find(arg => arg.startsWith('--') && arg !== '--transaction');
if (unknown) abort(`unknown option ${unknown}`);
const [ baseArgument, ...fileArguments ] = args.filter(arg => !arg.startsWith('--'));
if (!/^https?:\/\//.test(baseArgument ?? '')) {
  abort('give the base URL of the FHIR server, for example http://localhost:8080/fhir. The server is written to.');
}
const base = baseArgument.replace(/\/+$/, '');
for (const file of fileArguments) if (!existsSync(file)) abort(`file not found: ${file}`);

/** A request; the answer with its text. A server that does not answer ends the test. */
async function request(path, { method = 'GET', body } = {}) {
  const url = path ? `${base}/${path}` : base;
  try {
    const response = await fetch(url, {
      method, body, headers: { Accept: XML, ...(body ? { 'Content-Type': XML } : {}) }
    });
    return { status: response.status, ok: response.ok, text: await response.text() };
  } catch (error) {
    return abort(`${method} ${url} failed: ${error.cause?.message ?? error.message}`);
  }
}

/** What an OperationOutcome says, in one line. */
const diagnosticsOf = text => [ ...text.matchAll(/<(?:\w+:)?diagnostics\s+value="([^"]*)"/g) ].map(match => match[1]).join('; ')
  || text.replace(/\s+/g, ' ').slice(0, 200);

const metadata = await request('metadata');
const version = /<(?:\w+:)?fhirVersion\s+value="([^"]+)"/.exec(metadata.text)?.[1];
if (!metadata.ok || !version) abort(`${base}/metadata gave no CapabilityStatement with a fhirVersion (HTTP ${metadata.status}).`);
const software = /<(?:\w+:)?software>\s*<(?:\w+:)?name\s+value="([^"]*)"\s*\/>\s*(?:<(?:\w+:)?version\s+value="([^"]*)")?/.exec(metadata.text);
console.log(`fhir-server-smoke: ${base} is ${software ? `${software[1]} ${software[2] ?? ''}`.trim() : 'a server'} for FHIR ${version}`);

let files = fileArguments.map(file => resolve(file));
if (!files.length) {
  const golden = GOLDEN[version.split('.').slice(0, 2).join('.')];
  if (!golden) abort(`no golden files for FHIR ${version}; name the files to load.`);
  files = golden.flatMap(path => (path.endsWith('.xml')
    ? [ join(repoRoot, path) ]
    : readdirSync(join(repoRoot, path)).filter(name => name.endsWith('.xml')).sort().map(name => join(repoRoot, path, name))));
}

let problems = 0;
let stored = 0;
const problem = message => {
  problems += 1;
  console.log(`  ✖ ${message}`);
};

/** The ids of the resources a search finds. */
async function search(type, parameter, value) {
  const found = await request(`${type}?${parameter}=${encodeURIComponent(value)}`);
  return found.ok ? bundleResources(found.text).map(resource => resource.id) : [];
}

/** Read a stored resource back, compare it and search for it. */
async function check(resource) {
  const name = `${resource.type}/${resource.id}`;
  const read = await request(name);
  if (!read.ok) return problem(`${name}: stored, but reading it gave HTTP ${read.status}`);
  const { lost, added } = compareResources(resource.xml, read.text);
  if (lost.length || added.length) {
    problem(`${name}: came back changed, ${lost.length} element(s) lost or changed, ${added.length} added`);
    for (const line of lost.slice(0, SHOWN)) console.log(`      - ${line}`);
    for (const line of added.slice(0, SHOWN)) console.log(`      + ${line}`);
    if (lost.length > SHOWN || added.length > SHOWN) console.log('      …');
  } else {
    console.log(`  ✓ ${name}: read back unchanged`);
  }

  const searches = resource.url ? [ [ 'url', resource.url ] ] : [];
  if (resource.type === 'ConceptMap') {
    const { source, target } = conceptMapCodes(resource.xml);
    if (source) searches.push([ 'source-code', source ]);
    if (target) searches.push([ 'target-code', target ]);
  }
  for (const [ parameter, value ] of searches) {
    if ((await search(resource.type, parameter, value)).includes(resource.id)) console.log(`  ✓ ${name}: found by ${parameter}=${value}`);
    else problem(`${name}: not found by ${parameter}=${value}`);
  }
  return undefined;
}

for (const file of files) {
  const xml = readFileSync(file, 'utf8');
  const root = readResource(xml);
  console.log(`\n${relative(repoRoot, file)} (${root.type})`);
  const resources = root.type === 'Bundle' ? bundleResources(xml) : [ root ];
  const withoutId = resources.filter(resource => !resource.id);
  if (withoutId.length) {
    problem(`${withoutId.length} resource(s) without an id cannot be stored under their own id`);
    continue;
  }

  if (root.type === 'Bundle') {
    const asItIs = await request('', { method: 'POST', body: xml });
    console.log(`  · sent as it is to the base URL: HTTP ${asItIs.status}${asItIs.ok ? '' : ` — ${diagnosticsOf(asItIs.text)}`}`);
  }

  if (root.type === 'Bundle' && transaction) {
    const answer = await request('', { method: 'POST', body: asTransaction(xml) });
    if (!answer.ok) {
      problem(`the transaction was refused: HTTP ${answer.status} — ${diagnosticsOf(answer.text)}`);
      continue;
    }
    console.log(`  ✓ stored as a transaction with ${resources.length} entr${resources.length === 1 ? 'y' : 'ies'}: HTTP ${answer.status}`);
    stored += resources.length;
    for (const resource of resources) await check(resource);
    continue;
  }

  for (const resource of resources) {
    const name = `${resource.type}/${resource.id}`;
    const answer = await request(name, { method: 'PUT', body: resource.xml });
    if (!answer.ok) {
      problem(`${name}: refused, HTTP ${answer.status} — ${diagnosticsOf(answer.text)}`);
      continue;
    }
    stored += 1;
    await check(resource);
  }
}

console.log();
if (problems) {
  console.log(`fhir-server-smoke: ${problems} problem(s); ${stored} resource(s) were stored.`);
  process.exit(1);
}
console.log(`fhir-server-smoke: OK — ${stored} resource(s) stored in ${base}, read back unchanged and found by search.`);
