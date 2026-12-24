#!/usr/bin/env node
/**
 * Check that serialized examples, the demo, the generated schema and current
 * documentation all use the identifiers of the file format: the namespace
 * declared by the moddle descriptor and, for the mappings, the FHIR namespace
 * and the code system of the BPMN element types.
 *
 * A typo in one of the last two makes a mapping foreign data. The extension and
 * the lint plugin ignore it then, so no other check reports it.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BPMN_ELEMENT_TYPE_SYSTEM, FHIR_NAMESPACE } from '../extension/src/concept-map/vocabulary.js';
import { isMain } from './lib/is-main.mjs';
import { readElements } from './lib/xml-elements.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function walkBpmn(root, directory, files = []) {
  const path = join(root, directory);
  if (!existsSync(path)) return files;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(directory, entry.name);
    if (entry.isDirectory()) walkBpmn(root, child, files);
    else if (entry.isFile() && entry.name.endsWith('.bpmn')) files.push(child);
  }
  return files;
}

export function checkNamespaceConsistency(root = repoRoot) {
  const read = path => readFileSync(join(root, path), 'utf8');
  const descriptor = JSON.parse(read('extension/src/moddle/fhir-mapping.json'));
  const { uri, prefix } = descriptor;
  const errors = [];

  if (typeof uri !== 'string' || !uri || prefix !== 'fm') {
    errors.push('extension/src/moddle/fhir-mapping.json: expected a non-empty uri and prefix "fm"');
    return { uri, errors };
  }

  const xsd = read('schema/fhir-mapping.xsd');
  const targetNamespaces = [...xsd.matchAll(/\btargetNamespace="([^"]+)"/g)].map(match => match[1]);
  if (targetNamespaces.length !== 1 || targetNamespaces[0] !== uri) {
    errors.push(`schema/fhir-mapping.xsd: targetNamespace must equal ${uri}`);
  }

  const bpmnFiles = [
    ...walkBpmn(root, 'examples'),
    // docs/ is a lint and roundtrip root (tools/bpmn-files.mjs), so its
    // diagrams are namespace-checked as well.
    ...walkBpmn(root, 'docs'),
    ...walkBpmn(root, 'demo/src')
  ];
  let conceptMaps = 0;
  for (const file of bpmnFiles) {
    const elements = readElements(read(file));
    if (elements.some(({ tag, namespace }) => tag.startsWith('fm:') && !namespace)) {
      errors.push(`${file}: uses fm: elements without an xmlns:fm declaration`);
    } else if (elements.some(({ attributes }) => (attributes['xmlns:fm'] ?? uri) !== uri)) {
      errors.push(`${file}: xmlns:fm must equal ${uri}`);
    }

    for (const { namespace, start, end } of elements.filter(({ name }) => name === 'ConceptMap')) {
      conceptMaps += 1;
      const isMapping = elements.some(({ name, attributes, start: position }) => position > start && position < end
        && name === 'source' && attributes.value === BPMN_ELEMENT_TYPE_SYSTEM);
      if (namespace !== FHIR_NAMESPACE) {
        errors.push(`${file}: the namespace of a ConceptMap must equal ${FHIR_NAMESPACE}`);
      } else if (!isMapping) {
        errors.push(`${file}: a ConceptMap has no group with the source ${BPMN_ELEMENT_TYPE_SYSTEM}`);
      }
    }
  }
  if (!conceptMaps) errors.push('examples: no BPMN file has a mapping, so nothing was checked');

  const currentDocs = [
    'README.md',
    'schema/README.md',
    'docs/ARCHITECTURE.md',
    'docs/adr/0002-namespace-prefix-and-moddle-shape.md',
    'docs/arc42/02_architecture_constraints.md'
  ];
  for (const file of currentDocs) {
    if (!existsSync(join(root, file)) || !read(file).includes(uri)) {
      errors.push(`${file}: does not reference the descriptor namespace ${uri}`);
    }
  }

  return { uri, errors, conceptMaps };
}

if (isMain(import.meta.url)) {
  try {
    const { uri, errors, conceptMaps } = checkNamespaceConsistency(repoRoot);
    for (const error of errors) console.error(`check-namespace: ${error}`);
    if (!errors.length) {
      console.log(`check-namespace: artifacts agree on ${uri}; ${conceptMaps} ConceptMap(s) in the examples are mappings.`);
    }
    process.exitCode = errors.length ? 1 : 0;
  } catch (error) {
    console.error(`check-namespace: ${error.message}`);
    process.exitCode = 1;
  }
}
