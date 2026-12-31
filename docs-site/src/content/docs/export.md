---
title: FHIR export
description: The export of FHIR XML derived from the mappings — target structure, options, warnings and known limits.
---

The export applies the FHIR mappings of a BPMN model and writes FHIR **definitions**: a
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
constructs have no counterpart, and some resources have no place for everything a mapping says.
The export reports this as warnings; what it leaves out without one is
[listed in the repository](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/export.md#not-exported-without-warning).
Nothing is read back from an exported file; the
[mappings in the BPMN file](/schema/) stay the only source.
:::

## Use it

```js
import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';

const { xml, warnings, fhirVersion } = await exportFhirXml(modeler.getDefinitions(), {
  catalog: modeler.get('fhirMappingServices').catalog,
  canonicalBase: 'https://example.org/fhir'
});
```

| Function | Result |
| --- | --- |
| [`exportFhirXml(definitions, options)`](/api/functions/exportfhirxml/) | `{ xml, warnings, fhirVersion }` — the bundle as FHIR XML |
| [`exportFhir(definitions, options)`](/api/functions/exportfhir/) | `{ bundle, resources, warnings, fhirVersion }` — plain objects in FHIR JSON form |
| [`exportFhirXmlFromBpmnXml(bpmnXml, { moddle, ...options })`](/api/functions/exportfhirxmlfrombpmnxml/) | The same from BPMN XML, for Node.js and command-line use; you pass a `BpmnModdle` instance |
| [`exportConceptMap(definitions, options?)`](/api/functions/exportconceptmap/) | `{ conceptMap, xml, warnings, fhirVersion }` — experimental, needs no catalog, see [below](#conceptmap-experimental) |
| [`toFhirXml(resource, { facts })`](/api/functions/tofhirxml/) | FHIR XML serialiser; `facts` is `await catalog.getReleaseFacts(version)` |

`definitions` is the `bpmn:Definitions` element: `modeler.getDefinitions()` in bpmn-js. Do not
pass a copy made with JSON or `structuredClone()`: the flow elements would be missing in the
result, which the warning `not-a-moddle-element` reports. The model is not changed. The functions need no DOM, run in Node.js as well as in the browser,
and produce the same bytes for the same input (no timestamps, no random ids). The five
functions are also exported from the main entry point.

### Options

| Option | Default | Meaning |
| --- | --- | --- |
| `catalog` | required | The [`FhirCatalog`](/api/interfaces/fhircatalog/) with the core package of the release to write |
| `fhirVersion` | default version of the catalog: its first active FHIR version | `4.0.1`, `4.3.0`, `5.0.0` or `R4`, `R4B`, `R5`; for another release its full version |
| `getWorkflowPattern(type, mapping)` | — | Workflow pattern of a target, instead of the one in the FHIR package |
| `canonicalBase` | `targetNamespace` of the definitions if it is an http(s) URL | Base of the canonical URLs |
| `identifierSystem` | `targetNamespace` | System of the identifiers that carry BPMN ids |
| `status` | `draft` | Publication status of the generated resources |
| `date` | omitted | Omitted by default so that the output does not depend on the export time |
| `includeTerminology` | `false` | Also write the `mt:` annotations of a flow node to `action.code` |

**R5 is supported experimentally**, and so is any other release whose core package the catalog
holds. A warning says so.

The export reads what it has to know about the FHIR release — element order, workflow
patterns, allowed codes — from the [core package](/fhir-packages/) of that release. Without
the package it fails with a `FhirPackageError` of kind `missing-package` that names it. While
the package is still loading, the export waits for it.

### Several FHIR versions in one model

One call writes one FHIR release. For each element the export uses the mappings of that
release and those without `fhirVersion`. A mapping of another release is left out, with a
warning unless a mapping with the same type and role is exported. If the element has only
mappings of other releases, those whose type the release defines are exported, and the others
left out, both with a warning. Call the export once per release to get several documents.

A mapping for the release to a type that another package than the core package defines is
exported with a warning: FHIR allows only the types of the release in a `DataRequirement`.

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

How a mapping is written depends on the workflow pattern of its target and on its `role`,
`input` or `output`:

| Target | Role | FHIR |
| --- | --- | --- |
| Definition pattern, and an action may reference the type (`Questionnaire`, `PlanDefinition`, …) | not `input` | `action.definitionCanonical` |
| Definition pattern, any other type (`EventDefinition`, `Measure`, …) | not `input` | `action.output`, with a warning |
| Request pattern (`ServiceRequest`, `MedicationRequest`, `Task`, …) | not `input` | a new `ActivityDefinition` with `kind` and `profile`, referenced by the action |
| Event pattern (`Observation`, `Procedure`, …) or none | not `input` | `action.output` as `DataRequirement` with type and profile |
| any | `input` | `action.input` as `DataRequirement` |
| any, mapped on a gateway | — | `action.input` as `DataRequirement`: a gateway only reads what it decides on |
| Mapped data object or data store | — | `DataRequirement` on every activity it is connected to; the direction of the data association decides input or output |

A mapping of an activity or event without role is written like `output`, with a warning.

An element mapping becomes a code filter, a date filter or `mustSupport` of a
`DataRequirement`, or a `dynamicValue` or the `code` of an `ActivityDefinition`. Which one
depends on the data type of the element. The FHIR package of the release says it; only for an
element with a choice of types, such as `Observation.value`, the mapping has to. A coded
value keeps its code system, with version if it has one. A binding to a
[terminology annotation](/compatibility/) contributes its codings. The name of a slice is left
out of the exported path, with a warning: `Observation.component:systolic.code` becomes
`component.code`.

### Workflow pattern of a target

The pattern comes from `getWorkflowPattern`, else from the profile the mapping names, else
from the resource type, as the FHIR package of the release states it. Packages of different
releases can differ: `Contract` is a Request in R4 and an Event in R5. Pass
`getWorkflowPattern` to decide a type yourself.

## Warnings

Every warning is `{ code, elementId?, message }`. Show them to the person who exports; a
warning names the BPMN element it is about. In TypeScript, `code` has the type
`ExportWarningCode`, the union of all codes; a new version can add codes. Examples:

| Code | Meaning |
| --- | --- |
| `loop-not-exported` | A sequence flow closes a loop, or an activity has a loop marker |
| `unsupported-gateway` | Inclusive, complex or event-based gateway, or one of a type the export does not know |
| `boundary-event-not-exported` | Boundary event, its attachment and its outgoing flows |
| `boundary-path-unconditional` | Action that is reached only through a boundary event: exported as an ordinary action |
| `expression-language-not-exported` | Language of a condition expression that is not a media type |
| `message-flow-not-exported` | Collaboration content without counterpart |
| `lane-not-exported` | Lane that cannot be a participant in R4 / R4B, or whose participant no action gets |
| `mapping-not-exported` | Mapping on an element the export has no rule for |
| `mapping-partly-exported` | Mapping of which only the canonical URL, the participant type or the profile is exported; the message lists the rest |
| `invalid-canonical` | Canonical URL of a profile or of a FHIR extension with white space inside: left out |
| `role-defaulted` | Mapping of an activity or event without role: exported as output |
| `value-type-ambiguous` | Value of an element with a choice of types, without a stated type: exported as a plain code or text |
| `fhir-version-mismatch` | Mapping of another FHIR release, exported because the element has none for this one |
| `other-version-not-exported` | Mapping of another FHIR release, left out in favour of another mapping of the element |
| `type-not-in-release` | Mapping of another FHIR release to a type this one does not define, left out |
| `type-not-in-core-package` | Mapping to a type of another package, or of none: exported, but a validator rejects it |
| `experimental-fhir-release` | Export to R5 or to a release that is not in the release table |

Diagram interchange, text annotations (including [generated comments](/diagram/)) and data
objects without mappings are not exported and not reported. The same holds for the package of a
mapping and the display texts of its FHIR extensions.

## ConceptMap (experimental)

A BPMN file holds [one `ConceptMap` per mapped element](/schema/). `exportConceptMap()` puts
the mappings of the whole diagram into one `ConceptMap` that stands on its own:

```js
const { conceptMap, xml, warnings } = await exportConceptMap(modeler.getDefinitions());
```

- It always has the form of FHIR R4 and needs no FHIR package. Mappings to other FHIR
  versions are in it as well, in one group per version.
- Every BPMN element is named by its type and its id
  ([`bpmn-element-id`](/StructureDefinition/bpmn-element-id/)).
- The codes of [terminology annotations](/compatibility/) are written out; in the BPMN file a
  mapping only refers to them.

The relationship is always "related to": a BPMN element is never equivalent to a resource
type. The function may change in a minor release.

## Validity

The golden files of the repository's examples are checked against the official FHIR XML
schema (`npm run check:fhir-xml`) and with the
[HL7 FHIR validator](https://confluence.hl7.org/display/FHIR/Using+the+FHIR+Validator)
(`npm run check:fhir-hl7`); the continuous integration runs both checks.

:::note
"Valid against the FHIR XML Schema" is not the same as "a conformant FHIR instance". The
schema checks structure; profiles, invariants and terminology bindings need a FHIR
validator. The check of this repository runs the validator without a terminology server
and without the profiles a mapping names: validate your own export with both.
:::

For the exported files the validator reports no error for a `Bundle`. For a `ConceptMap` a
validator for R4 reports that it cannot find a definition for
`http://hl7.org/fhir/conceptmap-properties#relationshipRefinement`, the URI of the property
`role`, and for `http://hl7.org/fhir/fhir-types`, the target of a mapping for R5. Both are
defined in R5, and the map has the form of R4. It warns that a resource has no narrative.

The export writes four extensions of its own and uses a code system for BPMN element types,
which is also the source of the mappings in a BPMN file.
They are published at their canonical URLs, each with the resource as JSON and XML:

| Resource | Meaning |
| --- | --- |
| [`bpmn-element-id`](/StructureDefinition/bpmn-element-id/) | Id of the data object or data store behind a data requirement, or of the element behind a ConceptMap entry |
| [`bpmn-element-type`](/StructureDefinition/bpmn-element-type/) | Type of the BPMN element behind an action |
| [`mapping-target-extension`](/StructureDefinition/mapping-target-extension/) | A FHIR extension that applies to the mapping target |
| [`expression-language`](/StructureDefinition/expression-language/) | Media type of an expression that the FHIR release does not list |
| [`bpmn-element-types`](/CodeSystem/bpmn-element-types/) | Code system: the element types of BPMN 2.0 |

A validator does not fetch them by itself; pass the files to it, or it reports the
extensions as unknown.

## Load it into a FHIR server

The export writes a file. To store it in a FHIR server:

- **Store the resources, not the `Bundle`.** The `Bundle` has the type `collection`, which a
  server does not process at its base URL. Send each resource of an entry with
  `PUT [base]/<type>/<id>`, or change the type to `transaction` and give every entry a
  `request` with the method `PUT` and the URL `<type>/<id>`.
- **Ids are unique in one diagram, not on a server.** Two diagrams with a process `Process_1`
  both write `PlanDefinition/Process-1`, and the second replaces the first.
- **Load a `ConceptMap` only into a server for R4 or R4B.** It has the form of R4. A server
  for R5 stored it without the relationship and the element mappings, and without a message.

Tried with HAPI FHIR 8.12.0 for R4, R4B and R5: the server kept every element and every
extension of the `PlanDefinition` and the `ActivityDefinition`s, accepted the canonical URLs
it cannot resolve, and found the resources by `url`, the `ConceptMap` also by `source-code`
and `target-code`. It did not validate them. The repository has the
[results and the test to repeat them](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/export.md#loading-an-export-into-a-fhir-server).

## Not attempted

- A reverse transformation from `PlanDefinition` to BPMN, or a loss-free round trip.
- Execution semantics, or Request and Event instances for patients.
- Interpreting condition or timer expressions (DMN, CQL, FEEL).
- Expressing the export as a FHIR `StructureMap` / FHIR Mapping Language script.
