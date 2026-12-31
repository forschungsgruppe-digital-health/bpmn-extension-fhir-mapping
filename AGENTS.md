# AGENTS.md — BPMN Extension FHIR Mapping

This repository publishes one raw-ESM bpmn-js extension:
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`. It annotates
BPMN 2.0 elements with HL7 FHIR resource types and profiles as mapping targets.
Its source and tests live in `extension/`; the private integration demo lives in
`demo/`. Repository language is English. Node.js 22 (22.12 or later) or 24, ES
modules.

## Quality gate

Run `npm run validate` before proposing a commit or pull request
(`npm run verify` is the same). It combines:

- `npm run check:packages` — publish conventions for `extension/package.json`
- `npm run versions` — coupled release metadata and lockfile versions, and no
  version that nobody asked for after a release candidate
- `npm run test:tools` — the template's tests of the release tools and workflows
- `npm run check:fhir-names` — no FHIR resource type is named in the code or
  data of `extension/src` and `extension/lint`, except the few in the allowlist
  of `tools/check-fhir-resource-names.mjs` (ADR-0007)
- `npm run check:conformance` — BPMN linting of `examples/valid/` and the
  demo's own examples (`lint:bpmn`, alias `lint:valid`), the negative fixtures in
  `examples/invalid/` must each be rejected by exactly the rule they name
  (`check:invalid`), moddle roundtrip of the extension data
  (`check:roundtrip`), generated-XSD drift guard (`xsd:gen:check`),
  validation against BPMN core plus the extension XSD (`xsd:ext`),
  informational BPMN-core XSD validation (`check:xsd`), generated
  documentation pages and the published FHIR resources are current
  (`docs:defaults:check`, `docs:namespace:check`, `docs:fhir:check`), and
  namespace consistency (`check:namespace`)
- `npm test` — Vitest suites of `extension/` and `demo/`; the page test of the
  demo (`demo/test/page.test.js`) needs the same browser as `test:panel`
- `npm run test:panel` — `extension/test/browser/` in a real browser: a bpmn-js
  modeler with the real properties panel and this extension, used through the
  panel. It needs Google Chrome, or the Chromium of Playwright with
  `TEST_BROWSER_CHANNEL=chromium`

`npm run test:coverage` runs the suite of `extension/` with the coverage gate:
statements, branches, functions and lines of `extension/src/` and the lint
plugin must each stay at 80 % or above. It runs in CI and is not part of `validate`.

`npm run check:fhir-xml` (FHIR XML Schema) and `npm run check:fhir-hl7` (HL7
FHIR validator, needs Java) validate the exported golden files, the ConceptMaps
in the examples and the published FHIR resources. Both download what they
need on first use, so they are not part of `validate`; CI runs them. Never add
an entry to `ACCEPTED_FINDINGS` in `tools/lib/hl7-validator.mjs` to make the
check pass: it is for limits of the validator, each with its reason.

`npm run lint:invalid` lints the negative fixtures directly and is expected to
exit non-zero. Regenerate the schema with `npm run xsd:gen` after changing the
moddle descriptor.

Regenerate the generated documentation pages with `npm run docs:defaults`
(after changing `extension/src/config/mapping-config.json`),
`npm run docs:namespace` (after changing the moddle descriptor) and
`npm run docs:fhir` (after changing a URL the export writes). After a change to
the package scanner, regenerate the test fixtures with `npm run fhir:fixtures`
(needs the FHIR package registry). The
documentation site build (`npm run docs:build`, after `npm run docs:install`)
and the API documentation gate (`npm run docs:gate`, `npm run docs:types`) are
not part of `validate`; they run in the Pages workflows. Every symbol exported
from an entry point of the package (`exports` in `extension/package.json`) needs
a JSDoc summary and a `@category` (TypeDoc reads none from a `@typedef`), every
function in its `.d.ts` file a description, and every name the `.d.ts` file of
another entry point than the main one exports a page (`npm run docs:gate`).

Install dependencies with `npm install --legacy-peer-deps` (`.npmrc` sets the
flag as well).

## Always do

- Run `npm run validate` before proposing a commit or PR.
- Store mappings as a FHIR `ConceptMap`, and nothing but the comment marker in
  the `fm:` namespace; never reuse the `bpmn:` prefix for extension data.
- Treat `tools/` output as the decision. Do not declare conformance from your
  own reading of a diagram.
- When you change what the properties panel shows or writes, change
  `extension/test/browser/properties-panel.browser.test.js` with it. Never
  replace bpmn-js, the panel or a part of this extension with a mock or a stub
  there.

## Ask first

- Adding a runtime dependency to the extension package (it relies on
  `peerDependencies` and currently has no `dependencies`).
- Changing the extension's `uri` or `prefix` (this breaks diagrams already in
  the wild).
- Once the descriptor has been released: renaming or removing a type or
  property, changing a default, adding a type, or adding a child element to a
  type. Older installations lose data, or stored files change their meaning
  ([Changing the data format](docs/changing-the-format.md)).
  Adding an optional attribute without a default needs no question.
- Editing files under `examples/invalid/` (they must keep failing lint).

## Never do

- Never report "XSD passed" as "extension valid". BPMN20.xsd does not cover
  `<extensionElements>`, and the generated extension XSD checks structure
  only; semantics are the lint plugin's job. The extension XSD describes the
  comment marker, not the `ConceptMap`.
- Never hand-edit a released version in `extension/package.json`,
  `.release-please-manifest.json`, the moddle descriptor, the XSD,
  `CITATION.cff`, `codemeta.json` or the lockfile, or `extension/CHANGELOG.md`;
  Release Please owns them. The only exceptions are the repairs in
  [When a release run fails](docs/releasing.md#when-a-release-run-fails), if you
  are asked for one. If `npm run versions` fails, report the file or the version
  it names. Never write `release-as` into `release-please-config.json`.
- Never publish manually or outside `release-please.yml` without an explicit
  request. Never set the variables `NPM_PUBLISH` or `GH_PACKAGES_PUBLISH`,
  add `NPM_TOKEN`, or create or change the environments `npm` and
  `github-packages` without one ([Publishing](docs/publishing.md)).

## Hard rules

- Store the FHIR mappings of a BPMN element only as a FHIR `ConceptMap` (R4
  form, [ADR-0009](docs/adr/0009-store-mappings-as-conceptmap.md)) under
  `bpmn:extensionElements`. Do not alter BPMN process semantics and never
  store mapping meaning in BPMN-DI. The form is a data contract: changing it
  breaks existing diagrams and requires human sign-off.
- The `fm:` namespace holds one type, `fm:GeneratedComment`. Never register a
  moddle descriptor for the FHIR namespace: bpmn-moddle would drop everything
  the descriptor does not declare.
- Only a `ConceptMap` with a group whose `source` is the code system of the BPMN
  element types is ours. Preserve every other one, and in ours all content this
  extension does not write.
- The extension may generate `bpmn:TextAnnotation` and `bpmn:Association`
  artifacts as comments that make mappings visible and printable. Every
  generated comment is marked with `fm:GeneratedComment`, is derived from the
  mappings (which stay the single source of truth), and is removed
  completely — annotation, association and their BPMN-DI — when comments are
  hidden. Generated-comment layout may set BPMN-DI bounds; that is layout, not
  meaning.
- Renaming or removing a moddle type or property, or changing the `uri` or
  `prefix`, is a breaking change and requires human sign-off. Adding an
  optional attribute without a default is not breaking. Adding a type or a
  child element is not safe after a release: an installation with the older
  descriptor drops it when it saves
  ([Changing the data format](docs/changing-the-format.md)).
- The extension contains no FHIR content and no list of resource types. What it
  knows about FHIR comes from packages that are scanned at run time or build
  time (ADR-0007).
- Edit mappings only through `addMapping`, `updateMapping` and
  `removeMapping` (one command-stack step each, so undo and redo work;
  `addMapping` with an array of mappings is one step as well). Do not
  mutate the `ConceptMap` in the model directly.
- Keep the package ESM-only and preserve the
  `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` package name.
- Commit only obviously synthetic clinical data. Do not copy licensed
  terminology content into the repository.
- Compatibility with
  [bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
  is a contract: mappings and `mt:` data coexist on one BPMN element, and
  `annotationRef` of an element statement refers to an `mt:Annotation` id. It is
  stored as `#<id>` in the extension `elementSource` on `product.value`. Never
  modify or remove foreign extension elements. That package is not a
  dependency.

