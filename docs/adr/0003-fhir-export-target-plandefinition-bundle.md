# ADR-0003: FHIR export target: PlanDefinition-centred Bundle

- **Status:** proposed — awaiting maintainer sign-off
- **Date:** 2026-12-21
- **Deciders:** maintainers (not yet decided)
- **Related:** [ADR-0002](0002-namespace-prefix-and-moddle-shape.md),
  [ADR-0004](0004-structuremap-fml-not-core-conceptmap-optional.md);
  issues [#17](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/17),
  [#2](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/2);
  [related-work survey](../research/related-work-bpmn-fhir.md);
  [technical notes](../research/fhir-packages-technical-notes.md)

## Context

The extension has to export FHIR XML "by applying the mappings". The mappings
say which FHIR resource type or profile a BPMN element maps to; they do not say
which FHIR artefact the export produces. That has to be decided.

The related-work survey (references `R…` are its numbering) found:

- The only correspondence with broad agreement is at **Definition level**:
  process → `PlanDefinition`, task → `PlanDefinition.action`, sequence flow →
  `action.relatedAction`, exclusive and parallel gateway → `selectionBehavior`
  `exactly-one` / `all` (R1, R2, R3, R6, R7). WHO authoring guidance uses a
  `PlanDefinition` of type `workflow-definition` per business process (R7).
- Run-time bindings (process ↔ `ActivityDefinition` registry entry, message ↔
  `Task`, plan instance ↔ `CarePlan`; R10, R12) answer a different question and
  need an engine.
- Every published transformation is partial: loops, merges, inclusive and
  event-based gateways, boundary events and message flows are not covered
  (R1, R3). One implementation emits FHIR that fails validation (R2).
- No surveyed work types elements with resource types or profiles, so how a
  mapping target enters the export is **not** covered by the literature. The
  translation below is an extrapolation from R3 and the FHIR Workflow module
  (R34).

From the specification (technical notes, section g): `ActivityDefinition.kind`
is bound to the request resource types, so it can name only a Request-pattern
resource; `ActivityDefinition.profile` is a canonical reference to a
`StructureDefinition`; in R4 and R4B `PlanDefinition.action.input` and `.output`
are `DataRequirement`, in R5 they are backbone elements with a `requirement`;
the related action is identified by `actionId` in R4/R4B and `targetId` in R5.

## Decision

We propose that the export produces **one FHIR `Bundle` of type `collection`**
per BPMN definitions document, centred on `PlanDefinition`.

1. **One `PlanDefinition` per BPMN process**, type `workflow-definition`, with
   one `action` per flow node. Sub-processes become nested actions.
2. **Control flow uses the consensus encoding and nothing more.** Sequence flow
   → `relatedAction` with relationship `before-start`, stated in one direction;
   exclusive gateway → group action with `selectionBehavior` `exactly-one` and a
   `condition` of kind `applicability` per branch; parallel gateway →
   `selectionBehavior` `all`; start and end events are implicit; a timer start
   becomes a `trigger` with timing; lanes become `action.participant`.
3. **Mappings are translated by the workflow pattern of their target:**
   - *Definition* pattern (`ActivityDefinition`, `PlanDefinition`,
     `Questionnaire`): referenced from the action's `definitionCanonical`.
   - *Request* pattern (`ServiceRequest`, `MedicationRequest`, `Task`, …): an
     `ActivityDefinition` is generated whose `kind` is that resource type and
     whose `profile` is the profile of the mapping, and the action references
     it.
   - *Event* pattern and all other resource types (`Observation`, `Procedure`,
     `DocumentReference`, …): an `action.input` or `action.output` data
     requirement, chosen by the mapping's `role`, with `type`, `profile` and,
     when a terminology annotation is bound through `annotationRef`, a
     `codeFilter`.
4. **Condition expressions are copied through unchanged** and labelled with
   their language; they are not interpreted.
5. **Ids.** FHIR ids are derived deterministically from BPMN ids so that they
   satisfy the FHIR `id` datatype; the original BPMN id is kept in the output.
6. **Version differences are isolated in the writer.** R4 is the default. For
   R4 and R4B, concepts that exist only in R5 are represented with HL7
   cross-version extensions, not with custom elements.
7. **The export is one-way and reports its losses.** Every construct that
   cannot be represented yields a machine-readable warning. Generated comments
   are not exported as content.
8. **Output is valid FHIR XML and deterministic.** Fixtures are validated
   against the FHIR XML Schema of the target version.

Non-goals: a reverse or "lossless" transformation; execution semantics;
Request or Event *instances* for patients; interpretation of decision logic
(DMN, CQL).

## Consequences

- The output is comparable with the published mappings and with HL7 and WHO
  guidance, and is consumable by tooling that understands `PlanDefinition`.
- The export is lossy by construction. Users have to be told what was not
  exported; the warnings are part of the public result.
- Item 3 is an extrapolation without precedent in the literature. It needs
  review by FHIR specialists and validation of real output with the HL7
  validator before it is treated as stable.
- The writer needs the snapshot of every type it writes to get the element
  order right, so the export depends on loaded `StructureDefinition`s or a
  bundled subset of them.
- Whether `Event`-pattern targets on a **task** should also yield an
  `ActivityDefinition` (with `kind` `Task` or `ServiceRequest` and the result
  described separately) is left open.

## Open points for the maintainer

1. Accept `PlanDefinition` in a `Bundle` as the export target?
2. Is the translation by pattern (item 3) acceptable as a first version?
3. Should the role vocabulary be closed so that `input` / `output` can be
   relied on by the export (open point 2 of ADR-0002)?
4. Which `Bundle.type`: `collection` as proposed, or `transaction` so that the
   result can be posted to a server?

## Alternatives considered

- **`ActivityDefinition` per process, as the Data Sharing Framework does
  (R10).** Describes a deployable process for an engine and its authorisation,
  not the steps of the process; needs engine conventions.
- **Example instances (`ServiceRequest`, `Observation`, …) per annotated
  element.** Mixes definition and instance and invites patient data into the
  workflow; possibly an optional feature for documentation later.
- **`ExampleScenario` or `CarePlan` as the primary target.** `CarePlan` is the
  Request-level instance of a plan for a patient (R12); `ExampleScenario` has no
  support in the surveyed work.
- **Expressing the transformation as a `StructureMap` / FML script.** Rejected
  in [ADR-0004](0004-structuremap-fml-not-core-conceptmap-optional.md).
- **A bidirectional transformation.** The two published attempts cover only
  basic patterns and still lose information (R1, R3).
