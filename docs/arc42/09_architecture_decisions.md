# 9. Architecture Decisions

_Documents important decisions and links to their authoritative rationale._

Formal decisions are maintained in [`docs/adr/`](../adr/). This chapter is
the arc42 decision index; it does not replace the ADRs.

| ADR | Decision | Status |
|---|---|---|
| [ADR-0001](../adr/0001-versioning-and-release-please.md) | One SemVer across all extension artifacts, namespace URI excluded | accepted |
| [ADR-0002](../adr/0002-namespace-prefix-and-moddle-shape.md) | Namespace, prefix and moddle shape of the FHIR mapping extension | proposed — awaiting maintainer sign-off |
| [ADR-0003](../adr/0003-fhir-export-target-plandefinition-bundle.md) | FHIR export target: a `Bundle` centred on `PlanDefinition`; one-way, losses reported | proposed — awaiting maintainer sign-off |
| [ADR-0004](../adr/0004-structuremap-fml-not-core-conceptmap-optional.md) | `StructureMap` / FML are not the core; optional experimental `ConceptMap` export | proposed — awaiting maintainer sign-off |
| [ADR-0005](../adr/0005-level-1-5-module-levels.md) | Level 1–5 means the FHIR front-page module levels; FMM is metadata only | accepted |
| [ADR-0006](../adr/0006-fhir-package-loading.md) | FHIR package loading: runtime registry fetch, bundled offline core index, no runtime dependencies | proposed — awaiting maintainer sign-off |

## Decisions by building block

| Building block | Decisions |
|---|---|
| `moddle/`, `schema/` | ADR-0002 |
| `fhir/` (loader, catalog) | ADR-0006, ADR-0005 |
| `properties-panel/` (filters) | ADR-0005 |
| `export/` | ADR-0003, ADR-0004 |
| Releases, versions | ADR-0001 |

## Open decisions

Four of the six ADRs are proposed. Each lists its open points for the
maintainer. Until they are accepted, the building blocks that rest on them are
implemented as proposals and may change without a migration, which is
acceptable only because no release has been published.

The research behind ADR-0003 to ADR-0006 is in
[`docs/research/`](../research/README.md).