## Repository layout

- `extension/` — published package (`src/`, `test/`, `lint/bpmnlint-plugin-fhir-mapping/`)
- `extension/src/concept-map/` — the storage format: reads, writes and copies the `ConceptMap` of a BPMN element; the export uses the same code
- `extension/src/moddle/fhir-mapping.json` — moddle descriptor of the `fm:` namespace (the comment marker)
- `extension/src/core/` — `types.js` with the shared contracts (`FhirMappingData`, `FhirCatalog`, configuration), `roles.js` with the roles of a mapping, `kinds.js` with the kinds of catalog entries
- `extension/src/services/` — `MappingHelper` (reads mappings as plain data) and `MappingModeling` (edits through the command stack)
- `extension/src/config/mapping-config.json` — defaults: FHIR R4 and the annotatable BPMN element types
- `extension/src/fhir/` — package loader, scanner, catalog and release facts
- `extension/test/fixtures/fhir/` — indexes of the FHIR core packages for the offline tests (generated, not published)
- `extension/test/browser/` — the tests of the properties panel and of copying between two modelers with bpmn-js-native-copy-paste (a development dependency of the repository, not of the package) in a real browser (`npm run test:panel`, `extension/vitest.browser.config.js`); every other suite runs in Node.js or jsdom
- `schema/fhir-mapping.xsd` — XML Schema generated from the descriptor
- `demo/` — private bpmn-js example (npm workspace; not a conformance gate, but its tests in `demo/test/` are part of `npm test`); loads its FHIR packages at run time; the only place that uses `bpm-plus-diagnostics`
- `examples/valid/` and `examples/invalid/` — positive and negative BPMN fixtures
- `tools/` — deterministic conformance and package checks; their exit code is the source of truth
- `docs/` — architecture (arc42), ADRs, requirements, research notes and the bpmn.io primer
- `docs-site/` — documentation site (Astro + Starlight; not an npm workspace); generated pages come from `tools/generate-*.mjs`; `public/StructureDefinition/` and `public/CodeSystem/` are the project's own FHIR resources
- `.devcontainer/`, `.githooks/`, `.github/workflows/` — dev environment, hooks, CI/release/Pages

