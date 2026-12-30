// Every place that carries the release version, read from one list.
//
// Release Please writes the version into .release-please-manifest.json,
// package.json, package-lock.json and the "extra-files" of
// release-please-config.json. releaseVersions() reads the same places, in the
// way Release Please does, and reports what would keep it from bumping one of
// them; tools/check-versions.mjs explains the rules.
//
// A repository releases one package: the single entry of "packages" in
// release-please-config.json. Its key is the package's directory, "." for the
// root or a workspace such as "extension" (releasePackage()). Two commands use
// the list:
//   - tools/check-versions.mjs (npm run versions) compares the versions and
//     never writes;
//   - tools/reset-version.mjs (npm run version:reset) sets them all to 0.0.0,
//     once, in a repository created from the template.
//
// changelogOwner() tells whether CHANGELOG.md still holds the releases of the
// template a repository was created from. afterCandidate() names the versions
// that usually follow a release candidate.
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
    '(CONTRIBUTING.md#lockfile).'
};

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
 * The one package Release Please releases here, from a parsed
 * release-please-config.json.
 * @param {object} config
 * @returns {{ path?: string, problem?: string }} `path`: the key of the
 *   package, which is its directory from the repository root ("." or e.g.
 *   "extension"); `problem`: why there is none
 */
export function releasePackage(config) {
  const packages = config && typeof config === 'object' ? config.packages : undefined;
  const keys = packages && typeof packages === 'object' && !Array.isArray(packages) ? Object.keys(packages) : [];
  if (keys.length !== 1) {
    return {
      problem: `${RELEASE_CONFIG} must have exactly one entry under "packages", the package this repository ` +
        'releases: "." for the root, or its directory, such as "extension" (found ' +
        `${keys.length ? keys.map((key) => JSON.stringify(key)).join(', ') : 'none'}).`
    };
  }
  const [path] = keys;
  const parts = path.split('/');
  if (path !== '.' && (path.includes('\\') || parts.some((part) => ['', '.', '..'].includes(part)))) {
    return {
      problem: `${RELEASE_CONFIG}: the package "${path}" must be "." or a directory from the repository root, ` +
        'written with "/" and without "." or ".." segments or a trailing "/".'
    };
  }
  return { path };
}

/**
 * The directory of the released package, for a tool that needs nothing else:
 * "." while there is no release-please-config.json (a scratch tree).
 * @param {{ root: string }} options the repository root
 * @returns {{ path: string, problem?: string }}
 */
export function releasePackagePath({ root }) {
  let config;
  try {
    config = JSON.parse(readFileSync(join(root, RELEASE_CONFIG), 'utf8'));
  } catch (err) {
    return err.code === 'ENOENT' ? { path: '.' } : { path: '.', problem: `cannot read ${RELEASE_CONFIG}: ${err.message}` };
  }
  const { path = '.', problem } = releasePackage(config);
  return { path, problem };
}

