// Which moddle descriptors the extension has, read from one place.
//
// The "moddleExtensions" map in .bpmnlintrc is the single source of truth:
// bpmnlint registers what it lists, and the tools read the same list through
// loadDescriptors() (the round-trip, the XSD generator and its drift guard,
// xsd:ext) instead of hard-coding a descriptor path. Adding or renaming a
// descriptor means changing that entry, nothing in tools/.
//
// loadDescriptors() fails unless the list is complete and usable:
//   - every extension/model/*.json is registered (a descriptor that nothing
//     loads leaves its data untyped: bpmn-moddle keeps it as generic elements,
//     and every check passes over it);
//   - every entry resolves (as bpmnlint resolves it: like require() from the
//     repository root), is a JSON descriptor with a "prefix" and a "uri", and
//     is listed under its own prefix (the key is the prefix bpmn-moddle
//     registers it under; another key could replace a built-in package such
//     as "bpmn");
//   - no two entries share a prefix or a uri;
//   - at least one entry is a descriptor of this repository ("own": a file in
//     the repository, not in node_modules). An entry that resolves into a
//     package (a third-party extension the examples use) is loaded as well,
//     but its data is not checked here.
//
// It also holds the namespace rules that several checks share (see
// bindingProblems): a registered prefix bound to another URI, and another
// format version of a registered namespace.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repository root. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The bpmnlint configuration that registers the descriptors, relative to the root. */
export const LINT_CONFIG = '.bpmnlintrc';
/** Where the extension's own descriptors live, relative to the root. */
export const MODEL_DIR = 'extension/model';

/** Thrown by loadDescriptors(); `problems` lists every problem found. */
export class ConfigError extends Error {
  constructor(problems) {
    super(problems.join('\n'));
    this.problems = problems;
  }
}

const posixRelative = (from, to) => relative(from, to).split('\\').join('/');
const isInside = (parent, child) => {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};
const real = (file) => {
  try {
    return realpathSync(file);
  } catch {
    return resolve(file);
  }
};

/**
 * The descriptors that `.bpmnlintrc` registers under "moddleExtensions".
 * @param {{ root?: string }} [options] the repository root (default: this checkout)
 * @returns {{ key: string, ref: string, file: string, path: string, own: boolean, descriptor: object }[]}
 *   in .bpmnlintrc order. `file` is absolute, `path` relative to the root;
 *   `own` is false for a descriptor in a package (node_modules).
 * @throws {ConfigError} listing every problem described at the top of this file
 */
export function loadDescriptors({ root = ROOT } = {}) {
  const problems = [];
  const rcFile = join(root, LINT_CONFIG);
  let config;
  try {
    config = JSON.parse(readFileSync(rcFile, 'utf8'));
  } catch (err) {
    throw new ConfigError([
      err.code === 'ENOENT'
        ? `${LINT_CONFIG} not found in ${root}; it registers the moddle descriptors ("moddleExtensions").`
        : `${LINT_CONFIG} cannot be read: ${err.message}`
    ]);
  }
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    throw new ConfigError([`${LINT_CONFIG} must hold a JSON object.`]);
  }
  const map = config.moddleExtensions ?? {};
  if (typeof map !== 'object' || Array.isArray(map) || map === null) {
    throw new ConfigError([`${LINT_CONFIG}: "moddleExtensions" must map each descriptor's prefix to its path.`]);
  }

  // Resolve like bpmnlint, which require()s each entry from the directory it runs in.
  // require() resolves to real paths, so compare with the root's real path.
  const requireFromRoot = createRequire(join(root, 'package.json'));
  const realRoot = real(root);
  const nodeModules = join(realRoot, 'node_modules');
  const entries = [];
  for (const [key, ref] of Object.entries(map)) {
    const at = `${LINT_CONFIG}: moddleExtensions["${key}"]`;
    if (typeof ref !== 'string') {
      problems.push(`${at} must be a path or package specifier string.`);
      continue;
    }
    let file;
    try {
      file = requireFromRoot.resolve(ref);
    } catch (err) {
      problems.push(`${at} -> "${ref}" cannot be resolved from the repository root (${err.code || err.message}).`);
      continue;
    }
    const path = posixRelative(realRoot, real(file));
    let descriptor;
    try {
      descriptor = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      problems.push(`${at} -> ${path} is not a JSON moddle descriptor: ${err.message}`);
      continue;
    }
    if (typeof descriptor?.prefix !== 'string' || !descriptor.prefix || typeof descriptor.uri !== 'string' || !descriptor.uri) {
      problems.push(`${at} -> ${path} has no "prefix" or no "uri", so it is not a moddle descriptor.`);
      continue;
    }
    if (key !== descriptor.prefix) {
      problems.push(`${at} -> ${path}: the key must be the descriptor's prefix "${descriptor.prefix}".`);
    }
    const own = isInside(realRoot, real(file)) && !isInside(nodeModules, real(file));
    entries.push({ key, ref, file, path, own, descriptor });
  }

  for (const field of ['prefix', 'uri']) {
    const seen = new Map();
    for (const e of entries) {
      const value = e.descriptor[field];
      if (seen.has(value)) {
        problems.push(`${LINT_CONFIG}: ${seen.get(value)} and ${e.path} declare the same ${field} "${value}".`);
      } else {
        seen.set(value, e.path);
      }
    }
  }

  // Every descriptor in extension/model/ must be registered.
  const modelDir = join(root, MODEL_DIR);
  if (existsSync(modelDir)) {
    const registered = new Set(entries.map((e) => real(e.file)));
    const models = readdirSync(modelDir, { withFileTypes: true })
      .filter((e) => (e.isFile() || e.isSymbolicLink()) && /\.json$/i.test(e.name))
      .map((e) => join(modelDir, e.name))
      .sort();
    for (const file of models) {
      if (registered.has(real(file))) continue;
      const path = posixRelative(realRoot, real(file));
      let prefix = '<prefix>';
      try {
        prefix = JSON.parse(readFileSync(file, 'utf8')).prefix || prefix;
      } catch {
        // reported by name only; the entry to add is the same
      }
      problems.push(
        `${path} is not registered in ${LINT_CONFIG}: add "${prefix}": "./${path}" to "moddleExtensions". ` +
          'Unregistered, bpmnlint and every check read its data as untyped generic elements and pass over it.'
      );
    }
  }

  if (!problems.length && !entries.some((e) => e.own)) {
    problems.push(
      `${LINT_CONFIG} registers no descriptor of this repository under "moddleExtensions" ` +
        `(e.g. "myext": "./${MODEL_DIR}/myExtension.json"), so there is no extension data to check.`
    );
  }

  if (problems.length) throw new ConfigError(problems);
  return entries;
}

