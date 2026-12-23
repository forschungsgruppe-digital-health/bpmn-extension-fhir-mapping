#!/usr/bin/env node
//
// Validate diagrams against BPMN core (BPMN20.xsd) AND the extension's own
// XSD, in a single pass.
//
// Usage: node tools/validate-xsd-ext.mjs [file.bpmn ...]
// With no arguments every diagram of the default conformance set is checked
// (tools/bpmn-files.mjs). With `.bpmn` arguments only those are; a named file
// that does not exist is an error, as in the other conformance checks.
//
// HOW: the BPMN20.xsd declares <extensionElements> with an <xsd:any
// processContents="lax"> wildcard — a validator checks foreign-namespace
// content only if it already holds a schema for that namespace. So we build a
// tiny "driver" schema that imports BOTH BPMN20.xsd and the freshly generated
// extension XSD; xmllint then validates core + extension together. BPMN20.xsd
// is NOT modified.
//
// SCOPE: structure of BPMN core and of the `fm:` elements only. The mappings are
// FHIR XML, for which this check has no schema: the wildcard skips them. The
// bpmnlint plugin and `npm run check:fhir-xml` check those. The output states
// how many elements of the extension a file has, because a diagram without
// generated comments has none. The extension XSD is generated on the fly from
// the moddle descriptor, so it can never drift from the source of truth here.
//
// Requires: xmllint (libxml2-utils) and a prior `npm install`.
import { readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { generateXsd, extensionTags } from './moddle-to-xsd.mjs';
import { namedBpmnFiles, resolveBpmnFilesOrExit } from './bpmn-files.mjs';
import { readElements } from './lib/xml-elements.mjs';

const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';

// Resolved before anything else: a named file that is missing fails the run
// whatever else is installed, and before the temporary directory exists
// (process.exit() would skip its cleanup).
const argv = process.argv.slice(2);
const files = resolveBpmnFilesOrExit('xsd-ext', argv);
const scoped = namedBpmnFiles(argv).length > 0;

const bpmnXsd = fileURLToPath(
  new URL('../node_modules/bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd', import.meta.url)
);
if (!existsSync(bpmnXsd)) {
  console.error(`BPMN20.xsd not found at ${bpmnXsd}. Run 'npm install' first.`);
  process.exit(1);
}

try {
  execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
} catch {
  console.error('xmllint not found. Install libxml2-utils (Debian/Ubuntu) or libxml2 (macOS).');
  process.exit(1);
}

const descriptor = JSON.parse(
  readFileSync(new URL('../extension/src/moddle/fhir-mapping.json', import.meta.url), 'utf8')
);
const { xsd, warnings } = generateXsd(descriptor);
warnings.forEach((w) => console.error(`warning: ${w}`));

// write the generated extension XSD + a driver schema importing both schemas
const dir = mkdtempSync(join(tmpdir(), 'bpmn-xsd-ext-'));
let failed = 0;
let exitCode = 0;

try {
  const extPath = join(dir, 'extension.xsd');
  const wrapperPath = join(dir, 'driver.xsd');
  writeFileSync(extPath, xsd);
  writeFileSync(
    wrapperPath,
    `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <xsd:import namespace="${BPMN_NS}" schemaLocation="${bpmnXsd}"/>
  <xsd:import namespace="${descriptor.uri}" schemaLocation="${extPath}"/>
</xsd:schema>
`
  );

  /** What xmllint objects to; `undefined` for a valid file. */
  const validate = (file) => {
    try {
      execFileSync('xmllint', ['--noout', '--schema', wrapperPath, file], { stdio: 'pipe' });
      return undefined;
    } catch (err) {
      return String(err.stderr || '').trim() || err.message;
    }
  };

  // Canary: prove for every extension element that its schema is actually
  // engaged. The lax wildcard SKIPS foreign content it has no schema for — so if
  // the import silently fails, everything would "pass" without the extension
  // being checked at all. The element itself must be valid, and must be rejected
  // with a structurally illegal (undeclared) attribute *for that reason*.
  const canaryPath = join(dir, 'canary.bpmn');
  const attr = 'xsdext_canary_unexpected';
  const canary = (element) => {
    writeFileSync(
      canaryPath,
      `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${BPMN_NS}" xmlns:${descriptor.prefix}="${descriptor.uri}" id="Definitions_canary" targetNamespace="http://example.com/bpmn">
  <bpmn:process id="Process_canary" isExecutable="false">
    <bpmn:textAnnotation id="TextAnnotation_canary">
      <bpmn:extensionElements>${element}</bpmn:extensionElements>
      <bpmn:text>canary</bpmn:text>
    </bpmn:textAnnotation>
  </bpmn:process>
</bpmn:definitions>
`
    );
    return validate(canaryPath);
  };
  for (const tag of extensionTags(descriptor).map((name) => `${descriptor.prefix}:${name}`)) {
    const refused = canary(`<${tag}/>`);
    if (refused) {
      console.error(`Self-check FAILED: a valid <${tag}> is rejected.\n${refused}`);
      exitCode = 1;
    } else if (!canary(`<${tag} ${attr}="1"/>`)?.includes(attr)) {
      console.error(
        `Self-check FAILED: the ${descriptor.prefix} extension schema is not being applied ` +
          `(the lax wildcard skipped it). A structurally-invalid <${tag}> ` +
          `was accepted, so "valid" results here would be meaningless. Check the driver-schema imports.`
      );
      exitCode = 1;
    } else {
      console.log(`self-check OK: <${tag}> is accepted, structural errors in it are rejected`);
    }
  }

  if (exitCode === 0) {
    if (!files.length) {
      console.error('No example diagrams found under examples/.');
      exitCode = 1;
    } else {
      for (const file of files) {
        const problems = validate(file);
        if (problems) {
          failed++;
          console.error(`FAIL ${file}`);
          problems.split('\n').forEach((l) => console.error(`     ${l}`));
        } else {
          // The wildcard also skips an element of the extension's namespace that its schema does not
          // declare. Below a declared one the schema is strict.
          const own = readElements(readFileSync(file, 'utf8')).filter((e) => e.namespace === descriptor.uri);
          const outer = own.filter((e) => !own.some((other) => other.start < e.start && e.end <= other.end));
          const undeclared = [...new Set(outer.map((e) => e.name))]
            .filter((name) => !extensionTags(descriptor).includes(name));
          if (undeclared.length) {
            failed++;
            console.error(`FAIL ${file}`);
            console.error(`     not declared by the extension: ${undeclared.map((n) => `${descriptor.prefix}:${n}`).join(', ')}`);
          } else {
            console.log(`OK   ${file} (BPMN core + ${own.length} ${descriptor.prefix}: element(s))`);
          }
        }
      }

      if (!failed) {
        console.log(
          `All ${scoped ? `${files.length} named file(s)` : 'examples'} are valid against ` +
            `BPMN core + the ${descriptor.prefix} extension XSD. The FHIR mappings are not covered: ` +
            'see "npm run lint:bpmn" and "npm run check:fhir-xml".'
        );
      }
      exitCode = failed ? 1 : 0;
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(exitCode);
