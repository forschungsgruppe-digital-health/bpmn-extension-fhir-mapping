# 9. Architecture Decisions

_Documents important decisions and links to their authoritative rationale._

Formal decisions are maintained in [`docs/adr/`](../adr/). This chapter is
the arc42 decision index; it does not replace the ADRs.

| ADR | Decision | Status |
|---|---|---|
| [ADR-0001](../adr/0001-versioning-and-release-please.md) | One SemVer across all extension artifacts, namespace URI excluded | accepted |
| [ADR-0002](../adr/0002-namespace-prefix-and-moddle-shape.md) | Namespace, prefix and moddle shape of the FHIR mapping extension | accepted; the mapping types are replaced by ADR-0009 |
| [ADR-0003](../adr/0003-fhir-export-target-plandefinition-bundle.md) | FHIR export target: a `Bundle` centred on `PlanDefinition`; one-way, losses reported | accepted |
| [ADR-0004](../adr/0004-structuremap-fml-not-core-conceptmap-optional.md) | `StructureMap` / FML are not the core; optional experimental `ConceptMap` export | proposed — awaiting maintainer sign-off; the part on the `ConceptMap` is replaced by ADR-0009 |
| [ADR-0005](../adr/0005-level-1-5-module-levels.md) | Level 1–5 means the FHIR front-page module levels; FMM is metadata only | superseded by ADR-0007 |
| [ADR-0006](../adr/0006-fhir-package-loading.md) | FHIR package loading: runtime registry fetch, bundled offline core index, no runtime dependencies | proposed — awaiting maintainer sign-off; the bundled index (item 4) is superseded by ADR-0007 |
| [ADR-0007](../adr/0007-no-fhir-content-scan-packages.md) | No FHIR content in the extension: packages are scanned at run time or build time; classification by package content only | accepted; the persistent cache and the export from release facts are choices of the implementation |
| [ADR-0008](../adr/0008-several-fhir-versions-at-once.md) | Several FHIR versions at once: one mapping per version, one export per version | accepted |
| [ADR-0009](../adr/0009-store-mappings-as-conceptmap.md) | The mappings of a BPMN element are stored as one FHIR `ConceptMap` (R4 form); roles `input` and `output` only | accepted |

## Decisions by building block

| Building block | Decisions |
|---|---|
| `moddle/`, `schema/` | ADR-0002, ADR-0009 |
| `concept-map/`, `services/`, lint plugin | ADR-0009 |
| `fhir/` (loader, scanner, catalog) | ADR-0006, ADR-0007, ADR-0008 |
| `properties-panel/` (filters, FHIR versions) | ADR-0007, ADR-0008 |
| `export/` | ADR-0003, ADR-0004, ADR-0007, ADR-0008, ADR-0009 |
| Releases, versions | ADR-0001 |

## Open decisions

ADR-0004 and ADR-0006 are proposed. Until they are accepted, what rests on them
(not using `StructureMap` and FML, and the way packages are loaded) is implemented
as a proposal and may change without a migration, which is acceptable only because
no release has been published. In ADR-0007, two choices of the implementation are
marked that the maintainer can still change.

The research behind ADR-0003 to ADR-0006 is in
[`docs/research/`](../research/README.md).
