#!/usr/bin/env node
//
// Print the changes on `dev` that `main` lacks, as the commit override for the
// description of the pull request from `dev` into `main`
// (docs/releasing.md#bringing-dev-into-main).
//
// That pull request becomes one squash commit. Release Please would read its
// title only, and every `BREAKING CHANGE:` paragraph `dev` ever had. With a
// commit override in the description it reads the listed changes instead.
//
// The changes are the commits after the head of the last such pull request.
// The first one follows the opening marker, each other one gets a nested
// block: outside of one, Release Please can take a `type!:` line for a part of
// the change before it. A `BREAKING CHANGE:` paragraph goes with its change.
//
// With --release-as <version>, the block ends with one more entry, `chore:
// release <version>` with the footer `Release-As: <version>`. Release Please then
// proposes exactly that version, whatever the changes say: the way to a release
// candidate such as 1.0.0-rc.1 (docs/releasing.md#release-candidates). It reads
// the footer of a nested entry like that of a commit. If the last release is a
// candidate and the option is missing, a note names the two usual versions.
//
// With a package in a workspace (release-please-config.json names a directory,
// not "."), Release Please reads a commit on `main` only if it changes a file
// in that directory. So the tool fails when `dev` changes none there: the
// squash commit would be ignored with everything in its description
// (docs/releasing.md#bringing-dev-into-main).
//
// The block goes to stdout, everything else to stderr.
//
// Usage: node tools/release-changes.mjs [--root <dir>] [--release-as <version>]
//        npm run -s release:changes > <file>
//        npm run -s release:changes -- --release-as 1.0.0-rc.1 > <file>
//
// Exit code: 0 if the block was printed, 1 if not, 2 for a wrong argument.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEV, MAIN, ReleaseError, contains, fetched, lastPullRequest } from './lib/dev-and-main.mjs';
import { distTag } from './lib/publish.mjs';
import { TemplateError } from './lib/template-changes.mjs';
import { MANIFEST, RELEASE_CONFIG, afterCandidate, releasePackage } from './lib/versions.mjs';

const USAGE = 'usage: node tools/release-changes.mjs [--root <dir>] [--release-as <version>]';
let options;
try {
  options = parseArgs({
    options: { root: { type: 'string', default: fileURLToPath(new URL('..', import.meta.url)) }, 'release-as': { type: 'string' } }
  }).values;
} catch (err) {
  console.error(`error: ${err.message}\n${USAGE}`);
  process.exit(2);
}
// A version the publish jobs can tag: 1.2.3, or a prerelease that starts with a word.
const releaseAs = options['release-as'];
if (releaseAs !== undefined && distTag(releaseAs).error) {
  console.error(`error: --release-as: ${distTag(releaseAs).error}\n${USAGE}`);
  process.exit(2);
}

// The types that make a release, the largest first.
const RELEASING = ['feat', 'fix', 'perf'];
const HEADER = /^(?<type>[a-z]+)(?<scope>\([^()]+\))?(?<bang>!)?: (?<text>\S.*)$/i;
const MARKER = /(?:BEGIN|END)_(?:COMMIT_OVERRIDE|NESTED_COMMIT)/;

/** The entry of a commit: its header and its breaking paragraphs; null if Release Please could not read it. */
function change({ subject, body }) {
  const header = HEADER.exec(subject)?.groups;
  if (!header) return null;
  // The text may start on the next line; it ends at an empty one.
  const breaking = [...body.matchAll(/^BREAKING[ -]CHANGE:.*(?:\n.*\S.*)*/gm)].map((m) => m[0].replace(/:\s*/, ': ').trim());
  const bang = header.bang || breaking.length ? '!' : '';
  const text = [`${header.type}${header.scope ?? ''}${bang}: ${header.text}`, ...breaking].join('\n\n');
  return { type: header.type.toLowerCase(), breaking: Boolean(bang), text };
}

/** The commits of a range by the id of their patch, which a cherry-pick keeps. */
const patches = (git, range) => new Map(
  git(['patch-id', '--stable'], { input: git(['log', '-p', '--no-merges', ...range], { raw: true }) })
    .split('\n').filter(Boolean).map((line) => line.split(' '))
);

