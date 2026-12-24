# Contributing

## Setup

```bash
git clone https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping.git
cd bpmn-extension-fhir-mapping
npm install --legacy-peer-deps
```

Use Node.js 22 or 24. CI tests these two, and `devEngines` in `package.json`
lists them, so npm stops on any other version. A test fails if the two lists
differ. The XSD checks need `xmllint` (libxml2; on
Debian/Ubuntu `apt-get install libxml2-utils`). `npm run test:panel`, a part of
`npm run verify`, needs Google Chrome. Without Chrome, run
`npx playwright install chromium` once and set `TEST_BROWSER_CHANNEL=chromium`;
the dev container does this by itself. `npm install` points git at the
committed hooks in `.githooks/` (pre-commit: conformance and package checks for
the staged file types; pre-push: `npm run verify`).

`--legacy-peer-deps` mirrors the sibling repository
bpmn-extension-medical-terminology and is what CI uses: npm then neither
auto-installs peer dependencies nor fails on their ranges; the demo workspace
supplies bpmn-js and the properties panel. A plain `npm install` currently
resolves as well.

## Layout

| Path | Purpose |
|---|---|
| `extension/` | Published `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` package |
| `extension/lint/bpmnlint-plugin-fhir-mapping/` | bpmnlint rules for the stored mappings (private workspace) |
| `schema/` | XML Schema of the `fm:` namespace, generated from the moddle descriptor |
| `demo/` | Private bpmn-js integration demo; loads its FHIR packages from the registry when it opens |
| `examples/valid/` | Synthetic BPMN fixtures that must pass |
| `examples/invalid/` | Negative BPMN fixtures that must fail lint |
| `examples/export/` | Golden files of the FHIR export, generated from `examples/valid/` |
| `extension/test/fixtures/fhir/` | Indexes of the FHIR core packages, so that the tests run offline (generated, not published) |
| `tools/` | Conformance and publishing checks |
| `docs/` | Architecture (arc42), ADRs, requirements, research, primer |
| `docs-site/` | Documentation site (Astro + Starlight; not a workspace) |
| `docker/`, `compose.yaml`, `.dockerignore` | Local Docker preview of the Pages tree (not a deployment) |

## Commands

```bash
npm run verify              # the quality gate (alias: npm run validate)
npm test                    # Vitest suites (extension/test/ and demo/test/)
npm run test:coverage       # the suite of extension/ with the 80 % coverage gate (runs in CI)
npm run test:panel          # extension/test/browser/: the properties panel in a real modeler, in a browser
npm run check:conformance   # lint + negative fixtures + roundtrip + XSD + namespace
npm run check:packages      # publishing conventions
npm run check:versions      # release metadata agrees on one version
npm run check:fhir-names    # the extension names no FHIR resource types (ADR-0007)
npm run xsd:gen             # regenerate schema/fhir-mapping.xsd from the descriptor
npm run check:fhir-xml      # validate examples/export, the ConceptMaps in the example diagrams and the published FHIR resources against the FHIR XML schema (downloads it once; not part of verify, CI runs it)
npm run fhir:fixtures       # regenerate the core package indexes of the tests (needs the FHIR package registry)
npm run fhir:smoke          # test the package loader against the real registry (not part of verify)
npm run dev                 # demo modeler
npm run build               # build the demo
```

`npm run verify` is the required local quality gate and is what CI runs.
BPMN-core XSD validation (`check:xsd`) is informational, because the standard
schema does not validate foreign extension content; BPMN linting, the negative
fixtures, moddle roundtrip stability, the generated-XSD drift guard and
extension XSD validation are blocking. `npm run lint:invalid` is expected to
exit non-zero; `npm run check:invalid` passes when each negative fixture is
rejected by exactly the rule it names.

`npm run verify` and the builds of the demo, the site and the Docker preview do
not download FHIR packages. The demo does so in the browser when it is opened.

