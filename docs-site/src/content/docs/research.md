---
title: Research summary
description: What published work on mapping BPMN to FHIR shows, and the conclusions drawn for this extension.
---

This page summarises the research behind the extension. The full documents, with methods,
all references and the list of unverified leads, are in the repository:

- [Research index with conclusions per issue](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/README.md)
- [Related work: mapping and transforming BPMN 2.0 to HL7 FHIR](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/related-work-bpmn-fhir.md)
- [StructureMap, ConceptMap and FHIR Mapping Language — assessment](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/fhir-mapping-language-assessment.md)
- [FHIR packages — technical notes](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/fhir-packages-technical-notes.md)

:::note[How reliable is this]
The survey was done on 2026-12-21. It verified 38 references against Crossref, Europe PMC or
the primary source and read 14 of them in full. Several literature indexes were not searched
through their own interfaces. Statements that something does **not** exist rest on a limited
number of searches. Reference numbers `R…` below are those of the survey.
:::

## The gap this extension fills

The survey found no published BPMN extension that annotates BPMN elements with FHIR resource
types or profiles as a reusable, schema-backed mapping target. The closest work
(Beckmann et al., R3–R5) attaches FHIR paths to data stores through generic name/value
properties in a modeler: useful in practice, but without a dedicated extension schema.

## Two lines of prior work

| Line | What is mapped | Examples |
| --- | --- | --- |
| Whole-model transformation | A BPMN process to or from a FHIR `PlanDefinition` | Helm et al. (R1), MSBPMN (R2), Beckmann et al. (R3), HL7 Clinical Practice Guidelines IG (R6), WHO SMART Guidelines (R7) |
| Run-time binding | BPMN execution to FHIR in an engine: process ↔ `ActivityDefinition`, message ↔ `Task`, plan instance ↔ `CarePlan` | Data Sharing Framework (R8–R10), Kober et al. (R11), Bergamini et al. (R12) |

The two lines answer different questions, at different levels of the FHIR Workflow patterns
(Definition, Request, Event).

## What authors agree on

| BPMN construct | FHIR target |
| --- | --- |
| Process | `PlanDefinition` |
| Task / activity | `PlanDefinition.action` |
| Sequence flow | `action.relatedAction` |
| Exclusive gateway | `selectionBehavior` = `exactly-one` |
| Parallel gateway | `selectionBehavior` = `all` |
| Start and end event | implicit |

Beyond that they disagree: on how gateways are structured, on how data flow is represented,
on task typing, and on whether a transformation can be lossless.

## Limits reported throughout

- Loops and arbitrary cycles cannot be expressed in the `PlanDefinition` action hierarchy.
- Merges and joins have no FHIR counterpart.
- Decision logic is not formalised; conditions are placeholders.
- Inclusive and event-based gateways, boundary events, message flows and pools are not
  covered by any surveyed mapping.
- All transformation work targets FHIR R4; none discusses R4B, R5 or profiles from
  implementation guides as mapping targets.
- Where validation is reported, generated FHIR was only syntax-checked.

## Conclusions for this extension

| Conclusion | Where it shows |
| --- | --- |
| A dedicated annotation with a defined structure instead of generic name/value properties; it is a FHIR `ConceptMap` | [XML format](/schema/) |
| The annotation is declarative and independent of any export | [XML format](/schema/), [FHIR export](/export/) |
| No patient data in a model | [Is this package for me?](/) |
| Each mapping pins FHIR version and package | [Configuration](/configuration/#fhir-versions-and-packages) |
| Several mappings per element, each with a role | [XML format](/schema/#content-model) |
| Composable with terminology annotations, because a resource type alone is too coarse | [With medical terminology](/compatibility/) |
| Export at Definition level, centred on `PlanDefinition`; one-way; losses are reported | [FHIR export](/export/) |
| Default to FHIR R4 | [Default configuration](/configuration/defaults/) |
| No bidirectional transformation, no execution, no patient-level instances | [FHIR export](/export/#not-attempted) |

## FHIR mapping artefacts

The project also asked whether mappings should be formalised as FHIR `StructureMap` /
`ConceptMap` resources or in the FHIR Mapping Language. The assessment found no prior use of
these for BPMN, no published logical model of BPMN in the FHIR package registries, and a
spec-complete mapping engine only on the JVM. A mapping here is annotation data, not
transformation logic, so a `StructureMap` would add no knowledge.

The outcome: no `StructureMap` or mapping-language script. A `ConceptMap` fits the statement a
mapping makes, so it became the [form in which mappings are stored](/schema/) in the BPMN
file. The [export](/export/#conceptmap-experimental) can collect those of a diagram in one.

## Decisions

| Decision | Status |
| --- | --- |
| [ADR-0003](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0003-fhir-export-target-plandefinition-bundle.md) — export target: a `Bundle` centred on `PlanDefinition` | accepted |
| [ADR-0004](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0004-structuremap-fml-not-core-conceptmap-optional.md) — no `StructureMap` / FML; optional `ConceptMap` export | proposed; the part on the `ConceptMap` is replaced by ADR-0009 |
| [ADR-0005](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0005-level-1-5-module-levels.md) — Level 1–5 means the front-page module levels | superseded by ADR-0007 |
| [ADR-0006](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0006-fhir-package-loading.md) — package loading from the registry without a dependency | proposed; its bundled index is superseded by ADR-0007 |
| [ADR-0007](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0007-no-fhir-content-scan-packages.md) — no FHIR content in the extension; packages are scanned at run time or build time | accepted |
| [ADR-0008](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0008-several-fhir-versions-at-once.md) — several FHIR versions at once, one mapping per version | accepted |
| [ADR-0009](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0009-store-mappings-as-conceptmap.md) — mappings are stored as a FHIR `ConceptMap` | accepted |

The [requirements catalogue](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/requirements.md) lists every requirement, including
those derived from this research.
