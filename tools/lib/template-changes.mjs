// What the template changed since a repository was created from it.
//
// GitHub copies a template as one commit without its history, so nothing links
// a copy to the template commit it came from. This finds that commit, reads
// the template at that commit ("base") and now ("theirs"), renames both to the
// repository's own names and compares them with the repository's HEAD ("ours"):
//
//   take     the template changed or removed the file, the repository did not
//   new      the template added the file
//   both     both changed it: git has to merge it (tools/template-update.mjs)
//   left     the repository has deleted the file, or has something else in its
//            place (a link where the template has a directory): it stays so
//
// Only the files the template maintains are compared this way: the list
// "maintained" in template-files.json, read from the template's current commit,
// so that an older copy of this file knows of paths added since. The extension
// (except its README.md, the conventions docs/using-the-template.md links to),
// the examples and the pages about the repository itself belong to the
// repository. They are listed when the template changed its own (`yours`) or
// added one (`added`), and compared like the others only on request
// (`include`), then from the commit the repository was created from: what an
// earlier update left out is still missing. Of package.json, the entries of
// MERGED_FIELDS are compared one by one; other fields the template changed are
// listed, or compared on request.
//
// Everything is read from git objects, never from the working directory, so
// line endings and uncommitted changes play no part. Used by
// tools/template-status.mjs and tools/template-update.mjs, which also run on
// another repository (--root) and must work there without `npm ci`: only
// Node.js built-ins and git.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { LINT_CONFIG, namespaceBase } from './config.mjs';
import { CHANGELOG, MANIFEST, TEMPLATE_REPOSITORY } from './versions.mjs';

/** Where the template lives, and the branch a copy is made from. */
export const TEMPLATE_URL = `https://github.com/${TEMPLATE_REPOSITORY}.git`;
export const TEMPLATE_REF = 'main';
/** Records the template commit a repository is up to date with. */
export const RECORD = '.template.json';

const LISTS = 'tools/lib/template-files.json';
/**
 * `maintained`: the files and directories the template maintains.
 * `notRenamed`: these keep the template's names after the rename
 * (docs/using-the-template.md#renaming-the-placeholder).
 */
export const FILES = JSON.parse(readFileSync(new URL('./template-files.json', import.meta.url), 'utf8'));
/** The fields of package.json that are merged entry by entry. */
const MERGED_FIELDS = ['engines', 'devEngines', 'scripts', 'devDependencies'];
// These describe the package itself, so the template's own values say nothing.
const OWN_FIELDS = ['name', 'version', 'description', 'keywords', 'author', 'license', 'repository', 'homepage', 'bugs'];
// Written by Release Please or npm, in the template as in a copy.
const GENERATED = [CHANGELOG, MANIFEST, 'package-lock.json'];
const PACKAGE_JSON = 'package.json';

/** Thrown for a situation the user has to resolve; the message says how. */
export class TemplateError extends Error {}

// ---- git ---------------------------------------------------------------

// Git exports these to hooks and `git rebase --exec`; they would point every
// command below at that repository instead of `dir`.
const LOCAL = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_PREFIX'];
const ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => !LOCAL.includes(key)));

/**
 * A function that runs git in `dir`. It returns stdout, as a string without
 * the last line break, or as a Buffer with { raw: true }; with { status: true }
 * it returns { status, out, err } instead of throwing when git fails.
 */
export function gitIn(dir, fixed = {}) {
  return (args, { input, env = {}, raw = false, status = false } = {}) => {
    // log.showSignature would mix the output of gpg into every `git log`.
    const r = spawnSync('git', ['-c', 'log.showSignature=false', ...args], {
      cwd: dir, env: { ...ENV, ...fixed, ...env }, input, maxBuffer: 1 << 30
    });
    if (r.error) throw new TemplateError(existsSync(dir) ? `cannot run git: ${r.error.message}` : `${dir} does not exist.`);
    const err = r.stderr.toString().trim();
    if (status) return { status: r.status, out: r.stdout.toString().trimEnd(), err };
    if (r.status !== 0) throw new TemplateError(`git ${args[0]} failed in ${dir}: ${err}`);
    return raw ? r.stdout : r.stdout.toString().replace(/\n$/, '');
  };
}

