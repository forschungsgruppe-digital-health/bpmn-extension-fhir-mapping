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
 * The fixture then has to be rejected by that rule and by nothing else: a
 * second problem (another rule, a warning, an import warning) fails the gate,
 * because the fixture would keep failing lint after its own rule stopped
 * firing. A fixture without the annotation fails the gate as well. Fixtures are
 * discovered recursively, like the `lint:invalid` glob.
 *
 * Usage: node tools/check-invalid-fixtures.mjs [fixture-dir]
 * Exit:  0 = every invalid fixture is rejected by exactly its named rule(s),
 *        1 = a fixture passed lint, has another problem or lacks the annotation
 *        (or there are no fixtures / bpmnlint is missing).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';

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
 * Problems in the output of bpmnlint, errors and warnings, that none of the
 * given rules reported. An import warning names no rule, so it is always among
 * them.
 */
export function otherProblems(output, rules) {
  return output.split('\n')
    .map((line) => line.trim())
    .filter((line) => /(?:^|\s{2})(?:error|warning)\s{2}/.test(line))
    .filter((line) => !rules.some((rule) => line.endsWith(`  ${rule}`)))
    .map((line) => line.replace(/\s{2,}/g, '  '));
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
  const others = otherProblems(output, expected);
  if (others.length) {
    return {
      ok: false,
      rules,
      reason: `has a problem besides ${expected.join(', ')}: ${others.join('; ')}`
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
  console.log(`check-invalid-fixtures: all ${files.length} invalid fixture(s) are rejected by exactly their rule.`);
  return 0;
}

if (isMain(import.meta.url)) {
  const dir = process.argv[2] ? resolve(process.argv[2]) : join(repoRoot, 'examples', 'invalid');
  process.exit(main(dir));
}
