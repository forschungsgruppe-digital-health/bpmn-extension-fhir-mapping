#!/usr/bin/env node
/**
 * Negative-fixture gate (BLOCKING).
 *
 * Every diagram under `examples/invalid/` exists to prove that a lint rule
 * fires. `bpmnlint "examples/invalid/**"` alone only proves that at least one
 * of them fails, so this tool lints each fixture on its own and requires each
 * one to be rejected. A fixture that passes lint means a rule stopped firing.
 *
 * Every fixture MUST name the rule it is meant to trip in an XML comment:
 *
 *     <!-- expect-lint: fhir-mapping/mapping-requires-id -->
 *
 * The fixture then has to be rejected by that rule; being rejected for some
 * other reason (an import warning, a core BPMN rule) does not count. A fixture
 * without the annotation fails the gate. Fixtures are discovered recursively,
 * like the `lint:invalid` glob.
 *
 * Usage: node tools/check-invalid-fixtures.mjs [fixture-dir]
 * Exit:  0 = every invalid fixture is rejected by its named rule(s), 1 = a
 *        fixture passed lint, was rejected for another reason or lacks the
 *        annotation (or there are no fixtures / bpmnlint is missing).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Rule names from the `expect-lint:` annotations of a fixture. */
export function expectedRules(xml) {
  return [...xml.matchAll(/expect-lint:\s*([\w/-]+)/g)].map((m) => m[1]);
}

/** Rule names bpmnlint reported as errors. */
export function reportedRules(output) {
  return [...new Set([...output.matchAll(/\berror\s+.*?\s{2,}(\S+)\s*$/gm)].map((m) => m[1]))];
}

/**
 * Judge one fixture.
 *
 * @param {{ xml: string, status: number | null, output: string }} run
 * @returns {{ ok: boolean, rules: string[], reason?: string }}
 */
export function judgeFixture({ xml, status, output }) {
  const rules = reportedRules(output);
  const expected = expectedRules(xml);
  if (!expected.length) {
    return {
      ok: false,
      rules,
      reason: 'has no "expect-lint: <plugin>/<rule>" comment naming the rule it must trip'
    };
  }
  // bpmnlint exits 1 for lint errors; anything else (crash, bad config) is not
  // a rejection of the fixture and must not count as one.
  if (status !== 1 || !/\berror\b/.test(output)) {
    return { ok: false, rules, reason: `was NOT rejected by bpmnlint (exit ${status})` };
  }
  const missing = expected.filter((rule) => !rules.includes(rule));
  if (missing.length) {
    return {
      ok: false,
      rules,
      reason: `was rejected, but not by ${missing.join(', ')} (got: ${rules.join(', ') || 'none'})`
    };
  }
  return { ok: true, rules };
}

/** `.bpmn` files below a directory, recursively, as sorted absolute paths. */
export function findFixtures(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return findFixtures(path);
      return entry.isFile() && entry.name.endsWith('.bpmn') ? [path] : [];
    })
    .sort();
}

function main(fixtureDir) {
  let bpmnlintBin;
  try {
    bpmnlintBin = require.resolve('bpmnlint/bin/bpmnlint.js');
  } catch {
    console.error('bpmnlint is not installed. Run `npm install --legacy-peer-deps` first.');
    return 1;
  }

  const files = findFixtures(fixtureDir);
  if (!files.length) {
    console.error(`check-invalid-fixtures: no fixtures found under ${relative(repoRoot, fixtureDir) || '.'}/.`);
    return 1;
  }

  let failures = 0;
  for (const file of files) {
    const name = relative(repoRoot, file);
    // Run from the repo root so the repo-level .bpmnlintrc applies.
    const result = spawnSync(process.execPath, [bpmnlintBin, file], { cwd: repoRoot, encoding: 'utf8' });
    const output = `${result.stdout || ''}${result.stderr || ''}`;
    const verdict = judgeFixture({ xml: readFileSync(file, 'utf8'), status: result.status, output });
    if (verdict.ok) {
      console.log(`✓ ${name} rejected (${verdict.rules.join(', ')})`);
    } else {
      failures++;
      console.error(`✖ ${name} ${verdict.reason}`);
      if (result.status !== 1 && output.trim()) {
        console.error(output.trim().split('\n').map((l) => `    ${l}`).join('\n'));
      }
    }
  }

  if (failures) {
    console.error(`\ncheck-invalid-fixtures: ${failures} fixture(s) were not rejected as intended.`);
    return 1;
  }
  console.log(`check-invalid-fixtures: all ${files.length} invalid fixture(s) are rejected.`);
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
  const dir = process.argv[2] ? resolve(process.argv[2]) : join(repoRoot, 'examples', 'invalid');
  process.exit(main(dir));
}
