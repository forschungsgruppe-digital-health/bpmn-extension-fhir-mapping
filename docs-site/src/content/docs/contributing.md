---
title: Contributing
description: How to get the repository running, what each quality gate proves, how the documentation is built and previewed, and how changes are released.
---

This page is the working guide for changing the repository. It expands the repository's
[`CONTRIBUTING.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md), which stays the short canonical version.

:::danger[Non-negotiable]
- **Only obviously synthetic clinical data** may appear anywhere — in the repository, in a
  test fixture, in an issue, or in a pull request.
- **Mappings are stored only as a FHIR `ConceptMap`** under `bpmn:extensionElements`; see
  [XML format](/schema/). BPMN core and BPMN-DI structures are never changed to carry mapping
  meaning.
- **Foreign content is preserved**: extension elements of others, a `ConceptMap` of another
  tool, and what this extension does not write in its own.
:::

## Getting the repository running

- **Node.js 22 (22.12 or later) or 24.** npm stops on any other version: no check runs on it,
  and the development tools do not support a Node.js 22 before 22.12.
- **`xmllint`** (from `libxml2-utils` on Debian and Ubuntu) for the XSD validation steps.
- **Google Chrome** for the panel test. Without it, run `npx playwright install chromium`
  once and set `TEST_BROWSER_CHANNEL=chromium`.

```bash title="Clone and install"
git clone https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping.git
cd bpmn-extension-fhir-mapping
npm install --legacy-peer-deps
npm run dev          # demo modeler
```

Installing points git at the committed hooks in `.githooks/` (pre-commit: checks for the
staged file types; pre-push: `npm run validate`).

## The quality gate

`npm run validate` is the required local gate (`npm run verify` is the same).

| Step | Script | Proves |
| --- | --- | --- |
| Publishing conventions | `check:packages` | name, ESM, licence, entry points, peer dependencies |
| Version consistency | `versions` | one version across all release artefacts |
| Release tools | `test:tools` | the release workflow and its tools keep what a release relies on |
| FHIR names | `check:fhir-names` | the published code holds no list of FHIR resource types; it reads them from the FHIR packages |
| BPMN lint | `lint:bpmn` | the valid fixtures pass the BPMN rules and those for the mappings |
| Negative fixtures | `check:invalid` | each fixture under `examples/invalid/` is rejected by exactly the rule it names |
| Roundtrip | `check:roundtrip` | mappings and comment markers survive load and save, alongside foreign data |
| Schema drift | `xsd:gen:check` | the committed XSD of the `fm:` namespace matches the descriptor |
| Schema validation | `xsd:ext` | fixtures are valid against BPMN core plus the extension XSD |
| BPMN core XSD | `check:xsd` | informational |
| Generated pages | `docs:defaults:check`, `docs:namespace:check`, `docs:fhir:check` | the generated documentation pages match the code |
| Namespace | `check:namespace` | one namespace across descriptor, schema, fixtures and documents |
| Tests | `npm test` | behaviour (Vitest) |
| Panel test | `test:panel` | the properties panel works in a real bpmn-js modeler in a browser, without mocks |

CI runs this gate on every pull request, and more: the tests on Node.js 22 and 24 with a
coverage threshold, the demo build, the exported FHIR XML against the FHIR XML schema and the
HL7 validator, and `npm audit`. See
[`docs/continuous-integration.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/continuous-integration.md).

:::caution
"XSD passed" is not "extension valid". The schema checks structure; the lint rules check
semantics.
:::

## Changing the format

`extension/src/concept-map/` reads and writes the `ConceptMap`. Its form is a data contract
([ADR-0009](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0009-store-mappings-as-conceptmap.md)):
a change breaks existing diagrams and needs a maintainer decision.

For the `fm:` namespace, the moddle descriptor `extension/src/moddle/fhir-mapping.json` is the
source of truth. After changing it:

```bash
npm run xsd:gen          # regenerate schema/fhir-mapping.xsd
npm run docs:namespace   # regenerate the namespace page
```

