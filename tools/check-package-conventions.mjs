#!/usr/bin/env node
//
// Checks the packages of this repository, the main package and each lint plugin,
// against the packaging rules of bpmn.io: docs/packaging.md lists them. It reads the
// manifests and the files that `npm pack --dry-run` reports, which are exactly those
// that `npm publish` would upload.
//
// The main package is the one Release Please releases: the root, or the workspace
// release-please-config.json names, such as extension/ under a private root. A lint
// plugin with "private": true is not published, so it is named and not checked.
//
// With --publish, it also fails on what is left of the template: placeholder names
// and example.com addresses, and texts that describe the template or name its holder
// (tools/lib/template-leftovers.mjs). The template itself has them on purpose, so
// `npm run validate` runs without the flag. A repository made from the template then
// gets the texts as a note, but not the names and addresses.
//
// Imports are found by reading the source without its comments. An import whose name
// is built at run time is not seen. Whether the packages load, bundle and lint is
// checked by `npm run package:smoke`, and whether repository.url names the right
// repository by `npm run publish:check`.
//
// Usage: node tools/check-package-conventions.mjs [--publish]
// Run from the repository root. Exit 0 = conforms, 1 = violations, 2 = usage.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { posix } from 'node:path';
import { runNpm } from './lib/npm.mjs';
import { templateLeftovers } from './lib/template-leftovers.mjs';
import { TEMPLATE_REPOSITORY, releasePackagePath, repositoryOf } from './lib/versions.mjs';

const USAGE = 'usage: node tools/check-package-conventions.mjs [--publish]';
const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== '--publish');
if (unknown.length) {
  console.error(`unknown argument: ${unknown.join(' ')}\n${USAGE}`);
  process.exit(2);
}
const PUBLISH = args.includes('--publish');

const NAME_RE = /^(@[^/]+\/)?(bpmn-js-|bpmnlint-plugin-)/;
const MODULE_NAME = /^(@[^/]+\/)?bpmn-js-/;
const PLUGIN_NAME = /^(@[^/]+\/)?bpmnlint-plugin-[^/]+$/;
const SCRIPT = /\.(?:js|mjs|cjs)$/;
const LICENSE_FILE = /^licen[cs]e(?:\.[^/]*)?$/i;

// The bpmn.io UI stack. An extension plugs into the application's copy of
// these, so they are peers, never dependencies (docs/packaging.md).
const UI_STACK = ['bpmn-js', 'diagram-js', '@bpmn-io/properties-panel', 'bpmn-js-properties-panel'];
// Every bpmn-js module needs these; the others may be optional peers.
const REQUIRED_PEERS = ['bpmn-js', 'diagram-js'];

// Template placeholders (--publish only).
const NAME_PLACEHOLDER = /\bmy-?ext(?:ension)?\b/i;
const LICENSE_PLACEHOLDER = /<\s*(?:year|your[ _-]?name)\s*>|\[\s*(?:year|yyyy|fullname|full name)\s*\]/i;
const RESERVED_HOST = /(?:^|\.)(?:example\.(?:com|net|org)|example|test|invalid|localhost)$/i;
const DESCRIPTOR_PLACEHOLDERS = { prefix: /^myext$/i, name: /^my-?extension$/i };

const errors = [];
const report = (file, message) => errors.push(`${file}: ${message}`);
const notes = [];

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj || {}, key);
const toPosix = (p) => p.split('\\').join('/');

// --- npm pack ----------------------------------------------------------------

