# Contributing

## Setup

```bash
git clone https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping.git
cd bpmn-extension-fhir-mapping
npm install --legacy-peer-deps
```

Use Node.js 22 (22.12 or later) or 24. CI tests these two, and `devEngines` in
`package.json` lists them, so npm stops on any other version. A test fails if the
two lists differ. The XSD checks need `xmllint` (libxml2; on
Debian/Ubuntu `apt-get install libxml2-utils`). `npm test` (the page test of
the demo) and `npm run test:panel`, both parts of `npm run validate`, need
Google Chrome. Without Chrome, run
`npx playwright install chromium` once and set `TEST_BROWSER_CHANNEL=chromium`;
the dev container does this by itself. `npm install` points git at the
committed hooks in `.githooks/` (pre-commit: conformance and package checks for
the staged file types; pre-push: `npm run validate`).

`--legacy-peer-deps` mirrors the sibling repository
bpmn-extension-medical-terminology and is what CI uses: npm then neither
auto-installs peer dependencies nor fails on their ranges. bpmn-js and the
properties panel come from `demo/package.json` and the `devDependencies` of
`extension/package.json`; raise a major in both. `.npmrc` sets the flag as well,
so a plain `npm install` or `npm ci` gives the same tree.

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
npm run validate            # the quality gate (alias: npm run verify)
npm test                    # Vitest suites (extension/test/ and demo/test/)
npm run test:coverage       # the suite of extension/ with the 80 % coverage gate (runs in CI)
npm run test:panel          # extension/test/browser/: the properties panel in a real modeler, and copying between two modelers through the system clipboard, in a browser
npm run check:conformance   # lint + negative fixtures + roundtrip + XSD + namespace
npm run check:packages      # publishing conventions
npm run versions            # release metadata agrees on one version, and somebody asked for it after a release candidate
npm run test:tools          # the template's tests of the release tools and workflows
npm run publish:check       # can the next release be published? (not part of validate; CI runs it once publishing is on)
npm run check:fhir-names    # the extension names no FHIR resource types (ADR-0007)
npm run xsd:gen             # regenerate schema/fhir-mapping.xsd from the descriptor
npm run check:fhir-xml      # validate examples/export, the ConceptMaps in the example diagrams and the published FHIR resources against the FHIR XML schema (downloads it once; not part of validate, CI runs it)
npm run check:fhir-hl7      # validate the same files with the HL7 FHIR validator (needs Java; downloads the pinned validator, 200 MB, and its FHIR packages once; not part of validate, CI runs it)
npm run fhir:fixtures       # regenerate the core package indexes of the tests (needs the FHIR package registry)
npm run fhir:smoke          # test the package loader against the real registry (not part of validate)
npm run fhir:smoke:browser  # extension/test/network/: load packages from the real registries in a browser, which applies CORS (not part of validate; FHIR_REGISTRY=<url> tests a registry of your own)
npm run fhir:server -- <base-url>   # store the exported golden files in a FHIR server, read them back and compare (writes to the server; not part of validate)
npm run dev                 # demo modeler
npm run build               # build the demo
```

### The quality gate

`npm run validate` is the required local gate. The pre-push hook and CI run the
same command. It runs the steps below in this order and stops at the first one
that fails. This table is the full description; other pages link to it.

| Step | Script | Proves |
|---|---|---|
| Publishing conventions | `check:packages` | name, ESM, licence, entry points and peer dependencies of `extension/package.json` |
| Version consistency | `versions` | one version across all release files and the lockfile, and somebody asked for it after a release candidate |
| Release tools | `test:tools` | the release workflow and its tools keep what a release relies on (the template's tests) |
| FHIR names | `check:fhir-names` | the code and data of `extension/src` and `extension/lint` name no FHIR resource type ([ADR-0007](docs/adr/0007-no-fhir-content-scan-packages.md)) |
| Conformance | `check:conformance` | the ten steps that follow |
| – BPMN lint | `lint:bpmn` | `examples/valid/` and the demo's examples pass the BPMN rules and those for the mappings |
| – Negative fixtures | `check:invalid` | each fixture under `examples/invalid/` is rejected by exactly the rule it names |
| – Roundtrip | `check:roundtrip` | mappings and comment markers survive load and save, alongside foreign data |
| – Schema drift | `xsd:gen:check` | the committed XSD of the `fm:` namespace matches the descriptor |
| – Schema validation | `xsd:ext` | the fixtures are valid against BPMN core plus the extension XSD |
| – BPMN core XSD | `check:xsd` | informational: the standard schema does not check extension content |
| – Generated pages | `docs:defaults:check`, `docs:namespace:check`, `docs:fhir:check` | the generated documentation pages and the published FHIR resources match the code |
| – Namespace | `check:namespace` | one namespace across descriptor, schema, fixtures and documents |
| Tests | `test` | behaviour: the Vitest suites of `extension/` and `demo/` |
| Panel test | `test:panel` | the properties panel works in a real bpmn-js modeler in a browser, without mocks |

"XSD passed" is not "extension valid": the schema checks the structure of the
`fm:` namespace, the lint rules check the mappings. `npm run lint:invalid` is
expected to exit non-zero.

CI runs more than the gate: the tests on Node.js 22 and 24 with the coverage
threshold, the demo build, the exported FHIR XML against the FHIR XML schema and
with the HL7 validator, and `npm audit`
([Continuous integration](docs/continuous-integration.md)).

`npm run validate` and the builds of the demo, the site and the Docker preview do
not download FHIR packages. The demo does so in the browser when it is opened.

`npm test` needs the same browser as `npm run test:panel`:
`demo/test/page.test.js` builds the demo into a temporary folder, opens the page,
switches the comments on and exports.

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
npm run docs:build          # API references + generated pages + site build
npm run docs:types          # type gate for the JSDoc behind the API references
npm run docs:gate           # both API references and their coverage gate
npm run docs:defaults       # regenerate the default-configuration page
npm run docs:namespace      # regenerate the namespace page
npm run docs:fhir           # regenerate the published FHIR extensions and code system
npm run docs:versions       # regenerate the version matrix
npm run docs:links          # link check of an assembled _site
bash tools/build-site-tree.sh . /bpmn-extension-fhir-mapping _site   # what the workflows publish: site, API reference and demo, link-checked
```

