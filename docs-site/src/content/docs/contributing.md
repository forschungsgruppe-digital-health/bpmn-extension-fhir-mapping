---
title: Contributing
description: A short start for changing the repository, with links to the full guide in CONTRIBUTING.md, the quality gate and the release steps.
---

This page is a short start. The full guide is the repository's
[`CONTRIBUTING.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md):
setup, commands, the quality gate, the documentation site and its previews, the rules of
the extension and which files belong to a typical change.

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

You need Node.js 22 (22.12 or later) or 24, `xmllint` and Google Chrome;
[Setup](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md#setup)
has the details.

```bash title="Clone, install, check"
git clone https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping.git
cd bpmn-extension-fhir-mapping
npm install --legacy-peer-deps
npm run dev          # demo modeler
npm run validate     # the quality gate
```

## The quality gate

`npm run validate` is the required local gate, and CI runs it on every pull request.
[The quality gate](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md#the-quality-gate)
lists its steps and what each proves.

:::caution
"XSD passed" is not "extension valid". The schema checks structure; the lint rules check
semantics.
:::

## Changing the code, the format or this site

- Which files belong to a new lint rule, panel option, panel text, export warning or
  configuration key:
  [Where to change what](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md#where-to-change-what).
- The stored form is a data contract. Since `0.1.0-rc.1` only a new optional attribute
  without a default is safe in the `fm:` namespace; everything else needs a maintainer
  decision:
  [Changing the data format](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/changing-the-format.md).
- Building, previewing and publishing this site, also in Docker:
  [Documentation site and GitHub Pages](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md#documentation-site-and-github-pages).
- Branches, titles and merging:
  [Pull requests](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CONTRIBUTING.md#pull-requests).
  Branch from `dev` and open the pull request into `dev`; its title is a
  [Conventional Commit](https://www.conventionalcommits.org/).

## Releases

Release Please maintains the release pull request on `main`, tags releases as
`fhir-mapping-v<version>` and writes the changelog. Never edit a version by hand and never
publish manually. The steps are in
[`docs/releasing.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/releasing.md)
and
[`docs/publishing.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/publishing.md).

After a release, a maintainer refreshes the [version matrix](/version-matrix/):

```bash
npm run docs:versions -- --refresh   # reads npmjs.com and GitHub Packages; needs the gh CLI
```

Commit `docs-site/published-versions.json` and the regenerated page.

## Decisions and requirements

- Architecture decisions: [`docs/adr/`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/tree/dev/docs/adr)
- Requirements catalogue: [`docs/requirements.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/requirements.md)
- Architecture (arc42): [`docs/ARCHITECTURE.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/ARCHITECTURE.md)
- Research: [`docs/research/`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/README.md)