/** The top directory of the repository in `dir`, which must be `dir` itself. */
export function repositoryRoot(dir) {
  const git = gitIn(dir);
  if (git(['rev-parse', '--show-prefix'])) {
    throw new TemplateError(`${dir} is a directory inside another repository. A copy of the template has to be a repository of its own.`);
  }
  return git(['rev-parse', '--show-toplevel']);
}

/**
 * The files of a commit: { files: Map<path, { mode, id }>, read(path), text(path), json(path), load(paths) }.
 * load() reads many files with one git process, for the reads that follow.
 */
export function snapshot(git, commit) {
  const files = new Map();
  for (const entry of git(['ls-tree', '-r', '-z', '--full-tree', commit]).split('\0')) {
    // A submodule is a "commit"; it occupies its path like a file.
    const m = /^(\d+) (?:blob|commit) (\w+)\t(.+)$/s.exec(entry);
    if (m) files.set(m[3], { mode: m[1], id: m[2] });
  }
  const contents = new Map();
  const load = (paths) => {
    const ids = [...new Set(paths.map((path) => files.get(path)).filter((file) => file && file.mode !== '160000').map(({ id }) => id))]
      .filter((id) => !contents.has(id));
    if (!ids.length) return;
    // For each: "<id> blob <size>", a line break, the content, a line break.
    const out = git(['cat-file', '--batch'], { input: `${ids.join('\n')}\n`, raw: true });
    let at = 0;
    for (const id of ids) {
      const end = out.indexOf('\n', at);
      const size = Number(out.toString('latin1', at, end).split(' ')[2]);
      contents.set(id, out.subarray(end + 1, end + 1 + size));
      at = end + size + 2;
    }
  };
  const read = (path) => {
    load([path]);
    return contents.get(files.get(path)?.id) ?? null;
  };
  const text = (path) => read(path)?.toString() ?? null;
  const json = (path) => {
    try {
      return JSON.parse(text(path));
    } catch {
      return null;
    }
  };
  return { files, read, text, json, load };
}

/**
 * A bare clone of the template in a temporary directory; call remove() when
 * done. It has every branch, so that a commit recorded from another one
 * (template-update.mjs --ref) is still found.
 */
export function cloneTemplate({ url = TEMPLATE_URL, ref = TEMPLATE_REF } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'template-'));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  // GIT_DIR: with safe.bareRepository=explicit, git finds no bare repository by itself.
  const git = gitIn(dir, { GIT_DIR: dir });
  try {
    const r = gitIn(tmpdir())(['clone', '-q', '--bare', '--no-tags', '--branch', ref, '--', url, dir], { status: true });
    if (r.status !== 0) throw new TemplateError(`cannot read the branch ${ref} of the template ${url}: ${r.err}`);
    return { git, head: git(['rev-parse', 'HEAD']), remove };
  } catch (err) {
    remove();
    throw err;
  }
}

// ---- the starting point ------------------------------------------------

/**
 * The template commit `ours` is up to date with: `start` if given, else the one
 * `recorded` in .template.json, else the one with the same files as the first
 * commit of the repository.
 */