Generated pages say so at the top; do not edit them by hand. Run the generator
after a change of its source; `npm run validate` checks the first three.

| Page | Generator | Source |
|---|---|---|
| Default configuration | `npm run docs:defaults` | `mapping-config.json`, `mapping-config.js` |
| Namespace v1 | `npm run docs:namespace` | the moddle descriptor |
| FHIR extensions and code system of the export | `npm run docs:fhir` | `tools/generate-conformance-resources.mjs`, the URLs the export writes, the BPMN metamodel of bpmn-moddle |
| Version matrix | `npm run docs:versions` | release tags, lockfile, `docs-site/published-versions.json` |
| API reference of the main entry point (`/api/`) and of the other entry points (`/api-entry-points/`) | `npm run docs:api` (TypeDoc) | JSDoc and type declarations of the entry points |

`npm test` parses every Mermaid block of the Markdown files
(`extension/test/tools/mermaid-blocks.test.js`), because a block with a syntax
error shows an error box on GitHub. The site build itself is not part of
`validate`. Every symbol exported from an entry point of the package needs a
JSDoc summary, typed parameters and a `@category`; `npm run docs:gate` fails when
coverage falls below `tools/api-docs-baseline.json`. After an improvement, record
the new floor with `node tools/check-api-docs.mjs --update`.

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

To look at the site of a pull request:

```bash
gh run download <run-id> --name site-preview --dir preview
npx serve preview
```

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
| <http://localhost:8090/bpmn-extension-fhir-mapping/api/> | API reference of the main entry point |
| <http://localhost:8090/bpmn-extension-fhir-mapping/api-entry-points/> | API reference of the other entry points |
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
pages show no "Last updated" date. For the same reason the version matrix of the
image is the committed page: its rows are read from the git tags of the releases.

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