## Agent skills

Repository skills live in [`skills/`](skills/README.md) (symlinked into
`.agents/skills` and `.claude/skills`).

## Pull requests and releases

- Open pull requests against `dev` (stacked pull requests are welcome). They
  are squash-merged, so the **title** is the Conventional Commit that Release
  Please reads: `<type>[(scope)][!]: <description>`
  ([Pull requests](CONTRIBUTING.md#pull-requests)). Below `1.0.0`: `fix:` and
  `perf:` → patch, `feat:` → minor, breaking → minor; other types alone make no
  release. Fix a failing `pr-title` check by editing the title.
- A pull request from `dev` into `main` carries the commit override of
  `npm run -s release:changes` in its description. Right after its merge, and
  again after a release, run `npm run release:sync`. Follow
  [Releasing](docs/releasing.md); never use `git merge -s ours` by hand.
- Keep the publish jobs of `release-please.yml` free of repository code, and
  the file itself as the template has it. Only `validate.yml` may have a job
  named `validate`. The rules for `.github/workflows/`, pinned actions included,
  are in [Continuous integration](docs/continuous-integration.md#rules-for-workflows).
- Never edit `.template.json` by hand;
  [Later changes of the template](CONTRIBUTING.md#later-changes-of-the-template)
  says how to take them over.
