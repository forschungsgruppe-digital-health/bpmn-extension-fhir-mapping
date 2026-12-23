#!/usr/bin/env node
//
// Take over the template's changes since this repository was created from it,
// or last updated: `npm run template:status` shows them.
//
// On a new branch, template-update/<commit>, git merges what the template
// changed in the files it maintains, under this repository's names, with what
// changed here (see lib/template-changes.mjs):
//   - a file that is unchanged here is taken over, a new one added;
//   - a file changed on both sides is merged; where both changed the same
//     lines, git leaves its usual conflict markers and refuses to commit until
//     they are resolved;
//   - a file deleted here stays deleted, and nothing of yours is replaced by a
//     new file of the template;
//   - of package.json, only the entries of "engines", "scripts" and
//     "devDependencies" are taken over, except those changed here as well;
//   - everything else is left alone: the extension (except extension/README.md,
//     the template's conventions for it), the examples, README.md, SECURITY.md,
//     LICENSE, the changelog, the lockfile and every version. --include merges
//     a file or directory of these as well, also what earlier updates left out.
// .template.json records the template commit, so the next run starts there.
//
// Nothing is committed or pushed. To drop the update: `git reset --hard`,
// switch back and delete the branch.
//
// --record only writes .template.json: everything up to the template's current
// commit (or the one given with --start) has been looked at, and what is wanted
// has been taken over by hand.
//
// Usage: node tools/template-update.mjs [options]   (npm run template:update)
//   --root <dir>       the repository to update (default: this one)
//   --start <sha>      the template commit it is up to date with (default: as in template-status.mjs)
//   --include <path>   also merge this file or directory of yours ("." for all); can be repeated
//   --record           only record the template's current commit, or the one of --start
//   --template <url>   another copy of the template to update from
//   --ref <branch>     its branch (default: main)
//
// Exit code: 0 if the changes are in the working directory, conflicts
// included; 1 if something is in the way, and then nothing is changed; 2 for a
// wrong argument.
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  RECORD, TEMPLATE_REF, TEMPLATE_URL, TemplateError, cloneTemplate, findStart, gitIn, repositoryRoot, snapshot, templateChanges
} from './lib/template-changes.mjs';
import { TEMPLATE_REPOSITORY } from './lib/versions.mjs';

let options;
try {
  options = parseArgs({
    options: {
      root: { type: 'string', default: fileURLToPath(new URL('..', import.meta.url)) },
      start: { type: 'string' },
      include: { type: 'string', multiple: true, default: [] },
      record: { type: 'boolean', default: false },
      template: { type: 'string', default: TEMPLATE_URL },
      ref: { type: 'string', default: TEMPLATE_REF }
    }
  }).values;
} catch (err) {
  console.error(`error: ${err.message}\nusage: node tools/template-update.mjs [--root <dir>] [--start <sha>] [--include <path>]... [--record] [--template <url>] [--ref <branch>]`);
  process.exit(2);
}

const toJson = (value) => `${JSON.stringify(value, null, 2)}\n`;
const say = (title, items) => {
  if (items.length) console.log([`\n${title}`, ...items.map((item) => `  - ${item}`)].join('\n'));
};

/** Refuses while git is in the middle of something, or with changes that are not committed. */
function requireRest(git, root) {
  const running = {
    MERGE_HEAD: 'merge', CHERRY_PICK_HEAD: 'cherry-pick', REVERT_HEAD: 'revert', sequencer: 'cherry-pick or revert',
    'rebase-merge': 'rebase', 'rebase-apply': 'rebase', BISECT_LOG: 'bisect'
  };
  for (const [name, what] of Object.entries(running)) {
    if (existsSync(resolve(root, git(['rev-parse', '--git-path', name])))) throw new TemplateError(`a ${what} is in progress. Finish or abort it first.`);
  }
  if (git(['status', '--porcelain', '--untracked-files=normal'])) {
    throw new TemplateError('there are uncommitted changes. Commit or stash them first, so the update can be told from them.');
  }
}

/**
 * The template's changes as one commit in the repository's object database: its
 * parent holds HEAD with the template's old version of every changed file, the
 * commit itself the new one. Cherry-picking it makes git merge each file.
 */