Commit both results. Renaming or removing a type or property, or changing the URI or prefix, breaks
existing diagrams and needs a maintainer decision as well. After the first release the same holds for
a new type, a new child element and a changed default: an installation with the older descriptor drops
such data when it saves. Only a new optional attribute without a default is safe. The measurements are in
[Changing the data format later](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/concepts.md#changing-the-data-format-later). When the mapping data changes, change
`extension/src/core/types.js` and `extension/src/types.d.ts`; a test fails when a field differs.

After changing `extension/src/config/mapping-config.json`, run `npm run docs:defaults`.

## Documentation

### Where things live

| Path | Content |
| --- | --- |
| `docs/` | Architecture (arc42), ADRs, requirements, research — read on GitHub |
| `docs-site/` | This site (Astro + Starlight). Not an npm workspace; it has its own lockfile |
| `docs-site/src/content/docs/` | Hand-written pages, plus the generated ones listed below |
| `extension/src/index.js` | The JSDoc the API reference is generated from |

Generated pages — do not edit them by hand:

| Page | Generator | Source |
| --- | --- | --- |
| [Default configuration](/configuration/defaults/) | `npm run docs:defaults` | `mapping-config.json`, `mapping-config.js` |
| [Namespace v1](/ns/fhir-mapping/v1/) | `npm run docs:namespace` | moddle descriptor |
| The pages under *FHIR extensions of the export*, for example [`bpmn-element-id`](/StructureDefinition/bpmn-element-id/) | `npm run docs:fhir` | `tools/generate-conformance-resources.mjs`, the export, the BPMN metamodel |
| [Version matrix](/version-matrix/) | `npm run docs:versions` | release tags, lockfile, `docs-site/published-versions.json` |
| [API reference](/api/) | `npm run docs:api` (TypeDoc) | JSDoc of the public entry point |

### Commands

```bash
npm run docs:install   # once: install the site's dependencies
npm run docs:dev       # live preview
npm run docs:build     # full build into docs-site/dist
npm run docs:types     # type gate for the JSDoc the reference is built from
npm run docs:gate      # API reference + coverage gate
npm run docs:links     # link check of an assembled _site
```

To build exactly what the workflows publish — site, API reference and demo in one tree,
link-checked:

```bash
bash tools/build-site-tree.sh . /bpmn-extension-fhir-mapping _site
```

The site build needs Node.js 22.23.4 or later; Astro stops on an older version.

### Local preview in Docker

The same tree can be built and served in a container, without Node.js on the host:

```bash
npm run preview:docker        # docker compose up --build --detach --wait
npm run preview:docker:down   # docker compose down
```

| URL | Content |
| --- | --- |
| `http://localhost:8090/bpmn-extension-fhir-mapping/` | This site |
| `http://localhost:8090/bpmn-extension-fhir-mapping/api/` | API reference |
| `http://localhost:8090/bpmn-extension-fhir-mapping/demo/` | Demo modeler |

The image runs `tools/build-site-tree.sh` with the base path of the release site and serves
the result with an unprivileged nginx on `127.0.0.1`. Set `PREVIEW_PORT` to use another
host port.

:::note[A preview, not a deployment]
Nothing is published. Only the checked-out branch is built, so there is no `/preview/dev/`
tree, and because the build context has no git directory the pages show no "Last updated"
date.
:::

### The API documentation gate

Every exported symbol needs a summary, typed parameters and a `@category`. `npm run
docs:gate` compares the coverage report with `tools/api-docs-baseline.json` and inspects the
generated pages for missing summaries, untyped `{ }` parameters and bare `any`. After an
improvement, record the new floor with `node tools/check-api-docs.mjs --update`.

## Site, preview and GitHub Pages

GitHub Pages serves one site per repository. The release site and the preview of `dev`
share it:

| URL path | Content | Published by |
| --- | --- | --- |
| `/bpmn-extension-fhir-mapping/` | Release site, built from `main`, including `/api/`, `/demo/` and the namespace documents | `pages.yml` on every push to `main` |
| `/bpmn-extension-fhir-mapping/preview/dev/` | Preview, built from `dev`, same layout | `docs-preview.yml` on every push to `dev` |

Because a deployment replaces the whole site, each of the two workflows builds the tree of
its own branch and adds the tree of the other one. A pull request gets no URL; its site is
attached to the workflow run as the artifact `site-preview`:

```bash
gh run download <run-id> --name site-preview --dir preview
npx serve preview
```

What a maintainer has to enable once is listed in
[`CONTRIBUTING.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md#documentation-site-and-github-pages).

## Branches and pull requests

- `dev` is the integration branch. Branch from `dev` and open the pull request into `dev`.
- Stacked pull requests are welcome: branch from the open branch, target it, and say so in
  the description.
- Pull requests are squash-merged, so the title is the commit. Give it the form of a
  [Conventional Commit](https://www.conventionalcommits.org/): `fix:` → patch,
  `feat:` → minor, a type with `!` → major (minor below 1.0.0). The check `pr-title` tests
  the form.
- `main` holds released states and is updated only by a maintainer, with one pull request
  from `dev`.

## Releases

Release Please maintains the release pull request on `main`, tags releases as
`fhir-mapping-v<version>` and writes the changelog. It starts only after the full `validate`
workflow has passed on the pushed commit. The same workflow, `release-please.yml`, then
stages the package on npmjs.com, where a maintainer approves it, and publishes it to GitHub
Packages. Never edit a version by hand and never publish manually. The steps are in
[`docs/releasing.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/releasing.md)
and
[`docs/publishing.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/publishing.md).

After a release, bring `main` back into `dev` with `npm run release:sync`, and refresh the
[version matrix](/version-matrix/):

```bash
npm run docs:versions -- --refresh   # reads npmjs.com and GitHub Packages; needs the gh CLI
```

Commit `docs-site/published-versions.json` and the regenerated page.

## Decisions and requirements

- Architecture decisions: [`docs/adr/`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/tree/dev/docs/adr)
- Requirements catalogue: [`docs/requirements.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/requirements.md)
- Architecture (arc42): [`docs/ARCHITECTURE.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/ARCHITECTURE.md)
- Research: [`docs/research/`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/README.md)
