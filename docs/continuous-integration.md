# Continuous integration

What runs on GitHub, the rules for changing it, and what to do when a dependency,
an action or Node.js needs an update. The comments in each workflow file explain
its details.

| Workflow | Runs on | Does |
|----------|---------|------|
| `validate.yml` | every pull request, every push to `main` or `dev` | `build-and-test` on Node 22 and 24: lint, the tests with the coverage gate, the demo build, the tests of the release tools, and the [publish check](publishing.md#2-run-the-publish-check) once publishing is on. `BPMN conformance & conventions`, on Node 22: `npm run validate`, the FHIR XML check, the HL7 validator and `npm audit`. `lowest-peers`, on Node 24: the tests of the extension with the lowest bpmn.io versions of the peer ranges. Its job `validate` passes only if all of it passed: this is the check to require in a ruleset. |
| `pr-title.yml` | every pull request | Checks the [form of the title](../CONTRIBUTING.md#pull-requests). |
| `release-please.yml` | every push to `main` | Runs the same checks, then updates the release pull request or, after its merge, makes the [release](releasing.md). |
| `pages.yml` | every push to `main`, or by hand | Publishes the [documentation site](../CONTRIBUTING.md#documentation-site-and-github-pages), the API reference and the demo. |
| `docs-preview.yml` | every push to `dev`, pull requests that change the site | Publishes the preview of `dev`; for a pull request it only builds the site. |
| `registry-smoke.yml` | every Monday, or by hand | Loads FHIR packages from the public registries in a real browser (`npm run fhir:smoke:browser`), which tells whether they still allow cross-origin requests. It is no gate: a failed run means that loading packages at runtime may be broken for users; see [Registry mirrors](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/#registry-mirrors). Started by hand, it can test another registry. |
| `template-status.yml` | every Monday, or by hand | Keeps one issue about [later changes of the template](../CONTRIBUTING.md#later-changes-of-the-template). |

## How a release is published

`release-please.yml` keeps the code of the repository away from the right to
publish:

1. `verify` runs all checks on the commit.
2. `release-please` creates the tag and the GitHub Release. `release-pr` updates
   the next release pull request.
3. `pack` packs the package once. It cannot write anything, and it fails if the
   tag of the release does not fit the version it packs.
4. `attest` signs this file.
5. `publish-npm` and `publish-github-packages` check that they have the file of
   `pack`, and upload it. They run no code of the repository.

## Rules for workflows

- **Permissions:** `contents: read` at the top of each file. Give more only to the
  job that needs it, and say why in a comment.
- **Checkout:** always with `persist-credentials: false`.
- **Actions:** pinned to a full commit SHA, [see below](#pinned-actions).
- **Secrets:** `RELEASE_PLEASE_TOKEN` goes only to the jobs `release-please` and
  `release-pr`, `NPM_TOKEN` only to `publish-npm`, and none to `validate.yml`.
- **Names:** only `validate.yml` may have a job called `validate`. Keep its
  `if: always()`, because GitHub counts a skipped job as passed. Never start the
  name of a variable, secret or environment variable of your own with `GITHUB_`:
  GitHub reserves the prefix and refuses such a variable or secret.
- **Publishing:** only the publish jobs of `release-please.yml` publish a
  package. They check out nothing but `.nvmrc`, install nothing and run no
  script of the repository.

`npm run validate` fails on a workflow that breaks one of these rules
(`tools/test/`, `extension/test/tools/`).

## What a copy may change

This repository is a copy of
[bpmn-extension-template](https://github.com/forschungsgruppe-digital-health/bpmn-extension-template).
It shares the release process of the template, not every file.

**Its own:**

- **The gate jobs** in `validate.yml`. Today the ruleset on `main` requires
  `build-and-test (22)`, `build-and-test (24)` and
  `BPMN conformance & conventions` by name: rename none of them before the
  ruleset requires `validate` instead.
- **The package path:** the one package in `release-please-config.json` is the
  workspace `extension`, below a private root. The paths in its `extra-files`
  start there, and one with a leading `/` at the root. Only a pull request into
  `main` that changes a file in `extension/`
  [leads to a release](releasing.md#a-release-without-a-change-in-the-package).
- **The tag:** `fhir-mapping-v1.2.3`.
- **`"prerelease": true`,** see [Release candidates](releasing.md#release-candidates).
- `pages.yml`, `docs-preview.yml`, `registry-smoke.yml` and `dependabot.yml`.
- **`.npmrc`:** it also sets `legacy-peer-deps`
  ([Setup](../CONTRIBUTING.md#setup)).

**As in the template:**

- `release-please.yml`, `pr-title.yml`, `template-status.yml` and the tools they
  run. Fix a problem in the template first, then
  [take the change over](../CONTRIBUTING.md#later-changes-of-the-template).
- Exactly one package in `release-please-config.json`. The lint plugin is private
  and gets its version with it, through `extra-files`.
- `validate.yml` runs on every pull request, on a push to `main` or `dev` and
  when `release-please.yml` calls it. Its job `validate` needs every other job
  and fails unless all of them succeeded; none of them has `continue-on-error`.
  One of them runs `npm audit --audit-level=high`, and one the publish check, in
  the step of the template: its `if:`, `env:` and `run:`.
- The [rules for workflows](#rules-for-workflows), the two variables and the two
  environments of [Publishing](publishing.md).

`npm run test:tools` and `npm run template:status` report when a file no longer
does what a release relies on. Messages of the template's tools name pages of
the template, such as `docs/using-the-template.md`; the pages named
`docs/releasing.md` and `docs/publishing.md` are the ones here.

## Updates

### Dependabot

Every week Dependabot opens pull requests against `dev`, for the root lockfile,
for `docs-site/` and for the actions (`.github/dependabot.yml`). Review them
like any other. Two kinds need more:

- **An update that leaves a peer range** of `extension/package.json` needs a
  decision about that range.
- **A security update** opens against `main`. Change its base branch to `dev`.

If `pr-title` rejects a title, write `chore(deps): …`.

`ignore` in `.github/dependabot.yml` lists the updates that do not fit here, each
with its reason: a major of `@types/node` above the oldest supported Node.js, a
jsdom that needs a newer Node.js 22 or 24 than the other tools, and a TypeScript
that TypeDoc does not support.

Every peer of `extension/package.json` is also named under `devDependencies`:
with `legacy-peer-deps` (`.npmrc`) npm ignores a package that is only a peer, and
the command Dependabot updates it with fails. Raise its major there and in
`demo/package.json` together; otherwise npm installs two copies.

### npm audit

After the gate, CI runs `npm audit --audit-level=high` for the root lockfile,
development dependencies included. It can fail without any change here, when a
new advisory is published, and it also stops a release. Run the command to see
what it is, then take the first of these that works:

1. Merge the open Dependabot pull request.
2. Run `npm update <package>`, or raise the range in `package.json`.
3. Add an `overrides` entry to the root `package.json`, if another package holds
   the old version.

Do not lower the level. If there is no fixed version, open an issue first.

CI does not audit `docs-site/`, which has a lockfile of its own; Dependabot
reports its advisories. `cd docs-site && npm audit` lists them.

Known today:

- **`overrides` in `docs-site/package.json`:** svgo 4.1.0, which comes with Astro,
  asks for css-select 6 and css-what 7, and both have advisories without a fix in
  these majors. The entry installs css-select 7 and css-what 8 instead
  ([svgo#2349](https://github.com/svg/svgo/issues/2349)). Remove it when a new
  svgo asks for them itself.
- **minimatch 10**, in both lockfiles through TypeDoc: two moderate advisories,
  fixed only in minimatch 11. An override is no way out, because TypeDoc 0.28.20
  stops with minimatch 11 (`mini.matchOne is not a function`,
  [typedoc#3150](https://github.com/TypeStrong/typedoc/issues/3150)). TypeDoc
  runs only when the documentation is built, on patterns from this repository.
  Update TypeDoc when a release supports minimatch 11.

### FHIR XML schema

CI also runs `npm run check:fhir-xml`. The FHIR XML schema is not part of the
repository: the tool downloads it from hl7.org on first use, and the workflow
keeps it in a cache. An invalid document fails the job. When the schema of a
release is not in the cache and cannot be downloaded, the documents of that
release are not checked and the job only warns. Look at the warnings of a run
before a release.

### HL7 validator

CI also runs `npm run check:fhir-hl7`
([what it checks](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/export/#xml-and-validation)). The validator is a Java
program of 200 MB and not part of the repository. `tools/lib/hl7-validator.mjs`
pins one release by its SHA-256; the tool downloads it on first use and never
runs a file with another digest. The validator downloads the FHIR packages it
needs. The workflow keeps both in a cache with the hash of that file as its key,
so a run uses the packages of the first run after the pin changed.

It needs Java, which the runner image has. An error of the validator fails the job. When the validator or its packages
cannot be downloaded, nothing or not everything is checked and the job only
warns, as for the FHIR XML schema.

To update the validator, read the version, the size and the digest of
`validator_cli.jar` from the release
(`gh api repos/hapifhir/org.hl7.fhir.core/releases/latest --jq '.tag_name, (.assets[] | select(.name == "validator_cli.jar") | .size, .digest)'`),
change `VALIDATOR` in `tools/lib/hl7-validator.mjs`, and run
`npm run check:fhir-hl7`. A new release can report other findings: fix what is
wrong in the export, and add to `ACCEPTED_FINDINGS` only what is a limit of the
validator, with the reason.

### Pinned actions

A tag like `v7` can be moved to other code, a commit SHA cannot. Write the
release in a comment behind it, and change every use of an action together:

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

To look up the SHA of a release:

```bash
gh api repos/actions/checkout/commits/v7.0.1 --jq .sha
```

`npm run validate` fails on an action that is not pinned like this, or that is
pinned to two different commits.

### Node.js versions

The root `package.json` has two limits:

- **`devEngines`** lists the versions to work on this repository with,
  `^22.12.0 || ^24.0.0`. npm stops on any other. The matrix of `build-and-test`
  tests a current version of each, and `npm run validate` fails if the two lists
  name different major versions.
- **`engines.node`** is the oldest version, `>=22`. The published package names
  no Node.js version.

`.npmrc` sets `engine-strict`, as the template does, so npm also stops when an
installed dependency does not support the Node.js in use. Vite and jsdom need
Node.js 22.12, which is why the list in `devEngines` starts there.

`.nvmrc` holds the version this repository runs on (24): the release, the Pages
workflows, `template-status.yml` and the dev container use it. A run of
`pages.yml` by hand takes it from the commit named in `build_ref`, so a commit
from before the file existed fails at the Node.js setup.

To work on a new version, add it to `devEngines` and to the matrix in
`validate.yml`. To run the repository on it, also change `.nvmrc` and the image
in `.devcontainer/devcontainer.json`.