export function findStart({ git, template, ours, start, recorded = ours.json(RECORD)?.commit }) {
  const known = (rev) => template.git(['rev-parse', '-q', '--verify', `${rev}^{commit}`], { status: true });
  const lasting = 'and to keep it: npm run template:update -- --record --start <sha>';
  const given = start ?? recorded;
  if (given) {
    const r = /^[0-9a-f]{7,64}$/i.test(given) ? known(given) : { status: 1 };
    if (r.status === 0) return r.out;
    throw new TemplateError(
      `${start ? '--start' : RECORD}: "${given}" is no commit of the template. Pass the commit you are up to date with: --start <sha>, ${lasting}.`
    );
  }
  if (git(['rev-parse', '--is-shallow-repository']) === 'true') {
    throw new TemplateError('this clone has no full history, so the first commit is unknown. Run "git fetch --unshallow" first, or pass --start <sha>.');
  }
  const roots = git(['rev-list', '--max-parents=0', 'HEAD']).split('\n');
  const own = roots.at(-1);
  if (known(own).status === 0) {
    throw new TemplateError('this is the template itself, or a fork of it: it shares the template\'s history. Merge from the template instead.');
  }
  const trees = new Set(roots.map((root) => git(['rev-parse', `${root}^{tree}`])));
  const history = template.git(['log', '--format=%H %T', 'HEAD']).split('\n').map((line) => line.split(' '));
  const match = history.find(([, tree]) => trees.has(tree));
  if (match) return match[0];
  // The author date: unlike the committer date, it survives an amended first commit.
  const created = git(['log', '-1', '--format=%aI', own]);
  const before = template.git(['log', '-1', '--format=%h', `--before=${created}`, 'HEAD']);
  throw new TemplateError(
    'no template commit has the same files as the first commit of this repository, so it is unknown what it started from. ' +
      `Pass that commit: --start <sha>, ${lasting}.` +
      `${before ? ` The template's last commit before your first one (${created.slice(0, 10)}) is ${before}.` : ''}`
  );
}

/**
 * The template commit the repository's own files (`include`) are compared from.
 * An update leaves them out, so what it recorded says nothing about them: that
 * is the commit the repository was created from or, if it cannot be found, the
 * first one ever recorded.
 */
function findOrigin({ git, template, ours, start }) {
  try {
    return findStart({ git, template, ours, recorded: null });
  } catch (err) {
    if (!(err instanceof TemplateError)) throw err;
    const first = git(['log', '--format=%H', '--diff-filter=A', '--', RECORD]).split('\n').filter(Boolean).at(-1);
    const recorded = first && snapshot(git, first).json(RECORD)?.commit;
    return recorded ? findStart({ git, template, ours, recorded }) : start;
  }
}

// ---- names -------------------------------------------------------------

const capital = (s) => s && s[0].toUpperCase() + s.slice(1);
const small = (s) => s && s[0].toLowerCase() + s.slice(1);

/**
 * The names the sample extension goes by, in every form the rename replaces
 * (docs/using-the-template.md#renaming-the-placeholder), read from the files
 * that set them. A name that is not found is undefined.
 */
