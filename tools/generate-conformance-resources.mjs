#!/usr/bin/env node
/**
 * Generate the FHIR conformance resources this project publishes.
 *
 * The FHIR export writes four extensions of its own. The export and the
 * mappings in a BPMN file refer to a code system of BPMN element types. Their
 * canonical URLs lie on the documentation site, so the site has to answer them.
 * For each URL this tool writes
 *
 *   docs-site/public/<Type>/<id>.json and .xml   the resource
 *   docs-site/src/content/docs/<Type>/<id>.md    the page at the URL itself
 *
 * The URLs are those the export exports (`EXPORT_EXTENSION_URLS`,
 * `BPMN_ELEMENT_TYPE_SYSTEM`), the codes are the element types of the BPMN
 * metamodel in bpmn-moddle, and the XML comes from the serialiser of the
 * export. What an extension means is described here.
 *
 * Usage:
 *   node tools/generate-conformance-resources.mjs          write all files
 *   node tools/generate-conformance-resources.mjs --check  fail when a file is stale
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BPMN_ELEMENT_TYPE_SYSTEM, EXPORT_EXTENSION_URLS, toFhirXml } from '../extension/src/export/index.js';
import { createFhirReleaseFacts } from '../extension/src/fhir/index.js';
import { isMain } from './lib/is-main.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = 'docs-site/public';
const PAGES = 'docs-site/src/content/docs';

/** The release the resources are written in; extensions of R4 are usable in R4B and R5 as well. */
const FHIR_VERSION = '4.0.1';
const FACTS = 'extension/test/fixtures/fhir/hl7.fhir.r4.core-4.0.1.json';
const BPMN_METAMODEL = 'node_modules/bpmn-moddle/resources/bpmn/json/bpmn.json';

const REPO = 'https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
const PUBLICATION = {
  status: 'draft',
  publisher: 'Technische Universität Dresden, Forschungsgruppe Digital Health',
  contact: [{ telecom: [{ system: 'url', value: REPO }] }]
};

/**
 * The extensions, by their key in `EXPORT_EXTENSION_URLS`. `contexts` are the
 * elements the export writes them on.
 */
const EXTENSIONS = {
  elementId: {
    name: 'BpmnElementId',
    title: 'BPMN element id',
    description: 'Id of the BPMN element that this FHIR element was generated from: a data object or data store '
      + 'on a data requirement, the mapped element on an element of a ConceptMap.',
    contexts: ['DataRequirement', 'ConceptMap.group.element'],
    max: '1',
    value: { type: [{ code: 'string' }] }
  },
  elementType: {
    name: 'BpmnElementType',
    title: 'BPMN element type',
    description: 'Type of the BPMN element that this action was generated from, for example bpmn:UserTask.',
    contexts: ['PlanDefinition.action'],
    max: '1',
    value: {
      type: [{ code: 'code' }],
      binding: { strength: 'required', description: `A code of the code system ${BPMN_ELEMENT_TYPE_SYSTEM}.` }
    }
  },
  targetExtension: {
    name: 'MappingTargetExtension',
    title: 'Extension of the mapping target',
    description: 'Canonical URL of a FHIR extension that applies to the resource described here. '
      + 'It says that the extension is used, not which value it has.',
    contexts: ['DataRequirement', 'ActivityDefinition'],
    max: '*',
    value: { type: [{ code: 'canonical', targetProfile: ['http://hl7.org/fhir/StructureDefinition/StructureDefinition'] }] }
  },
  expressionLanguage: {
    name: 'ExpressionLanguage',
    title: 'Media type of an expression',
    description: 'Media type of an expression whose language the FHIR release does not list, for example text/plain. '
      + 'The language element carries this extension instead of a value.',
    contexts: ['Expression.language'],
    max: '1',
    value: {
      type: [{ code: 'code' }],
      binding: { strength: 'required', valueSet: 'http://hl7.org/fhir/ValueSet/mimetypes' }
    }
  }
};

function idOf(url) {
  return url.slice(url.lastIndexOf('/') + 1);
}

