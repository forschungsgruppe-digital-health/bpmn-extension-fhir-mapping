#!/usr/bin/env node
/**
 * Check that the published code holds no list of FHIR resource types.
 *
 * The extension reads resource types, profiles and their structure from FHIR
 * packages (issue #59). A resource type named in extension/src or
 * extension/lint is therefore a mistake: it is out of date with the next FHIR
 * release. This check looks for the names of the resource types of R4, R4B
 * and R5, taken from the test fixtures, in
 *
 *   - string, template and regular expression literals,
 *   - object keys, property access and enum members,
 *   - JSON data.
 *
 * Comments are not looked at: examples may name a resource type. Neither are
 * names with an XML prefix (`bpmn:Task`), which are BPMN elements, nor the
 * first word of a sentence ("Basic framework on which …").
 *
 * Allowed are the resource types the exporter writes and those the package
 * scanner reads, see ALLOWED. Do not extend the list to make a check pass;
 * read the fact from the package (`catalog.getReleaseFacts()`).
 *
 * Usage: node tools/check-fhir-resource-names.mjs [repository root]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isMain } from './lib/is-main.mjs';
import { FHIR_RELEASES } from '../extension/src/fhir/versions.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = ['extension/src', 'extension/lint'];
const FIXTURES = 'extension/test/fixtures/fhir';

/** Written by the exporter; read by the package scanner. */
export const ALLOWED = Object.freeze([
  'ActivityDefinition', 'Bundle', 'ConceptMap', 'PlanDefinition',
  'CodeSystem', 'StructureDefinition', 'ValueSet'
]);

/** Names of the resource types of all supported releases; empty when a fixture is missing. */
export function readResourceTypes(root = repoRoot) {
  const files = FHIR_RELEASES.map(release => join(root, FIXTURES, `${release.corePackage}-${release.fhirVersion}.json`));
  const types = new Set();
  if (!files.every(existsSync)) return types;
  for (const file of files) {
    for (const { kind, type } of JSON.parse(readFileSync(file, 'utf8')).definitions) {
      if (kind === 'resource') types.add(type);
    }
  }
  return types;
}

/** Report every forbidden word of a text; `report(name)` is called for each. */
function createMatcher(types) {
  return (text, report) => {
    for (const { 0: word, index } of text.matchAll(/[A-Za-z][A-Za-z0-9]*/g)) {
      if (!types.has(word) || ALLOWED.includes(word)) continue;
      const before = text.slice(0, index);
      if (/[A-Za-z][\w-]*:$/.test(before)) continue; // an XML prefix
      if (/^$|[.!?]\s+$/.test(before) && /^ [a-z]/.test(text.slice(index + word.length))) continue; // a sentence
      report(word);
    }
  };
}

function checkJson(text, match, report) {
  const visit = value => {
    if (typeof value === 'string') match(value, name => report(name));
    else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (!Array.isArray(value)) match(key, name => report(name));
        visit(child);
      }
    }
  };
  visit(JSON.parse(text));
}

function checkScript(file, text, match, report) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lineOf = node => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const visit = node => {
    // Literals, and names that are data rather than variables: `{ Patient: … }`, `table.Patient`.
    const isData = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)
      || ts.isRegularExpressionLiteral(node)
      || (ts.isIdentifier(node) && (ts.isPropertyAssignment(node.parent) || ts.isPropertyAccessExpression(node.parent)
        || ts.isEnumMember(node.parent) || ts.isPropertySignature(node.parent) || ts.isShorthandPropertyAssignment(node.parent))
        && node.parent.name === node);
    if (isData) match(node.text, name => report(name, lineOf(node)));
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function listFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && /\.(?:[cm]?js|ts|json)$/.test(entry.name) && !entry.parentPath.includes('node_modules'))
    .map(entry => join(entry.parentPath, entry.name))
    .sort();
}

/**
 * Find names of FHIR resource types in the published code.
 *
 * @param {string} [root] - Repository root.
 * @returns {{ types: number, files: number, errors: string[] }} What was looked for, where, and what was found.
 */
export function checkFhirResourceNames(root = repoRoot) {
  const types = readResourceTypes(root);
  const errors = [];
  if (!types.size) {
    errors.push(`${FIXTURES}: the fixtures of the FHIR core packages are missing; run "npm run fhir:fixtures"`);
    return { types: types.size, files: 0, errors };
  }
  const match = createMatcher(types);
  const files = SOURCES.flatMap(directory => listFiles(join(root, directory)));
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const found = new Map();
    const report = (name, line) => found.set(name, found.get(name) ?? line);
    if (file.endsWith('.json')) checkJson(text, match, report);
    else checkScript(file, text, match, report);
    if (!found.size) continue;
    const names = [...found].map(([name, line]) => (line ? `${name} (line ${line})` : name));
    const shown = names.length > 8 ? `${names.slice(0, 8).join(', ')} and ${names.length - 8} more` : names.join(', ');
    errors.push(`${relative(root, file)}: ${shown}`);
  }
  return { types: types.size, files: files.length, errors };
}

if (isMain(import.meta.url)) {
  const { types, files, errors } = checkFhirResourceNames(process.argv[2] ? resolve(process.argv[2]) : repoRoot);
  for (const error of errors) console.error(`  ✖ ${error}`);
  if (errors.length) {
    console.error(`check-fhir-resource-names: FHIR resource types are named in ${errors.length} file(s). Read the fact from the FHIR package instead: catalog.getReleaseFacts().`);
    process.exit(1);
  }
  console.log(`check-fhir-resource-names: OK (${files} files, ${types} resource types)`);
}
