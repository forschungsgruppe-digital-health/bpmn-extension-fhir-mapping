# AGENTS.md — BPMN Extension FHIR Mapping

This repository publishes one raw-ESM bpmn-js extension:
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`. It annotates
BPMN 2.0 elements with HL7 FHIR resource types and profiles as mapping targets.
Its source and tests live in `extension/`; the private integration demo lives in
`demo/`. Repository language is English. Node.js 22 or 24, ES modules.

## Quality gate

Run `npm run verify` before proposing a commit or pull request
(`npm run validate` is an alias). It combines:

- `npm run check:packages` — publish conventions for `extension/package.json`
- `npm run check:versions` — coupled release metadata and lockfile versions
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
- `npm test` — Vitest suites of `extension/` and `demo/`
- `npm run test:panel` — `extension/test/browser/` in a real browser: a bpmn-js
  modeler with the real properties panel and this extension, used through the
  panel. It needs Google Chrome, or the Chromium of Playwright with
  `TEST_BROWSER_CHANNEL=chromium`

`npm run test:coverage` runs the suite of `extension/` with the coverage gate:
statements, branches, functions and lines of `extension/src/` and the lint
plugin must each stay at 80 % or above. It runs in CI and is not part of `verify`.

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
not part of `verify`; they run in the Pages workflows. Every symbol exported
from `extension/src/index.js` needs a JSDoc summary and a `@category`.

Install dependencies with `npm install --legacy-peer-deps`.

## Always do

- Run `npm run verify` before proposing a commit or PR.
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
  ([Changing the data format later](docs/concepts.md#changing-the-data-format-later)).
  Adding an optional attribute without a default needs no question.
- Editing files under `examples/invalid/` (they must keep failing lint).

## Never do

- Never report "XSD passed" as "extension valid". BPMN20.xsd does not cover
  `<extensionElements>`, and the generated extension XSD checks structure
  only; semantics are the lint plugin's job. The extension XSD describes the
  comment marker, not the `ConceptMap`.
- Never hand-edit a released version in `extension/package.json`,
  `.release-please-manifest.json`, the moddle descriptor, the XSD,
  `CITATION.cff`, `codemeta.json` or the lockfile; Release Please owns them.
- Never publish manually or outside the release workflow without an explicit
  request.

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
  ([Changing the data format later](docs/concepts.md#changing-the-data-format-later)).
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
- `extension/src/core/` — `types.js` with the shared contracts (`FhirMappingData`, `FhirCatalog`, configuration), `roles.js` with the roles of a mapping
- `extension/src/services/` — `MappingHelper` (reads mappings as plain data) and `MappingModeling` (edits through the command stack)
- `extension/src/config/mapping-config.json` — defaults: FHIR R4 and the annotatable BPMN element types
- `extension/src/fhir/` — package loader, scanner, catalog and release facts
- `extension/test/fixtures/fhir/` — indexes of the FHIR core packages for the offline tests (generated, not published)
- `extension/test/browser/` — the test of the properties panel in a real browser (`npm run test:panel`, `extension/vitest.browser.config.js`); every other suite runs in Node.js or jsdom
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

## Commits, branches and releases

Use [Conventional Commits](https://www.conventionalcommits.org/): `fix:` →
patch, `feat:` → minor, `feat!:` / `BREAKING CHANGE:` → major. Changes land
through pull requests into `dev` (stacked pull requests are welcome); releases
are promoted with a separate `dev` to `main` pull request. Release Please turns
the commits on `main` into a release PR, and the publish workflow publishes on
release. See `CONTRIBUTING.md`.

Pin every GitHub Action to a full commit SHA with its release in a comment, and
never edit `.template.json` by hand. `CONTRIBUTING.md` describes both, as well as
dependency updates and how to take over later changes of the template.
