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
 *   - string, template and regular expression literals and JSX text,
 *   - names of properties, methods, accessors, class fields and enum members,
 *   - JSON data,
 *   - the text of every other file, except Markdown.
 *
 * A list with two or more members that are such names in another spelling
 * (`patient`, `related-person`) is reported as well; one such word alone is
 * ordinary English.
 *
 * Comments are not looked at: examples may name a resource type. Neither are
 * names of variables and types, nor names with the XML prefix of BPMN or of
 * the two extensions (`bpmn:Task`), which are not FHIR.
 *
 * Allowed are the resource types the exporter writes and those the package
 * scanner reads, see ALLOWED. Do not extend the list to make a check pass;
 * read the fact from the package (`catalog.getReleaseFacts()`).
 *
 * Usage: node tools/check-fhir-resource-names.mjs [repository root]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { readDescriptor } from './lib/descriptor.mjs';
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

/** Texts of the user interface in which such a word means something else. */
const OTHER_MEANING = Object.freeze(['Group by']);

/** `bpmn:Task` is an element of BPMN; no other prefix makes a name something else. */
const XML_PREFIX = new RegExp(`(?:^|[^\\w:.-])(?:bpmn|${readDescriptor().prefix}|mt):$`);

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

/**
 * The two questions asked about the content of a file.
 *
 * @param {Set<string>} types - Names of the resource types.
 * @returns {{ inText: (text: string) => Array<{ name: string, index: number }>, inList: (members: string[]) => string[] }}
 *   `inText` finds names in a text, `inList` names in any spelling among the members of a list.
 */
function createMatcher(types) {
  const forbidden = [...types].filter(type => !ALLOWED.includes(type));
  const plain = text => text.replace(/[-_ ]/g, '').toLowerCase();
  const byPlainName = new Map(forbidden.map(type => [plain(type), type]));
  return {
    inText(text) {
      if (OTHER_MEANING.includes(text)) return [];
      return [...text.matchAll(/[A-Za-z][A-Za-z0-9]*/g)]
        .filter(({ 0: word, index }) => types.has(word) && !ALLOWED.includes(word) && !XML_PREFIX.test(text.slice(0, index)))
        .map(({ 0: name, index }) => ({ name, index }));
    },
    inList(members) {
      const names = members.map(member => byPlainName.get(plain(member))).filter(Boolean);
      return new Set(names).size > 1 ? names : [];
    }
  };
}

function checkJson(text, match, report) {
  const visit = value => {
    if (typeof value === 'string') match.inText(value).forEach(({ name }) => report(name));
    else if (value && typeof value === 'object') {
      const isArray = Array.isArray(value);
      match.inList(isArray ? value.filter(member => typeof member === 'string') : Object.keys(value)).forEach(name => report(name));
      for (const [key, child] of Object.entries(value)) {
        if (!isArray) visit(key);
        visit(child);
      }
    }
  };
  visit(JSON.parse(text));
}

/** Whether an identifier names data, as in `{ Patient: … }` or `table.Patient`, and not a variable or a type. */
function isPropertyName(node) {
  const { parent } = node;
  if (ts.isBindingElement(parent)) {
    return ts.isObjectBindingPattern(parent.parent) && !parent.dotDotDotToken && (parent.propertyName ?? parent.name) === node;
  }
  return parent.name === node && (ts.isPropertyAccessExpression(parent) || ts.isEnumMember(parent)
    || ts.isObjectLiteralElement(parent) || ts.isClassElement(parent) || ts.isTypeElement(parent));
}

/** The members of a list a node stands for: an array, the keys of an object, a union of literals, the cases of a switch. */
function listMembers(node) {
  const textOf = member => (member && (ts.isStringLiteralLike(member) || ts.isIdentifier(member)) ? member.text : '');
  if (ts.isArrayLiteralExpression(node)) return node.elements.filter(ts.isStringLiteralLike).map(textOf);
  if (ts.isObjectLiteralExpression(node)) return node.properties.map(property => textOf(property.name));
  if (ts.isUnionTypeNode(node)) return node.types.map(type => (ts.isLiteralTypeNode(type) ? textOf(type.literal) : ''));
  if (ts.isCaseBlock(node)) return node.clauses.map(clause => (ts.isCaseClause(clause) ? textOf(clause.expression) : ''));
  return [];
}

function checkScript(file, text, match, report) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lineOf = node => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const visit = node => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)
      || ts.isRegularExpressionLiteral(node) || ts.isJsxText(node) || (ts.isIdentifier(node) && isPropertyName(node))) {
      match.inText(node.text).forEach(({ name }) => report(name, lineOf(node)));
    }
    match.inList(listMembers(node)).forEach(name => report(name, lineOf(node)));
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function checkText(text, match, report) {
  // Comments of CSS and XML; what is left keeps its line.
  const content = text.replace(/\/\*[^]*?\*\/|<!--[^]*?-->/g, comment => comment.replace(/[^\n]/g, ' '));
  match.inText(content).forEach(({ name, index }) => report(name, content.slice(0, index).split('\n').length));
}

/** The files of a directory that a user of the package gets, except documentation. */
function listFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && extname(entry.name) !== '.md' && !entry.parentPath.includes('node_modules'))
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
    if (extname(file) === '.json') checkJson(text, match, report);
    else if (/^\.(?:[cm]?[jt]s|[jt]sx)$/.test(extname(file))) checkScript(file, text, match, report);
    else checkText(text, match, report);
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