// Run `npm pack --dry-run --json` in `cwd` and return its package entries.
// --ignore-scripts, as the release packs (tools/check-publish.mjs): the file
// list is then the one of the tarball, and no prepare or prepack script runs
// where no dependency is installed (the release's pack job).
function npmPack(cwd, extraArgs, labels) {
  const npmArgs = ['pack', '--dry-run', '--json', '--ignore-scripts', '--loglevel=error', ...extraArgs];
  const res = runNpm(npmArgs, { cwd });
  let why;
  if (res.error || res.status !== 0) {
    why = res.error ? res.error.message : `exit ${res.status}: ${(res.stderr || res.stdout).trim()}`;
  } else {
    try {
      return JSON.parse(res.stdout);
    } catch (err) {
      why = `unreadable output: ${err.message}`;
    }
  }
  report(labels[0], `\`npm ${npmArgs.join(' ')}\` failed (${why}), so the files of ${labels.join(', ')} ` +
    'cannot be checked');
  return [];
}

// The files `npm publish` would upload for the main package and each lint
// plugin, as tarball-relative paths, keyed by the package.json they belong to.
// One npm run packs the root package and every package that is a workspace;
// a package outside the workspaces is packed in its own directory.
function packedFiles(main, plugins) {
  const byLabel = new Map();
  const collect = (entries, packages) => {
    for (const { label, name } of packages) {
      const entry = entries.find((e) => e.name === name);
      if (!entry && entries.length) {
        report(label, `\`npm pack --dry-run\` did not report ${name}, so its files cannot be checked`);
      }
      byLabel.set(label, entry ? new Set(entry.files.map((f) => toPosix(f.path))) : null);
    }
  };
  const all = [main, ...plugins];
  const isRoot = (p) => p.dir === '.';
  const together = all.filter((p) => isRoot(p) || p.workspace);
  if (together.length) {
    const workspaces = together.filter((p) => !isRoot(p));
    const rootArgs = workspaces.length
      ? [...(together.some(isRoot) ? ['--include-workspace-root'] : []), ...workspaces.flatMap((p) => ['--workspace', p.dir])]
      : [];
    const packages = together.map((p) => ({ label: p.label, name: p.manifest.name }));
    collect(npmPack('.', rootArgs, packages.map((p) => p.label)), packages);
  }
  for (const p of all.filter((q) => !together.includes(q))) {
    collect(npmPack(p.dir, [], [p.label]), [{ label: p.label, name: p.manifest.name }]);
  }
  return byLabel;
}

// --- import scan -------------------------------------------------------------

const REGEX_AFTER_WORD = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else',
  'yield', 'await'
]);

// Blank out everything that is not code: comments, the text of strings and
// template literals, and regular expression literals. Quotes, `${...}`
// expressions and line breaks stay, so the result has the source's length and
// lines. An import pattern then matches only real code (not an example in a
// comment or a string that contains "import ... from"), and the specifier is
// read from the source at the same offsets. A lexer, not a parser: where it
// cannot tell a regular expression from a division, it guesses, and a wrong
// guess affects at most the rest of that line.
function maskSource(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  const copyTo = (end) => { out += src.slice(i, end); i = end; };
  const blankTo = (end) => { out += src.slice(i, end).replace(/[^\n]/g, ' '); i = end; };

  function quoted(quote) {
    copyTo(i + 1);
    let j = i;
    while (j < n && src[j] !== quote && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
    blankTo(Math.min(j, n));
    if (i < n) copyTo(i + 1);
  }

  function regex() {
    let j = i + 1;
    let inClass = false;
    while (j < n && src[j] !== '\n') {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) break;
      j++;
    }
    if (src[j] !== '/') return false;
    j++;
    while (j < n && /[a-z]/i.test(src[j])) j++;
    blankTo(j);
    return true;
  }

  function template() {
    copyTo(i + 1);
    while (i < n) {
      const c = src[i];
      if (c === '\\') blankTo(Math.min(i + 2, n));
      else if (c === '`') return copyTo(i + 1);
      else if (c === '$' && src[i + 1] === '{') {
        copyTo(i + 2);
        code(true);
        if (i < n) copyTo(i + 1);
      } else blankTo(i + 1);
    }
  }

  // `prev` is the last token: '' at the start, a word, or a punctuator. A '/'
  // after a value (a word that is not a keyword, ')', ']') is a division.
  function code(inTemplate) {
    let depth = 0;
    let prev = '';
    while (i < n) {
      const c = src[i];
      const d = src[i + 1];
      if (c === '/' && d === '/') {
        const end = src.indexOf('\n', i);
        blankTo(end === -1 ? n : end);
      } else if (c === '/' && d === '*') {
        const end = src.indexOf('*/', i + 2);
        blankTo(end === -1 ? n : end + 2);
      } else if (c === '"' || c === '\'') {
        quoted(c);
        prev = ')';
      } else if (c === '`') {
        template();
        prev = ')';
      } else if (c === '/' && (prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) ||
        REGEX_AFTER_WORD.has(prev)) && regex()) {
        prev = ')';
      } else if (/[\w$]/.test(c)) {
        let j = i;
        while (j < n && /[\w$]/.test(src[j])) j++;
        prev = src.slice(i, j);
        copyTo(j);
      } else {
        if (inTemplate && c === '{') depth++;
        if (inTemplate && c === '}') {
          if (depth === 0) return;
          depth--;
        }
        if (!/\s/.test(c)) prev = c;
        copyTo(i + 1);
      }
    }
  }

  if (src.startsWith('#!')) {
    const end = src.indexOf('\n');
    blankTo(end === -1 ? n : end);
  }
  code(false);
  return out;
}

