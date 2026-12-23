# 1. Introduction and Goals

_Captures the purpose, driving forces, quality objectives, and stakeholder
expectations that shape the architecture._

## Motivation and background

BPMN 2.0 gives clinical process models a portable notation, but a BPMN element
does not say which data it produces or consumes in an interoperable form. A
task labelled "Record blood pressure" is readable by a person; it does not say
that the result is a FHIR `Observation`, or which profile that `Observation`
has to conform to.

This extension adds that statement as an optional layer. A BPMN element can
carry mappings, each naming an HL7 FHIR resource type or a profile
(`StructureDefinition`) as a *mapping target*, optionally with FHIR extensions
and element-level details. The mappings can then be shown in the diagram,
checked, and applied to produce FHIR XML.

The mappings of an element are stored as a FHIR `ConceptMap` in its standard
BPMN 2.0 `extensionElements`. Applications that do not know the extension still
process the BPMN core. FHIR tools can read the `ConceptMap`. Applications that use
this package read and edit the mappings as plain objects.

## Requirements overview

| Area | Requirement | State |
|---|---|---|
| Data model | Annotate BPMN elements with FHIR resources or profiles as mapping targets; stored as a FHIR `ConceptMap` in the BPMN file | available; format accepted (ADR-0009) |
| FHIR versions | FHIR R4 by default; other versions, packages and annotatable BPMN element types by configuration | available: R4, R4B and R5, also side by side in one catalog; switchable at runtime |
| FHIR packages | Load specification and implementation-guide packages from an npm-compatible FHIR registry; scanned automatically; resources and profiles by default, extensions optionally | available |
| Editing | Properties-panel group with search over the loaded packages, filterable by what the packages state (category, workflow pattern, maturity and more); one element can be mapped for several FHIR versions in one step | available |
| Diagram | "FM" badge on annotated elements | available |
| Visibility | Toggle that generates BPMN comments from the mappings and removes them completely when switched off | available |
| Export | FHIR XML derived from the mappings | available (R5 experimental); target accepted (ADR-0003) |
| Extensions | FHIR extensions on a mapping, including cross-version backports (R5 in R4) | available |
| Coexistence | Usable together with bpmn-extension-medical-terminology on the same BPMN element | available for the data format, panel and export; tested against a copy of the `mt:` descriptor, not against the installed package |
| Integration | Defined public package API for use with stock bpmn-js | available |

The complete catalogue, with priorities and issues, is [`docs/requirements.md`](../requirements.md).

## Quality goals

| Priority | Goal | How it is checked |
|---|---|---|
| 1 | **Standard conformance** — diagrams stay valid BPMN 2.0; extension data lives only in `extensionElements` | `npm run lint:bpmn`, `npm run check:xsd`, `npm run xsd:ext` |
| 2 | **Lossless persistence** — mappings survive load and save unchanged, alongside foreign extension data | `npm run check:roundtrip`, Vitest |
| 3 | **Stable data contract** — the form of the stored `ConceptMap`, the `fm:` namespace and its prefix do not change by accident | Vitest, `npm run lint:bpmn`, `npm run xsd:gen:check`, `npm run check:namespace`, maintainer sign-off |
| 4 | **Integrability** — a raw-ESM package with peer dependencies only, usable with stock bpmn-js | `npm run check:packages` |
| 5 | **Reproducible releases** — one version across all release artifacts | `npm run check:versions`, Release Please |

## Stakeholders

| Role | Expectation |
|---|---|
| Process modellers in clinical and research settings | Annotate elements without knowing the XML; see and print the mappings |
| Integrators embedding bpmn-js | A small, documented API; no bundled runtime dependencies; predictable versions |
| Interoperability and FHIR specialists | Correct references to resource types, profiles and extensions; FHIR output they can validate |
| Maintainers (TU Dresden, Forschungsgruppe Digital Health) | Deterministic checks, automated releases, alignment with the sibling extension |
