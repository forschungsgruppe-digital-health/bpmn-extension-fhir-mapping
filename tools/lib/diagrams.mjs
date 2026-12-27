#!/usr/bin/env node
//
// Which files are diagrams. Every check gets its files from here, so all of them
// check the same ones.
//
// In a directory, a diagram is a file at any depth whose name ends in ".bpmn", in
// any letter case. Names that start with "." are skipped, symlinked directories are
// not followed.
//
// A path that a user names (resolveDiagrams) may also be a single file with any name.
// A path that does not exist and a directory without a diagram are errors, never an
// empty list. So is a path with glob syntax ([ ] { } * \, "+(", "(a|b)", a leading
// "!"): bpmnlint reads every path as a pattern, and would check another file or none.
//
// CLI, for tools/validate-xsd.sh:
//   node tools/lib/diagrams.mjs --print0 <dir>...
// prints the diagrams of each <dir>, each followed by a NUL byte. It exits 1 if a
// <dir> cannot be read, and 0 if there is no diagram: the caller decides about that.
//   node tools/lib/diagrams.mjs --print0 --paths <path>...
// prints what resolveDiagrams finds, and exits 1 on any error it reports.
import { readdirSync, realpathSync, statSync } from 'node:fs';
import { join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A file name that the discovery rule takes for a diagram. */
export const DIAGRAM_NAME = /\.bpmn$/i;

// See the header. tiny-glob (bpmnlint's glob) and its globalyzer read these as
// pattern syntax; a lone "?" or "(" is not, and is allowed.
const GLOB_SYNTAX = /[*[\]{}\\]|[@?!+]\(|\([^)]*\||(?:^|\/)!/;

/** Thrown when a directory cannot be searched or a diagram's path is unusable. */
export class DiagramsError extends Error {}

// A path as given, with "/" as the separator. Only on Windows is "\" a
// separator; elsewhere it is part of a file name, which bpmnlint would read as
// a glob escape, so it is kept for the glob syntax check to reject. Turning it
// into "/" there would name another file, or none: bpmnlint then lints nothing
// and exits 0.
const slashes = (path) => (sep === '\\' ? path.split('\\').join('/') : path);

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The diagrams under `dir` (see the rule at the top of this file), sorted, as
 * paths that start with `dir` as given and use "/" as the separator:
 * findDiagrams('examples') -> ['examples/invalid/a.bpmn', 'examples/valid/b.BPMN'].
 * @param {string} dir the directory to search, relative to `cwd` or absolute
 * @param {{ cwd?: string }} [options]
 * @returns {string[]}
 * @throws {DiagramsError} if `dir` is missing, not a directory, or cannot be
 *   read, or a diagram's path contains glob syntax
 */
export function findDiagrams(dir, { cwd = process.cwd() } = {}) {
  const start = resolve(cwd, dir);
  let stat;
  try {
    stat = statSync(start);
  } catch (err) {
    throw new DiagramsError(
      err.code === 'ENOENT' ? `${dir}/ does not exist.` : `cannot read ${dir}/: ${err.message}`
    );
  }
  if (!stat.isDirectory()) throw new DiagramsError(`${dir} is not a directory.`);

  const found = [];
  const walk = (abs, rel) => {
    let entries;
    try {
      entries = readdirSync(abs, { withFileTypes: true });
    } catch (err) {
      throw new DiagramsError(`cannot read ${posix.join(dir, rel)}/: ${err.message}`);
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
      const entryAbs = join(abs, entry.name);
      if (entry.isDirectory()) {
        walk(entryAbs, entryRel);
      } else if (DIAGRAM_NAME.test(entry.name)) {
        if (entry.isFile()) {
          found.push(entryRel);
        } else if (entry.isSymbolicLink()) {
          // a symlink to a file is that file; one that leads nowhere is an error,
          // not a diagram to skip
          let target;
          try {
            target = statSync(realpathSync(entryAbs));
          } catch (err) {
            throw new DiagramsError(`${posix.join(dir, entryRel)} is a symlink that cannot be followed: ${err.message}`);
          }
          if (target.isFile()) found.push(entryRel);
        }
      }
    }
  };
  walk(start, '');

  const base = slashes(dir);
  const paths = found.sort(byCodeUnit).map((rel) => posix.join(base, rel));
  const unusable = paths.filter((p) => GLOB_SYNTAX.test(p));
  if (unusable.length) {
    throw new DiagramsError(
      'these diagram paths contain glob syntax ([ ] { } * \\, "+(", "(a|b)" or a leading "!"), ' +
        'which bpmnlint reads as a pattern instead of the file; rename them:\n' +
        unusable.map((p) => `  ${p}`).join('\n')
    );
  }
  return paths;
}

/**
 * The diagrams that `paths` name, for a check run on files of the caller's
 * choice: a directory stands for the diagrams under it (findDiagrams), a file
 * for itself, whatever its name (a.bpmn, export.xml). The paths keep the
 * spelling given, with "/" as the separator; a file named twice, directly or
 * through a directory, is listed once, where it first appears:
 * resolveDiagrams(['diagrams/order.bpmn', 'examples/valid'])
 *   -> ['diagrams/order.bpmn', 'examples/valid/minimal-valid.bpmn'].
 * @param {string[]} paths files or directories, relative to `cwd` or absolute
 * @param {{ cwd?: string }} [options]
 * @returns {string[]} never empty
 * @throws {DiagramsError} listing every path that is empty, does not exist, is
 *   neither a file nor a directory, is a directory without a diagram (or one
 *   that findDiagrams rejects), or is a file whose path contains glob syntax
 *   (on Windows, "\" is a separator; elsewhere it counts as glob syntax); or
 *   if `paths` is empty
 */
export function resolveDiagrams(paths, { cwd = process.cwd() } = {}) {
  if (!paths.length) throw new DiagramsError('no file or directory given.');
  const problems = [];
  const found = [];
  const seen = new Set();
  for (const given of paths) {
    // resolve() would read "" as `cwd` and check every diagram under it, e.g.
    // for an unset variable in `npm run roundtrip -- "$FILE"`.
    if (given === '') {
      problems.push('an empty path ("") names no file.');
      continue;
    }
    const path = slashes(given);
    // a directory as given, without trailing slashes, for messages
    const shown = path.replace(/(.)\/+$/, '$1');
    let stat;
    try {
      stat = statSync(resolve(cwd, given));
    } catch (err) {
      problems.push(err.code === 'ENOENT' ? `${path} does not exist.` : `cannot read ${path}: ${err.message}`);
      continue;
    }
    let files;
    if (stat.isDirectory()) {
      try {
        files = findDiagrams(given, { cwd });
      } catch (err) {
        if (!(err instanceof DiagramsError)) throw err;
        problems.push(err.message);
        continue;
      }
      if (!files.length) {
        problems.push(`no diagram (*.bpmn) under ${shown}/.`);
        continue;
      }
    } else if (stat.isFile()) {
      if (GLOB_SYNTAX.test(path)) {
        problems.push(
          `${path} contains glob syntax ([ ] { } * \\, "+(", "(a|b)" or a leading "!"), ` +
            'which bpmnlint reads as a pattern instead of the file; rename it.'
        );
        continue;
      }
      files = [path];
    } else {
      problems.push(`${shown} is neither a file nor a directory.`);
      continue;
    }
    for (const file of files) {
      const key = resolve(cwd, file);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(file);
    }
  }
  if (problems.length) throw new DiagramsError(problems.join('\n'));
  return found;
}

// ---- CLI ---------------------------------------------------------------
// Run only when this file is the entry point, not when a tool imports it.
// Compare real paths, so a symlinked invocation path still counts.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
})();

if (isMain) {
  const [flag, ...rest] = process.argv.slice(2);
  const explicit = rest[0] === '--paths';
  const args = explicit ? rest.slice(1) : rest;
  if (flag !== '--print0' || !args.length) {
    console.error('usage: node tools/lib/diagrams.mjs --print0 <dir>...\n' +
      '       node tools/lib/diagrams.mjs --print0 --paths <path>...');
    process.exit(2);
  }
  try {
    const paths = explicit ? resolveDiagrams(args) : args.flatMap((dir) => findDiagrams(dir));
    process.stdout.write(paths.map((p) => `${p}\0`).join(''));
  } catch (err) {
    if (!(err instanceof DiagramsError)) throw err;
    console.error(err.message);
    process.exit(1);
  }
}