// Matched against the masked source, where a string's text is blank: group 2
// is the (blank) text of the specifier string, read back from the source.
const IMPORT_PATTERNS = [
  // import x from 'm'; import { a } from 'm'; import * as ns from 'm'; import 'm'
  /(?<![\w$.])import\s*(?:[\w$]+\s*,?\s*)?(?:\{[^}]*\}\s*|\*\s*as\s+[\w$]+\s*)?(?:from\s*)?(["'])([^"'\n]*)\1/dg,
  // export { a } from 'm'; export * from 'm'; export * as ns from 'm'
  /(?<![\w$.])export\s*(?:\*\s*(?:as\s+[\w$]+\s*)?|\{[^}]*\}\s*)from\s*(["'])([^"'\n]*)\1/dg,
  // import('m')
  /(?<![\w$.])import\s*\(\s*(["'])([^"'\n]*)\1/dg,
  // require('m')
  /(?<![\w$.])require\s*\(\s*(["'])([^"'\n]*)\1\s*\)/dg
];

// The module specifiers a script imports or requires, with their line.
function scanImports(source) {
  const masked = maskSource(source);
  const found = [];
  for (const pattern of IMPORT_PATTERNS) {
    for (const m of masked.matchAll(pattern)) {
      const [start, end] = m.indices[2];
      const specifier = source.slice(start, end);
      if (specifier) found.push({ specifier, line: masked.slice(0, start).split('\n').length });
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

const isBuiltin = (s) => s.startsWith('node:') || builtinModules.includes(s);
const isRelative = (s) => s === '.' || s === '..' || s.startsWith('./') || s.startsWith('../');
const packageOf = (s) => s.split('/').slice(0, s.startsWith('@') ? 2 : 1).join('/');

// The tarball file a relative specifier in `file` loads, or null. Tries the
// path as written, then with an extension or as a directory index, as Node's
// require and bundlers do.
function resolveRelative(file, specifier, files) {
  const target = posix.normalize(posix.join(posix.dirname(file), specifier));
  if (target.startsWith('../')) return null;
  const candidates = [target, ...['.js', '.mjs', '.cjs', '.json'].map((ext) => target + ext),
    ...['index.js', 'index.mjs', 'index.cjs', 'index.json'].map((f) => posix.join(target, f))];
  return candidates.find((c) => files.has(c)) || null;
}

// Every import of the scripts in `scripts` (tarball paths under `dir`) must
// be declared by `manifest` (`label`): a Node built-in, the package itself, a
// relative path to a file in the tarball, or a package in "dependencies",
// "peerDependencies" or "optionalDependencies". With `uiStackAsPeers`, the
// bpmn.io UI stack must be a peer.
function checkImports({ dir, label, manifest, files, scripts, uiStackAsPeers, hint }) {
  const declared = (name) => ['dependencies', 'peerDependencies', 'optionalDependencies']
    .some((field) => has(manifest[field], name));
  const seen = new Set();
  for (const file of scripts) {
    const shown = dir === '.' ? file : `${dir}/${file}`;
    for (const { specifier, line } of scanImports(readFileSync(posix.join(dir, file), 'utf8'))) {
      const where = `${shown}:${line}`;
      if (isBuiltin(specifier)) continue;
      if (isRelative(specifier)) {
        if (!resolveRelative(file, specifier, files)) {
          report(where, `imports "${specifier}", which is not in the tarball of ${manifest.name} ` +
            '(missing file, outside the package, or not covered by "files")');
        }
        continue;
      }
      if (/^[a-z][a-z\d+.-]*:/i.test(specifier) || specifier.startsWith('/') || specifier.startsWith('#')) {
        continue; // URLs, absolute paths and "imports" aliases are not packages
      }
      const name = packageOf(specifier);
      if (name === manifest.name || seen.has(`${file}\0${name}`)) continue;
      seen.add(`${file}\0${name}`);
      if (uiStackAsPeers && UI_STACK.includes(name)) {
        if (!has(manifest.peerDependencies, name)) {
          const optional = REQUIRED_PEERS.includes(name) ? '' :
            ' (it may be optional in "peerDependenciesMeta" if only a separate entry point imports it, ' +
            'like ./properties-panel)';
          report(where, `imports "${specifier}", so ${label} must declare "${name}" in ` +
            `"peerDependencies"${optional}`);
        }
      } else if (!declared(name)) {
        report(where, `imports "${specifier}", but ${label} declares no "${name}" in "dependencies" ` +
          `or "peerDependencies"; a consumer's install does not provide an undeclared package${hint || ''}`);
      }
    }
  }
}

// --- entry points ------------------------------------------------------------

function exportTargets(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(exportTargets);
  if (value && typeof value === 'object') return Object.values(value).flatMap(exportTargets);
  return []; // null excludes a subpath
}

// Is the "main" (or Node's default, index.js) a file in the tarball?
function resolveMain(main, files) {
  const target = posix.normalize(toPosix(main)).replace(/^\.\//, '');
  return [target, `${target}.js`, `${target}.json`, `${target}.node`, posix.join(target, 'index.js'),
    posix.join(target, 'index.json')].find((c) => files.has(c)) || null;
}

// Is an "exports" target (without its "./") in the tarball? A pattern
// ("./rules/*.js") needs at least one file it matches, a folder mapping
// ("./lib/") at least one file inside the folder.
function exportTargetPacked(path, files) {
  if (path.includes('*')) {
    const escape = (part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^${path.split('*').map(escape).join('.+')}$`);
    return [...files].some((f) => pattern.test(f));
  }
  if (path.endsWith('/')) return [...files].some((f) => f.startsWith(path));
  return files.has(path);
}

// What "exports" maps the package root (".") to, as Node reads the field: a
// string or an array is the root's target, an object whose keys are all
// conditions ("import", "default", ...) is the root's conditions, and an
// object of subpaths ("./x") maps the root only under its "." key. Returns
// INVALID for an object that mixes subpaths and conditions, which Node
// rejects (ERR_INVALID_PACKAGE_CONFIG).
const INVALID = Symbol('invalid');
function rootExport(exportsField) {
  if (typeof exportsField === 'string' || Array.isArray(exportsField)) return exportsField;
  if (!exportsField || typeof exportsField !== 'object') return undefined;
  const keys = Object.keys(exportsField);
  const subpaths = keys.filter((k) => k.startsWith('.'));
  if (subpaths.length && subpaths.length !== keys.length) return INVALID;
  return subpaths.length ? exportsField['.'] : exportsField;
}

function checkEntryPoints(label, manifest, files) {
  // Node ignores "exports": null, as if the field were absent.
  if (manifest.exports == null && manifest.main === undefined) {
    report(label, `has neither "exports" nor "main", so \`import '${manifest.name}'\` fails with ` +
      'ERR_MODULE_NOT_FOUND; add an "exports" map');
    return;
  }
  if (manifest.exports != null) {
    // Once "exports" is set, Node and bundlers ignore "main" for the bare
    // specifier, so the root has to be exported there.
    const root = rootExport(manifest.exports);
    if (root === INVALID) {
      report(label, '"exports" mixes subpaths ("./...") and conditions at its top level, which Node rejects ' +
        '(ERR_INVALID_PACKAGE_CONFIG); put the conditions under "."');
    } else if (!exportTargets(root).length) {
      report(label, `"exports" has no "." entry, so \`import '${manifest.name}'\` fails with ` +
        'ERR_PACKAGE_PATH_NOT_EXPORTED ("main" does not count once "exports" is set)');
    }
  }
  for (const target of exportTargets(manifest.exports)) {
    if (!target.startsWith('./')) {
      report(label, `"exports" target "${target}" must start with "./" (Node rejects any other target)`);
      continue;
    }
    if (!exportTargetPacked(posix.normalize(target.slice(2)), files)) {
      report(label, `"exports" target "${target}" is not in the tarball (missing file, or not covered by "files")`);
    }
  }
  if (manifest.main !== undefined && !resolveMain(String(manifest.main), files)) {
    report(label, `"main" "${manifest.main}" is not in the tarball (missing file, or not covered by "files")`);
  }
}

// --- common package fields ----------------------------------------------------

function checkCommon(label, manifest, files) {
  if (!manifest.license) {
    report(label, 'missing "license" field');
  } else if (files && manifest.license !== 'UNLICENSED' && ![...files].some((f) => LICENSE_FILE.test(f))) {
    report(label, `the tarball of ${manifest.name} has no LICENSE file (npm ships only the one in the ` +
      'package\'s own directory)');
  }
  // npm provenance compares "repository.url" with the repository the publish
  // workflow runs in and rejects the publish (E422) if it is missing.
  const repoUrl = manifest.repository?.url;
  if (typeof repoUrl !== 'string' || !repoUrl.trim()) {
    report(label,
      'missing "repository.url" (npm provenance rejects the publish without it); set '
      + '"repository": { "type": "git", "url": "git+https://github.com/<owner>/<repo>.git" }');
  }
}

// --- placeholders (--publish) -------------------------------------------------

function isReservedUrl(value) {
  try {
    return RESERVED_HOST.test(new URL(value.replace(/^git\+/, '')).hostname);
  } catch {
    return false;
  }
}

function checkPlaceholders(dir, label, manifest, files) {
  if (NAME_PLACEHOLDER.test(manifest.name || '')) {
    report(label, `name "${manifest.name}" is the template's placeholder; rename the package before publishing`);
  }
  for (const [field, value] of [
    ['homepage', manifest.homepage],
    ['bugs', typeof manifest.bugs === 'string' ? manifest.bugs : manifest.bugs?.url],
    ['repository', typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url]
  ]) {
    if (typeof value === 'string' && isReservedUrl(value)) {
      report(label, `"${field}" ${value} is a placeholder URL (reserved example domain)`);
    }
  }
  for (const file of [...files].filter((f) => LICENSE_FILE.test(f))) {
    const text = readFileSync(posix.join(dir, file), 'utf8');
    const m = LICENSE_PLACEHOLDER.exec(text);
    if (m) {
      report(dir === '.' ? file : `${dir}/${file}`,
        `still has the placeholder "${m[0]}"; name your copyright year and holder`);
    }
  }
}

function checkDescriptorPlaceholders(dir, files) {
  for (const packed of [...files].filter((f) => f.endsWith('.json') && posix.basename(f) !== 'package.json')) {
    const file = posix.join(dir, packed);
    let descriptor;
    try {
      descriptor = readJson(file);
    } catch {
      continue;
    }
    if (typeof descriptor?.uri !== 'string' || typeof descriptor?.prefix !== 'string') continue;
    if (isReservedUrl(descriptor.uri)) {
      report(file, `"uri" ${descriptor.uri} is the template's placeholder (reserved example domain); set a ` +
        'stable namespace URI you own');
    }
    for (const [field, pattern] of Object.entries(DESCRIPTOR_PLACEHOLDERS)) {
      if (typeof descriptor[field] === 'string' && pattern.test(descriptor[field])) {
        report(file, `"${field}" "${descriptor[field]}" is the template's placeholder; rename it`);
      }
    }
  }
}

// --- packages ----------------------------------------------------------------

// The lint plugins this repository publishes: every package directly under
// extension/lint/ (whatever its name, so a misnamed plugin is still checked)
// and every workspace named bpmnlint-plugin-*.
const workspacesOf = (rootPkg) => {
  const patterns = Array.isArray(rootPkg.workspaces) ? rootPkg.workspaces : rootPkg.workspaces?.packages || [];
  return new Set(patterns.flatMap((p) => globSync(p)).map((d) => posix.normalize(toPosix(d)))
    .filter((d) => existsSync(posix.join(d, 'package.json'))));
};

function lintPlugins(workspaces) {
  const dirs = new Set(globSync('extension/lint/*/package.json').map((f) => posix.dirname(toPosix(f))));
  for (const dir of workspaces) {
    if (PLUGIN_NAME.test(readJson(posix.join(dir, 'package.json')).name || '')) dirs.add(dir);
  }
  return [...dirs].sort().map((dir) => ({
    dir,
    label: `${dir}/package.json`,
    manifest: readJson(`${dir}/package.json`),
    workspace: workspaces.has(dir)
  }));
}

// A name in the scope of the repository's owner says whose package it is, as
// GitHub Packages requires; any other name follows the convention of bpmn.io.
function checkMainPackage({ dir, label, manifest: pkg }, files) {
  const owner = repositoryOf(pkg)?.split('/')[0];
  if (!NAME_RE.test(pkg.name || '') && !(owner && String(pkg.name).startsWith(`@${owner}/`))) {
    report(label, `name "${pkg.name}" should start with "bpmn-js-" or "bpmnlint-plugin-", or be in the scope of ` +
      `the repository owner (${owner ? `@${owner}/...` : '@<owner>/..., with "repository" set'})`);
  }
  if (pkg.type !== 'module') {
    report(label, '"type" should be "module" (extensions ship ES modules)');
  }

  for (const field of ['dependencies', 'optionalDependencies']) {
    for (const name of UI_STACK.filter((n) => has(pkg[field], n))) {
      report(label, `"${name}" must be a peerDependency, not in "${field}": the extension has to use the ` +
        'application\'s copy');
    }
  }
  if (MODULE_NAME.test(pkg.name || '')) {
    for (const name of REQUIRED_PEERS) {
      if (!has(pkg.peerDependencies, name)) {
        report(label, `a bpmn-js extension must declare "${name}" as a peerDependency`);
      } else if (pkg.peerDependenciesMeta?.[name]?.optional) {
        report(label, `"${name}" is a required peer of a bpmn-js extension; do not mark it optional`);
      }
    }
  }

  checkCommon(label, pkg, files);
  if (!files) return;
  checkEntryPoints(label, pkg, files);

  // Scripts of nested packages (the lint plugin) are checked against their
  // own manifest.
  const nested = [...files].filter((f) => f.endsWith('/package.json')).map((f) => `${posix.dirname(f)}/`);
  const scripts = [...files].filter((f) => SCRIPT.test(f) && !nested.some((d) => f.startsWith(d))).sort();
  checkImports({ dir, label, manifest: pkg, files, scripts, uiStackAsPeers: true });
  if (PUBLISH) {
    checkPlaceholders(dir, label, pkg, files);
    checkDescriptorPlaceholders(dir, files);
  }
}

function checkLintPlugin({ dir, label, manifest }, files) {
  if (!PLUGIN_NAME.test(manifest.name || '')) {
    report(label, `name "${manifest.name}" must be "bpmnlint-plugin-<name>" (or "@scope/bpmnlint-plugin-<name>"): ` +
      'bpmnlint loads "plugin:<name>/..." only from a package named so');
  }
  if (manifest.exports != null) {
    report(label, 'has an "exports" map; remove it: bpmnlint loads each rule by its deep path ' +
      `(${manifest.name}/rules/<rule>), which an "exports" map blocks`);
  }
  if (!has(manifest.peerDependencies, 'bpmnlint')) {
    report(label, 'must declare "bpmnlint" as a peerDependency, with the bpmnlint versions its rules support');
  }
  if (has(manifest.dependencies, 'bpmnlint')) {
    report(label, '"bpmnlint" must be a peerDependency, not a dependency: the plugin runs in the consumer\'s bpmnlint');
  }

  checkCommon(label, manifest, files);
  if (!files) return;
  if (!resolveMain(String(manifest.main ?? 'index.js'), files)) {
    report(label, `"main" ${manifest.main ?? '(default index.js)'} is not in the tarball (missing file, or not ` +
      'covered by "files"), so bpmnlint cannot load the plugin');
  }
  const scripts = [...files].filter((f) => SCRIPT.test(f)).sort();
  checkImports({
    dir, label, manifest, files, scripts, uiStackAsPeers: false,
    hint: ' (inline small helpers such as is() from bpmnlint-utils, see docs/packaging.md)'
  });
  if (PUBLISH) checkPlaceholders(dir, label, manifest, files);
}

// --- main --------------------------------------------------------------------

const released = releasePackagePath({ root: '.' });
if (released.problem) {
  console.error(`package conventions: ${released.problem}`);
  process.exit(1);
}
const mainDir = released.path;
const workspaces = workspacesOf(mainDir === '.' || existsSync('package.json') ? readJson('package.json') : {});
const main = {
  dir: mainDir,
  label: posix.join(mainDir, 'package.json'),
  manifest: readJson(posix.join(mainDir, 'package.json')),
  workspace: workspaces.has(mainDir)
};
const pkg = main.manifest;
// A private lint plugin is not published: nothing of it reaches a consumer.
const plugins = lintPlugins(workspaces).filter((plugin) => {
  if (plugin.manifest.private) notes.push(`${plugin.label}: ${plugin.manifest.name} is private, so it is not published and not checked`);
  return !plugin.manifest.private;
});
const packed = packedFiles(main, plugins);
checkMainPackage(main, packed.get(main.label));
for (const plugin of plugins) checkLintPlugin(plugin, packed.get(plugin.label));
const leftovers = templateLeftovers({ pkg, plugins, dir: mainDir });
if (PUBLISH) for (const [file, message] of leftovers) report(file, message);

if (errors.length) {
  console.error('package convention violations:');
  errors.forEach((e) => console.error(' - ' + e));
  if (PUBLISH && (leftovers.length || errors.some((e) => /placeholder/.test(e)))) {
    console.error('Replace what is left of the template before publishing: docs/using-the-template.md#3-make-it-yours.');
  }
  process.exit(1);
}

const checked = [main, ...plugins].map((p) => `${p.label} (${p.manifest.name})`);
console.log(`package conventions OK: ${checked.join(', ')}`);
for (const note of notes) console.log(`note: ${note}`);
console.log(PUBLISH
  ? 'publish mode: no template placeholder left'
  : 'template placeholders not checked (npm run publish:check runs this check with --publish)');
if (!PUBLISH && leftovers.length && repositoryOf(pkg) !== TEMPLATE_REPOSITORY) {
  console.log('note: this still describes the template; publishing fails until it is yours ' +
    '(docs/using-the-template.md#3-make-it-yours):');
  for (const [file, message] of leftovers) console.log(` - ${file}: ${message}`);
}