function changeCommit(git, { files, manifest, ours, head }, record) {
  const dir = mkdtempSync(join(tmpdir(), 'template-index-'));
  const env = {
    GIT_INDEX_FILE: join(dir, 'index'),
    ...Object.fromEntries(['AUTHOR', 'COMMITTER'].flatMap((who) => [[`GIT_${who}_NAME`, 'template'], [`GIT_${who}_EMAIL`, 'template@localhost']]))
  };
  const removed = { mode: '0', id: '0'.repeat(git(['rev-parse', 'HEAD']).length) };
  // Stores the contents with one git process and returns their ids.
  const store = (contents) => {
    if (!contents.length) return [];
    const names = contents.map((content, i) => {
      writeFileSync(join(dir, `${i}`), content);
      return join(dir, `${i}`);
    });
    return git(['hash-object', '-w', '--no-filters', '--stdin-paths'], { input: `${names.join('\n')}\n` }).split('\n');
  };
  const commit = (entries, message, parents = []) => {
    git(['read-tree', 'HEAD'], { env });
    const [gone, kept] = [entries.filter(({ side }) => !side), entries.filter(({ side }) => side)];
    const ids = store(kept.map(({ side }) => side.content));
    // Removals first, so that a directory can take the place of a file.
    const lines = [
      ...gone.map(({ path }) => `${removed.mode} ${removed.id}\t${path}\0`),
      ...kept.map(({ path, side }, i) => `${side.mode} ${ids[i]}\t${path}\0`)
    ];
    git(['update-index', '-z', '--index-info'], { env, input: lines.join('') });
    return git(['commit-tree', git(['write-tree'], { env }), ...parents.flatMap((p) => ['-p', p]), '-m', message], { env });
  };
  try {
    const wanted = files.filter((f) => f.kind !== 'left');
    const base = commit(wanted.map((f) => ({ path: f.path, side: f.base })), 'template, before');
    return commit([
      ...wanted.map((f) => ({ path: f.path, side: f.theirs })),
      ...(manifest.taken.length ? [{ path: 'package.json', side: { mode: ours.files.get('package.json').mode, content: toJson(manifest.merged) } }] : []),
      { path: RECORD, side: { mode: '100644', content: record } }
    ], `template ${head.slice(0, 7)}`, [base]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What lies in the working directory, unknown to git, where the update puts a
 * file. git overwrites an ignored file without asking: a .npmrc with a token,
 * for example.
 */
function inTheWay(git, root, { files, ours }) {
  // A directory whose files are all in git goes with them.
  const untracked = (dir) => git(['ls-files', '--others', '--', `:(top,literal)${dir}`]) !== '';
  const found = new Set();
  for (const path of [...files.filter((f) => f.kind === 'new').map((f) => f.path), RECORD]) {
    const parts = path.split('/');
    for (let n = 1; n <= parts.length; n++) {
      const part = parts.slice(0, n).join('/');
      if (ours.files.has(part)) break;
      const stat = lstatSync(join(root, part), { throwIfNoEntry: false });
      if (!stat) break;
      if (!stat.isDirectory() || (n === parts.length && untracked(part))) found.add(part);
      if (!stat.isDirectory()) break;
    }
  }
  return [...found];
}

/**
 * Undoes what git had written when it failed midway, and nothing else: git
 * refuses before it writes if a file of the update has changed meanwhile, and
 * such a file must stay as it is. Returns what could not be undone.
 * @param {string[]} created the files the update adds; before it, none of them was there (inTheWay)
 */
function undo(git, root, created) {
  const touched = () => git(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=no']).split('\0').filter(Boolean).map((entry) => entry.slice(3));
  const exists = (path) => lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined;
  // git writes the index last, so it should still hold HEAD. Reset it only if
  // it does not: that drops marks such as "assume unchanged".
  if (git(['diff', '--cached', '--quiet'], { status: true }).status !== 0) git(['reset', '-q'], { status: true });
  for (const path of created) {
    try {
      rmSync(join(root, path));
      for (let dir = dirname(path); dir !== '.'; dir = dirname(dir)) rmdirSync(join(root, dir));
    } catch { /* never written, a directory that is not empty, or no rights: see the return value */ }
  }
  for (const path of touched()) git(['checkout', '-q', 'HEAD', '--', `:(top,literal)${path}`], { status: true });
  return [...new Set([...touched(), ...created.filter(exists)])];
}

let template;
try {
  const root = repositoryRoot(resolve(options.root));
  const git = gitIn(root);
  if (!options.record) requireRest(git, root);
  template = cloneTemplate({ url: options.template, ref: options.ref });
  const recordOf = (commit) => toJson({ template: `https://github.com/${TEMPLATE_REPOSITORY}`, commit });
  const note = (commit) => {
    const file = join(root, RECORD);
    if (!existsSync(file) || readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== recordOf(commit)) writeFileSync(file, recordOf(commit));
    return snapshot(git, 'HEAD').json(RECORD)?.commit === commit ? `${commit.slice(0, 7)} is in ${RECORD}.` : `${commit.slice(0, 7)} is now in ${RECORD}. Commit it.`;
  };

  if (options.record) {
    const commit = options.start ? findStart({ git, template, ours: snapshot(git, 'HEAD'), start: options.start }) : template.head;
    console.log(`OK   template:update: recorded; the template's commit ${note(commit)}`);
  } else {
    const include = options.include.map((path) => posix.normalize(path.replaceAll('\\', '/')).replace(/(?<=.)\/+$/, ''));
    const changes = templateChanges({ git, template, start: options.start, include });
    const { start, head, files, manifest, yours, added } = changes;
    if (!changes.behind) console.log(`OK   template:update: nothing to take over; the template's commit ${note(head)}`);
    else {
      const blocked = inTheWay(git, root, changes);
      if (blocked.length) {
        throw new TemplateError(`these are here, but not in git, and the update would overwrite them: ${blocked.join(', ')}. Move them away, or commit your own version first.`);
      }
      const commit = changeCommit(git, changes, recordOf(head));
      const from = git(['symbolic-ref', '-q', '--short', 'HEAD'], { status: true }).out || git(['rev-parse', 'HEAD']);
      const branch = `template-update/${head.slice(0, 7)}`;
      // On the branch of an update that is committed: --include adds to it.
      const there = from === branch;
      if (!there && git(['rev-parse', '-q', '--verify', `refs/heads/${branch}`], { status: true }).status === 0) {
        throw new TemplateError(`the branch ${branch} exists already. Switch to it to go on there, or delete it to start again.`);
      }
      // Again: comparing took a while.
      requireRest(git, root);
      if (!there) git(['branch', '--no-track', branch]);
      // rerere.autoupdate would hide a conflict it resolves by itself.
      const pick = git(['-c', 'rerere.autoupdate=false', 'cherry-pick', '--no-commit', commit], { status: true });
      const conflicts = git(['diff', '--name-only', '--diff-filter=U', '-z']).split('\0').filter(Boolean);
      if (pick.status !== 0 && !conflicts.length) {
        const rest = undo(git, root, [
          ...files.filter((f) => f.kind === 'new').map((f) => f.path), ...(changes.ours.files.has(RECORD) ? [] : [RECORD])
        ]);
        if (!there) git(['branch', '-q', '-D', branch]);
        throw new TemplateError(`git could not apply the changes: ${pick.err}${rest.length ? `\n     It has left changes in: ${rest.join(', ')}. Look at "git status" before you go on.` : ''}`);
      }
      // Only now, and without a checkout: until here, a failure leaves you on
      // your branch, and no hook can get in between.
      if (!there) git(['symbolic-ref', '-m', `checkout: moving from ${from} to ${branch}`, 'HEAD', `refs/heads/${branch}`]);

      const count = (kind) => files.filter((f) => f.kind === kind).length;
      const removed = new Set(files.filter((f) => !f.theirs).map((f) => f.path));
      console.log(`OK   template:update: the template's changes ${start === head ? 'up to ' : `${start.slice(0, 7)}..`}${head.slice(0, 7)} are on the branch ${branch}, not committed.`);
      console.log(`     ${count('take')} files taken over, ${count('new')} added, ${count('both')} merged, ${conflicts.length} of them with conflicts.`);
      const renamed = [...changes.names].filter(([name, own]) => name !== own);
      if (renamed.length) console.log(`     Names: ${renamed.map(([name, own]) => `${name} → ${own}`).join(', ')}`);
      say('Resolve the conflicts, then "git add" each file:', conflicts.map((path) =>
        (removed.has(path) ? `${path} (the template removed it, you changed it: "git rm" it, or "git add" it to keep yours)` : path)));
      say('package.json: changed on both sides, yours was kept. Compare:', manifest.conflicts.map(({ label, ours, theirs }) =>
        [label, ...Object.entries({ 'yours:   ': ours, 'template:': theirs }).map(([side, value]) =>
          `      ${side} ${typeof value === 'string' ? value : JSON.stringify(value) ?? '(none)'}`)].join('\n')));
      say('Left out: deleted here, or something of yours is in their place:', [
        ...files.filter((f) => f.kind === 'left').map((f) => f.path), ...manifest.left.map((label) => `package.json: ${label}`)
      ]);
      say('Yours, not touched, though the template changed its own version (--include <path> merges it, now or after this update is committed):', yours.map((f) => f.path + (f.theirs ? '' : ' (removed)')));
      say('New in the template, but not taken over by themselves (--include <path> adds them; demo/ and tools/test/ may need some):', added);
      console.log('\nNext: "npm install" on the Node version in .nvmrc, "npm run validate", commit, and a pull request into dev.');
    }
  }
} catch (err) {
  if (!(err instanceof TemplateError)) throw err;
  console.error(`FAIL template:update: ${err.message}`);
  process.exitCode = 1;
} finally {
  template?.remove();
}
