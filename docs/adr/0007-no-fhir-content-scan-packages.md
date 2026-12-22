# ADR-0007: No FHIR content in the extension: packages are scanned at run time or build time

- **Status:** accepted — the requirement by the maintainer's decision of
  2026-12-22; items 5 and 6 are choices of the implementation that the maintainer
  can still change
- **Date:** 2026-12-22
- **Deciders:** maintainer (issue [#59](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/59))
- **Supersedes:** [ADR-0005](0005-level-1-5-module-levels.md) (all of it) and
  item 4 of [ADR-0006](0006-fhir-package-loading.md)
- **Related:** [ADR-0003](0003-fhir-export-target-plandefinition-bundle.md),
  [ADR-0008](0008-several-fhir-versions-at-once.md);
  issues [#53](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/53),
  [#54](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/54)

## Context

The first implementation shipped generated indexes of the FHIR core packages, a
curated table of specification modules for the levels 1–5, corrections to the
workflow patterns, and tables of element order, activity kinds and participant
types for the export. All of it repeated what the FHIR packages state, had to
be maintained per release, and could disagree with the packages.

The maintainer required (issue #59, translated): "The extension shall scan
included FHIR packages dynamically and automatically for resources and profiles,
which can then be selected in the properties panel. I do not want static code or
enums for FHIR resources in the extension code."

## Decision

**The requirement**

1. **The published package contains no FHIR content** and no list of resource
   types. Four things remain, because they are not content of a FHIR package or
   the code cannot do without them: the table of FHIR releases (version, label,
   name of the core package); the names of the resources the export itself writes
   (`Bundle`, `PlanDefinition`, `ActivityDefinition`, `ConceptMap`); the names of
   the conformance resources the scanner reads (`StructureDefinition`,
   `ValueSet`, `CodeSystem`); and the words for kinds and workflow patterns.
2. **Packages are scanned automatically.** The core package of every active FHIR
   version and the configured packages are loaded and scanned when the catalog is
   created. What is found can be selected.
3. **Classification comes from the packages only.** Search, groups and filters
   use what a `StructureDefinition` states: category, workflow pattern, maturity,
   standards status, constrained type. The filter values are those that occur in
   the loaded packages. There are no levels: no package says to which module of
   the specification's front page a resource type belongs.
4. **A check enforces this.** `npm run check:fhir-names`, part of `npm run
   verify`, fails when code or data in `extension/src` or `extension/lint` names
   a FHIR resource type that is not in the short list of item 1.

**Choices of the implementation** — these follow from the requirement, but could
be made differently:

5. **Packages are kept in a persistent cache.** A core package is a download of
   4.5 to 17.1 MB. `createDefaultFhirMappingModule()` keeps the compact index
   (about 640 kB) in the browser's IndexedDB; `cache: false` turns that off, and
   an application can pass a cache of its own. When the application passes its own
   `fetch`, which may sign in, nothing is shared or stored unless it also passes a
   cache. A cache that fails never prevents loading.
6. **The export reads every fact about a FHIR release from its core package:**
   element order, workflow patterns, allowed codes, reference targets, and
   whether an element exists. Without the core package it fails with a
   `FhirPackageError` of kind `missing-package` that names the package. It does
   not guess.

Applications that must work offline or must not contact a registry from the
browser scan the packages at build time, with the Vite plugin or the
`fdh-fhir-index` command, or point `registry` to a server of their own.

## Consequences

- A new FHIR release or package needs no new code for the catalog: its content,
  categories and patterns appear once it is loaded.
- The package needs no notice for third-party FHIR content and gets smaller.
- **The first use needs the registry.** Without build-time indexes, the browser
  of every user requests the core package from a public server
  (`packages2.fhir.org`, which redirects to `packages-cdn.fhir.org`), which sees
  the IP address. Integrators have to know this; the documentation says so.
- Until the packages are there, nothing can be searched, and the export waits.
  The panel shows the state and offers a retry. Existing mappings stay visible
  and editable, because they do not depend on the catalog.
- Categories and patterns are those of the packages, with their gaps and
  differences. `Contract`, for example, is a request in R4 and an event in R5,
  and some resource types state no category.
- The indexes of the three core packages are test data in
  `extension/test/fixtures/fhir/`, so that the tests run offline. They are not
  published. The check of item 4 takes the names of the resource types from them.

## Alternatives considered

- **Keep the generated index of the default core package (ADR-0006, item 4).**
  No request for R4 resource types, but FHIR content in the package. Rejected by
  the requirement.
- **Keep the levels as a table from category to level.** Complete, but it is a
  classification of this project that differs from the front page of the
  specification: for 13 of 146 resource types in R4 and 23 of 158 in R5. Rejected
  by the maintainer on 2026-12-22.
- **Ship tables of the export only.** They are the same content in another form
  and have to be maintained for every release.
- **No persistent cache.** Simpler, but a download of several megabytes on every
  page load.
- **Build-time scanning only.** No requests from the browser, but a build step for
  every application, and no package could be added at run time.
