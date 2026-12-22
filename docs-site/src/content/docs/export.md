---
title: FHIR export
description: The planned export of FHIR XML derived from the mappings, its target structure and its known limits.
---

:::caution[Planned — target structure proposed]
The export is **not implemented yet**; the `…/export` entry point is a placeholder. The
target structure below is a proposal
([ADR-0003](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0003-fhir-export-target-plandefinition-bundle.md),
status proposed) that awaits a maintainer decision. The detailed specification is written
together with the implementation in `docs/export.md` of the repository.
:::

## What the export is

`exportFhirXml` (reserved name) applies the mappings of a BPMN model and serialises the
result as FHIR XML. It produces **definitions**, never patient data: it describes what a
process does in FHIR terms; it does not create resources for a patient.

## Proposed target

A FHIR `Bundle` that contains

- one `PlanDefinition` per process, with one `action` per flow node and `relatedAction`
  for sequence flows;
- an `ActivityDefinition` for each mapping whose target follows the Request pattern
  (for example `ServiceRequest`), referenced from the action;
- `action.input` / `action.output` data requirements for targets that follow the Event
  pattern (for example `Observation`, `DocumentReference`), with the profile of the mapping
  and, when a [terminology annotation](/compatibility/) is bound, a code filter.

This follows the one correspondence on which the published work agrees — process to
`PlanDefinition`, task to `action`, sequence flow to `relatedAction`, exclusive and parallel
gateway to `selectionBehavior`. The [research summary](/research/) names the sources.

## Known limits

A `PlanDefinition` is a tree of actions with ordering constraints, not a graph. The
literature reports the same limits for every published transformation:

- loops and arbitrary cycles cannot be expressed;
- merging gateways have no counterpart and are implicit;
- start and end events are implicit;
- inclusive and event-based gateways, boundary events, message flows and pools are not
  covered by any published mapping.

The export is therefore **one-way and lossy by design**, and it must report every construct
it cannot represent instead of dropping it silently.

## Rules the export has to follow

- **Valid FHIR XML**: the FHIR namespace, primitives as `value` attributes, elements in the
  order the specification defines, no empty elements.
- **Version-aware**: R4 by default; R4B and R5 differ in the structure of
  `PlanDefinition.action` (`input`/`output`, `relatedAction.actionId` versus `targetId`).
- **Deterministic**: the same model and options yield the same bytes.
- **Traceable ids**: FHIR ids do not allow every character a BPMN id may contain, so ids
  are rewritten deterministically and the original BPMN id is kept.
- **No DOM dependency**: usable in Node.js as well as in the browser.

:::note
"Valid against the FHIR XML Schema" is not the same as "a conformant FHIR instance". The
schema checks structure; profiles, invariants and terminology bindings need a FHIR validator.
:::

## Not planned

- A reverse transformation from `PlanDefinition` to BPMN.
- Expressing the export as a FHIR `StructureMap` / FHIR Mapping Language script. A
  `ConceptMap` of the configured BPMN element type → FHIR resource type correspondences is
  proposed as an optional, experimental export
  ([ADR-0004](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0004-structuremap-fml-not-core-conceptmap-optional.md)).
