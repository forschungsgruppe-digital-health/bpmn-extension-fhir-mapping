# ADR-0004: StructureMap/FML: not the core; optional experimental ConceptMap export

- **Status:** proposed — awaiting maintainer sign-off; the part on the `ConceptMap`
  (items 1 and 3) is replaced by [ADR-0009](0009-store-mappings-as-conceptmap.md)
- **Date:** 2026-12-21
- **Deciders:** maintainers (not yet decided, except for the `ConceptMap`)
- **Related:** [ADR-0002](0002-namespace-prefix-and-moddle-shape.md),
  [ADR-0003](0003-fhir-export-target-plandefinition-bundle.md);
  issues [#3](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/3),
  [#18](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/18);
  [assessment](../research/fhir-mapping-language-assessment.md)

> **Note (2026-12-23).** The maintainer decided to store the mappings as a
> `ConceptMap` in the BPMN file (ADR-0009). It is the storage format now, not only
> an export, and it carries profiles and element statements as well. Item 2, no
> `StructureMap` and no FML, is still a proposal and describes what is implemented.

## Context

The project asked whether FHIR `StructureMap` / `ConceptMap` and the FHIR
Mapping Language (FML) should be used to formalise and store the mappings in
addition to the BPMN XML, if that is technically sensible. The
[assessment](../research/fhir-mapping-language-assessment.md) found:

- `StructureMap` and FML describe executable rules that transform instance data
  between two structures defined by `StructureDefinition`. `ConceptMap` maps
  codes to codes. The specification itself assigns "high level relationships
  between models" to `ConceptMap`.
- None of the three is normative. `StructureMap` is at maturity level 2 in R4,
  the FML page is a draft in R4 and R5, and from FHIR 6.0 the language moves to
  a separate implementation guide.
- No logical model of BPMN 2.0 was found in the FHIR package registries, so a
  `StructureMap` with BPMN as its source would require the project to author
  and maintain one — a second schema of BPMN beside the moddle descriptor.
- A spec-complete engine exists only on the JVM. The JavaScript engines found
  work on FHIR JSON trees, were not executed in the assessment, and need a
  FHIRPath implementation, which would be a runtime dependency.
- A mapping in this extension is per-element annotation data chosen by the
  modeller, not transformation logic. A `StructureMap` would re-encode that
  data without adding knowledge.
- No prior work uses `StructureMap` or FML for BPMN ↔ FHIR.
- `ConceptMap` differs incompatibly between R4/R4B and R5, and it carries
  resource types cleanly but not profiles.

## Decision

1. **The `fm:` extension elements in the BPMN XML remain the only persisted
   form of the mappings.** No sidecar mapping artefact is a source of truth.
2. **`StructureMap` and FML are not used** — neither to store mappings nor to
   implement the FHIR export. The export is written directly in JavaScript
   ([ADR-0003](0003-fhir-export-target-plandefinition-bundle.md)). Generating
   FML text or a `StructureMap` per diagram is a documented non-goal.
3. **A `ConceptMap` export is offered as an optional, experimental feature**
   after the core export exists: one small `CodeSystem` of BPMN element types
   and one `ConceptMap` of the *configured* element type → resource type
   correspondences, in the shape of the configured FHIR version (R4/R4B or R5).
   It is one-way; it is never read back. It documents type-level defaults only,
   not per-element profile choices.

"Experimental" means: marked as such in the API and the documentation, not
covered by the SemVer stability promise until declared stable.

## Consequences

- One source of truth; no round-trip obligations; no runtime dependency and no
  server component.
- The default correspondences become citable, diffable and loadable into FHIR
  terminology tooling once the `ConceptMap` export exists.
- Mappings are not executable by generic FHIR mapping engines. Users who need
  JVM-side re-execution are not served.
- The `ConceptMap` export needs two templates because of the R4/R5 break, and
  a canonical base URL for the `CodeSystem` of BPMN element types, which then
  becomes a published identifier.
- If per-element profile choices need a FHIR-native record, the exported
  `PlanDefinition` / `ActivityDefinition` is the vehicle, not a mapping
  resource.

Revisit when a BPMN logical model is published by HL7, OMG or BPM+ Health, or
when a user needs engine-side re-execution of the mapping.

## Alternatives considered

- **Option A — no FHIR mapping artefacts at all.** Simplest; rejected only in
  so far as the `ConceptMap` export is cheap and gives the defaults a
  FHIR-readable form.
- **Option B2 — generated FML text or `StructureMap` per diagram, never
  executed.** Would reference a source structure that does not exist, so no
  standard engine could run it: documentation that looks executable.
- **Option C — `StructureMap`-driven export.** Needs a self-authored BPMN
  logical model and a runtime engine; conflicts with the browser-only,
  dependency-free design; estimated at several weeks plus ongoing maintenance.
- **`StructureMap` or `ConceptMap` as a sidecar file instead of
  `extensionElements`.** Already rejected in ADR-0002: the mapping would no
  longer travel with the diagram.