export function namesOf({ files, json }) {
  const only = (pattern) => {
    const found = [...files.keys()].map((file) => pattern.exec(file)?.[1]).filter(Boolean);
    return found.length === 1 ? found[0] : undefined;
  };
  const directory = only(/^(extension\/lint\/[^/]+)\/package\.json$/);
  const plugin = directory && json(`${directory}/package.json`)?.name;
  // The registered descriptor the lint plugin is for, among those of the repository itself.
  const own = Object.values(json(LINT_CONFIG)?.moddleExtensions ?? {})
    .filter((ref) => typeof ref === 'string' && ref.startsWith('.'))
    .map((ref) => posix.normalize(ref))
    .filter((ref) => files.has(ref) && json(ref));
  const path = own.find((ref) => plugin?.endsWith(`bpmnlint-plugin-${json(ref).prefix}`)) ?? own[0];
  const { prefix, name, uri } = (path && json(path)) || {};
  const base = (typeof uri === 'string' && namespaceBase(uri)) || undefined;
  const identifier = only(/\/([A-Z]\w*)PropertiesProvider\.js$/) ?? capital(prefix);
  return {
    namespace: base,
    directory,
    package: json(PACKAGE_JSON)?.name,
    plugin,
    kebab: base?.slice(0, -1).split(/[/#:]/).at(-1),
    file: path && posix.basename(path, '.json'),
    name,
    Identifier: identifier,
    identifier: small(identifier),
    Prefix: capital(prefix),
    PREFIX: prefix?.toUpperCase(),
    prefix
  };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// The longest first: "a-b" must not be taken for the "b" inside it.
const anyOf = (names) => new RegExp([...names].sort((a, b) => b.length - a.length).map(escape).join('|') || '(?!)', 'g');

/**
 * What the repository calls each of the template's names: Map<name, own name>.
 *
 * The rename lets every name be chosen freely, and the files that set them may
 * have moved or multiplied since. So the lines decide that are the same in the
 * template and in the repository except for the names: each votes for what
 * stands in the place of a name. What namesOf() finds counts more than one
 * such line, which can be a coincidence, and less than two.
 */
export function ownNames({ base, theirs, ours, notRenamed = FILES.notRenamed }) {
  const [then, now, here] = [base, theirs, ours].map(namesOf);
  const names = new Set([...Object.values(now), ...Object.values(then)].filter(Boolean));
  const pattern = anyOf(names);
  const votes = new Map([...names].map((name) => [name, new Map()]));
  const vote = (name, value, weight) => votes.get(name).set(value, (votes.get(name).get(value) ?? 0) + weight);
  for (const [key, value] of Object.entries(here)) {
    for (const name of new Set([now[key], then[key]])) if (name && value) vote(name, value, 1.5);
  }
  const common = [...base.files].filter(([path, { mode }]) => mode !== '120000' && ours.files.has(path))
    .map(([path]) => path).filter((path) => !GENERATED.includes(path) && !notRenamed.includes(path));
  for (const tree of [base, ours]) tree.load?.(common);
  for (const path of common) {
    const lines = new Set(base.text(path).split(/\r?\n/).filter((line) => line.search(pattern) !== -1));
    if (!lines.size) continue;
    const own = [...new Set(ours.text(path).split(/\r?\n/))];
    for (const line of lines) {
      const found = [...line.matchAll(pattern)].map((m) => m[0]);
      const between = line.split(pattern);
      const order = [...new Set(found)];
      const shape = between.map((text, i) => {
        if (i === 0) return escape(text);
        const name = found[i - 1];
        const first = found.indexOf(name) === i - 1;
        return `${first ? '([^\\s"\'`<>(){},;]+)' : `\\${order.indexOf(name) + 1}`}${escape(text)}`;
      });
      const same = new RegExp(`^${shape.join('')}$`);
      const matches = own.filter((o) => o.startsWith(between[0]) && o.endsWith(between.at(-1))).map((o) => same.exec(o)).filter(Boolean);
      if (matches.length === 1) order.forEach((name, i) => vote(name, matches[0][i + 1], 1));
    }
  }
  return new Map([...votes].filter(([, values]) => values.size)
    .map(([name, values]) => [name, [...values].reduce((a, b) => (b[1] > a[1] ? b : a))[0]]));
}

/** A function that replaces the template's names in a text with the repository's, each place once. */
export function renamer(names) {
  const pattern = anyOf(names.keys());
  return (text) => text.replace(pattern, (name) => names.get(name));
}

// ---- comparison --------------------------------------------------------

/**
 * `package.json` with the template's changes to MERGED_FIELDS, or with
 * `all` to every field but OWN_FIELDS. An object is merged entry by entry,
 * anything else as a whole. `conflicts` lists what both sides changed, `left`
 * what the repository has deleted, `yours` the fields the template changed that
 * are not merged.
 */
export function mergeManifest({ base, theirs, ours, rename, all = false }) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const [then, now] = [base, theirs].map((value) => JSON.parse(rename(JSON.stringify(value))));
  const merged = structuredClone(ours);
  const [taken, conflicts, left, yours] = [[], [], [], []];
  const merge = (label, target, key, b, t) => {
    const o = target[key];
    if (same(b, t) || same(o, t)) return;
    if (o === undefined && b !== undefined) left.push(label);
    else if (!same(o, b)) conflicts.push({ label, ours: o, theirs: t });
    else {
      taken.push(label);
      if (t === undefined) delete target[key];
      else target[key] = t;
    }
  };
  for (const field of new Set([...Object.keys(then), ...Object.keys(now)])) {
    const [b, t, o] = [then[field], now[field], ours[field]];
    if (OWN_FIELDS.includes(field) || same(b, t) || same(o, t)) continue;
    if (!all && !MERGED_FIELDS.includes(field)) yours.push(field);
    else if ([b, t, o].every((value) => value === undefined || isObject(value)) && isObject(t)) {
      merged[field] ??= {};
      for (const key of new Set([...Object.keys(b ?? {}), ...Object.keys(t)])) merge(`${field}: ${key}`, merged[field], key, b?.[key], t[key]);
      if (o === undefined && !Object.keys(merged[field]).length) delete merged[field];
    } else merge(field, merged, field, b, t);
  }
  return { merged, taken, conflicts, left, yours };
}

