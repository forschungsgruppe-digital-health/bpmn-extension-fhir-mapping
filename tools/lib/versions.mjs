// Every place that carries the release version, read from one list.
//
// Release Please writes the version into .release-please-manifest.json,
// package.json, package-lock.json and the "extra-files" of
// release-please-config.json. releaseVersions() reads the same places, in the
// way Release Please does, and reports what would keep it from bumping one of
// them; tools/check-versions.mjs explains the rules. Two commands use it:
//   - tools/check-versions.mjs (npm run versions) compares the versions and
//     never writes;
//   - tools/reset-version.mjs (npm run version:reset) sets them all to 0.0.0,
//     once, in a repository created from the template.
//
// changelogOwner() tells whether CHANGELOG.md still holds the releases of the
// template a repository was created from.
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { ConfigError, LINT_CONFIG, loadDescriptors } from './config.mjs';
import { lintPluginWorkspaces } from './lint-plugins.mjs';
import { normalizeRepositoryUrl } from './publish.mjs';

/** The repository of the template itself. */
export const TEMPLATE_REPOSITORY = 'forschungsgruppe-digital-health/bpmn-extension-template';
export const CHANGELOG = 'CHANGELOG.md';
/** The version that tells Release Please there was no release yet. */
export const UNRELEASED = '0.0.0';
// The manifest first: it is the reference the other files are compared with.
export const MANIFEST = '.release-please-manifest.json';
export const RELEASE_CONFIG = 'release-please-config.json';
const LOCKFILE = 'package-lock.json';
// What to do about a file that is missing or lacks a version, where the
// default advice (a renamed file, a stale entry) does not fit.
const HINTS = {
  [LOCKFILE]:
    'Run "npm install" (on the Node version in .nvmrc) and commit the package-lock.json it writes ' +
    '(CONTRIBUTING.md, Lockfile).'
};
// The one Release Please package (component) of this repository: the root.
export const PACKAGE = '.';

const MARKER = 'x-release-please-version';
// semver.org's official pattern: the manifest must hold a full SemVer.
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
// On a marked line, Release Please's generic updater replaces the first
// MAJOR.MINOR.PATCH (with any pre-release and build part), so that is the
// version the line carries. Read it with every character SemVer allows there,
// hyphens included. Release Please's own pattern stops at a hyphen inside a
// pre-release, so it would read a correct "1.0.0-alpha-1" as "1.0.0-alpha".
export const LINE_VERSION = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?/;
// The jsonpath forms read here: "$" followed by .key, ['key'] or ["key"]
// steps, e.g. "$.version" or "$.packages['extension/lint/x'].version".
const JSONPATH_STEP = /\.([A-Za-z_$][\w$-]*)|\['([^'\\]*)'\]|\["([^"\\]*)"\]/y;

/**
 * Read every place that carries the release version.
 * @param {{ root: string }} options the repository root
 * @returns {{ problems: string[], found: { where: string, version: string,
 *   file: string, keys?: string[], line?: number }[], reference?: object }}
 *   `problems`: what cannot be read, or what Release Please would not bump;
 *   `reference`: the entry of `found` for the manifest, the release Release
 *   Please tracks
 */
