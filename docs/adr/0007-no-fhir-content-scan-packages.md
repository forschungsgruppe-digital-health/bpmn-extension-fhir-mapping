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
   types. The code still names the following, each for a reason:

   | What | Why it remains |
   |---|---|
   | The table of FHIR releases: version, label, name of the core package | It says which package to load for a FHIR version; no package says that |
   | The resources the export writes (`Bundle`, `PlanDefinition`, `ActivityDefinition`, `ConceptMap`), with their elements and the codes it puts there | The export is a program that writes these documents. Where releases differ, it asks the core package which elements and codes there are |
   | The conformance resources the scanner reads (`StructureDefinition`, `ValueSet`, `CodeSystem`) and the elements it reads in them | They are the format of a FHIR package |
   | The words for kinds and workflow patterns | They are the vocabulary of the catalog, and the export has one rule per pattern |
   | Data types a fixed value can have: `code`, `Coding`, `CodeableConcept`, the boolean, number, date and time types; `xhtml` | The export writes a value by the rules of its type, for example `system\|code` for a coding. It cannot write `xhtml` and says so |
   | The base types `Resource`, `DomainResource`, `Element`, `BackboneElement` and `Extension` | Only a core package defines `Resource`; an extension for a base type applies to every resource type; `Element` and `BackboneElement` mark elements that are defined in place; the scanner recognises extensions by their type |
   | Three cross-version extensions of HL7 for elements of `PlanDefinition` | The export writes them where the release does not have the R5 element |
   | The names and versions of known extension packages (`FHIR_EXTENSION_PACKAGES`) | A list of recommendations for applications, by `getFhirExtensionPackages()`. It names packages, not their content, and nothing in it is loaded unless the application asks for it |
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
   a FHIR resource type other than the seven of item 1. It does not look for data
   types, elements or packages.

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

- A new FHIR package needs no new code: its content, categories and patterns
  appear once it is loaded. The same holds for a new FHIR release when the
  configuration names its full version and its core package. The export writes
  such a release as experimental, provided its core package still states what the
  export asks for. A row in the release table adds the label and loads the core
  package without naming it.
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