function buildExtension(url, { name, title, description, contexts, max, value }) {
  return {
    resourceType: 'StructureDefinition',
    id: idOf(url),
    url,
    name,
    title,
    ...PUBLICATION,
    description,
    fhirVersion: FHIR_VERSION,
    kind: 'complex-type',
    abstract: false,
    context: contexts.map(expression => ({ type: 'element', expression })),
    type: 'Extension',
    baseDefinition: 'http://hl7.org/fhir/StructureDefinition/Extension',
    derivation: 'constraint',
    differential: {
      element: [
        { id: 'Extension', path: 'Extension', short: title, definition: description, min: 0, max },
        { id: 'Extension.extension', path: 'Extension.extension', max: '0' },
        { id: 'Extension.url', path: 'Extension.url', fixedUri: url },
        { id: 'Extension.value[x]', path: 'Extension.value[x]', min: 1, ...value }
      ]
    }
  };
}

/** Every BPMN element type that can occur in a file and carry extension elements. */
export function readBpmnElementTypes(metamodel) {
  const types = new Map(metamodel.types.map(type => [type.name, type]));
  const isElement = name => name === 'BaseElement' || (types.get(name)?.superClass || []).some(isElement);
  return metamodel.types.filter(type => !type.isAbstract && isElement(type.name)).map(type => type.name).sort();
}

function buildCodeSystem(url, metamodel) {
  const concept = readBpmnElementTypes(metamodel).map(name => ({
    code: `${metamodel.prefix}:${name}`,
    display: name.replace(/(?<=[a-z])(?=[A-Z])/g, ' ')
  }));
  return {
    resourceType: 'CodeSystem',
    id: idOf(url),
    url,
    name: 'BpmnElementTypes',
    title: 'BPMN 2.0 element types',
    ...PUBLICATION,
    description: 'Element types of BPMN 2.0 in the spelling of bpmn-moddle: the prefix bpmn, a colon and the name of the type '
      + 'in the BPMN 2.0 metamodel. Abstract types are left out.',
    caseSensitive: true,
    content: 'complete',
    count: concept.length,
    concept
  };
}

// ── the page at the canonical URL ────────────────────────────

/** Where the resource and its page are served, below the root of the site. */
export function sitePath({ resourceType, id }) {
  return `${resourceType}/${id}`;
}

function renderExtension({ url, context, differential }) {
  const value = differential.element.at(-1);
  const { code } = value.type[0];
  const binding = value.binding && (value.binding.valueSet ? `\`${value.binding.valueSet}\`` : value.binding.description);
  return [
    '| Field | Value |',
    '| --- | --- |',
    `| Canonical URL | \`${url}\` |`,
    `| Used on | ${context.map(({ expression }) => `\`${expression}\``).join(', ')} |`,
    `| Cardinality | 0..${differential.element[0].max} |`,
    `| Value | \`value${code.charAt(0).toUpperCase()}${code.slice(1)}\` |`,
    ...(binding ? [`| Codes | ${binding.replace(BPMN_ELEMENT_TYPE_SYSTEM, `[bpmn-element-types](/CodeSystem/${idOf(BPMN_ELEMENT_TYPE_SYSTEM)}/)`)} |`] : [])
  ];
}

function renderCodeSystem({ url, concept, count }) {
  return [
    '| Field | Value |',
    '| --- | --- |',
    `| Canonical URL | \`${url}\` |`,
    `| Codes | ${count}, case-sensitive |`,
    '',
    'The codes are the source of every ConceptMap this project writes: of those that [store the mappings](/schema/) in a',
    'BPMN file and of the exported one. The export also uses them in the extension',
    `[${idOf(EXPORT_EXTENSION_URLS.elementType)}](/StructureDefinition/${idOf(EXPORT_EXTENSION_URLS.elementType)}/). They name BPMN types and add nothing to BPMN.`,
    '',
    '## Codes',
    '',
    '| Code | Display |',
    '| --- | --- |',
    ...concept.map(({ code, display }) => `| \`${code}\` | ${display} |`)
  ];
}

