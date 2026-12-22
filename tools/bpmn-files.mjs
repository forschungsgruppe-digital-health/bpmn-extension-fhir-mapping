#!/usr/bin/env node
/**
 * Single source of truth for *which* `.bpmn` files the conformance checks cover.
 *
 * Used by:
 *   - tools/lint-bpmn.mjs        (import)
 *   - tools/moddle-roundtrip.mjs (import)
 *   - tools/validate-xsd-ext.mjs (import)
 *   - tools/validate-xsd.sh      (CLI: `node tools/bpmn-files.mjs`)
 *
 * Behaviour:
 *   - With explicit `.bpmn` path arguments  -> use those, resolved against the
 *     current directory. This lets git hooks pass the staged files only. A
 *     named file that does not exist is an error: a check that silently
 *     skipped it would pass without having checked anything.
 *   - With no arguments                     -> discover every `.bpmn` under the
 *     ROOTS below (resolved against the repository root, so the result does
 *     not depend on the current directory), excluding build output and
 *     dependencies.
 *
 * CLI usage:
 *   node tools/bpmn-files.mjs            # print discovered files, one per line
 *   node tools/bpmn-files.mjs a.bpmn b   # echo the given files; exit 1 if one is missing
 */
import { readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Directories scanned for `.bpmn` files when no explicit paths are given. */
// The valid FHIR mapping fixtures, diagrams of the documentation and the demo's own examples.
const ROOTS = ['examples/valid', 'docs', 'demo/src'];

/** Directory names never descended into (build output, deps, VCS). */
const EXCLUDE_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage']);

function walk(dir, acc) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc; // missing root -> nothing to add
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      walk(join(dir, entry.name), acc);
    } else if (entry.isFile() && entry.name.endsWith('.bpmn')) {
      acc.push(join(dir, entry.name));
    }
  }
  return acc;
}

/** Thrown when an explicitly named `.bpmn` file does not exist. */
export class MissingBpmnFileError extends Error {
  /** @param {string[]} missing */
  constructor(missing) {
    super(`.bpmn file(s) not found: ${missing.join(', ')}`);
    this.name = 'MissingBpmnFileError';
    this.missing = missing;
  }
}

/**
 * The `.bpmn` files named on a command line. When there are none the checks
 * cover the default set, so this is also the answer to "was the run given
 * files, or did it discover them".
 *
 * @param {string[]} argv command-line arguments (may contain flags and paths)
 * @returns {string[]} the arguments that name a `.bpmn` file, in order
 */
export function namedBpmnFiles(argv = []) {
  return argv.filter((a) => a.endsWith('.bpmn'));
}

/**
 * @param {string[]} argv command-line arguments (may contain flags and paths)
 * @param {{ root?: string, cwd?: string }} [options] repository root that the
 *   default ROOTS are resolved against, and the directory discovered paths are
 *   reported relative to
 * @returns {string[]} sorted list of existing `.bpmn` file paths
 * @throws {MissingBpmnFileError} when an explicitly named file does not exist
 */
export function resolveBpmnFiles(argv = [], { root = REPO_ROOT, cwd = process.cwd() } = {}) {
  const explicit = namedBpmnFiles(argv);
  if (explicit.length) {
    const missing = explicit.filter((f) => !existsSync(resolve(cwd, f)));
    if (missing.length) throw new MissingBpmnFileError(missing);
    return explicit.sort();
  }
  const found = [];
  for (const dir of ROOTS) walk(join(root, dir), found);
  // Report paths relative to the working directory (repo-relative when run
  // from the root, as the npm scripts do) to keep the output readable.
  return found.map((file) => relative(cwd, file) || file).sort();
}

/**
 * CLI wrapper around {@link resolveBpmnFiles}: prints the error and exits 1
 * when a named file is missing.
 *
 * @param {string} tool name used as the message prefix
 * @param {string[]} argv
 * @returns {string[]}
 */
export function resolveBpmnFilesOrExit(tool, argv = []) {
  try {
    return resolveBpmnFiles(argv);
  } catch (error) {
    if (!(error instanceof MissingBpmnFileError)) throw error;
    console.error(`${tool}: ${error.message}`);
    process.exit(1);
  }
}

if (isMain(import.meta.url)) {
  // Tolerate a consumer closing the pipe early (e.g. `| head`).
  process.stdout.on('error', (e) => {
    if (e && e.code === 'EPIPE') process.exit(0);
  });
  const files = resolveBpmnFilesOrExit('bpmn-files', process.argv.slice(2));
  if (files.length) process.stdout.write(files.join('\n') + '\n');
}