In the package, `extension/src/concept-map/` is the only place that knows the
form of the `ConceptMap`; everything else works with plain mapping data. The lint
plugin has a copy in `extension/lint/bpmnlint-plugin-fhir-mapping/lib/`. Change
both: `extension/test/lint/rules.test.js` fails when they differ. The types of
the mapping data and of the other contracts are in
`extension/src/core/types.js` and, for TypeScript, in `extension/src/types.d.ts`.
Change both: `extension/test/core/types.test.js` fails when a field differs.

The moddle descriptor `extension/src/moddle/fhir-mapping.json` describes the `fm:`
namespace, which holds the marker of generated comments. After changing it, run
`npm run xsd:gen` and `npm run docs:namespace` and commit the results.

The defaults (FHIR R4, `hl7.fhir.r4.core`, annotatable BPMN element types)
live in `extension/src/config/mapping-config.json`; consumers override them
with `createMappingConfig()`.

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
- add a moddle type, add a child element to a type or change a default
  (installations with the older descriptor lose data, or stored files change
  their meaning). These rules for a released format apply since `0.1.0-rc.1`;
  [Changing the data format](docs/changing-the-format.md) has them with the
  measurements. Only a new optional attribute without a default is safe,
- add a runtime dependency to `extension/package.json`,
- edit a fixture under `examples/invalid/`.

### Where to change what

The files that belong to a typical change, besides the code that uses it and its
tests. Paths without a folder are in the folder the row names first.

| Change | Files |
|---|---|
| Lint rule | In `extension/lint/bpmnlint-plugin-fhir-mapping/`: `rules/<name>.js`, and the rule in `configs.recommended` of `index.js`. A fixture `examples/invalid/<name>.bpmn` with the comment `expect-lint: fhir-mapping/<name>` and no other lint problem. In `extension/test/lint/rules.test.js`: the list of the recommended rules, the mapping that breaks every rule, and tests of the rule. A row of the table in `docs-site/src/content/docs/getting-started.md` |
| Panel option | In `extension/src/properties-panel/`: `config.js` (default and check) and the JSDoc of `module.js`. The JSDoc of `extension/src/modeler/index.js`; `extension/src/types.d.ts`; `docs-site/src/content/docs/configuration/index.md`; `extension/README.md`; `extension/test/properties-panel/panel-units.test.js` |
| Panel text | The English text in the call of `translate`; the German one in `extension/src/i18n/de.js`. `extension/test/i18n/i18n.test.js` fails on a missing and on an unused text |
| Export warning | `extension/src/export/warning-codes.js`; `ExportWarningCode` in `extension/src/types.d.ts`; the table "Warnings" in `docs/export.md`. `extension/test/export/warning-codes.test.js` compares the three |
| Configuration key | In `extension/src/config/`: `mapping-config.json` and `mapping-config.js`. `extension/src/core/types.js`; `extension/src/types.d.ts`; then `npm run docs:defaults` |

## Pull requests

1. Branch from `dev` (`feat/…`, `fix/…`, `docs/…`, `chore/…`), and open the pull
   request against `dev`. When a change builds on an open pull request, branch
   from that branch, open the pull request against it and say so in the
   description ("Stacked on #123"); retarget it to `dev` once the parent is
   merged, then merge `dev` into the branch and push: retargeting alone starts
   no check. The `validate` workflow runs for every pull request, whatever its
   base branch.
2. Run `npm run validate` before you push.
3. Give the pull request a title of the form
   `<type>[(scope)][!]: <description>`, for example
   `fix(panel): keep the selected profile`.

Pull requests are squash-merged: each becomes one commit with this title, and
the title decides which version is released:

| Type | Below `1.0.0` | From `1.0.0` on |
|------|---------------|-----------------|
| `fix`, `perf` | patch | patch |
| `feat` | minor | minor |
| any type with `!`, for a breaking change | minor | major |
| `docs`, `chore`, `refactor`, `test`, `ci`, `build`, `style`, `revert` | no release | no release |