export function renderPage(resource) {
  const path = sitePath(resource);
  const isExtension = resource.resourceType === 'StructureDefinition';
  return [
    '---',
    `title: "${resource.title}"`,
    `description: "FHIR ${resource.resourceType} ${resource.id}, published by bpmn-extension-fhir-mapping."`,
    // The default route is lower case; the canonical URL is not.
    `slug: ${path}`,
    'editUrl: false',
    '---',
    '',
    ':::note[Generated reference]',
    'This page and the files below are generated by `tools/generate-conformance-resources.mjs`.',
    ':::',
    '',
    `FHIR ${isExtension ? 'extension of this project, written' : 'code system of this project, used'} by the [FHIR export](/export/). `
      + `Status: ${resource.status}.`,
    '',
    resource.description,
    '',
    ...(isExtension ? renderExtension(resource) : renderCodeSystem(resource)),
    '',
    '## Files',
    '',
    `- [JSON](/${path}.json)`,
    `- [XML](/${path}.xml)`,
    '',
    `The resource is written for FHIR R4 (${FHIR_VERSION}).`,
    ''
  ].join('\n');
}

/**
 * Build all resources.
 *
 * @param {string} [root] - Repository root.
 * @returns {object[]} The FHIR resources in JSON form.
 */
export function buildConformanceResources(root = repoRoot) {
  const metamodel = JSON.parse(readFileSync(join(root, BPMN_METAMODEL), 'utf8'));
  return [
    ...Object.entries(EXPORT_EXTENSION_URLS).map(([key, url]) => {
      if (!EXTENSIONS[key]) throw new Error(`The export writes the extension ${url}, which is not described in ${relative(root, fileURLToPath(import.meta.url))}.`);
      return buildExtension(url, EXTENSIONS[key]);
    }),
    buildCodeSystem(BPMN_ELEMENT_TYPE_SYSTEM, metamodel)
  ];
}

/** All files of the resources: path below the repository root → content. */
export function buildFiles(root = repoRoot) {
  const facts = createFhirReleaseFacts(JSON.parse(readFileSync(join(root, FACTS), 'utf8')));
  const files = new Map();
  for (const resource of buildConformanceResources(root)) {
    const path = sitePath(resource);
    files.set(`${PUBLIC}/${path}.json`, `${JSON.stringify(resource, null, 2)}\n`);
    files.set(`${PUBLIC}/${path}.xml`, toFhirXml(resource, { facts }));
    files.set(`${PAGES}/${path}.md`, renderPage(resource));
  }
  return files;
}

/** Files in the generated directories that no resource accounts for. */
function strayFiles(root, files) {
  const directories = new Set([...files.keys()].map(dirname));
  return [...directories].flatMap(directory => (existsSync(join(root, directory))
    ? readdirSync(join(root, directory)).map(name => `${directory}/${name}`).filter(path => !files.has(path))
    : []));
}

/** Files that are missing, out of date or left over. */
export function findStaleFiles(root = repoRoot) {
  const files = buildFiles(root);
  const outdated = [...files].filter(([path, content]) =>
    !existsSync(join(root, path)) || readFileSync(join(root, path), 'utf8') !== content).map(([path]) => path);
  return [...outdated, ...strayFiles(root, files)];
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && args[0] !== '--check')) {
    console.error('Usage: node tools/generate-conformance-resources.mjs [--check]');
    process.exitCode = 2;
  } else if (args[0]) {
    const stale = findStaleFiles();
    for (const path of stale) console.error(`  ✖ ${path}`);
    if (stale.length) {
      console.error('generate-conformance-resources: files are out of date. Run "npm run docs:fhir" and commit the result.');
      process.exitCode = 1;
    } else {
      console.log('generate-conformance-resources: OK');
    }
  } else {
    for (const [path, content] of buildFiles()) {
      mkdirSync(dirname(join(repoRoot, path)), { recursive: true });
      writeFileSync(join(repoRoot, path), content);
      console.log(`Wrote ${path}`);
    }
  }
}