`npm run test:panel` opens a bpmn-js modeler with the properties panel in a
browser without a window and uses the panel as a person does:
`extension/test/browser/properties-panel.browser.test.js` selects an element,
searches a FHIR type, clicks and compares the XML. When you change what the
panel shows or writes, change that test with it. Never replace bpmn-js, the
panel or a part of this extension with a mock there: a mock still passes when
the real panel no longer shows the group. The other suites under
`extension/test/` run in Node.js or jsdom and cover the single cases.

## Documentation site and GitHub Pages

The documentation site lives in `docs-site/` (Astro + Starlight). It is not an
npm workspace and has its own lockfile. Its build needs Node.js 22.23.4 or
later; Astro stops on an older version. If the Docker preview stops for that
reason, renew its base image with `docker compose build --pull`.

```bash
npm run docs:install        # once: install the site's dependencies
npm run docs:dev            # live preview
npm run docs:build          # API reference + generated pages + site build
npm run docs:types          # type gate for the JSDoc behind the API reference
npm run docs:gate           # API reference and its coverage gate
npm run docs:defaults       # regenerate the default-configuration page
npm run docs:namespace      # regenerate the namespace page
npm run docs:fhir           # regenerate the published FHIR extensions and code system
npm run docs:versions       # regenerate the version matrix
```

Generated pages say so at the top; do not edit them by hand. `npm run verify`
runs `docs:defaults:check`, `docs:namespace:check` and `docs:fhir:check`, so run
`npm run docs:defaults` after changing `extension/src/config/mapping-config.json`,
`npm run docs:namespace` after changing the moddle descriptor and
`npm run docs:fhir` after changing a URL the export writes or the version of
bpmn-moddle. The site build
itself is not part of `verify`. Every exported symbol needs a JSDoc summary and
a `@category`; `npm run docs:gate` fails when coverage falls below
`tools/api-docs-baseline.json`.

Two workflows publish to the one GitHub Pages site of the repository:

| Workflow | Trigger | Publishes |
|---|---|---|
| `pages.yml` | push to `main` | release site at `/`, with `/api/`, `/demo/` and the namespace documents under `/ns/fhir-mapping/v1/` |
| `docs-preview.yml` | push to `dev` | preview site at `/preview/dev/`, same layout |
| `docs-preview.yml` | pull request | nothing is deployed; the built site is the workflow artifact `site-preview` |

A Pages deployment replaces the whole site, so each workflow builds the tree of
its own branch and adds the tree of the other
(`tools/assemble-pages-site.sh`). If the other branch has no documentation site
yet, a placeholder page takes its place. If the build of either tree fails, the
run fails and nothing is deployed, so the site that is live stays.

### Local preview in Docker

`compose.yaml` and `docker/Dockerfile` build the tree of the checked-out branch
in a container and serve it with an unprivileged nginx. The host needs Docker
with Compose, but no Node.js. This is a preview on your machine, not a
deployment: nothing is pushed or published, and the port is bound to
`127.0.0.1` only.

```bash
npm run preview:docker        # build, start, wait until it answers, print the address
npm run preview:docker:down   # stop and remove the container
```

Without npm: `docker compose up --build --detach --wait` and
`docker compose down`.

| URL | Content |
|---|---|
| <http://localhost:8090/bpmn-extension-fhir-mapping/> | documentation site |
| <http://localhost:8090/bpmn-extension-fhir-mapping/api/> | API reference |
| <http://localhost:8090/bpmn-extension-fhir-mapping/demo/> | demo modeler |
| <http://localhost:8090/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1/> | namespace documents |
| <http://localhost:8090/> | redirects to the documentation site |

