#!/usr/bin/env node
/**
 * Generate the FHIR XML element-order tables used by the FHIR XML serialiser
 * (`extension/src/export/xml/element-order-*.json`).
 *
 * FHIR XML requires elements in the order of the StructureDefinition snapshot,
 * so the serialiser needs that order for every resource and datatype it can
 * write. This tool reads the snapshots from an *extracted* FHIR core package
 * (`hl7.fhir.r4.core`, `hl7.fhir.r4b.core`, `hl7.fhir.r5.core`) and writes one
 * compact table per FHIR release.
 *
 * It is a maintainer tool, run by hand when the set of emitted resources
 * changes. It is not part of `npm run verify`, needs no network access and only
 * reads JSON from the package directory (the package content is treated as
 * data).
 *
 * Usage:
 *   node tools/generate-fhir-element-order.mjs <release> <path/to/package> [--check]
 *
 *   <release>  r4 | r4b | r5
 *   <path>     directory that contains the StructureDefinition-*.json files
 *   --check    do not write; exit 1 when the committed table differs
 *
 * Table format: `{ fhirVersion, types: { <Type>: { <element>: <type> } } }`.
 * The key order of each type is the XML element order. `<type>` is
 * - a lower-case name for a primitive (written as a `value` attribute),
 * - `@` for an XML attribute (`Element.id`, `Extension.url`),
 * - `Resource` for an inline resource (written inside a wrapper element),
 * - otherwise the name of a type in the same table (datatype or backbone path).
 * Choice elements (`value[x]`) are expanded to one key per type.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Resources the exporter writes. */
const ROOT_TYPES = ['Bundle', 'PlanDefinition', 'ActivityDefinition', 'ConceptMap'];

/**
 * Complex types allowed as `Extension.value[x]` (and as other open choices).
 * Keeps the tables small: the exporter never writes the others.
 */
const OPEN_CHOICE_TYPES = new Set([
  'CodeableConcept', 'Coding', 'Identifier', 'Period', 'Quantity', 'Range', 'Duration',
  'Reference', 'Expression', 'DataRequirement', 'TriggerDefinition', 'Timing'
]);

const OPEN_CHOICE_THRESHOLD = 20;

const SYSTEM_TYPE = /^http:\/\/hl7\.org\/fhirpath\/System\./;

function isPrimitive(code) {
  return /^[a-z]/.test(code);
}

function capitalise(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function fail(message) {
  console.error(`generate-fhir-element-order: ${message}`);
  process.exit(2);
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const [release, packageDir] = args.filter(arg => arg !== '--check');

if (!['r4', 'r4b', 'r5'].includes(release) || !packageDir) {
  fail('usage: generate-fhir-element-order.mjs <r4|r4b|r5> <path/to/package> [--check]');
}

const sourceDir = resolve(packageDir);

function readDefinition(type) {
  const file = join(sourceDir, `StructureDefinition-${type}.json`);
  if (!existsSync(file)) fail(`missing ${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

const types = {};
const queue = [...ROOT_TYPES];
const queued = new Set(queue);
let fhirVersion;

function enqueue(type) {
  if (!queued.has(type)) {
    queued.add(type);
    queue.push(type);
  }
}

function typeCodeOf(element, typeEntry, isResourceRoot) {
  const code = typeEntry.code;
  if (SYSTEM_TYPE.test(code)) {
    if ((element.representation || []).includes('xmlAttr')) return '@';
    // Resource.id: declared as a system string, serialised as an `id` element.
    return isResourceRoot && element.path.endsWith('.id') ? 'id' : 'string';
  }
  return code;
}

while (queue.length) {
  const typeName = queue.shift();
  const definition = readDefinition(typeName);
  fhirVersion ||= definition.fhirVersion;
  const isResource = definition.kind === 'resource';

  for (const element of definition.snapshot.element) {
    const segments = element.path.split('.');
    if (segments.length === 1) continue;

    const ownerPath = segments.slice(0, -1).join('.');
    const name = segments.at(-1);
    const owner = (types[ownerPath] ||= {});

    if (element.contentReference) {
      owner[name] = element.contentReference.replace(/^.*#/, '');
      continue;
    }

    const typeEntries = element.type || [];
    const isChoice = name.endsWith('[x]');
    const open = typeEntries.length > OPEN_CHOICE_THRESHOLD;

    for (const typeEntry of typeEntries) {
      let code = typeCodeOf(element, typeEntry, isResource && segments.length === 2);
      if (code === 'BackboneElement' || code === 'Element') {
        code = element.path;
        types[code] ||= {};
      } else if (code !== '@' && code !== 'Resource' && !isPrimitive(code)) {
        if (open && !OPEN_CHOICE_TYPES.has(code)) continue;
        enqueue(code);
      }
      const key = isChoice ? name.slice(0, -3) + capitalise(typeEntry.code) : name;
      owner[key] = code;
    }
  }
}

const sortedTypes = Object.fromEntries(
  Object.keys(types).sort().map(name => [name, types[name]])
);

const lines = Object.entries(sortedTypes).map(
  ([name, elements]) => `    ${JSON.stringify(name)}: ${JSON.stringify(elements)}`
);
const output = `{\n  "fhirVersion": ${JSON.stringify(fhirVersion)},\n  "types": {\n${lines.join(',\n')}\n  }\n}\n`;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(repoRoot, 'extension', 'src', 'export', 'xml', `element-order-${release}.json`);

if (check) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (current !== output) {
    console.error(`generate-fhir-element-order: ${target} is out of date.`);
    process.exit(1);
  }
  console.log(`generate-fhir-element-order: ${release} table is up to date.`);
} else {
  writeFileSync(target, output);
  console.log(
    `generate-fhir-element-order: wrote ${Object.keys(sortedTypes).length} types (FHIR ${fhirVersion}) to ${target}`
  );
}
