---
title: FHIR export
description: The export of FHIR XML derived from the mappings — target structure, options, warnings and known limits.
---

The export applies the `fm:` mappings of a BPMN model and writes FHIR **definitions**: a
`Bundle` with one `PlanDefinition` per process and one `ActivityDefinition` per
Request-pattern mapping. It never produces patient data: it describes what a process does in
FHIR terms; it does not create resources for a patient.

The complete specification — every correspondence rule with its source, the id rules and all
warning codes — is
[`docs/export.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/export.md)
in the repository. The target structure is recorded in
[ADR-0003](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0003-fhir-export-target-plandefinition-bundle.md).
Try it in the [demo](/demo/): **Export FHIR XML** shows the warnings and the XML.

:::caution[One-way and lossy by design]
A `PlanDefinition` is a tree of actions with ordering constraints, not a graph. Some BPMN
constructs have no counterpart. The export reports each of them as a warning and never drops
one silently. Nothing is read back from FHIR; the `fm:` data in the BPMN file stays the only
stored form of the mappings.
:::

## Use it

```js
import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';

const { xml, warnings, fhirVersion } = await exportFhirXml(modeler.getDefinitions(), {
  canonicalBase: 'https://example.org/fhir',
  catalog: modeler.get('fhirMappingServices').catalog
});
```

| Function | Result |
| --- | --- |
| [`exportFhirXml(definitions, options?)`](/api/functions/exportfhirxml/) | `{ xml, warnings, fhirVersion }` — the bundle as FHIR XML |
| [`exportFhir(definitions, options?)`](/api/functions/exportfhir/) | `{ bundle, resources, warnings, fhirVersion }` — plain objects in FHIR JSON form |
| [`exportFhirXmlFromBpmnXml(bpmnXml, { moddle, ...options })`](/api/functions/exportfhirxmlfrombpmnxml/) | The same from BPMN XML, for Node.js and command-line use; you pass a `BpmnModdle` instance |
| [`exportConceptMap(definitions, options?)`](/api/functions/exportconceptmap/) | Experimental, see [below](#conceptmap-experimental) |
| [`toFhirXml(resource, { fhirVersion? })`](/api/functions/tofhirxml/) | FHIR XML serialiser for the resources the export writes |

`definitions` is the `bpmn:Definitions` element: `modeler.getDefinitions()` in bpmn-js. The
model is not changed. The functions need no DOM, run in Node.js as well as in the browser,
and produce the same bytes for the same input (no timestamps, no random ids). The five
functions are also exported from the main entry point.

### Options

| Option | Default | Meaning |
| --- | --- | --- |
| `fhirVersion` | version of the first mapping that names a supported one, else `4.0.1` | `4.0.1`, `4.3.0`, `5.0.0` or `R4`, `R4B`, `R5` |
| `catalog` | — | A [`FhirCatalog`](/api/interfaces/fhircatalog/); supplies the workflow pattern, and the type of a mapping that has only a profile |
| `getWorkflowPattern(type, mapping)` | — | Pattern lookup that takes precedence over `catalog` |
| `canonicalBase` | `targetNamespace` of the definitions if it is an http(s) URL | Base of the canonical URLs |
| `identifierSystem` | `targetNamespace` | System of the identifiers that carry BPMN ids |
| `status` | `draft` | Publication status of the generated resources |
| `date` | omitted | Omitted by default so that the output does not depend on the export time |
| `includeTerminology` | `false` | Also write the `mt:` annotations of a flow node to `action.code` |

R4 is the default. R4B uses the same shapes. **R5 is supported experimentally** and says so
with a warning.

## What is written

| BPMN | FHIR |
| --- | --- |
| Process | `PlanDefinition` of type `workflow-definition` |
| Task, sub-process, call activity, intermediate event | one `action` |
| Sequence flow | `relatedAction` (`before-start`) on the source action |
| Diverging exclusive / parallel gateway | group action with `selectionBehavior` `exactly-one` / `all`; the branches are nested |
| Converging gateway, none start and end event | implicit, no action |
| Condition of a sequence flow | `condition` of kind `applicability`; the expression is copied, never interpreted |
| Timer, message, signal, conditional start or catch event | `trigger` |
| Lane | R5: `PlanDefinition.actor`. R4, R4B: `participant.type` for the four types FHIR allows, otherwise a warning |

This follows the correspondence on which the published work agrees. The
[research summary](/research/) names the sources.

### Mappings

How a mapping is written depends on the workflow pattern of its target and on its `role`:

| Target | Role | FHIR |
| --- | --- | --- |
| Definition pattern (`Questionnaire`, `PlanDefinition`, …) | not `input` | `action.definitionCanonical` |
| Request pattern (`ServiceRequest`, `MedicationRequest`, `Task`, …) | not `input` | a new `ActivityDefinition` with `kind` and `profile`, referenced by the action |
| Event pattern (`Observation`, `Procedure`, …) or none | not `input` | `action.output` as `DataRequirement` with type and profile |
| any | `input`, `reads`, `subject` | `action.input` as `DataRequirement` |
| Mapped data object or data store | — | `DataRequirement` on every activity it is connected to; the direction of the data association decides input or output |

An element mapping becomes a code filter, a date filter or `mustSupport` of a
`DataRequirement`, or a `dynamicValue` or the `code` of an `ActivityDefinition`. A binding to
a [terminology annotation](/compatibility/) contributes its codings.

### Workflow pattern of a target

The pattern is looked up with `getWorkflowPattern`, then in the `catalog`, then in a built-in
table that follows the list of the FHIR Workflow page. The FHIR packages and that page
differ for a few resource types, so an export with a catalog can treat such a type
differently: in R4, `EventDefinition`, `Evidence`, `EvidenceVariable` and four related
research types follow the Definition pattern only in the package, and `ObservationDefinition`
only in the table. The diagrams of the repository export to the same bytes either way; the
list is in `docs/export.md`.

## Warnings

Every warning is `{ code, elementId?, message }`. Show them to the person who exports; a
warning names the BPMN element it is about. Examples:

| Code | Meaning |
| --- | --- |
| `loop-not-exported` | A sequence flow closes a loop, or an activity has a loop marker |
| `unsupported-gateway` | Inclusive, complex or event-based gateway |
| `boundary-event-not-exported` | Boundary event, its attachment and its outgoing flows |
| `boundary-path-unconditional` | Action that is reached only through a boundary event: exported as an ordinary action |
| `expression-language-not-exported` | Language of a condition expression that is not a media type |
| `message-flow-not-exported` | Collaboration content without counterpart |
| `lane-not-exported` | Lane that cannot be a participant in R4 / R4B |
| `mapping-not-exported` | Mapping on an element the export has no rule for |
| `fhir-version-mismatch` | Mapping of another FHIR release than the export |
| `experimental-fhir-release` | Export to R5 |

Diagram interchange, text annotations (including [generated comments](/diagram/)) and data
objects without mappings are not exported and not reported.

## ConceptMap (experimental)

`exportConceptMap()` returns a `ConceptMap` that lists, for one diagram, which BPMN element
types are mapped to which FHIR resource types. The relationship is always "related to": a
BPMN element type is never equivalent to a resource type. The map is documentation, and the
function may change in a minor release
([ADR-0004](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0004-structuremap-fml-not-core-conceptmap-optional.md)).

## Validity

The golden files of the repository's examples are checked against the official FHIR XML
schema (`npm run check:fhir-xml`).

:::note
"Valid against the FHIR XML Schema" is not the same as "a conformant FHIR instance". The
schema checks structure; profiles, invariants and terminology bindings need a FHIR
validator. The export writes four extensions of its own (BPMN element id and type among
them) that are not yet published as `StructureDefinition`s; a validator reports them as
unknown.
:::

## Not attempted

- A reverse transformation from `PlanDefinition` to BPMN, or a loss-free round trip.
- Execution semantics, or Request and Event instances for patients.
- Interpreting condition or timer expressions (DMN, CQL, FEEL).
- Expressing the export as a FHIR `StructureMap` / FHIR Mapping Language script.