/**
 * Read every place that carries the release version.
 * @param {{ root: string }} options the repository root
 * @returns {{ problems: string[], found: { where: string, version: string,
 *   file: string, keys?: string[], line?: number }[], reference?: object, path: string }}
 *   `problems`: what cannot be read, or what Release Please would not bump;
 *   `reference`: the entry of `found` for the manifest, the release Release
 *   Please tracks; `path`: the directory of the released package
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

  // The version a YAML file holds under a top-level key, as in CITATION.cff:
  // the only form of a yaml updater this check reads.
  function yamlVersion(file, key) {
    const text = read(file);
    if (text === null) return;
    const lines = text.split(/\r?\n/);
    const start = `${key}:`;
    const at = lines.findIndex((line) => line.startsWith(start));
    const value = at < 0 ? undefined : /^\s*(['"]?)([^'"\s#]+)\1\s*(?:#.*)?$/.exec(lines[at].slice(start.length))?.[2];
    if (value === undefined) {
      problems.push(`${file}: no top-level "${key}" with a plain value${at < 0 ? '' : ` (line ${at + 1})`}.`);
      return;
    }
    found.push({ where: `${file}:${at + 1} (${key})`, version: value, file, line: at });
  }

  // The package this repository releases, and a file in its directory.
  const config = readJson(RELEASE_CONFIG);
  const release = config === null ? {} : releasePackage(config);
  if (release.problem) problems.push(release.problem);
  const PACKAGE = release.path ?? '.';
  const inPackage = (file) => (PACKAGE === '.' ? file : `${PACKAGE}/${file}`);
  // A path from the repository root, as an extra-files entry has to name it.
  const written = (path) => {
    if (PACKAGE === '.') return path;
    return path.startsWith(`${PACKAGE}/`) ? path.slice(PACKAGE.length + 1) : `/${path}`;
  };

  // Release Please looks an extra-files path up relative to the package's
  // directory, or from the repository root if the package is the root or the
  // path starts with "/" (addPath in its src/strategies/base.ts). It drops
  // trailing slashes, and it stops with "illegal pathing characters" on a "."
  // or ".." segment or a leading "~". It resolves neither a backslash nor an
  // empty segment, so it never finds a file under such a path.
  const ILLEGAL_PATH = /((^|\/)\.{1,2}|^~|^\/*)+\//;

  // The path from the repository root that Release Please looks up for `raw`,
  // or null after recording why it cannot use it.
  function releasePath(raw, at) {
    const path = PACKAGE === '.' || raw.startsWith('/') ? raw.replace(/^\/+/, '') : `${PACKAGE}/${raw}`;
    const trimmed = path.replace(/\/+$/, '');
    if (ILLEGAL_PATH.test(path) || raw.includes('\\') || trimmed.split('/').includes('')) {
      problems.push(
        `${at}: Release Please cannot use the path "${raw}" (it rejects a "." or ".." segment and a leading "~", ` +
          'and finds no file under a path with a backslash or an empty segment). Write it ' +
          (PACKAGE === '.' ? 'relative to the repository root' : `relative to ${PACKAGE}/, or from the repository root with a leading "/"`) +
          ', with "/" between the segments.'
      );
      return null;
    }
    return trimmed;
  }

  /**
   * The "extra-files" of the released package, each as { type, path, keys? }
   * with `path` from the repository root, in config order, read the way
   * Release Please reads them. Release Please applies top-level options to
   * every package unless the package sets its own.
   */
  function extraFiles() {
    const pkg = config.packages?.[PACKAGE];
    if (!pkg || typeof pkg !== 'object') {
      if (!release.problem) problems.push(`${RELEASE_CONFIG}: the "packages" entry "${PACKAGE}" must be an object.`);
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
        } else if (/\.ya?ml$/.test(entry)) {
          entries.push({ type: 'yaml', path, keys: ['version'] });
        } else if (/\.(?:toml|xml)$/.test(entry)) {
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
      } else if (type === 'yaml') {
        const keys = jsonpathKeys(entry.jsonpath);
        if (keys?.length !== 1) {
          problems.push(
            `${at} (${entry.path}): this check reads a yaml updater's "jsonpath" only as one top-level key, ` +
              `e.g. "$.version" (found ${JSON.stringify(entry.jsonpath) ?? 'nothing'}).`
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
   * the descriptors .bpmnlintrc registers, the XSD next to each, the package.json
   * and lockfile entry of each published lint plugin, and the lockfile entry of
   * a released package that is a workspace. A repository without .bpmnlintrc
   * registers no descriptor. An XSD kept elsewhere is checked like any other
   * entry once it is listed.
   */
  function requiredExtraFiles() {
    const required = [];
    try {
      for (const { path, own } of existsSync(join(root, LINT_CONFIG)) ? loadDescriptors({ root }) : []) {
        if (!own) continue;
        required.push({ type: 'json', path, keys: ['version'], why: `the moddle descriptor ${LINT_CONFIG} registers` });
        const xsd = path.replace(/\.json$/, '.xsd');
        if (existsSync(join(root, xsd))) required.push({ type: 'generic', path: xsd, why: `the XSD generated from ${path}` });
      }
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      for (const p of err.problems) problems.push(p);
    }
    // Release Please's node type writes the lockfile in the package's own
    // directory only: the entry of a workspace in the root lockfile needs an updater.
    if (PACKAGE !== '.' && existsSync(join(root, LOCKFILE)) && typeof readJson(LOCKFILE)?.packages?.[PACKAGE]?.version === 'string') {
      required.push({ type: 'json', path: LOCKFILE, keys: ['packages', PACKAGE, 'version'], why: 'the workspace entry of the released package' });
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

  // The node release type's own files: the package.json of the package and the
  // lockfile next to it, its root and the root package. For the root package
  // that is the committed lockfile (CONTRIBUTING.md#lockfile); a workspace
  // seldom has one of its own.
  jsonVersion(inPackage('package.json'), ['version']);
  const lockfile = inPackage(LOCKFILE);
  if (PACKAGE === '.' || existsSync(join(root, lockfile))) {
    jsonVersion(lockfile, ['version']);
    jsonVersion(lockfile, ['packages', '', 'version']);
  }

  // Every extra-files entry: it must exist, and it is read the way its updater writes it.
  const listed = config && typeof config === 'object' ? extraFiles() : [];
  const RENAMED =
    'Release Please only logs an extra-files path it cannot find and carries on, so nothing would bump ' +
    'that file\'s version any more. If you renamed or moved the file, point the entry at its new path ' +
    '(docs/using-the-template.md#renaming-the-placeholder).';
  for (const entry of listed) {
    if (!existsSync(join(root, entry.path))) {
      // A file already read above (the lockfile) was reported there, with its own advice.
      if (!parsed.has(entry.path)) {
        problems.push(`${RELEASE_CONFIG}: the extra-files path ${entry.path} does not exist. ${RENAMED}`);
      }
    } else if (entry.type === 'json') {
      jsonVersion(entry.path, entry.keys);
    } else if (entry.type === 'yaml') {
      yamlVersion(entry.path, entry.keys[0]);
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
        ? `{ "type": "json", "path": "${written(path)}", "jsonpath": "${jsonpathOf(keys)}" }`
        : `"${written(path)}" (a generic updater)`;
    if (!entries.length) {
      problems.push(
        `${label} (${why}) carries the release version, but it is not in the "extra-files" of ` +
          `${RELEASE_CONFIG}, so Release Please would never bump it. Add ${expected}.`
      );
    } else if (!entries.some((e) => e.type === type && (type !== 'json' || sameKeys(e.keys, keys)))) {
      problems.push(`${RELEASE_CONFIG}: list ${label} (${why}) in "extra-files" as ${expected}.`);
    }
  }

  return { problems, found, reference, path: PACKAGE };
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
 * Whose releases CHANGELOG.md holds: the one Release Please writes, in the
 * directory of the released package.
 * @param {{ root: string, manifest: object, path?: string }} options `manifest`: the
 *   package.json of the released package; `path`: its directory (default: the root)
 * @returns {'none'|'template'|'own'} 'none': there is no CHANGELOG.md;
 *   'template': this is not the template, but every release in the file links
 *   to it and to nothing else; 'own': anything else, the template's own
 *   changelog included
 */
export function changelogOwner({ root, manifest, path = '.' }) {
  const file = join(root, path, CHANGELOG);
  if (!existsSync(file)) return 'none';
  const releases = readFileSync(file, 'utf8').split(/^(?=## )/m).slice(1);
  const inherited = releases.length > 0 && releases.every((release) => {
    const linked = [...release.matchAll(CHANGELOG_LINK)].map((m) => m[1].toLowerCase());
    return linked.length > 0 && linked.every((slug) => slug === TEMPLATE_REPOSITORY);
  });
  return inherited && repositoryOf(manifest) !== TEMPLATE_REPOSITORY ? 'template' : 'own';
}

/**
 * The versions that usually follow a release candidate: the next one and the
 * final one. Release Please proposes neither by itself. It keeps the suffix and
 * counts the other numbers: 1.0.1-rc.1 after 1.0.0-rc.1 and a fix.
 * @param {string} [version]
 * @returns {{ next: string, final: string } | null} null if `version` is no candidate
 */
export function afterCandidate(version) {
  const [, final, suffix] = /^(\d+\.\d+\.\d+)-([^+]+)/.exec(version) ?? [];
  if (!final) return null;
  const next = /\d+$/.test(suffix) ? suffix.replace(/\d+$/, (n) => Number(n) + 1) : `${suffix}.1`;
  return { next: `${final}-${next}`, final };
}
