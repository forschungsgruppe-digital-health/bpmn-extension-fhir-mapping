#!/usr/bin/env node
/**
 * Negative-fixture gate (BLOCKING).
 *
 * Every diagram under `examples/invalid/` exists to prove that a lint rule
 * fires. `bpmnlint "examples/invalid/**"` alone only proves that at least one
 * of them fails, so this tool lints each fixture on its own and requires each
 * one to be rejected. A fixture that passes lint means a rule stopped firing.
 *
 * A fixture can name the rule it is meant to trip in an XML comment:
 *
 *     <!-- expect-lint: fhir-mapping/mapping-requires-id -->
 *
 * The fixture then has to be rejected by that rule; being rejected for some
 * other reason does not count.
 *
 * Usage: node tools/check-invalid-fixtures.mjs
 * Exit:  0 = every invalid fixture is rejected, 1 = a fixture passed lint (or
 *        there are no fixtures / bpmnlint is missing).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixtureDir = join(repoRoot, 'examples', 'invalid');

let bpmnlintBin;
try {
  bpmnlintBin = require.resolve('bpmnlint/bin/bpmnlint.js');
} catch {
  console.error('bpmnlint is not installed. Run `npm install --legacy-peer-deps` first.');
  process.exit(1);
}

let files = [];
try {
  files = readdirSync(fixtureDir).filter((name) => name.endsWith('.bpmn')).sort();
} catch {
  // handled below
}
if (!files.length) {
  console.error('check-invalid-fixtures: no fixtures found under examples/invalid/.');
  process.exit(1);
}

let unexpectedPasses = 0;
for (const name of files) {
  const result = spawnSync(process.execPath, [bpmnlintBin, join('examples', 'invalid', name)], {
    cwd: repoRoot,
    encoding: 'utf8'
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  // bpmnlint exits 1 for lint errors; anything else (crash, bad config) is not
  // a rejection of the fixture and must not count as one.
  const rejected = result.status === 1 && /\berror\b/.test(output);
  const rules = [...new Set([...output.matchAll(/\berror\s+.*?\s{2,}(\S+)\s*$/gm)].map((m) => m[1]))];
  const expected = [...readFileSync(join(fixtureDir, name), 'utf8').matchAll(/expect-lint:\s*([\w/-]+)/g)]
    .map((m) => m[1]);
  const missing = expected.filter((rule) => !rules.includes(rule));
  if (rejected && missing.length) {
    unexpectedPasses++;
    console.error(
      `✖ examples/invalid/${name} was rejected, but not by ${missing.join(', ')} (got: ${rules.join(', ') || 'none'})`
    );
  } else if (rejected) {
    console.log(`✓ examples/invalid/${name} rejected${rules.length ? ` (${rules.join(', ')})` : ''}`);
  } else {
    unexpectedPasses++;
    console.error(`✖ examples/invalid/${name} was NOT rejected by bpmnlint (exit ${result.status})`);
    if (output.trim()) console.error(output.trim().split('\n').map((l) => `    ${l}`).join('\n'));
  }
}

if (unexpectedPasses) {
  console.error(`\ncheck-invalid-fixtures: ${unexpectedPasses} fixture(s) were not rejected as intended.`);
  process.exit(1);
}
console.log(`check-invalid-fixtures: all ${files.length} invalid fixture(s) are rejected.`);