try {
  const git = fetched(options.root);
  const [main, dev] = [`origin/${MAIN}`, `origin/${DEV}`];
  if (!contains(git, dev, main)) {
    throw new ReleaseError(`${main} has commits that ${dev} lacks. Run "npm run release:sync" and push ${DEV} first.`);
  }
  const last = lastPullRequest(git);
  if (last?.merged) {
    console.error(
      `note: #${last.number} was merged with a merge commit. If you merge the next one like that too, leave this list out: ` +
        `Release Please then reads every commit of ${DEV} itself, and would name each change a second time.`
    );
  }
  if (last && !contains(git, dev, last.head)) {
    throw new ReleaseError(`${dev} does not contain the head of #${last.number}, the last pull request into ${MAIN}. Was ${DEV} rewritten?`);
  }
  const from = last?.head ?? main;
  // A change that reached `main` on its own as well, such as an urgent fix, has the same patch there.
  const onMain = patches(git, last && contains(git, main, last.squash) ? [`${last.squash}..${main}`] : ['--max-count=200', main]);
  const known = new Set([...patches(git, [`${from}..${dev}`, `^${main}`])].filter(([patch]) => onMain.has(patch)).map(([, id]) => id));
  const commits = git(['log', '--no-merges', '--topo-order', '--reverse', '--format=%H%x00%s%x00%b%x01', `${from}..${dev}`, `^${main}`])
    .split('\x01').map((entry) => entry.trim()).filter(Boolean)
    .map((entry) => entry.split('\0')).map(([id, subject, body = '']) => ({ id, subject, body }));
  const changes = [];
  const leave = (commit, why) => console.error(`left out: ${commit.id.slice(0, 7)} ${commit.subject} (${why})`);
  for (const commit of commits) {
    const entry = known.has(commit.id) ? null : change(commit);
    if (!entry) leave(commit, known.has(commit.id) ? `on ${MAIN} already` : 'no Conventional Commit');
    else if (MARKER.test(entry.text)) throw new ReleaseError(`${commit.id.slice(0, 7)} holds a marker of the commit override in its message. Write the block by hand.`);
    else changes.push(entry);
  }
  if (!changes.length) throw new ReleaseError(`${dev} has no change that ${MAIN} lacks.`);

  // The package path and the last release as `dev` has them, which is what `main` gets.
  const onDev = (file) => {
    const { status, out } = git(['show', `${dev}:${file}`], { status: true });
    try {
      return status === 0 ? JSON.parse(out) : undefined;
    } catch {
      return undefined; // `npm run versions` reports a file that cannot be read.
    }
  };
  const path = releasePackage(onDev(RELEASE_CONFIG)).path ?? '.';
  const released = onDev(MANIFEST)?.[path];
  if (path !== '.' && !git(['diff', '--name-only', main, dev, '--', `${path}/`])) {
    throw new ReleaseError(
      `${dev} changes no file in ${path}/, the directory of the package (${RELEASE_CONFIG}). Release Please reads a ` +
        `commit on ${MAIN} only if it changes a file there: it would ignore this pull request and everything in its description. ` +
        `If these changes need no release, merge it without the list. For a release without a change in ${path}/, see ` +
        'docs/releasing.md#a-release-without-a-change-in-the-package.'
    );
  }

  const forced = releaseAs === undefined ? [] : [`chore: release ${releaseAs}\n\nRelease-As: ${releaseAs}`];
  const [first, ...others] = [...changes.map(({ text }) => text), ...forced];
  console.log([
    'BEGIN_COMMIT_OVERRIDE', first, ...(others.length ? [''] : []),
    ...others.flatMap((text) => ['BEGIN_NESTED_COMMIT', text, 'END_NESTED_COMMIT']),
    'END_COMMIT_OVERRIDE'
  ].join('\n'));

  const largest = changes.find((c) => c.breaking) ??
    RELEASING.map((type) => changes.find((c) => c.type === type)).find(Boolean) ?? changes[0];
  console.error(`${changes.length} ${changes.length === 1 ? 'change' : 'changes'} since ${last ? `#${last.number}` : main}. ` +
    `Start the title of the pull request with "${largest.type}${largest.breaking ? '!' : ''}: ".`);
  if (forced.length) {
    console.error(`The last entry asks Release Please for ${releaseAs}. Merge the release pull request only if its title names that version.`);
  }
  const usual = afterCandidate(released);
  if (usual && !forced.length && (largest.breaking || RELEASING.includes(largest.type))) {
    const command = (version) => `npm run -s release:changes -- --release-as ${version} > ../changes.md`;
    console.error([
      `note: the last release, ${released}, is a candidate. Without --release-as, Release Please keeps the suffix and counts`,
      'on by itself, and "npm run versions" fails on the release pull request (docs/releasing.md#release-candidates).',
      'Run this again with the version you want:',
      `  next candidate: ${command(usual.next)}`,
      `  final version:  ${command(usual.final)}`
    ].join('\n'));
  }
} catch (err) {
  if (!(err instanceof ReleaseError || err instanceof TemplateError)) throw err;
  console.error(`FAIL release:changes: ${err.message}`);
  process.exitCode = 1;
}