export function releaseVersions({ root }) {
  const problems = [];
  // Every place a version was read from: { where, version, file } plus `keys`
  // (its path in a JSON file) or `line` (its index in a text file).
  const found = [];

  function read(file) {
    try {
      return readFileSync(join(root, file), 'utf8');
    } catch (err) {
      problems.push(`cannot read ${file} (${err.code || err.message}).${HINTS[file] ? ` ${HINTS[file]}` : ''}`);
      return null;
    }
  }

  // Each file is read and parsed once, however many versions it carries, so a
  // missing or broken file is reported once.
  const parsed = new Map();
  function readJson(file) {
    if (parsed.has(file)) return parsed.get(file);
    let data = null;
    const text = read(file);
    if (text !== null) {
      try {
        data = JSON.parse(text);
      } catch (err) {
        problems.push(`${file} is not valid JSON: ${err.message}`);
      }
    }
    parsed.set(file, data);
    return data;
  }

  // "$.version" -> ["version"]; "$.packages['a/b'].version" -> ["packages", "a/b", "version"];
  // null for any other form.
  function jsonpathKeys(jsonpath) {
    if (typeof jsonpath !== 'string' || !jsonpath.startsWith('$')) return null;
    const keys = [];
    JSONPATH_STEP.lastIndex = 1;
    while (JSONPATH_STEP.lastIndex < jsonpath.length) {
      const m = JSONPATH_STEP.exec(jsonpath);
      if (!m) return null;
      keys.push(m[1] ?? m[2] ?? m[3]);
    }
    return keys.length ? keys : null;
  }

  // ['version'] -> "version"; ['packages', '', 'version'] -> packages[""].version
  function pathLabel(keys) {
    if (keys.length === 1) return JSON.stringify(keys[0]);
    const inner = keys.slice(1, -1).map((key) => `[${JSON.stringify(key)}]`).join('');
    return `${keys[0]}${inner}.${keys.at(-1)}`;
  }

  // The version at `keys` in a JSON file.
  function jsonVersion(file, keys) {
    const label = pathLabel(keys);
    const data = readJson(file);
    if (data === null) return;
    let value = data;
    for (const key of keys) value = value && typeof value === 'object' ? value[key] : undefined;
    if (typeof value !== 'string') {
      const hint = HINTS[file] ? ` ${HINTS[file]}` : '';
      problems.push(`${file}: no ${label} string (found ${JSON.stringify(value) ?? 'nothing'}).${hint}`);
      return;
    }
    found.push({ where: `${file} ${label}`, version: value, file, keys });
  }

  function markedVersions(file) {
    const text = read(file);
    if (text === null) return;
    let marked = 0;
    text.split(/\r?\n/).forEach((line, i) => {
      if (!line.includes(MARKER)) return;
      marked++;
      const match = line.match(LINE_VERSION);
      if (match) found.push({ where: `${file}:${i + 1} (${MARKER})`, version: match[0], file, line: i });
      else problems.push(`${file}:${i + 1} is marked ${MARKER} but holds no version.`);
    });
    if (!marked) {
      problems.push(
        `${file} has no line marked ${MARKER}, so Release Please cannot update its version. ` +
          (/\.xsd$/i.test(file)
            ? 'Regenerate it with "npm run xsd:gen" (the descriptor needs a "version").'
            : `Mark the line that holds the version with a "${MARKER}" comment.`)
      );
    }
  }

  // Release Please looks an extra-files path up in the repository as written
  // (addPath in its src/strategies/base.ts). For the root package it drops
  // leading and trailing slashes, and it stops with "illegal pathing
  // characters" on a "." or ".." segment or a leading "~". It resolves neither a
  // backslash nor an empty segment, so it never finds a file under such a path.
  const ILLEGAL_PATH = /((^|\/)\.{1,2}|^~|^\/*)+\//;

  // The path Release Please looks up for `raw`, or null after recording why it
  // cannot use it.
  function releasePath(raw, at) {
    const path = raw.replace(/^\/+/, '');
    const trimmed = path.replace(/\/+$/, '');
    if (ILLEGAL_PATH.test(path) || raw.includes('\\') || trimmed.split('/').includes('')) {
      problems.push(
        `${at}: Release Please cannot use the path "${raw}" (it rejects a "." or ".." segment and a leading "~", ` +
          'and finds no file under a path with a backslash or an empty segment). Write it relative to the ' +
          'repository root, with "/" between the segments.'
      );
      return null;
    }
    return trimmed;
  }

  /**
   * The "extra-files" of the root package, each as { type, path, keys? },
   * in config order, read the way Release Please reads them. Release Please
   * applies top-level options to every package unless the package sets its own.
   */
  function extraFiles(config) {
    const pkg = config.packages?.[PACKAGE];
    if (!pkg || typeof pkg !== 'object') {
      problems.push(`${RELEASE_CONFIG} has no "packages" entry "${PACKAGE}", the package this repository releases.`);
      return [];
    }
    const list = pkg['extra-files'] ?? config['extra-files'] ?? [];
    if (!Array.isArray(list)) {
      problems.push(`${RELEASE_CONFIG}: "extra-files" must be a list.`);
      return [];
    }
    const entries = [];
    list.forEach((entry, i) => {
      const at = `${RELEASE_CONFIG}: extra-files[${i}]`;
      if (typeof entry === 'string') {
        // A plain path gets its updater from its extension: "$.version" for
        // .json (plus the generic updater, which needs a marker JSON cannot
        // carry), updaters of their own for .yaml, .yml, .toml and .xml, and
        // the generic updater for any other file.
        const path = releasePath(entry, at);
        if (path === null) return;
        if (entry.endsWith('.json')) {
          entries.push({ type: 'json', path, keys: ['version'] });
        } else if (/\.(?:ya?ml|toml|xml)$/.test(entry)) {
          problems.push(
            `${at} (${entry}): Release Please updates this file type with an updater this check cannot read; ` +
              'extend tools/lib/versions.mjs before you use one.'
          );
        } else {
          entries.push({ type: 'generic', path });
        }
        return;
      }
      if (!entry || typeof entry !== 'object' || typeof entry.path !== 'string' || !entry.path) {
        problems.push(`${at} is neither a path nor an object with a "path".`);
        return;
      }
      if (entry.glob) {
        problems.push(
          `${at} (${entry.path}): this check cannot expand a "glob" entry; list the files one by one, or ` +
            'extend tools/lib/versions.mjs before you use one.'
        );
        return;
      }
      const { type } = entry;
      if (type === undefined) {
        problems.push(
          `${at} (${entry.path}) has no "type", and Release Please stops with "unsupported extraFile type" on it. ` +
            'Give it "type": "json" (with "jsonpath") or "type": "generic".'
        );
        return;
      }
      const path = releasePath(entry.path, `${at} (${entry.path})`);
      if (path === null) return;
      if (type === 'json') {
        const keys = jsonpathKeys(entry.jsonpath);
        if (!keys) {
          problems.push(
            `${at} (${entry.path}): this check reads a json updater's "jsonpath" only as "$" followed by .key ` +
              `or ['key'] steps, e.g. "$.version" (found ${JSON.stringify(entry.jsonpath) ?? 'nothing'}).`
          );
          return;
        }
        entries.push({ type, path, keys });
      } else if (type === 'generic') {
        entries.push({ type, path });
      } else {
        problems.push(
          `${at} (${entry.path}): this check cannot read a "${type}" updater; extend tools/lib/versions.mjs ` +
            'before you use one.'
        );
      }
    });
    return entries;
  }

  /**
   * The entries that must be in extra-files, each as { type, path, keys?, why }:
   * the descriptors .bpmnlintrc registers, their XSDs, and the package.json and
   * lockfile entry of each published lint plugin.
   */
  function requiredExtraFiles() {
    const required = [];
    try {
      for (const { path, own } of loadDescriptors({ root })) {
        if (!own) continue;
        required.push({ type: 'json', path, keys: ['version'], why: `the moddle descriptor ${LINT_CONFIG} registers` });
        required.push({ type: 'generic', path: path.replace(/\.json$/, '.xsd'), why: `the XSD generated from ${path}` });
      }
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      for (const p of err.problems) problems.push(p);
    }
    try {
      for (const { dir, manifest } of lintPluginWorkspaces({ root })) {
        if (manifest.private) continue;
        const plugin = `the published lint plugin ${manifest.name}`;
        const workspace = posix.normalize(dir);
        required.push({ type: 'json', path: `${workspace}/package.json`, keys: ['version'], why: plugin });
        required.push({ type: 'json', path: LOCKFILE, keys: ['packages', workspace, 'version'], why: `the workspace entry of ${plugin}` });
      }
    } catch (err) {
      problems.push(`cannot read the lint-plugin workspaces of package.json: ${err.message}`);
    }
    return required;
  }

  // The reference.
  jsonVersion(MANIFEST, [PACKAGE]);
  const reference = found[0];
  if (reference && !SEMVER.test(reference.version)) {
    problems.push(`${MANIFEST} "${PACKAGE}" is "${reference.version}", which is not a SemVer version.`);
  }

  // The node release type's own files: package.json and the committed lockfile
  // (CONTRIBUTING.md, Lockfile), its root and the root package.
  jsonVersion('package.json', ['version']);
  jsonVersion(LOCKFILE, ['version']);
  jsonVersion(LOCKFILE, ['packages', '', 'version']);

  // Every extra-files entry: it must exist, and it is read the way its updater writes it.
  const config = readJson(RELEASE_CONFIG);
  const listed = config && typeof config === 'object' ? extraFiles(config) : [];
  const RENAMED =
    'Release Please only logs an extra-files path it cannot find and carries on, so nothing would bump ' +
    'that file\'s version any more. If you renamed or moved the file, point the entry at its new path ' +
    '(docs/using-the-template.md, Where the names are).';
  for (const entry of listed) {
    if (!existsSync(join(root, entry.path))) {
      // A file already read above (the lockfile) was reported there, with its own advice.
      if (!parsed.has(entry.path)) {
        problems.push(`${RELEASE_CONFIG}: the extra-files path ${entry.path} does not exist. ${RENAMED}`);
      }
    } else if (entry.type === 'json') {
      jsonVersion(entry.path, entry.keys);
    } else {
      markedVersions(entry.path);
    }
  }

  // Every file that carries the release version must be in extra-files, with the right updater.
  const sameKeys = (a, b) => a.length === b.length && a.every((key, i) => key === b[i]);
  // The jsonpath to suggest: ['packages', 'a/b', 'version'] -> $.packages['a/b'].version
  const jsonpathOf = (keys) =>
    `$${keys.map((key) => (/^[A-Za-z_$][\w$-]*$/.test(key) ? `.${key}` : `['${key}']`)).join('')}`;
  for (const { type, path, keys, why } of requiredExtraFiles()) {
    const label = type === 'json' && !sameKeys(keys, ['version']) ? `${path} ${pathLabel(keys)}` : path;
    const entries = listed.filter((e) => e.path === path);
    const expected =
      type === 'json'
        ? `{ "type": "json", "path": "${path}", "jsonpath": "${jsonpathOf(keys)}" }`
        : `"${path}" (a generic updater)`;
    if (!entries.length) {
      problems.push(
        `${label} (${why}) carries the release version, but it is not in the "extra-files" of ` +
          `${RELEASE_CONFIG}, so Release Please would never bump it. Add ${expected}.`
      );
    } else if (!entries.some((e) => e.type === type && (type !== 'json' || sameKeys(e.keys, keys)))) {
      problems.push(`${RELEASE_CONFIG}: list ${label} (${why}) in "extra-files" as ${expected}.`);
    }
  }

  return { problems, found, reference };
}

/** "owner/repo" that the "repository" of a package.json names, in lowercase, or null. */
export function repositoryOf(manifest) {
  const { repository } = manifest;
  const url = normalizeRepositoryUrl(typeof repository === 'string' ? repository : repository?.url);
  return /(?:^|[/:])([^/:]+\/[^/:]+)$/.exec(url)?.[1].toLowerCase() ?? null;
}

// The links Release Please writes into every CHANGELOG.md entry; $1 is "owner/repo".
const CHANGELOG_LINK = /https?:\/\/[^/\s]+\/([^/\s]+\/[^/\s]+)\/(?:compare|commit|issues)\//g;

/**
 * Whose releases CHANGELOG.md holds.
 * @param {{ root: string, manifest: object }} options `manifest`: the root package.json
 * @returns {'none'|'template'|'own'} 'none': there is no CHANGELOG.md;
 *   'template': this is not the template, but every release in the file links
 *   to it and to nothing else; 'own': anything else, the template's own
 *   changelog included
 */
export function changelogOwner({ root, manifest }) {
  const file = join(root, CHANGELOG);
  if (!existsSync(file)) return 'none';
  const releases = readFileSync(file, 'utf8').split(/^(?=## )/m).slice(1);
  const inherited = releases.length > 0 && releases.every((release) => {
    const linked = [...release.matchAll(CHANGELOG_LINK)].map((m) => m[1].toLowerCase());
    return linked.length > 0 && linked.every((slug) => slug === TEMPLATE_REPOSITORY);
  });
  return inherited && repositoryOf(manifest) !== TEMPLATE_REPOSITORY ? 'template' : 'own';
}
