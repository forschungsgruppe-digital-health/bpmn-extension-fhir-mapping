#!/usr/bin/env node
//
// Bring `main` back into `dev`: after a pull request from `dev` into `main`,
// and after a release pull request (docs/releasing.md#bringing-dev-into-main).
//
// - The squash commit of the last pull request from `dev` is recorded with
//   `git merge -s ours`, which changes no file: its changes are on `dev`
//   already. Without this, every later change to the same lines conflicts.
//   `-s ours` drops what the other side changed, so it is used only if the
//   squash commit has exactly the files of the pull request's head and `dev`
//   contains that head.
// - Everything else on `main`, such as a release with its versions and
//   changelog, is merged normally.
//
// Nothing is pushed. To undo it: `git reset --hard origin/dev`.
//
// Usage: node tools/release-sync.mjs [--root <dir>]   (npm run release:sync)
//
// Exit code: 0 if `dev` contains `main`; 1 if something is in the way or a
// merge has conflicts; 2 for a wrong argument.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEV, MAIN, ReleaseError, contains, fetched, lastPullRequest } from './lib/dev-and-main.mjs';
import { TemplateError } from './lib/template-changes.mjs';

let options;
try {
  options = parseArgs({ options: { root: { type: 'string', default: fileURLToPath(new URL('..', import.meta.url)) } } }).values;
} catch (err) {
  console.error(`error: ${err.message}\nusage: node tools/release-sync.mjs [--root <dir>]`);
  process.exit(2);
}

try {
  const git = fetched(options.root);
  const main = `origin/${MAIN}`;
  if (git(['status', '--porcelain', '--untracked-files=no'])) {
    throw new ReleaseError('there are uncommitted changes. Commit or stash them first.');
  }
  const last = lastPullRequest(git);
  git(['switch', '-q', DEV]);
  if (git(['merge', '-q', '--ff-only', `origin/${DEV}`], { status: true }).status !== 0) {
    throw new ReleaseError(`your branch ${DEV} and origin/${DEV} have both moved on. Bring them together first.`);
  }

  // The push at the end would bring them past pull request and checks.
  if (git(['rev-list', '--no-merges', `origin/${DEV}..HEAD`, `^${main}`])) {
    throw new ReleaseError(`your branch ${DEV} has commits that origin/${DEV} lacks. Move them to a branch of their own first.`);
  }

  if (contains(git, 'HEAD', main)) {
    console.log(`${DEV} contains ${main} already.`);
  } else {
    if (last && !last.merged && contains(git, main, last.squash) && !contains(git, 'HEAD', last.squash)) {
      if (!contains(git, 'HEAD', last.head) || git(['diff', '--quiet', last.squash, last.head], { status: true }).status !== 0) {
        throw new ReleaseError(
          `the squash commit of #${last.number} does not have the files of its head commit, so ${MAIN} had something ` +
            `${DEV} lacked. Merge by hand: "git merge ${main}", and in each conflict keep what came to ${DEV} after #${last.number}.`
        );
      }
      git(['merge', '-q', '-s', 'ours', '--no-ff', '-m', `chore: merge ${MAIN} into ${DEV}`, last.squash]);
      console.log(`Recorded the squash commit of #${last.number} on ${DEV}; no file changed.`);
    }
    if (!contains(git, 'HEAD', main)) {
      const merge = git(['merge', '-q', '--ff', '--no-edit', main], { status: true });
      if (merge.status !== 0) {
        const files = git(['diff', '--name-only', '--diff-filter=U']);
        throw new ReleaseError(files
          ? `these files conflict:\n${files.replace(/^/gm, '  ')}\nFor a version and for CHANGELOG.md keep what ${MAIN} has. Then commit, or give up with "git merge --abort".`
          : `git cannot merge ${main}: ${merge.err || merge.out}`);
      }
      console.log(`Merged ${main} into ${DEV}.`);
    }
  }
  if (!contains(git, `origin/${DEV}`, 'HEAD')) console.log('Nothing is pushed yet. Next: npm run validate && git push origin dev');
} catch (err) {
  if (!(err instanceof ReleaseError || err instanceof TemplateError)) throw err;
  console.error(`FAIL release:sync: ${err.message}`);
  process.exitCode = 1;
}