For a release candidate the maintainers name the version themselves
([Release candidates](docs/releasing.md#release-candidates)); the type still
decides whether and where a change appears in the changelog.

The check `pr-title` tests the form, not whether the type is right. If it fails,
edit the title, and the check runs again. It rejects the title `Revert "…"` that
GitHub suggests: write `revert: …`.

Write the commits on your branch as you like, with one exception: a paragraph
that starts with `BREAKING CHANGE:` makes the whole pull request breaking.

If you merge: keep the title GitHub fills in, and never merge while `pr-title`
has failed or has not run. Do not push to `main`. Only a maintainer brings `dev`
into `main`, as [Releasing](docs/releasing.md#bringing-dev-into-main) says.

Never edit a release version or `extension/CHANGELOG.md`: Release Please writes
them. Only [When a release run fails](docs/releasing.md#when-a-release-run-fails)
names repairs by hand. The root `CHANGELOG.md` is written by hand.

## Dependency updates and pinned actions

Change a dependency by hand with `npm install <package>@<range>` and commit
`package.json` and `package-lock.json` together. Use npm 11 (it comes with
Node.js 24; on Node.js 22 run `npx npm@11 install …`): npm 10 drops the `libc`
fields that npm 11 writes into the lockfile. For `bpmn-js`,
`bpmn-js-properties-panel` and `@bpmn-io/properties-panel`, add
`--workspace=extension --workspace=demo`, because both workspaces name them;
otherwise npm adds the package to the root and installs several copies. After
going back to an older version, also run `npm dedupe`. For a package that only
the demo names, such as `vite`, add `--workspace=demo`.

[Continuous integration](docs/continuous-integration.md) lists the workflows and
their [rules](docs/continuous-integration.md#rules-for-workflows), and says what
to do with a [Dependabot](docs/continuous-integration.md#dependabot) pull
request, a failed [`npm audit`](docs/continuous-integration.md#npm-audit), a
warning of the [FHIR XML check](docs/continuous-integration.md#fhir-xml-schema),
the [HL7 validator](docs/continuous-integration.md#hl7-validator),
a [pinned action](docs/continuous-integration.md#pinned-actions) and a new
[Node.js version](docs/continuous-integration.md#nodejs-versions).

### Lockfile

Never edit `package-lock.json` by hand. In a merge conflict, take the one of the
target branch, let npm add your changes, and commit the result:

```bash
git checkout origin/dev -- package-lock.json
npm install
```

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
3. Run `npm run validate` and open a pull request into `dev` that includes
   `.template.json`. Do not edit that file by hand.

These are unchanged copies from the template, so fix problems there first:
`release-please.yml`, `pr-title.yml`, `template-status.yml`, `tools/test/`
(except `peer-matrix.test.mjs` and the test of the job `lowest-peers` in
`validate-workflow.test.mjs`, which belong to this repository), and in `tools/` the scripts `template-*.mjs`, `release-*.mjs`, `check-publish.mjs`,
`check-versions.mjs` and `check-package-conventions.mjs` with the files of
`tools/lib/` they use. `npm run test:tools` runs the template's tests of them;
`npm test` covers what is specific to this repository
(`extension/test/tools/`). `tools/lib/diagrams.mjs`, which the conformance checks
use, is an unchanged copy as well; `npm test` covers it.

Because they are unchanged, some of their messages name pages and scripts of the
template that this repository does not have: `docs/using-the-template.md`,
`docs/validation.md`, `docs/packaging.md`, `npm run version:reset` and
`npm run package:smoke`. Read the pages in the
[template's `docs/`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-template/tree/main/docs);
the two scripts do not apply here. With `-- --settings`, `template:status` also
compares the settings on GitHub with those the template recommends, and lists
the publish variables and their environments.

## Releases

The published package is
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`, in `extension/`.
[Releasing](docs/releasing.md) says how a maintainer makes a release, and
[Publishing](docs/publishing.md) where it goes. Never publish by hand.

One version spans the package, the lint plugin, the descriptor, the XSD,
`CITATION.cff`, `codemeta.json` and two entries of the root lockfile
([ADR-0001](docs/adr/0001-versioning-and-release-please.md)). Release Please
sets all of them, and `npm run versions` fails if one differs. The namespace
URI, the FHIR versions, the versions of the FHIR packages and of the
dependencies, the CFF schema version and the private demo have versions of
their own.

To look at what a release would publish:

```bash
node tools/check-publish.mjs --npm stage --github-packages true --pack "$(mktemp -d)"
```