// ---- namespaces --------------------------------------------------------

// A trailing data-format version: "1.0", "2", "v3", optionally followed by "/".
const VERSION = /^v?\d+(?:\.\d+)*\/?$/i;

/**
 * The part of a descriptor `uri` before its trailing data-format version, or
 * null if it has none: "http://example.com/schema/my-extension/1.0" ->
 * "http://example.com/schema/my-extension/".
 */
export function namespaceBase(uri) {
  const m = /^(.*[/#:])v?\d+(?:\.\d+)*\/?$/i.exec(uri);
  return m ? m[1] : null;
}

/**
 * Whether `uri` is another data-format version of `descriptorUri` (or the same
 * namespace without a version): ".../my-extension/1.1", ".../my-extension/2.0"
 * and ".../my-extension" for ".../my-extension/1.0". Never `descriptorUri` itself.
 */
export function isVersionVariant(uri, descriptorUri) {
  const base = namespaceBase(descriptorUri);
  if (!base || typeof uri !== 'string' || uri === descriptorUri) return false;
  if (uri === base || `${uri}${base.slice(-1)}` === base) return true;
  return uri.startsWith(base) && VERSION.test(uri.slice(base.length));
}

/**
 * Namespace declarations that a check must reject, as messages.
 *
 * Always: a registered prefix bound to another URI than its descriptor's
 * `uri` (`xmlns:myext=".../my-extension/1.1"`). bpmn-moddle then reads that
 * data as untyped generic elements, under a renamed prefix ("ns0"), and cannot
 * write the diagram back; the extension XSD does not apply to it either.
 *
 * With `variantsOf`: also any prefix bound to another format version of one of
 * these descriptors' namespaces (see isVersionVariant), e.g. the
 * `xmlns:myext2=".../my-extension/2.0"` of a negative fixture. In a positive
 * fixture that data is never checked as extension data.
 *
 * @param {{ prefix: string, uri: string|null, line?: number }[]} declarations
 *   every namespace declaration of a diagram (prefix "" for xmlns="...")
 * @param {object[]} descriptors the registered descriptors
 * @param {{ variantsOf?: object[] }} [options]
 * @returns {string[]}
 */
export function bindingProblems(declarations, descriptors, { variantsOf = [] } = {}) {
  const problems = [];
  const where = (d) => (d.line ? `line ${d.line}: ` : '');
  const attr = (d) => `${d.prefix ? `xmlns:${d.prefix}` : 'xmlns'}="${d.uri ?? ''}"`;
  for (const d of declarations) {
    const registered = descriptors.find((x) => x.prefix === d.prefix);
    if (registered && d.uri !== registered.uri) {
      problems.push(
        `${where(d)}${attr(d)} binds the registered prefix ${d.prefix} to another namespace than its ` +
          `descriptor's uri "${registered.uri}". bpmn-moddle reads that data as untyped generic elements ` +
          'and cannot save the diagram, and the extension XSD does not apply to it.'
      );
      continue;
    }
    // A registered namespace is never "another version", even if its URI looks like one.
    const variant = !descriptors.some((x) => x.uri === d.uri) && variantsOf.find((x) => isVersionVariant(d.uri, x.uri));
    if (variant) {
      problems.push(
        `${where(d)}${attr(d)} is another format version of the ${variant.prefix} namespace "${variant.uri}". ` +
          `bpmn-moddle reads that data as untyped generic elements, so no check sees it as ${variant.prefix} data. ` +
          `A positive fixture must use "${variant.uri}"; data in another format version belongs in examples/invalid/.`
      );
    }
  }
  return problems;
}
