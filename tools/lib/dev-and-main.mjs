// What tools/release-changes.mjs and tools/release-sync.mjs share: `dev`
// reaches `main` through one squash-merged pull request
// (docs/releasing.md#bringing-dev-into-main). git keeps no link between that
// squash commit and `dev`, so GitHub is asked which pull request it was.
import { spawnSync } from 'node:child_process';
import { gitIn, repositoryRoot } from './template-changes.mjs';
import { repositoryOf } from './versions.mjs';

export const DEV = 'dev';
export const MAIN = 'main';

/** Thrown for a situation the user has to resolve; the message says how. */
export class ReleaseError extends Error {}

/** git in the repository `dir`, with `origin` fetched. */
export function fetched(dir) {
  const git = gitIn(repositoryRoot(dir));
  if (git(['rev-parse', '--is-shallow-repository']) === 'true') {
    throw new ReleaseError('this clone has no full history. Run "git fetch --unshallow" first.');
  }
  git(['fetch', '-q', 'origin']);
  for (const branch of [MAIN, DEV]) {
    if (git(['rev-parse', '-q', '--verify', `origin/${branch}^{commit}`], { status: true }).status !== 0) {
      throw new ReleaseError(
        `there is no origin/${branch} here. If GitHub has the branch, this is a clone of a single one: run "git remote set-branches origin '*'" first.`
      );
    }
  }
  if (git(['merge-base', `origin/${MAIN}`, `origin/${DEV}`], { status: true }).status !== 0) {
    throw new ReleaseError(
      `origin/${MAIN} and origin/${DEV} have no common history, so ${DEV} cannot be merged into ${MAIN}. This way of ` +
        'releasing does not fit this repository; do not force a merge with --allow-unrelated-histories.'
    );
  }
  return git;
}

/** Whether `commit` is in the history of `of`; false for a commit that is not here. */
export const contains = (git, of, commit) => git(['merge-base', '--is-ancestor', commit, of], { status: true }).status === 0;

/**
 * The pull request from `dev` into `main` that was merged last:
 * { number, head, squash, merged }, or null before the first one. `merged` is
 * true if it was no squash merge but a merge commit, which keeps `dev`'s commits.
 */
export function lastPullRequest(git) {
  const url = git(['remote', 'get-url', 'origin']);
  const repository = repositoryOf({ repository: url });
  if (!repository) throw new ReleaseError(`the remote "origin" (${url}) is no repository on GitHub.`);
  const r = spawnSync('gh', [
    'pr', 'list', '--repo', repository, '--base', MAIN, '--head', DEV, '--state', 'merged', '--limit', '100',
    '--json', 'number,headRefOid,mergedAt,isCrossRepository,mergeCommit'
  ], { encoding: 'utf8' });
  if (r.error) throw new ReleaseError(`this needs the GitHub CLI: ${r.error.message}`);
  if (r.status !== 0) throw new ReleaseError(`gh cannot list the pull requests of ${repository}: ${r.stderr.trim()}`);
  // A fork can have a branch `dev` too. gh sorts by creation, not by merge.
  const own = JSON.parse(r.stdout).filter((pr) => !pr.isCrossRepository && pr.mergeCommit);
  const last = own.sort((a, b) => a.mergedAt.localeCompare(b.mergedAt)).at(-1);
  if (!last) return null;
  const squash = last.mergeCommit.oid;
  const merged = git(['rev-parse', '-q', '--verify', `${squash}^2`], { status: true }).status === 0;
  return { number: last.number, head: last.headRefOid, squash, merged };
}
