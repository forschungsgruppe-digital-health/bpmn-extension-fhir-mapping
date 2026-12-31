# Releasing

For maintainers. A release has three steps: bring `dev` into `main`, check the
release pull request, merge it. It then goes to the registries that are turned
on: [Publishing](publishing.md).

Release Please runs on `main`, and `dev` reaches `main` by squash merge. The
commands below need the GitHub CLI, `gh`.

## Bringing `dev` into `main`

1. **Check that `dev` contains `main`.** This switches to `dev`, and does nothing
   more if `main` has nothing new:

   ```bash
   npm run release:sync
   ```

   If it merged something, run `npm run validate`, then push to `dev` directly.
   A pull request would be squashed and lose the link to `main`.
2. **List the changes:**

   ```bash
   npm run -s release:changes > ../changes.md
   ```

   The file holds a *commit override*. Release Please sees this pull request as
   one commit; with the override it reads every change instead. The command also
   says how the title must start. For a release candidate, name the version
   too: [Release candidates](#release-candidates). The first release of this
   repository is one, `0.1.0-rc.1`.
3. **Open the pull request**, with a title that names the largest change. You can
   write something above the block in the description, but without the words that
   mark the block, such as `BEGIN_COMMIT_OVERRIDE`:

   ```bash
   gh pr create --base main --head dev --title 'feat: …' --body-file ../changes.md
   ```

4. **Squash-merge it**, with the title GitHub fills in. Keep the branch `dev`.
   Did anything land on `dev` after step 2? Then repeat step 2 first, and replace
   the block in the description. A change that is not listed there is missing in
   the changelog and does not count for the version.
5. **Bring the squash commit back right away.** Otherwise the next pull request
   into `main` has conflicts:

   ```bash
   npm run release:sync && git push origin dev
   ```

   This uses `git merge -s ours`, which ignores what the other side changed. The
   command first checks that nothing gets lost. Never use `-s ours` by hand.

## The release pull request

Release Please opens it once the checks on `main` have passed, and updates it
with every push to `main`. If no change
[makes a release](../CONTRIBUTING.md#pull-requests), it opens none.

1. **Read its title and changelog.** If the version is wrong, or a change is
   missing, in the wrong section or was released before, correct the override in
   the description of the *merged* pull request. Then re-run only the job
   `release-pr` of the run that this merge started, while no other
   `release-please` run is queued or running:

   ```bash
   gh run rerun --job "$(gh run view <run id> --json jobs --jq '.jobs[] | select(.name == "release-pr") | .databaseId')"
   ```

2. **Press *Approve workflows to run*** on the pull request, again after each
   update. GitHub holds its checks back until then
   ([how to avoid this](#checks-that-start-by-themselves)).
3. **Merge it when `validate` is green.** The checks run once more on `main`.
   Then Release Please creates the tag `fhir-mapping-v<version>` and the GitHub
   Release, and the registries that are turned on get the package. Do not merge
   anything else into `main` until this run is finished.
4. With `NPM_PUBLISH` set to `stage`,
   [approve the version on npmjs.com](publishing.md#approve-a-staged-version).
5. **Bring the release back:** `npm run release:sync`, then
   `npm run validate && git push origin dev`. If a version conflicts, keep the
   one from `main`. Then refresh the version matrix of the site, which reads
   both registries: `npm run docs:versions -- --refresh`. Commit
   `docs-site/published-versions.json` and the page.

## Release candidates

To choose the version yourself, for a candidate such as `0.1.0-rc.1` or for the
stable version after it, name it in step 2 of
[Bringing `dev` into `main`](#bringing-dev-into-main):

```bash
npm run -s release:changes -- --release-as 0.1.0-rc.1 > ../changes.md
```

The block then ends with the entry `chore: release 0.1.0-rc.1` and its footer
`Release-As: 0.1.0-rc.1`, which Release Please follows instead of counting the
changes. Merge the release pull request only if its title names that version.
Its changelog then has the line `release 0.1.0-rc.1` under *Miscellaneous*;
leave it, because `npm run versions` reads it.

- **Every release after a candidate needs the option again,** the next candidate
  (`0.1.0-rc.2`) and the stable version (`0.1.0`). By itself Release Please keeps
  the suffix and counts on: `0.1.1-rc.1` after a fix, `0.2.0-rc.1` after a
  feature. `release:changes` reminds you of it. Never write `release-as` or
  `prerelease-type` into `release-please-config.json` for it.
- **If the option was missing,** `npm run versions` fails on the release pull
  request. Do not merge it. The message shows the entry that names a version; add
  it to the override ([step 1 above](#the-release-pull-request)). If the merged
  pull request has no override, use the empty commit of
  [the next section](#a-release-without-a-change-in-the-package) instead.
- **If `dev` has nothing new,** there is nothing to list: see
  [the next section](#a-release-without-a-change-in-the-package).
- **On the registries** a candidate gets a tag of its own, never `latest`: see
  [Good to know](publishing.md#good-to-know).
- **With the first stable version, take `@rc` out of the install commands,** and
  with it the sentence about the empty placeholder version and "There are release
  candidates only": in `extension/README.md` (the npm page), `README.md`, and
  `getting-started.md` and `index.mdx` in `docs-site/src/content/docs/`. Do it on
  `dev` before that release. `@rc` would go on installing the last candidate.
- **On GitHub** a candidate is marked as a pre-release, because
  `release-please-config.json` has `"prerelease": true`. Every `0.x` release is
  marked too.

### A release without a change in the package

`npm run release:changes` fails in two cases, because Release Please would read
nothing:

- `dev` has nothing new.
- `dev` changes no file in `extension/`, the directory of the package. Release
  Please reads a commit on `main` only if it changes a file there. It ignores any
  other one, with everything in its description.

In the second case, merge the pull request from `dev` without the list; it
leads to no release. For a release all the same, use an empty commit, which
counts for every package. On a new branch from `main`, run
`git commit --allow-empty -m "chore: release 0.1.0" -m "Release-As: 0.1.0"`, and
open a pull request into `main` with only this commit and the title
`chore: release 0.1.0`.

## Before you release 1.0.0

From `1.0.0` on, a change to any of this breaks the users and needs a major
version. So check it first:

- [ ] **Every documented import path works in an application.**
      `extension/test/package-consumer.test.js` loads the paths for Node.js
      (the main entry, `./moddle`, `./fhir/node`, `./vite`) and runs
      `fdh-fhir-index` from the packed package. Check the other paths, which
      are for the browser, by hand: install a candidate in an empty project and
      compare `exports` in `extension/package.json` with the
      [documentation](../extension/README.md).
- [ ] **The lowest version of every peer range works.** No job of the gate
      does this yet. `node tools/peer-matrix.mjs install` installs the lowest
      versions of the
      [declared ranges](../docs-site/src/content/docs/compatibility.md) for the
      tests of `extension/` and checks that the tests get them. Then run
      `npm test --workspace=extension -- test/modeler test/diagram` and
      `npm run test:panel -- test/browser/properties-panel.browser.test.js`,
      and raise a range that does not hold. `npm ci` restores the versions of
      the lockfile. With the ranges declared today both commands fail
      ([#205](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/205)):
      this item is open until a range is raised or the code is corrected.
- [ ] **Every export, option, event and service name is documented or removed.**
      What is exported is public once somebody uses it.
- [ ] **One user action is one undo step, and what a user adds can be removed.**
- [ ] **The data format is final:** the form of the stored `ConceptMap`, and
      prefix, namespace URI, types and attributes of the `fm:` namespace.
      Diagrams keep them for good. See
      [Changing the data format later](concepts.md#changing-the-data-format-later).

## When a release run fails

Three rules come first:

- **Re-run only the failed jobs, never *all jobs*.** After a release was created,
  a full re-run skips every publish job.
- **Re-run only while no other `release-please` run is queued or running**, and
  no release pull request that was merged later still waits for its tag. A re-run
  keeps its old commit and could tag that newer release. `pack` then fails,
  because the tag does not fit the version of its commit.
- **Never delete the tag or the GitHub Release that Release Please made, and
  never publish by hand.**

| Failed job | Do this |
|------------|---------|
| `verify`, by chance (network) | Re-run the failed jobs. |
| `verify`, a real problem | Fix it in a pull request into `main`, from a branch of `main`: through `dev`, unreleased changes would come along. If the commit was a merged release pull request, the next green run tags that commit but packs the fixed one, with a warning. |
| `verify`, versions differ | Correct the `extra-files` entry in `release-please-config.json`. Then set the file it missed to the version in `.release-please-manifest.json`: the only time you edit a version. For the XSD run `npm run xsd:gen`, for the lockfile `npm install`. |
| `verify`, nobody asked for the version | A release pull request was merged with a number that Release Please [counted by itself](#release-candidates). The number stays. Add the line that the message names to `extension/CHANGELOG.md`, in a pull request into `main` from a branch of `main`. |
| `release-pr` | Nothing is lost. Fix the cause and re-run the failed job, or let the next push to `main` repeat it. |
| `pack`, with *the release has the tag …, but … has the version …* | A re-run of this older run tagged a newer release. Nothing was packed or published. Do not re-run this run; [hand the release on again](#a-release-that-was-not-published) in the run of the commit that the tag points at. |
| `pack`, `attest`, a publish job, anything else | Fix the cause. With `stage`, first approve what was staged. Then re-run the failed jobs, within 30 days: they publish only what is missing. |
| `release-please`, and this run created no GitHub Release | Fix the cause, then re-run the failed jobs. |
| `release-please`, but this run created a GitHub Release | See the next section. |

### A release that was not published

If the run created no GitHub Release, only fix the cause and re-run the failed
jobs.

Otherwise Release Please created it, then failed before it reported it. Usually
the job repairs this itself and warns *Release recovered*. If it failed, the last
error says why:

| Error | Do this |
|-------|---------|
| *Could not …*, or *… is not the merge commit of the release PR* | Hand the release on again, see below. |
| *0 GitHub Releases were made* | Fix the cause, then re-run the failed jobs. |
| *2 GitHub Releases were made*, or more | Delete what Release Please did not make, never its own one or the tag. Then hand the release on again. |
| *no release PR merged as … was still to be tagged* | If `pack` ran in an earlier attempt, nothing is missing. Otherwise look at the commit of the GitHub Release. If it is the commit of this run, hand the release on again, see below. If it is an older one, skip this version, see below. |
| any other *Nothing to recover* | Skip this version, see below. |
| *Release not handed on* | Release Please made the release, but the workflow did not find it in what the action reported. Hand the release on again, see below. |

**Hand a release on again:** on the merged release pull request, set the label
`autorelease: pending` and remove `autorelease: tagged`. Then, at once, re-run
the job `release-please`:

```bash
gh run rerun --job "$(gh run view <run id> --json jobs --jq '.jobs[] | select(.name == "release-please") | .databaseId')"
```

It must show *Release recovered*, and `pack` must run (`publish-disabled` if no
registry is on). If another run was faster and took the label, set the label and
re-run again.

**Skip a version:** on its release pull request, set the label
`autorelease: tagged` and remove `autorelease: pending`. This version stays off
the registries; release the next one.

## Checks that start by themselves

With a token of its own, Release Please opens pull requests whose checks need no
click. Create a fine-grained personal access token for this repository only, with
an expiry date and read and write access to *Contents*, *Pull requests* and
*Issues*, nothing more: the permissions in the workflow do not limit this token.
Save it as the repository secret `RELEASE_PLEASE_TOKEN`. Only the jobs
`release-please` and `release-pr` get it. A GitHub App works too: mint its token in a
step before Release Please, in both jobs.
