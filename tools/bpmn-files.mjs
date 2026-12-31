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
 *   - With path arguments -> use those, read against the current directory. A
 *     file stands for itself, whatever its name, a directory for the diagrams
 *     in it. This lets git hooks pass the staged files only.
 *   - With no arguments   -> discover every diagram under the ROOTS below (read
 *     against the repository root, so the result does not depend on the current
 *     directory), excluding build output and dependencies.
 *   - A path that does not exist, a directory without a diagram and an unknown
 *     option are errors: a check that silently skipped them would pass without
 *     having checked anything.
 *
 * What a diagram is, and which paths are refused: tools/lib/diagrams.mjs.
 *
 * CLI usage:
 *   node tools/bpmn-files.mjs               # print discovered files, one per line
 *   node tools/bpmn-files.mjs a.bpmn dir/   # print the given file and those in dir/
 */
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DiagramsError, findDiagrams, resolveDiagrams } from './lib/diagrams.mjs';
import { isMain } from './lib/is-main.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Directories scanned for `.bpmn` files when no explicit paths are given. */
// The valid FHIR mapping fixtures, diagrams of the documentation and the demo's own examples.
const ROOTS = ['examples/valid', 'docs', 'demo/src'];

/** Directory names whose files are left out of the default set (build output, deps). */
const EXCLUDE_DIRS = new Set(['node_modules', 'dist', 'coverage']);

/**
 * @param {string[]} [paths] files and directories; none for the default set
 * @param {{ root?: string, cwd?: string }} [options] repository root that the
 *   default ROOTS are resolved against, and the directory that `paths` are read
 *   against and discovered paths are reported relative to
 * @returns {string[]} the diagrams to check, never empty
 * @throws {DiagramsError} when a path cannot be checked, one of the ROOTS does
 *   not exist, or there is no diagram under them
 */
export function resolveBpmnFiles(paths = [], { root = REPO_ROOT, cwd = process.cwd() } = {}) {
  if (paths.length) {
    // The files of a directory come without a leading "./", and bpmnlint and
    // xmllint read a name that starts with "-" as an option.
    return resolveDiagrams(paths, { cwd }).map((file) => file.replace(/^-/, './-'));
  }
  const found = ROOTS.flatMap((dir) => findDiagrams(dir, { cwd: root }))
    .filter((file) => !file.split('/').some((part) => EXCLUDE_DIRS.has(part)));
  if (!found.length) throw new DiagramsError(`no diagram (*.bpmn) under ${ROOTS.join('/, ')}/.`);
  // Report paths relative to the working directory (repo-relative when run
  // from the root, as the npm scripts do) to keep the output readable.
  return found.map((file) => relative(cwd, join(root, file))).sort();
}

/**
 * CLI wrapper around {@link resolveBpmnFiles}: prints the error and exits, with
 * 1 for a path that cannot be checked and 2 for an unknown option.
 *
 * @param {string} tool name used as the message prefix
 * @param {string[]} args the command line without the options the tool knows
 * @param {string} usage how to call the tool
 * @returns {string[]}
 */
export function resolveBpmnFilesOrExit(tool, args, usage) {
  const option = args.find((arg) => arg.startsWith('-'));
  if (option !== undefined) {
    console.error(`${tool}: unknown option ${option}`);
    console.error(`Usage: ${usage}  (write a path that starts with "-" as ./-name)`);
    process.exit(2);
  }
  try {
    return resolveBpmnFiles(args);
  } catch (error) {
    if (!(error instanceof DiagramsError)) throw error;
    for (const line of error.message.split('\n')) console.error(`${tool}: ${line}`);
    process.exit(1);
  }
}

if (isMain(import.meta.url)) {
  // Tolerate a consumer closing the pipe early (e.g. `| head`).
  process.stdout.on('error', (e) => {
    if (e && e.code === 'EPIPE') process.exit(0);
  });
  const files = resolveBpmnFilesOrExit('bpmn-files', process.argv.slice(2), 'node tools/bpmn-files.mjs [file or directory ...]');
  process.stdout.write(files.join('\n') + '\n');
}
