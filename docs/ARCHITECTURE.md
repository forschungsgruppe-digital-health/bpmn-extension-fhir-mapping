# Architecture

This document is the index to the arc42 architecture documentation for
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`.

> All building blocks of the extension package are implemented. Chapters 5, 6
> and 8 describe the implemented behaviour. **Proposed** marks a block whose
> design rests on an ADR that is not accepted yet.

For a repository overview, see the [README](../README.md). For contributor
workflow, see [CONTRIBUTING.md](../CONTRIBUTING.md). Formal decisions are
maintained in [`docs/adr/`](adr/). Related work and its conclusions are
collected in [`docs/research/`](research/README.md); the requirements
catalogue is [requirements.md](requirements.md). For a primer on BPMN
extensions and the bpmn.io libraries, see [concepts.md](concepts.md).

The FHIR mappings of a BPMN element are stored as one FHIR `ConceptMap` in its
standard BPMN `extensionElements`
([ADR-0009](adr/0009-store-mappings-as-conceptmap.md)), without altering BPMN
process semantics or storing mapping meaning in BPMN-DI. The `fm:` namespace
`https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1`
holds the marker of generated comments
([ADR-0002](adr/0002-namespace-prefix-and-moddle-shape.md)).

## Chapters

| # | Chapter | File | State |
|---|---|---|---|
| 1 | Introduction and Goals | [arc42/01_introduction_and_goals.md](arc42/01_introduction_and_goals.md) | current |
| 2 | Architecture Constraints | [arc42/02_architecture_constraints.md](arc42/02_architecture_constraints.md) | current |
| 3 | Context and Scope | [arc42/03_context_and_scope.md](arc42/03_context_and_scope.md) | current |
| 4 | Solution Strategy | [arc42/04_solution_strategy.md](arc42/04_solution_strategy.md) | current |
| 5 | Building Block View | [arc42/05_building_block_view.md](arc42/05_building_block_view.md) | current; parts that rest on a proposed ADR are marked |
| 6 | Runtime View | [arc42/06_runtime_view.md](arc42/06_runtime_view.md) | current |
| 7 | Deployment View | [arc42/07_deployment_view.md](arc42/07_deployment_view.md) | current |
| 8 | Crosscutting Concepts | [arc42/08_crosscutting_concepts.md](arc42/08_crosscutting_concepts.md) | current |
| 9 | Architecture Decisions | [arc42/09_architecture_decisions.md](arc42/09_architecture_decisions.md) | index |
| 10 | Quality Requirements | [arc42/10_quality_requirements.md](arc42/10_quality_requirements.md) | current |
| 11 | Risks and Technical Debt | [arc42/11_risks_and_technical_debt.md](arc42/11_risks_and_technical_debt.md) | current |
| 12 | Glossary | [arc42/12_glossary.md](arc42/12_glossary.md) | current |

The deterministic quality gate is `npm run verify`. It combines package
convention and release-version checks, the check that the extension names no FHIR
resource types, BPMN and FHIR mapping conformance, generated-XSD and namespace
drift checks, and the Vitest suite.
