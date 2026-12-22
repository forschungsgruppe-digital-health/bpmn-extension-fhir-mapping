#!/usr/bin/env node
/**
 * Check that serialized examples, the demo, the generated schema and current
 * documentation all use the namespace declared by the moddle descriptor.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    ...walkBpmn(root, 'demo/public')
  ];
  for (const file of bpmnFiles) {
    const xml = read(file);
    const declaration = xml.match(/\bxmlns:fm="([^"]+)"/);
    if (xml.includes('<fm:') && !declaration) {
      errors.push(`${file}: uses FHIR mapping elements without an xmlns:fm declaration`);
    } else if (declaration && declaration[1] !== uri) {
      errors.push(`${file}: xmlns:fm must equal ${uri}`);
    }
  }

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

  return { uri, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { uri, errors } = checkNamespaceConsistency(repoRoot);
    for (const error of errors) console.error(`check-namespace: ${error}`);
    if (!errors.length) console.log(`check-namespace: artifacts agree on ${uri}.`);
    process.exitCode = errors.length ? 1 : 0;
  } catch (error) {
    console.error(`check-namespace: ${error.message}`);
    process.exitCode = 1;
  }
}
