# 4. Solution Strategy

_Summarizes the fundamental design decisions and strategies that shape the extension and its evolution._

## Strategy in one paragraph

The mappings of a BPMN element are stored as one FHIR `ConceptMap` in standard
`extensionElements`. That resource is the single source of truth. Everything
else is derived from it and can be thrown away: the "FM" badge, generated
BPMN comments, and the FHIR export. Mapping targets are picked from a catalog
that is built from FHIR packages; the catalog is a convenience for editing, not
a prerequisite for reading a diagram.

## Decisions and their reasons

| Goal or constraint | Strategy | Decision record |
|---|---|---|
| Diagrams stay valid BPMN for any tool | Standard `extensionElements` only; no sidecar file; no meaning in BPMN-DI | [ADR-0002](../adr/0002-namespace-prefix-and-moddle-shape.md), [ADR-0009](../adr/0009-store-mappings-as-conceptmap.md) |
| The mappings are readable without this extension | FHIR's own resource for "concept A relates to concept B", in the form of FHIR R4 with extensions published by HL7; no format of our own | ADR-0009 |
| One definition of the format | One module (`concept-map/`) writes the BPMN file and the exported `ConceptMap`; XML Schema and namespace page of the `fm:` marker are generated from its moddle descriptor. The lint plugin repeats the names; a test compares them | ADR-0009; `tools/moddle-to-xsd.mjs` |
| Integrability | One publishable raw-ESM package with peer dependencies only; a one-call composition root for the default setup, `createDefaultFhirMappingModule()`, on its own entry point `…/modeler` so that the main entry point stays loadable in plain Node.js | `extension/package.json`; `extension/src/modeler/`; issue #19 |
| Foreign FHIR content in the file is safe | FHIR XML is read as generic elements, without a descriptor; an edit replaces the `ConceptMap` by a changed copy that keeps what the extension does not write | ADR-0009 |
| A diagram stays interpretable over time | Each mapping pins FHIR version, package name and package version | ADR-0002, ADR-0009 |
| Coexistence with the terminology extension | No package dependency in either direction; the only coupling is the id of an annotation (`annotationRef`) | ADR-0002, ADR-0009 |
| Loose coupling between loading, editing and export | Consumers depend on the `FhirCatalog` contract (`search`, `facets`, `get`, `listPackages`), not on how packages are loaded | `extension/src/core/types.js` |
| Works without a server, contains no FHIR content | Packages are fetched from the registry in the browser, scanned and cached as compact indexes; for offline use the application scans them at build time | [ADR-0007](../adr/0007-no-fhir-content-scan-packages.md); loading: [ADR-0006](../adr/0006-fhir-package-loading.md) |
| Long resource lists are navigable | Grouping and filtering by what the packages state: category, workflow pattern, maturity, standards status, constrained type | ADR-0007 |
| One model serves systems with different FHIR releases | Several FHIR versions active at once; one mapping per version; one export per version | [ADR-0008](../adr/0008-several-fhir-versions-at-once.md) |
| The FHIR export is comparable with published work | Definition-level export: a `Bundle` centred on `PlanDefinition`; one-way; losses are reported | [ADR-0003](../adr/0003-fhir-export-target-plandefinition-bundle.md) |
| No second source of truth | No `StructureMap` / FML; the experimental `ConceptMap` export collects the stored mappings of a diagram and is never read back | [ADR-0004](../adr/0004-structuremap-fml-not-core-conceptmap-optional.md), ADR-0009 |
| Undo and redo always work | Every edit is exactly one command-stack step through `MappingModeling` | chapter 8 |
| Reproducible quality and releases | Deterministic checkers decide; `npm run verify` is the single gate for hooks and CI; Release Please owns versions | [ADR-0001](../adr/0001-versioning-and-release-please.md) |

## What the research changed

The [related-work survey](../research/related-work-bpmn-fhir.md) shaped three
strategic choices: the annotation is **declarative and independent of the
export** (published approaches couple the two and lose bindings on round
trips); the export stays at **Definition level** and makes no claim to be
lossless; and **definition and instance are kept apart**, so no patient data
enters a model. The mapping of each recommendation to an issue is in
[`docs/research/README.md`](../research/README.md).

## Deliberately not done

Bidirectional BPMN ↔ `PlanDefinition` transformation, process execution,
creation of FHIR instances for patients, validation of FHIR instances against
profiles, and terminology search. See the out-of-scope list in
[`docs/requirements.md`](../requirements.md#out-of-scope).
