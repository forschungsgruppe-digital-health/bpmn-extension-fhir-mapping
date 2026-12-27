#!/usr/bin/env node
/**
 * BPMN 2.0 and FHIR mapping conformance gate (BLOCKING).
 *
 * Runs `bpmnlint` (the bpmn.io linter) over the project's `.bpmn` files using the
 * repo-level `.bpmnlintrc` (standard BPMN rules plus the FHIR mapping plugin).
 * bpmnlint checks BPMN structure/correctness — disconnected nodes, missing
 * start/end events, implicit splits, dangling references, etc. — and the
 * configured FHIR mapping rules. Extension serialization is checked separately
 * by `tools/moddle-roundtrip.mjs`. See `skills/bpmn-conformance/SKILL.md` for
 * the division of labour.
 *
 * Usage: node tools/lint-bpmn.mjs [file or directory ...]   (no args -> discover all)
 * Exit:  0 = clean, non-zero = lint errors, a path that does not exist or holds
 *        no diagram, an unknown option, or a bpmnlint failure.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolveBpmnFilesOrExit } from './bpmn-files.mjs';

const require = createRequire(import.meta.url);
const files = resolveBpmnFilesOrExit('bpmnlint', process.argv.slice(2), 'node tools/lint-bpmn.mjs [file or directory ...]');

let bpmnlintBin;
try {
  bpmnlintBin = require.resolve('bpmnlint/bin/bpmnlint.js');
} catch {
  console.error('bpmnlint is not installed. Run `npm install --legacy-peer-deps` first.');
  process.exit(1);
}

console.log(`bpmnlint: linting ${files.length} file(s)…`);
// Run the JS entry point with the current node binary so this works cross-platform
// (no reliance on a `.bin` shim being on PATH).
const result = spawnSync(process.execPath, [bpmnlintBin, ...files], { stdio: 'inherit' });
process.exit(result.status ?? 1);
