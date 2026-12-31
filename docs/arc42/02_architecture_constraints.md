# 2. Architecture Constraints

_Documents organizational, technical, and data constraints that limit
architectural freedom._

## 2.1 Technical constraints

| Constraint | Evidence | Architectural consequence |
|---|---|---|
| FHIR mapping data belongs only in BPMN 2.0 `extensionElements`, as a FHIR `ConceptMap` in the form of FHIR R4; BPMN process semantics are not altered and mapping meaning is never stored in BPMN-DI | `AGENTS.md`; [ADR-0009](../adr/0009-store-mappings-as-conceptmap.md) | The extension augments standard BPMN elements instead of replacing them or introducing a sidecar file |
| No moddle descriptor is registered for the FHIR namespace, neither by the package nor by the application | ADR-0009 | bpmn-moddle keeps the FHIR XML as generic elements, with everything in it; a descriptor would drop what it does not declare |
| A `ConceptMap` whose source is not the code system of the BPMN element types is foreign data | ADR-0009 | It is neither read nor changed; foreign content in the extension's own `ConceptMap` is kept as well |
| The namespace of the comment marker is `fm:` → `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1` | `extension/src/moddle/fhir-mapping.json`; `schema/fhir-mapping.xsd`; [ADR-0002](../adr/0002-namespace-prefix-and-moddle-shape.md) | Prefix and URI are serialized-data contracts; changing them needs human sign-off |
| Renaming or removing a moddle type or property is a breaking change and requires human sign-off | `AGENTS.md`; `skills/moddle-extension-review/SKILL.md` | Descriptor changes are reviewed as public API changes |
| Generated `bpmn:TextAnnotation` / `bpmn:Association` comments are marked with `fm:GeneratedComment` and removed completely when hidden | `AGENTS.md` | Comments are a derived view; the `ConceptMap` stays the single source of truth |
| The package integrates with bpmn-js and the bpmn-js properties panel through peer dependencies and has no runtime `dependencies` | `extension/package.json`; `extension/test/index.test.js` | The published artifact is an extension module, not a standalone editor; adding a runtime dependency needs approval |
| Mappings coexist with `mt:` data of bpmn-extension-medical-terminology without a package dependency in either direction | `AGENTS.md`; ADR-0002, ADR-0009 | The only coupling is the id of an `mt:Annotation`: `annotationRef` in the API, the extension `elementSource` in the file |
| The published package contains no FHIR content and no list of resource types | [ADR-0007](../adr/0007-no-fhir-content-scan-packages.md); `npm run check:fhir-names` | Everything known about FHIR comes from packages that are scanned at run time or build time; without a package nothing can be searched or exported |
| Only synthetic clinical data is committed | `AGENTS.md`; `SECURITY.md` | Fixtures, tests and documentation use artificial content |

### Language, runtime, and topology

| Constraint | Value | Evidence |
|---|---|---|
| Module format | Raw ESM JavaScript with JSDoc; no TypeScript source | root and `extension/package.json` use `"type": "module"`; entry points target `src/` |
| Library build | No library build step; `extension/src/` is published | `extension/package.json`; `tools/check-package-conventions.mjs` |
| Node.js | `>=22` | root `package.json`; `.github/workflows/validate.yml` |
| Package manager | npm workspaces; local installation and the validation workflow use `--legacy-peer-deps` | root `package.json`; `.npmrc`; `AGENTS.md`; `.github/workflows/validate.yml` |
| Workspaces | `extension`, `demo`, and `extension/lint/bpmnlint-plugin-fhir-mapping` | root `package.json` |
| Unit tests | Vitest in the published extension workspace | root scripts and `extension/package.json` |
| BPMN tooling | bpmn-js, bpmn-moddle, bpmnlint, and the repository tools under `tools/` | root `package.json`; `tools/` |

### Host compatibility contract

The published package declares these peer dependencies:

```text
bpmn-js                      >= 18.9.1
bpmn-js-properties-panel     >= 5.45.0
@bpmn-io/properties-panel    >= 3.35.1
```

The host application supplies them. The job `lowest-peers` of `validate.yml` runs the tests
with the lowest of these versions, the other jobs with those of the lockfile.

## 2.2 Organizational constraints

| Constraint | Consequence |
|---|---|
| Repository structure, contribution flow, licence, release management and versioning follow bpmn-extension-medical-terminology | Same workspace layout, tools, hooks, workflows and community files |
| Changes land through pull requests into `dev`; releases are promoted from `dev` to `main` | `CONTRIBUTING.md` |
| Conventional Commits and Release Please own versions and changelog | [ADR-0001](../adr/0001-versioning-and-release-please.md) |
| Publication to npmjs.com (staged, approved by a maintainer) and GitHub Packages under the `@forschungsgruppe-digital-health` scope | `docs/publishing.md`; `release-please.yml` |
| MIT licence; repository language English | `LICENSE` |
