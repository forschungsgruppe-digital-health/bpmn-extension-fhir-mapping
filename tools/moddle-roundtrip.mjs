#!/usr/bin/env node
/**
 * Lossless / stability roundtrip check for BPMN files with FHIR mappings
 * (BLOCKING on instability).
 *
 * The standard BPMN20.xsd cannot validate extension content (it passes via the
 * schema's `processContents="lax"` rule). This check proves that the content of
 * `bpmn:extensionElements` survives loading and saving: the FHIR XML of the
 * mappings, which bpmn-moddle keeps as generic elements, the `fm:` elements of
 * the registered descriptor, and foreign data such as `mt:`.
 *
 * For each file:
 *   1. parse (fromXML) with the `fm:` moddle extension registered
 *   2. serialize (toXML, formatted)        -> A
 *   3. re-parse A and re-serialize          -> B
 *   4. assert A === B                        (stable / idempotent serialization)
 *   5. compare the number of extension elements and their attributes in the
 *      input and in A, for every namespace   (detect dropped data)
 *   6. surface bpmn-moddle parse warnings    (unknown/unparsable extension content)
 *
 * Severity:
 *   FAIL (exit 1) always : serialization is not stable (A !== B)
 *   FAIL (exit 1) always : an extension element or attribute was dropped, of whatever namespace
 *   FAIL (exit 1) always : parsing or serializing throws (reported per file)
 *   FAIL (exit 1) always : a named file does not exist, or no files were found
 *   WARN (exit 0) default : bpmn-moddle parse warnings that drop nothing
 *                           (for example an unknown attribute) -> with `--strict`, these FAIL
 *
 * A parse warning `unparsable content <fm:…>` always comes with a dropped
 * element and therefore always fails, with or without `--strict`.
 *
 * They are counted by namespace, whatever prefix the file uses. Attributes
 * count because FHIR XML has its values in them. Markup in comments, CDATA
 * sections and processing instructions does not: it is no element, and comments
 * are not re-serialized.
 *
 * Usage: node tools/moddle-roundtrip.mjs [--strict] [file.bpmn ...]
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';
import { readElements } from './lib/xml-elements.mjs';
import { BpmnModdle } from 'bpmn-moddle';
import { resolveBpmnFilesOrExit } from './bpmn-files.mjs';
import { FHIR_NAMESPACE } from '../extension/src/concept-map/vocabulary.js';

const here = dirname(fileURLToPath(import.meta.url));

// Load the shipped moddle descriptors via fs (portable across Node versions —
// avoids JSON import-attribute syntax differences).
const fm = JSON.parse(readFileSync(join(here, '../extension/src/moddle/fhir-mapping.json'), 'utf8'));

/** BPMN with its diagram interchange: everything else in a file is extension data. */
const BPMN_NAMESPACES = /^http:\/\/www\.omg\.org\/spec\/(BPMN|DD)\//;

/** Names of the namespaces for the report. */
const LABELS = new Map([[fm.uri, 'fm:'], [FHIR_NAMESPACE, 'FHIR']]);

/**
 * Number of extension elements and their attributes in a document, by namespace.
 *
 * @param {string} xml BPMN 2.0 XML
 * @returns {Map<string, number>} namespace URI -> number of elements and attributes
 */
export function countExtensionData(xml) {
  const counts = new Map();
  for (const { tag, namespace = `undeclared prefix of <${tag}>`, attributes } of readElements(xml)) {
    if (BPMN_NAMESPACES.test(namespace)) continue;
    const data = Object.keys(attributes).filter((name) => !/^xmlns(:|$)/.test(name));
    counts.set(namespace, (counts.get(namespace) || 0) + 1 + data.length);
  }
  return counts;
}

/**
 * Round-trip one document.
 *
 * @param {string} xml BPMN 2.0 XML
 * @returns {Promise<{
 *   error?: string, stable?: boolean, warnings: string[],
 *   counts?: Array<{ namespace: string, before: number, after: number }>,
 *   dropped?: boolean, hardFail: boolean
 * }>} `error` is set when parsing or serializing threw; the file then counts
 *   as failed and the other fields are absent.
 */
export async function roundtrip(xml) {
  const moddle = new BpmnModdle({ fm });
  let stage = 'parse';
  try {
    const { rootElement, warnings = [] } = await moddle.fromXML(xml);
    stage = 'serialize';
    const { xml: a } = await moddle.toXML(rootElement, { format: true });
    stage = 're-parse';
    const reparsed = await moddle.fromXML(a);
    stage = 're-serialize';
    const { xml: b } = await moddle.toXML(reparsed.rootElement, { format: true });

    const stable = a === b;
    const written = countExtensionData(a);
    const counts = [...countExtensionData(xml)]
      .map(([namespace, before]) => ({ namespace, before, after: written.get(namespace) || 0 }));
    const dropped = counts.some(({ before, after }) => after < before);
    return {
      stable,
      warnings: warnings.map((w) => String(w.message || w).split('\n')[0]),
      counts,
      dropped,
      hardFail: !stable || dropped
    };
  } catch (err) {
    return { error: `${stage} error: ${err.message}`, warnings: [], hardFail: true };
  }
}

async function main(args) {
  const strict = args.includes('--strict');
  const files = resolveBpmnFilesOrExit('roundtrip', args.filter((a) => !a.startsWith('--')));

  if (!files.length) {
    // A gate that checked nothing must not report success.
    console.error('roundtrip: no .bpmn files found — nothing was checked.');
    return 1;
  }

  let failures = 0;
  let softWarnings = 0;

  console.log(`roundtrip: checking ${files.length} file(s)${strict ? ' (strict)' : ''}…\n`);

  for (const file of files) {
    const result = await roundtrip(readFileSync(file, 'utf8'));
    if (result.error) {
      console.log(`✖ ${file}\n    ${result.error}`);
      if (/no namespace uri given for prefix/.test(result.error)) {
        console.log(`    hint: is the fm: prefix bound to a namespace other than ${fm.uri},`);
        console.log(`          or ${FHIR_NAMESPACE} declared with several prefixes? Declare it once, on bpmn:definitions.`);
      }
      console.log('');
      failures++;
      continue;
    }

    const { stable, warnings, counts, dropped, hardFail } = result;
    const lossy = warnings.length > 0;
    if (!hardFail) softWarnings += warnings.length;

    const status = hardFail || (strict && lossy) ? '✖' : lossy ? '⚠' : '✓';
    const kept = counts.map(({ namespace, before, after }) => `${LABELS.get(namespace) || namespace} ${before} -> ${after}`);
    console.log(`${status} ${file}`);
    console.log(`    stable=${stable}  extension elements and attributes: ${kept.join(', ') || 'none'}`);

    if (!stable) {
      console.log('    serialization is NOT idempotent (re-serializing changed the output)');
    }
    if (dropped) {
      console.log('    extension data was dropped');
    }
    for (const msg of warnings) console.log(`    warning: ${msg}`);
    console.log('');

    if (hardFail || (strict && lossy)) failures++;
  }

  if (softWarnings && !strict) {
    console.log(
      `roundtrip: ${softWarnings} parse warning(s) in otherwise passing file(s) — non-fatal (nothing was dropped).`
    );
    console.log('roundtrip: run with --strict to treat these as failures.');
  }

  if (failures) {
    console.error(`\nroundtrip: ${failures} file(s) failed.`);
    return 1;
  }
  console.log('roundtrip: OK.');
  return 0;
}

if (isMain(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