The tree is served below `/bpmn-extension-fhir-mapping/`, the path of the
release site on GitHub Pages, so links and asset URLs are the published ones.
The image is built by `tools/build-site-tree.sh`, the recipe the two Pages
workflows run per tree, including the type gate, the API coverage gate and the
link check; a failing gate fails the image build. Set `PREVIEW_PORT` for another
host port (`PREVIEW_PORT=9000 npm run preview:docker`). Start the preview again
after a change; the dependency layers are cached, the site is rebuilt.

What differs from the published site: only the checked-out branch is built, so
there is no `/preview/dev/` tree; and the build context has no git directory, so
pages show no "Last updated" date. For the same reason the image can be built
only while `docs-site/published-versions.json` lists no release, because the
version matrix reads the rows of published releases from their git tags.

### What a maintainer has to enable

1. **Settings → Pages → Build and deployment → Source: "GitHub Actions".**
2. **Settings → Environments → `github-pages` → Deployment branches and tags:**
   add `dev` beside `main`. The environment is created when Pages is enabled
   and, by default, accepts deployments from the default branch only; without
   this step the preview deployment from `dev` is rejected.
3. **Mind the visibility.** A published Pages site is publicly readable:
   enabling Pages makes the documentation, the demo and the namespace documents
   public. This repository is public, so nothing is revealed that is not
   public already. For a private copy, GitHub Pages is available only on some
   plans (check the organisation's plan against the GitHub documentation), and
   the site stays public unless the plan offers access control for Pages and it
   is switched on.

Until step 1 is done, both workflows fail in their deploy job; the build job
still shows whether the site builds. The namespace URI resolves only after the
documentation site has been promoted to `main` and deployed from there.

## Extension rules

The mappings of a BPMN element are stored only as a FHIR `ConceptMap` under its
`bpmn:extensionElements`
([ADR-0009](docs/adr/0009-store-mappings-as-conceptmap.md)). Do not change BPMN
core structures, and do not store mapping meaning in BPMN-DI. Preserve every
`ConceptMap` of another tool and, in ours, what this extension does not write. Do
not register a moddle descriptor for the FHIR namespace. Generated `bpmn:TextAnnotation` /
`bpmn:Association` comments carry an `fm:GeneratedComment` marker and are
removed completely when hidden. Examples and tests must use clearly synthetic
data.

`extension/src/concept-map/` is the only place that knows the form of the
`ConceptMap`; everything else works with plain mapping data. When that data changes,
keep `extension/src/core/types.js` and `extension/src/types.d.ts` in step.

The moddle descriptor `extension/src/moddle/fhir-mapping.json` describes the `fm:`
namespace, which holds the marker of generated comments. After changing it, run
`npm run xsd:gen` and `npm run docs:namespace` and commit the results.

The defaults (FHIR R4, `hl7.fhir.r4.core`, annotatable BPMN element types)
live in `extension/src/config/mapping-config.json`; consumers override them
with `createMappingConfig()`. A new lint rule needs a fixture under
`examples/invalid/` with an `expect-lint:` comment naming the rule and no other
lint problem, or tests in `extension/test/lint/` where a fixture would not add
anything.

The extension contains no FHIR content and no list of FHIR resource types
([ADR-0007](docs/adr/0007-no-fhir-content-scan-packages.md)). When the code needs
to know something about a resource type, take it from the loaded packages: the
catalog for what can be selected, `getReleaseFacts()` for how a release builds
its types, `getTypeFacts()` for a type of any loaded package.
`npm run check:fhir-names` fails when a resource type is named in the code or
data of `extension/src` or `extension/lint`; comments may name them.

Ask a maintainer before you

- change the form of the stored `ConceptMap` (breaking: existing diagrams lose
  mappings),
- rename or remove a moddle type or property, or change the `uri` or `prefix`
  (breaking: existing diagrams stop loading correctly),
- after the first release: add a moddle type, add a child element to a type or
  change a default (installations with the older descriptor lose data, or
  stored files change their meaning; see
  [Changing the data format later](docs/concepts.md#changing-the-data-format-later)),
- add a runtime dependency to `extension/package.json`,
- edit a fixture under `examples/invalid/`.

## Branches and pull requests

- `dev` is the integration branch. Branch from `dev` (`feat/…`, `fix/…`,
  `docs/…`, `chore/…`) and open the pull request **into `dev`**.
- **Stacked pull requests are welcome.** When a change builds on an open pull
  request, branch from that branch, open the pull request against it and say
  so in the description ("Stacked on #123"). Retarget to `dev` once the parent
  is merged. The `validate` workflow runs for every pull request whatever its
  base branch, and runs again when a pull request is retargeted or its title or
  description is edited.
- `main` holds released states. Promote a release through a separate `dev` to
  `main` pull request. Do not push directly to `main`.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/). They drive
the version and the changelog:

| Prefix | Effect |
|---|---|
| `fix:` | patch release |
| `feat:` | minor release |
| `feat!:`, `fix!:` or a `BREAKING CHANGE:` footer | major release (minor while the version is below 1.0.0) |
| `docs:`, `chore:`, `test:`, `refactor:`, `ci:` | no release on their own |

## Dependency updates and pinned actions

Dependabot opens weekly pull requests into `dev` for the root lockfile, the
lockfile of `docs-site/` and the actions of the workflows
(`.github/dependabot.yml`). Their titles start with `chore(deps…):` or
`ci(deps):`, which cause no release. Review them like any other pull request; an
update that leaves a peer range of `extension/package.json` needs a decision
about that range.

Change a dependency by hand with `npm install --legacy-peer-deps <package>@<range>`
and commit `package.json` and `package-lock.json` together. Use npm 11 (it comes
with Node.js 24; on Node.js 22 run `npx npm@11 install …`): npm 10 drops the
`libc` fields that npm 11 writes into the lockfile.

After `npm run verify`, CI runs `npm audit --audit-level=high` for the root
lockfile, development dependencies included. It can fail without a change in the
repository, when a new advisory is published. Fix that with an update in a pull
request of its own, not by lowering the level.

CI also runs `npm run check:fhir-xml` there. The FHIR XML schema is not part of
the repository: the tool downloads it from hl7.org on first use, and the
workflow keeps it in a cache, so a run normally needs no download. An invalid
document fails the job. When the schema of a release is not in the cache and
cannot be downloaded, the tool validates the documents of the other releases
and, if they are valid, exits with 3; the job reports a warning instead of
failing: the documents of that release were not checked, for a reason outside
the change. An invalid document fails the job in that case as well. The cache
is saved only after a run that had every schema. Look at the warnings of a run
before a release.

Every action is pinned to a full commit SHA, with the release it belongs to in a
comment:

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

`extension/test/tools/action-pins.test.js` fails on an action that is not pinned
like this, or that is pinned to two different commits. To change one by hand,
look up the commit of the full release tag and update every use of the action:

```bash
gh api repos/actions/checkout/commits/v7.0.1 --jq .sha
```

A checkout sets `persist-credentials: false`, and a workflow has
`permissions: contents: read`; a job that needs more states it itself.

## Later changes of the template

This repository was created from
[bpmn-extension-template](https://github.com/forschungsgruppe-digital-health/bpmn-extension-template)
and has moved on in its own way since. `.template.json` records the commit of the
template up to which its changes have been reviewed here. Two commands compare
the two; both need the network:

```bash
npm run template:status     # what the template has changed since; changes nothing
npm run template:update     # merge that on a new branch, without committing
```

The workflow `template-status.yml` runs the first one every week and keeps one
issue about it. Close the issue when the changes do not fit: it stays closed until
the template changes again.

1. Read the report. For each entry decide whether it is needed here, already
   solved in another way, or not applicable.
2. Run `npm run template:update` on an up-to-date `dev` without uncommitted
   changes, and undo what is not needed. For a few files it is easier to take
   them by hand; `npm run template:update -- --record` then records that
   everything up to now has been reviewed.
3. Run `npm run verify` and open a pull request into `dev` that includes
   `.template.json`. Do not edit that file by hand.

The commands (`tools/template-*.mjs`) and the files of `tools/lib/` they use are
unchanged copies; change them in the template, not here. Their messages name
`docs/using-the-template.md`, a page of the template. With `-- --settings`,
`template:status` also compares the settings on GitHub with those the template
recommends; it lists merge commits as a difference, which this repository uses on
purpose (see *Releases and publishing*).

## Releases and publishing

The published package is
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` on GitHub
Packages (`https://npm.pkg.github.com`). Release Please maintains the release
pull request on `main`, tags releases as `fhir-mapping-v<version>` and writes
`extension/CHANGELOG.md`. Do not publish manually.

Release Please runs with the built-in `GITHUB_TOKEN`. GitHub starts no
workflows for events caused by that token, so `release-please.yml` starts the
follow-up work itself:

- **Checking first.** On every push to `main`, the job `verify` runs the whole
  `validate` workflow, and Release Please starts only after it has passed. That
  includes the dependency audit: when a new advisory stops a release, bring the
  update to `main`; the run of that push then creates the tag. The tag is on the
  merge commit of the release pull request, which can be an earlier or a later
  commit than the one checked, so merge that pull request only while no run of
  `release-please` is in progress.
- **Publishing.** When Release Please has created a release,
  `release-please.yml` calls `publish.yml` with the new tag. `publish.yml` also
  runs when a person publishes a GitHub Release, and can be dispatched by hand
  from `main` for an existing tag (recovery). Its job `pack` checks the tag
  against the version, runs `npm run verify` on the tagged commit and packs the
  extension, with read-only rights. If it fails because of that commit, nothing
  is published; fix the cause on `main` and release a new version. Its job
  `publish` holds the token that can publish; it checks out and installs nothing,
  compares the checksum of the tarball and publishes it. Publishing an already
  published version is skipped.
- **Validating the release pull request.** `release-please.yml` dispatches the
  `validate` workflow on the release branch each time it creates or updates
  the release pull request; the checks appear on that pull request. Wait for
  them before merging. If they are missing, run the workflow by hand: Actions,
  `validate`, "Run workflow", and select the `release-please--…` branch.

Secrets: none is required. `publish.yml` authenticates with `GITHUB_TOKEN`
(`packages: write`). If the organisation's package permissions reject that
token, a maintainer adds a repository secret `GH_PACKAGES_TOKEN` (or
`PACKAGES_TOKEN`) holding a token with `write:packages`; the workflow prefers
it when present and names the missing permission in its error when publishing
is refused.

Check the prospective archive before a release:

```bash
cd extension
npm pack --dry-run
```

### Version consistency and release handoff

`extension/package.json` is the version reference for each checkout. Release
Please updates the coupled artifacts listed in
[ADR-0001](docs/adr/0001-versioning-and-release-please.md): the lint plugin,
the moddle descriptor's `version`, the XSD version line, `CITATION.cff`,
`codemeta.json` and both workspace entries in the root lockfile. Never edit
these versions by hand. `npm run check:versions` compares them; it is part of
`npm run verify`, the pre-push hook, PR validation and the publish gate. The
publish gate additionally checks that the release tag equals
`fhir-mapping-v<package version>`.

After every release:

1. Check the release tag and the successful publish workflow on `main`.
2. Open a pull request with **base `dev`, head `main`** to bring the release
   manifest, package versions, lockfile, schema and changelog back to
   development.
3. Wait for validation and merge using a **merge commit**. Do not squash or
   rebase the release handoff.
4. Update the local `dev` checkout and run `npm run check:versions` before
   starting the next release cycle.

The namespace URI, FHIR versions, FHIR package versions, dependency versions
and the CFF schema version do not track the package version. The private demo
has its own version.