/**
 * Compares the repository's HEAD with the template.
 * @param {{ git: Function, template: { git: Function, head: string }, start?: string, include?: string[] }} options
 *   `include`: files and directories of the repository to compare as well, although they are its own; "." for all
 */
export function templateChanges({ git, template, start: given, include = [] }) {
  const ours = snapshot(git, 'HEAD');
  const ourManifest = ours.json(PACKAGE_JSON);
  if (!ourManifest) throw new TemplateError(`${PACKAGE_JSON} is missing or no valid JSON in the last commit.`);
  const start = findStart({ git, template, ours, start: given });
  // `start` can be ahead of the branch compared with, if it was recorded from
  // another one (--ref). Then there is nothing to take over, not even backwards.
  const ahead = template.git(['merge-base', '--is-ancestor', template.head, start], { status: true }).status === 0;
  const head = ahead ? start : template.head;
  const origin = include.length && !given ? findOrigin({ git, template, ours, start }) : start;
  const [base, theirs] = [start, head].map((commit) => snapshot(template.git, commit));
  const first = origin === start ? base : snapshot(template.git, origin);
  for (const tree of [base, theirs, first]) tree.load([...tree.files.keys()]);
  const { maintained, notRenamed } = theirs.json(LISTS) ?? FILES;
  const names = ownNames({ base, theirs, ours, notRenamed });
  const rename = renamer(names);

  const within = (path, entries) => entries.some((entry) => entry === '.' || path === entry || path.startsWith(`${entry}/`));
  const own = (path) => !within(path, maintained);
  const compared = (path) => !own(path) || within(rename(path), include);
  for (const entry of include) {
    const known = [...ours.files.keys(), ...[...theirs.files.keys()].map(rename)].filter((path) => !GENERATED.includes(path));
    if (!known.some((path) => within(path, [entry]))) {
      throw new TemplateError(`--include: "${entry}" is no file or directory to merge. Name it as it is called here, from the top of the repository, such as extension/src.`);
    }
  }
  const baseOf = (path) => (own(path) && compared(path) ? first : base);

  // A file of the template, before the rename. Of the repository's own files,
  // the new version gets the release version of the old one: it is never taken over.
  const versionOf = (tree) => tree.json(PACKAGE_JSON)?.version;
  const contentOf = (tree, path) => {
    const content = tree.read(path);
    const [from, to] = [versionOf(theirs), versionOf(baseOf(path))];
    if (tree !== theirs || !own(path) || !from || !to || theirs.files.get(path).mode === '120000' || content.includes(0)) return content;
    return Buffer.from(content.toString().replace(/^.*(?:"version"|x-release-please-version).*$/gm, (line) => line.replaceAll(from, to)));
  };
  // What a blob is called here: ids are comparable only within one hash algorithm.
  const algorithm = git(['rev-parse', '--show-object-format']);
  const idOf = (content) => createHash(algorithm).update(`blob ${content.length}\0`).update(content).digest('hex');
  const side = (tree, path) => {
    const file = tree.files.get(path);
    if (!file) return null;
    let content = contentOf(tree, path);
    const original = idOf(content);
    if (file.mode !== '120000' && !content.includes(0) && !notRenamed.includes(path)) content = Buffer.from(rename(content.toString()));
    return { mode: file.mode, content, id: idOf(content), original };
  };

  // Every file the template changed, under the repository's name for it.
  const changed = [...new Set([...base.files.keys(), ...first.files.keys(), ...theirs.files.keys()])].sort()
    .filter((path) => path !== PACKAGE_JSON && !GENERATED.includes(path))
    .filter((path) => {
      const [b, t] = [baseOf(path).files.get(path), theirs.files.get(path)];
      return b?.id !== t?.id || b?.mode !== t?.mode;
    })
    .map((path) => ({ from: path, path: rename(path), compared: compared(path), base: side(baseOf(path), path), theirs: side(theirs, path) }))
    // Only the release version differs.
    .filter(({ base: b, theirs: t }) => b?.id !== t?.id || b?.mode !== t?.mode);

  // Whether something of the repository's own takes the place of `path`: a file
  // or link where the template has a directory, or a directory where it has a
  // file. What this update removes is not in the way.
  const parents = (path) => path.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'));
  const gone = new Set(changed.filter((f) => f.compared && f.base && !f.theirs && ours.files.get(f.path)?.id === f.base.id).map((f) => f.path));
  const staying = new Set([...ours.files.keys()].filter((path) => !gone.has(path)));
  const directories = new Set([...staying].flatMap(parents));
  const occupied = (path) => directories.has(path) || parents(path).some((parent) => staying.has(parent));

  const [files, yours, added] = [[], [], []];
  for (const { path, compared: merged, base: b, theirs: t } of changed) {
    const o = ours.files.get(path);
    if (o ? o.id === t?.id && o.mode === t.mode : !t) continue;
    if (!merged) {
      // One of its own files the repository has deleted is of no interest any more.
      if (o) yours.push({ path, theirs: t });
      else if (!b) added.push(path);
      continue;
    }
    let kind = 'both';
    if (!o) kind = b || occupied(path) ? 'left' : 'new';
    else if (b && o.id === b.id) kind = 'take';
    files.push({ path, kind, base: b, theirs: t });
  }

  const [baseManifest, firstManifest, theirManifest] = [base, first, theirs].map((tree) => tree.json(PACKAGE_JSON) ?? {});
  const manifest = mergeManifest({
    base: { ...firstManifest, ...Object.fromEntries(MERGED_FIELDS.map((field) => [field, baseManifest[field]])) },
    theirs: theirManifest, ours: ourManifest, rename, all: within(PACKAGE_JSON, include)
  });
  yours.push(...manifest.yours.map((field) => ({ path: `${PACKAGE_JSON}: ${field}`, theirs: theirManifest[field] })));
  const commits = template.git(['log', '--format=%h%x09%s', `${start}..${head}`]).split('\n').filter(Boolean)
    .map((line) => line.split('\t'))
    .map(([id, ...subject]) => ({ id, subject: subject.join('\t') }))
    .filter(({ subject }) => !/^chore\([^)]*\): release /.test(subject));
  // Names the state of the template a report is about, from the template alone:
  // neither a mere release nor what the repository does changes it.
  const relevant = Object.entries(theirManifest).filter(([field]) => !OWN_FIELDS.includes(field));
  const state = createHash('sha256').update(JSON.stringify([changed.map((f) => [f.from, f.theirs?.original, f.theirs?.mode]), relevant])).digest('hex').slice(0, 40);

  return {
    start, head, state, names, commits, files, manifest, yours, added, ours,
    behind: files.some((f) => f.kind !== 'left') || yours.length > 0 || added.length > 0 ||
      manifest.taken.length > 0 || manifest.conflicts.length > 0
  };
}
