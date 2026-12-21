#!/usr/bin/env node
/**
 * Lossless / stability roundtrip check for BPMN files carrying the FHIR mapping
 * `fm:` extensions (BLOCKING on instability).
 *
 * The standard BPMN20.xsd cannot validate extension content (it passes via the
 * schema's `processContents="lax"` rule), so the *extension* correctness is
 * checked here instead, with the real moddle metamodel registered.
 *
 * For each file:
 *   1. parse (fromXML) with the `fm:` moddle extension registered
 *   2. serialize (toXML, formatted)        -> A
 *   3. re-parse A and re-serialize          -> B
 *   4. assert A === B                        (stable / idempotent serialization)
 *   5. compare extension-element count input vs A (detect dropped elements),
 *      for `fm:` and for foreign namespaces such as `mt:`
 *   6. surface bpmn-moddle parse warnings    (unknown/unparsable extension content)
 *
 * Severity:
 *   FAIL (exit 1) always : serialization is not stable (A !== B)
 *   FAIL (exit 1) always : a registered extension element was dropped on parse
 *   FAIL (exit 1) always : a foreign extension element was dropped
 *   FAIL (exit 1) always : parsing or serializing throws (reported per file)
 *   FAIL (exit 1) always : a named file does not exist, or no files were found
 *   WARN (exit 0) default : bpmn-moddle parse warnings that drop no element
 *                           (for example an unknown attribute) -> with `--strict`, these FAIL
 *
 * A parse warning `unparsable content <fm:…>` always comes with a dropped
 * element and therefore always fails, with or without `--strict`.
 *
 * Element counts are taken from the markup with comments, CDATA sections and
 * processing instructions removed: those are not elements, and comments are
 * not re-serialized.
 *
 * Usage: node tools/moddle-roundtrip.mjs [--strict] [file.bpmn ...]
 */
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BpmnModdle } from 'bpmn-moddle';
import { resolveBpmnFilesOrExit } from './bpmn-files.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// Load the shipped moddle descriptors via fs (portable across Node versions —
// avoids JSON import-attribute syntax differences).
const fm = JSON.parse(readFileSync(join(here, '../extension/src/moddle/fhir-mapping.json'), 'utf8'));

/** Remove comments, CDATA sections and processing instructions. */
export const stripNonElementMarkup = (xml) =>
  xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, '');

/** Count `<fm:*>` element openings in a serialized document. */
export const extCount = (xml) => (stripNonElementMarkup(xml).match(/<fm:[A-Za-z]/g) || []).length;

/**
 * Count element openings of foreign namespaces (anything that is neither BPMN
 * core nor `fm:`), for example `<mt:…>` of bpmn-extension-medical-terminology.
 * Their descriptors are not registered here, which is the situation of a tool
 * that knows only `fm:` — the content still has to survive.
 */
export const foreignCount = (xml) =>
  (stripNonElementMarkup(xml)
    .match(/<(?!(?:bpmn|bpmn2|bpmndi|dc|di|fm|xsi):)[A-Za-z_][\w.-]*:[A-Za-z]/g) || []).length;

/**
 * Round-trip one document.
 *
 * @param {string} xml BPMN 2.0 XML
 * @returns {Promise<{
 *   error?: string, stable?: boolean, warnings: string[],
 *   inCount?: number, outCount?: number, foreignIn?: number, foreignOut?: number,
 *   droppedKnown?: boolean, droppedForeign?: boolean, hardFail: boolean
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
    const inCount = extCount(xml);
    const outCount = extCount(a);
    const droppedKnown = inCount > outCount; // an extension element vanished on parse
    const foreignIn = foreignCount(xml);
    const foreignOut = foreignCount(a);
    const droppedForeign = foreignIn > foreignOut; // foreign extension data was lost
    return {
      stable,
      warnings: warnings.map((w) => String(w.message || w).split('\n')[0]),
      inCount,
      outCount,
      foreignIn,
      foreignOut,
      droppedKnown,
      droppedForeign,
      hardFail: !stable || droppedKnown || droppedForeign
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
        console.log(`    hint: is the fm: prefix bound to a namespace other than ${fm.uri}?`);
      }
      console.log('');
      failures++;
      continue;
    }

    const { stable, warnings, inCount, outCount, foreignIn, foreignOut, droppedKnown, droppedForeign, hardFail } = result;
    const lossy = warnings.length > 0;
    if (!hardFail) softWarnings += warnings.length;

    const status = hardFail || (strict && lossy) ? '✖' : lossy ? '⚠' : '✓';
    console.log(`${status} ${file}`);
    console.log(
      `    stable=${stable}  extension-elements ${inCount} -> ${outCount}` +
        (foreignIn ? `  foreign-elements ${foreignIn} -> ${foreignOut}` : '')
    );

    if (!stable) {
      console.log('    serialization is NOT idempotent (re-serializing changed the output)');
    }
    if (droppedKnown) {
      console.log(`    registered extension element(s) were dropped on parse (${inCount} -> ${outCount})`);
    }
    if (droppedForeign) {
      console.log(`    foreign extension element(s) were dropped (${foreignIn} -> ${foreignOut})`);
    }
    for (const msg of warnings) console.log(`    warning: ${msg}`);
    console.log('');

    if (hardFail || (strict && lossy)) failures++;
  }

  if (softWarnings && !strict) {
    console.log(
      `roundtrip: ${softWarnings} parse warning(s) in otherwise passing file(s) — non-fatal (no element was dropped).`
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

function isMain() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  process.exit(await main(process.argv.slice(2)));
}
