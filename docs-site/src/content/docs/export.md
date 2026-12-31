---
title: FHIR export
description: How to use the export of FHIR XML derived from the mappings — functions, options, warnings, validation and loading into a FHIR server.
---

The export applies the FHIR mappings of a BPMN model and writes FHIR **definitions**: a
`Bundle` with one `PlanDefinition` per process and one `ActivityDefinition` per
Request-pattern mapping. It never produces patient data: it describes what a process does in
FHIR terms; it does not create resources for a patient.

This page says how to use the export. The rules of the translation — every correspondence
rule with its source, the id rules and all warning codes — are in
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
| [`exportFhirXmlFromBpmnXml(bpmnXml, { moddle, ...options })`](/api/functions/exportfhirxmlfrombpmnxml/) | The same from BPMN XML, for Node.js and command-line use. You pass a `BpmnModdle` instance as `moddle`, so the package needs no runtime dependency |
| [`exportConceptMap(definitions, options?)`](/api/functions/exportconceptmap/) | `{ conceptMap, xml, warnings, fhirVersion }` — experimental, needs no catalog, see [below](#conceptmap-experimental) |
| [`toFhirXml(resource, { facts, xmlDeclaration, indent })`](/api/functions/tofhirxml/) | FHIR XML serialiser for any resource of a release; `facts` is `await catalog.getReleaseFacts(version)` |

`definitions` is the `bpmn:Definitions` element: `modeler.getDefinitions()` in bpmn-js, or the
`rootElement` of `BpmnModdle#fromXML`. Do not pass a copy made with JSON or
`structuredClone()`: the flow elements would be missing in the result, which the warning
`not-a-moddle-element` reports. The model is not changed. The functions need no DOM, run in
Node.js as well as in the browser, and produce the same bytes for the same input (no
timestamps, no random ids). The five functions are also exported from the main entry point.

The `…/export` entry point has three more exports:

| Export | Purpose |
| --- | --- |
| `toFhirId(text)` | The rewrite of a BPMN id into a FHIR id that the export applies: `toFhirId('Activity_0x1y2z3')` is `'Activity-0x1y2z3'` |
| `EXPORT_EXTENSION_URLS` | Canonical URLs of the [extensions the export writes](#xml-and-validation): `elementId`, `elementType`, `targetExtension`, `expressionLanguage` |
| `BPMN_ELEMENT_TYPE_SYSTEM` | URL of the code system of BPMN element types, the source of every `ConceptMap` |

### Options

| Option | Default | Meaning |
| --- | --- | --- |
| `catalog` | required | The [`FhirCatalog`](/api/interfaces/fhircatalog/) with the core package of the release to write, see [FHIR catalog](#fhir-catalog) |
| `fhirVersion` | default version of the catalog: its first active FHIR version | The release to write: `4.0.1`, `4.3.0`, `5.0.0` or `R4`, `R4B`, `R5`; for another release its full version. A value that is no FHIR version is a `RangeError` |
| `getWorkflowPattern(type, mapping)` | — | Workflow pattern of a target, instead of the one in the FHIR package; return `undefined` to use the package |
| `canonicalBase` | `targetNamespace` of the definitions if it is an http(s) URL, else `http://example.org/fhir` with the warning `canonical-base-defaulted` | Base of the canonical URLs: `<base>/PlanDefinition/<id>` |
| `identifierSystem` | `targetNamespace` | `Identifier.system` of the identifiers that carry BPMN ids |
| `status` | `draft` | Publication status of the generated resources: `draft`, `active`, `retired` or `unknown` |
| `date` | omitted | FHIR `dateTime` for `date`. Omitted by default so that the output does not depend on the export time |
| `expressionLanguage` | `text/plain` | Media type for condition expressions whose BPMN `language` is not a media type |
| `includeTerminology` | `false` | Also write the `mt:` annotations of a flow node to `action.code` |

`exportConceptMap()` reads `canonicalBase`, `identifierSystem`, `status` and `date` only.

**R5 is supported experimentally**, and so is any other release whose core package the catalog
holds. A warning says so.

### FHIR catalog

The export carries no tables of FHIR content. What it has to know about the FHIR release —
element order, workflow patterns, allowed codes and references — it asks the
[catalog](/fhir-catalog/#release-facts): `getReleaseFacts()` for the release,
`getTypeFacts()` for types the core package does not define, and `get()` for profiles. While
the packages are still loading, the export waits for them.

Without the core package of the release the export fails with a `FhirPackageError` of kind
`missing-package` that names the package, for example `hl7.fhir.r4.core@4.0.1`. This also
happens when no catalog is passed. In plain Node.js, give `createFhirCatalog()` a
[scanned package](/fhir-packages/#without-a-registry-in-the-browser) (`indexes`) or let it
load from the registry.

### Several FHIR versions in one model

One call writes one FHIR release. For each element the export uses the mappings of that
release and those without `fhirVersion`. A mapping of another release is left out, with a
warning unless a mapping with the same type and role is exported. If the element has only
mappings of other releases, those whose type the release defines are exported, and the others
left out, both with a warning. Call the export once per release to get several documents.
The [rules](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/export.md#several-fhir-versions-in-one-model)
have the details.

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

## XML and validation

`toFhirXml()` follows the [XML format of FHIR](https://hl7.org/fhir/R4/xml.html): namespace
`http://hl7.org/fhir` on the root, primitives as `value` attributes, elements in the order of
the `StructureDefinition`, inline resources wrapped, extensions on primitives merged into the
element, empty values omitted, line breaks and tabs in values written as character
references. The element order comes from the core package of the release (`facts`). The
serialiser throws on a resource type, data type or element the release does not define; it
does not write XHTML narrative.

The repository checks the export of its example diagrams in three ways:

- `npm test` compares it with the golden files in `examples/export/` for R4, R4B and R5,
  and one exported `ConceptMap`.
  [`examples/export/README.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/examples/export/README.md)
  says how to regenerate them.
- `npm run check:fhir-xml` validates the golden files, the ConceptMaps in the example
  diagrams and the published resources below with `xmllint` against the official FHIR XML
  schema of their release.
- `npm run check:fhir-hl7` validates the same files with the
  [HL7 FHIR validator](https://confluence.hl7.org/display/FHIR/Using+the+FHIR+Validator):
  the golden files each as their release, the others as R4. It needs Java.

The last two download what they need on first use (the schema; the pinned release of the
validator, 200 MB, and its FHIR packages), so they are not part of `npm run validate`. The
continuous integration runs both;
[Continuous integration](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/continuous-integration.md)
has the details.

:::note
"Valid against the FHIR XML Schema" is not the same as "a conformant FHIR instance". The
schema checks structure. The HL7 validator also checks the invariants of the specification,
the extensions against their definitions and the codes of the value sets that a FHIR package
contains.
:::

What the check with the HL7 validator does not say:

- It runs without a terminology server, so that the result does not depend on one. Codes of
  code systems that no loaded package contains, such as those of a terminology annotation,
  are not checked.
- The validator gets the resources this project publishes, and no other package. A profile
  that a mapping names is not loaded.
- Two errors are accepted, both in a `ConceptMap`, which always has the form of R4: the
  validator for R4 knows neither
  `http://hl7.org/fhir/conceptmap-properties#relationshipRefinement`, the URI of the property
  `role`, nor `http://hl7.org/fhir/fhir-types`, the target of a mapping for R5. Both are
  defined in R5.
- The warnings that remain: a resource without narrative, a `code` without system in a code
  filter whose path is a `code` element, a reference `#<id>` to a terminology annotation
  that is not in the `ConceptMap`, and for R5 the media type of an expression.

Validate your own export with your profiles and your terminology server before relying on
it. In a clone of the repository:

```bash
npm run check:fhir-hl7 -- --release r4 path/to/export.xml
```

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

A validator does not fetch them by itself; pass the files to it (`-ig` for the HL7
validator), or it reports the extensions as unknown.

## Load it into a FHIR server

The export writes files; it does not talk to a server. What a server does with them was tried
with [HAPI FHIR](https://hapifhir.io/) 8.12.0 (`hapiproject/hapi:v8.12.0-2`, default
configuration, one container each for R4, R4B and R5) and the golden files of the
repository, on 2026-12-24:

| Question | Result |
| --- | --- |
| Does the server take the `Bundle` as it is? | Not at its base URL: the type is `collection`, and a server processes only a `transaction` or a `batch` there (HAPI: HTTP 400, `HAPI-0527`). `POST [base]/Bundle` stores the whole `Bundle` as one resource; the `PlanDefinition` in it is then not found by a search |
| Does it take the resources? | Yes, each with `PUT [base]/<type>/<id>`, which keeps the id of the export. Or in one request: the same `Bundle` with the type `transaction` and in every entry a `request` with the method `PUT` and the URL `<type>/<id>` |
| Does it keep the extensions? | Yes. Every `PlanDefinition` and `ActivityDefinition` of R4, R4B and R5 came back with every element and every extension, in the same order. The server adds `meta` |
| Does it accept canonical URLs it cannot resolve? | Yes: the `url` of the resources, the `definitionCanonical` of an action and the profiles are stored as they are |
| Is a resource found by its `url`? | Yes, also the `ActivityDefinition`s by `identifier` |
| Is the `ConceptMap` kept and found? | By a server for R4 or R4B: yes, unchanged, and found by `url`, by `source-code` (the BPMN element type, for example `bpmn:UserTask`), `target-code` (the resource type), `source-system` and `target-system`; `ConceptMap/$translate` answers with the mapped types. The id of a BPMN element is in an extension and cannot be searched |
| And by a server for R5? | **No.** The map has the form of R4. The server for R5 answered with HTTP 201 and stored it without `targetVersion`, `equivalence` and `product`, which R5 does not have: the relationship and the element mappings were lost without a message. Load the `ConceptMap` only into a server for R4 or R4B |

Three things to know before loading:

- **Ids are unique in one diagram, not on a server.** Two diagrams whose process has the same
  id (`Process_1`) both write `PlanDefinition/Process-1`, and the second `PUT` replaces the
  first. Give the processes ids of their own, or let the server assign ids (`POST`) and refer
  to the resources by their canonical `url`.
- **The server did not validate what it stored.** Whether it accepts a resource says nothing
  about [validity](#xml-and-validation).
- Other servers, and HAPI FHIR with validation of requests switched on, were not tried.

To repeat it, clone the repository, start a server that holds nothing of value and run the
smoke test against it. **It writes to the server** and deletes nothing:

```bash
docker run --rm -p 127.0.0.1:8080:8080 -e hapi.fhir.fhir_version=R4 hapiproject/hapi:v8.12.0-2
npm run fhir:server -- http://localhost:8080/fhir                 # one PUT per resource
npm run fhir:server -- http://localhost:8080/fhir --transaction   # one transaction per Bundle
npm run fhir:server -- http://localhost:8080/fhir path/to/export.xml
```

The test reads the FHIR version from the server and takes the golden files of that version
(`R4B` or `R5` as `hapi.fhir.fhir_version` for the other two). It stores each resource, reads
it back, compares every element and attribute with what was sent, and searches for it. It
exits with 1 when a resource was refused, came back changed or was not found. It needs a
running server, so it is not part of `npm run validate` and does not run in CI.

## Not attempted

- A reverse transformation from `PlanDefinition` to BPMN, or a loss-free round trip.
- Execution semantics, or Request and Event instances for patients.
- Interpreting condition or timer expressions (DMN, CQL, FEEL).
- Expressing the export as a FHIR `StructureMap` / FHIR Mapping Language script.
