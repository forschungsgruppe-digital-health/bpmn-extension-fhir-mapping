# FHIR export

The export applies the FHIR mappings of a BPMN model and writes FHIR
definition-level resources: a `Bundle` of type `collection` with one
`PlanDefinition` (type `workflow-definition`) per BPMN process and one
`ActivityDefinition` per Request-pattern mapping. The output is available as
plain objects (FHIR JSON form) or as FHIR XML.

The export is **one-way and lossy by design**. `PlanDefinition` is a tree of
actions with ordering constraints, not a graph, so some BPMN constructs have no
counterpart, and some resources have no place for everything a mapping says. The
export reports this as structured warnings; what it leaves out without one is
[listed below](#not-exported-without-warning). The mappings in the BPMN file
([ADR-0009](adr/0009-store-mappings-as-conceptmap.md)) stay the only source;
nothing is read back from an exported file.

`exportConceptMap()` is separate: it writes the mappings themselves, see
[ConceptMap](#conceptmap-experimental). The rest of this page is about the
`Bundle`.

One call writes one FHIR release: R4 (4.0.1), R4B (4.3.0) or, **experimentally**,
R5 (5.0.0) and any other release whose core package the catalog holds. What the
export has to know about the release — element order, workflow patterns, allowed
codes and references — it reads from that core package through the
[FHIR catalog](#fhir-catalog). The extension carries no tables of FHIR content.

## API

Entry point: `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export`.
The five functions marked ● are also exported from the package root.

| Export | Purpose |
|---|---|
| ● `exportFhir(definitions, options)` | `Promise<{ fhirVersion, bundle, resources, warnings }>` — resources as objects |
| ● `exportFhirXml(definitions, options)` | `Promise<{ xml, warnings, fhirVersion }>` — the bundle as FHIR XML |
| ● `exportFhirXmlFromBpmnXml(bpmnXml, { moddle, ...options })` | Same, from BPMN XML; for Node.js and command-line use. The caller passes a `BpmnModdle` instance, so the package needs no runtime dependency |
| ● `exportConceptMap(definitions, options?)` | `Promise<{ conceptMap, xml, warnings, fhirVersion }>` — experimental, needs no catalog, see [ConceptMap](#conceptmap-experimental) |
| ● `toFhirXml(resource, { facts })` | FHIR XML serialiser for any resource of a release; `facts` is `await catalog.getReleaseFacts(version)` |
| `toFhirId(text)` | The id rewrite described under [Ids](#ids-and-traceability) |
| `EXPORT_EXTENSION_URLS`, `BPMN_ELEMENT_TYPE_SYSTEM` | URLs the export writes, see [Ids and traceability](#ids-and-traceability) |

`definitions` is the `bpmn:Definitions` element: `modeler.getDefinitions()` in
bpmn-js, or the `rootElement` of `BpmnModdle#fromXML`, not a copy made with JSON
or `structuredClone()`. The model is not changed. The functions need no DOM and produce the same output for the same
input (no timestamps, no random ids).

```js
import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';

const { xml, warnings } = await exportFhirXml(modeler.getDefinitions(), {
  catalog: modeler.get('fhirMappingServices').catalog,
  canonicalBase: 'https://example.org/fhir'
});
```

### Options

| Option | Default | Meaning |
|---|---|---|
| `catalog` | required | The [FHIR catalog](#fhir-catalog) with the core package of the release |
| `fhirVersion` | default version of the catalog: its first active FHIR version | The release to write: `4.0.1`, `4.3.0`, `5.0.0` or `R4`, `R4B`, `R5`; for another release its full version. A value that is no FHIR version is a `RangeError` |
| `getWorkflowPattern(type, mapping)` | — | Workflow pattern of a target, instead of the one in the FHIR package; return `undefined` to use the package |
| `canonicalBase` | `targetNamespace` of the definitions if it is an http(s) URL, else `http://example.org/fhir` with a warning | Base of the canonical URLs: `<base>/PlanDefinition/<id>` |
| `identifierSystem` | `targetNamespace` | `Identifier.system` of the identifiers that carry BPMN ids |
| `status` | `draft` | Publication status of the generated resources |
| `date` | omitted | FHIR `dateTime` for `date`. Omitted by default so the output does not depend on the export time |
| `expressionLanguage` | `text/plain` | Media type for condition expressions whose BPMN `language` is not a media type |
| `includeTerminology` | `false` | Also write the `mt:` annotations of a flow node to `action.code` |

### FHIR catalog

The export asks the catalog of `createFhirCatalog()` for the facts of the
release (`getReleaseFacts()`), for types the core package does not define
(`getTypeFacts()`), and for profiles (`get()`). It waits until the packages are
loaded.

Without the core package of the release the export fails with a
`FhirPackageError` of kind `missing-package` that names the package, for example
`hl7.fhir.r4.core@4.0.1`. This also happens when no catalog is passed. The
export never guesses what a release looks like. In plain Node.js, give the
catalog a scanned package (`indexes`) or let it load from the registry; see
[`extension/src/fhir/README.md`](../extension/src/fhir/README.md).

### Several FHIR versions in one model

An element can be mapped for more than one FHIR release. One call writes one
release; call the export once per release to get several documents. For each
element it chooses:

1. The element has mappings for the release, or mappings without `fhirVersion`:
   all of these are exported, and only these. A mapping of another release is
   left out. That is reported (`other-version-not-exported`), unless a mapping
   with the same type and role is exported.
2. The element has only mappings of other releases: those whose type the core
   package of the release defines are exported and reported
   (`fhir-version-mismatch`), the others are left out and reported
   (`type-not-in-release`). For example, `Transport` exists only in R5. Of
   several mappings with the same type and role for different releases, only
   those of the first release are used. One that is left out is reported
   (`other-version-not-exported`) if its label, profile, extensions or element
   mappings differ from those of the mapping exported.

### Types from other packages

A FHIR package other than the core package can define resource types of its own.
A mapping for the release to such a type is exported like any other, by the
workflow pattern its package states, and reported (`type-not-in-core-package`):
`DataRequirement.type` is bound to the types of the FHIR release, so a FHIR
validator rejects the result, although it is valid by the XML schema. The same
happens to a type that no loaded package defines; it has no workflow pattern and
becomes a data requirement.

### Workflow pattern of a target

The export translates a mapping by the workflow pattern of its target. The
pattern comes from `getWorkflowPattern`, else from the profile the mapping
names, if the catalog holds it, else from the resource type. The last two are
what the `StructureDefinition` in the FHIR package states.

The packages do not always agree with the resource lists of the
[Workflow page](https://hl7.org/fhir/R4/workflow.html#list), nor with each
other. The export follows the package of the release it writes:

- `Contract` is a Request in R4 and R4B and an Event in R5. The R5 export
  therefore writes no `ActivityDefinition` for it.
- `Task` follows both the Request and the Event pattern. The export treats it as
  a Request.
- `ObservationDefinition` states no pattern in R4 and R4B, and `SpecimenDefinition`
  states none in any release. Both then become an output.

Pass `getWorkflowPattern` to decide a type yourself.

## Correspondence rules

Sources: Helm et al. 2022, FHIR2BPMN (doi:10.3233/SHTI220311); MSBPMN
transformation documentation (<https://aist.fh-hagenberg.at/MSBPMN/transformation.html>);
Beckmann et al. 2023 (doi:10.3390/info14120649); HL7 Clinical Practice
Guidelines IG, "BPMN and FHIR" (<https://hl7.org/fhir/uv/cpg/documentation-methodology.html>);
WHO SMART Guidelines, L3 processes (<https://smart.who.int/ig-starter-kit/l3_processes.html>);
the FHIR Workflow module (<https://hl7.org/fhir/R4/workflow.html>). The survey
behind this table is in `docs/research/`. "Project rule" marks a rule the
literature does not settle.

### Control flow

| BPMN | FHIR | Basis |
|---|---|---|
| `bpmn:Process` | `PlanDefinition`, `type` = `workflow-definition`; `title` from the process name (or the participant name), `description` from the documentation | Helm, MSBPMN, Beckmann, CPG IG, WHO |
| Flow node (task, sub-process, call activity, intermediate event, gateway with several outgoing flows) | One `action`; `title` from the name, `description` from the documentation | Helm, MSBPMN, Beckmann, CPG IG |
| None start event, none end event | Implicit: no action. A start or end event that carries mappings is kept as an action | Beckmann, CPG IG ("PlanDefinition does not offer a specific action for either start or end") |
| Sequence flow | `relatedAction` on the **source** action, `relationship` = `before-start`, pointing at the target action | Helm, MSBPMN, CPG IG, WHO |
| Diverging exclusive gateway | Group action: `groupingBehavior` = `logical-group`, `selectionBehavior` = `exactly-one`; the branches are nested actions | MSBPMN, CPG IG (nested form); value agreed by Helm, Beckmann |
| Diverging parallel gateway | Same, `selectionBehavior` = `all` | MSBPMN, CPG IG; value agreed by Helm, Beckmann |
| Branch of such a gateway | One node: that node's action is the child. Several nodes, or none: an action that stands for the outgoing sequence flow (id and title of the flow) and contains the branch | Project rule, needed to nest a multi-step branch |
| Converging gateway (at most one outgoing flow) | Implicit: no action. The group action gets the `relatedAction` to what follows the join | MSBPMN, CPG IG ("merge is implicit") |
| Condition expression of a sequence flow | `condition` with `kind` = `applicability`; the expression text is copied, never interpreted. On a gateway branch the condition sits on the branch action, otherwise on the target action | MSBPMN, CPG IG |
| Label of a flow that leaves an exclusive or inclusive gateway and has no expression | `condition` with the label as `text/plain` expression | Project rule; the CPG IG leaves conditions as placeholders |
| Sub-process | Action with nested actions | MSBPMN, Beckmann |
| Call activity whose called element is a process of the same file | `definitionCanonical` → that process's `PlanDefinition` | FHIR Workflow module (`definition[x]` may reference a PlanDefinition) |
| Timer start event | `trigger` of type `periodic` on the first action(s); `timeDate` in FHIR dateTime format → `timingDateTime`, any other timer expression → `timingTiming.code.text` (uninterpreted) | MSBPMN, CPG IG |
| Message, signal or conditional start or intermediate catch event | `trigger` of type `named-event` with the message, signal or event name | MSBPMN (conditional event) |
| Lane | See [Lanes](#lanes) | MSBPMN, WHO (partial) |
| Boundary event | Not exported. A timer, message, signal or conditional boundary event passes its `trigger` to the first action(s) of its outgoing flows. Every action that is reached only through a boundary event is reported (`boundary-path-unconditional`): it is an ordinary action, without a condition and without the attachment to the activity | Project rule |

Conditions and languages: when the BPMN `language` attribute is a media type
(`text/cql`, `text/fhirpath`, …) it is written as `Expression.language`,
otherwise `options.expressionLanguage` is used and the original language (a URI
such as `http://www.w3.org/1999/XPath`, or a token such as `feel`) is reported
with `expression-language-not-exported`. The binding of
`Expression.language` is extensible, but R4 and R4B list the codes, and their
XML schemas allow no other: `text/cql`, `text/fhirpath` and
`application/x-fhir-query`, in R4B also `text/cql-identifier` and
`text/cql-expression`. In these releases any other media type is written as an
extension (`…/StructureDefinition/expression-language`, `valueCode`) on a
`language` element without value. R5 allows every media type.

Nesting uses the dominator tree of the flow graph: a node belongs to a branch
when every path to it runs through that branch. Actions appear in topological
order, with document order as tie-breaker.

Loops: the flow that closes a loop is found by a depth-first search that starts
at the entry points of the scope — what follows the start events, then nodes
without incoming flow, then what only a boundary event leads to. The order of
the elements in the file decides only between entry points, and in a scope
that has none (a cycle and nothing else).

### Mappings

The translation depends on the workflow pattern of the target and on the
direction, which is the `role` of the mapping: `input` or `output`. This goes beyond the literature, which transforms only the
Definition level; it combines the typed data requirements of Beckmann et al.
with the Definition / Request / Event patterns of the FHIR Workflow module.

| Target | Role | FHIR |
|---|---|---|
| Definition pattern, and an action may reference the type (`Questionnaire`, `ActivityDefinition`, `PlanDefinition`; R5 also `MessageDefinition`, `ObservationDefinition`) | not `input` | `action.definitionCanonical`. The canonical URL of the instance comes from an element mapping with path `<Type>.url` and a value. Without it, or with white space in it, the export warns (`definition-without-canonical`) and writes an output requirement. The action takes nothing else from the mapping: label, profile, FHIR extensions and all other element mappings are reported (`mapping-partly-exported`) |
| Definition pattern, any other type (`EventDefinition`, `Measure`, `OperationDefinition`, …) | not `input` | `action.output` as `DataRequirement`, with the warning `definition-not-referenceable`: `action.definitionCanonical` does not allow the type |
| Request pattern (`ServiceRequest`, `MedicationRequest`, `Task`, …) | not `input` | A new `ActivityDefinition` with `kind` = resource type and `profile` = the mapping's profile, referenced by `action.definitionCanonical`. `kind` is written only if the release's value set contains the type |
| Event pattern (`Observation`, `Procedure`, `DocumentReference`, …) or no pattern | not `input` | `action.output` as `DataRequirement` (`type`, `profile`) |
| any | `input` | `action.input` as `DataRequirement` |
| any, mapped on a gateway | — | `action.input` as `DataRequirement`: a gateway only reads what it decides on |
| Mapped data object or data store reference | — | `DataRequirement` on every activity connected by a data association: `input` for a data input association, `output` for a data output association |

Defaults and limits:

- **Roles**: `input` means that the activity or event uses the resource,
  `output` that it creates, records or changes it. A mapping of an activity or
  event without `role` is treated as `output` with the warning `role-defaulted`,
  because the model does not say which direction is meant. A role from a file
  that is neither of the two is treated as `output` with the warning
  `unknown-role`. At every other element the direction does not come from the
  mapping, and a role there is ignored.
- **One definition per action**: `action.definition[x]` occurs once. The first
  candidate wins (call activity target, then mappings in document order);
  further ones become output requirements with a warning.
- **Element mappings** say something about one element of the target. They are
  written as described [below](#element-mappings).
- **FHIR extensions** of a mapping name an extension definition that applies to
  the target; they have no value. A FHIR `Extension` without a value is invalid
  (invariant `ext-1`), so each entry is written as
  `extension[url = …/StructureDefinition/mapping-target-extension].valueCanonical`
  = the named extension's URL, on the `DataRequirement` or `ActivityDefinition`
  that represents the mapping.
- **Terminology (`mt:`)**: annotations are read from the same BPMN element,
  whether or not the `mt` moddle is registered.
- **Mapping `label`**: title of the generated `ActivityDefinition`; for
  requirements `input.title` / `output.title` (R5) or the corresponding
  cross-version extension (R4, R4B).
- **Process mappings**: a `PlanDefinition` profile on the process becomes
  `PlanDefinition.meta.profile`; what else the mapping says is reported
  (`mapping-partly-exported`). Other process mappings are reported as a whole.

### Element mappings

| Statement | In a `DataRequirement` | In an `ActivityDefinition` |
|---|---|---|
| Path only | `mustSupport` | Reported |
| `annotationRef` | `codeFilter` with the codings of the `mt:Annotation` | `ActivityDefinition.code` for the path `<Type>.code`, otherwise reported |
| Value of an element that holds a code: `code`, `Coding`, `CodeableConcept`, `CodeableReference` | `codeFilter` with one code and its code system | `ActivityDefinition.code` for `<Type>.code`; `dynamicValue` for a `code`; otherwise reported |
| Value of type `date`, `dateTime`, `instant` | `dateFilter.valueDateTime` | `dynamicValue` |
| Value of another primitive type | `mustSupport`, and the value is reported | `dynamicValue` |
| Value of another data type | `mustSupport`, and the value is reported | Reported |

A `dynamicValue` has a constant `text/fhirpath` expression: `'order'`, `true`,
`2`, `@2024-01-01`.

- **Annotation and value**: when a statement has both, a `DataRequirement` and an
  `ActivityDefinition` get the annotation only. The value is reported
  (`element-value-not-exported`), also when the annotation is missing or has no
  coding (`annotation-not-found`, `annotation-without-coding`).
- **Data type**: the FHIR packages of the release written say which type an
  element has. A mapping states the type (`valueType`) only for an element with a
  choice of types, for example `dateTime` for `Observation.effective`. If it does
  not, the value is exported as a plain code (`DataRequirement`) or text
  (`ActivityDefinition`) and reported (`value-type-ambiguous`), unless it has a
  code system. The value of an element no loaded package knows is
  exported in the same way, without a warning.
- **Code system**: `system` and `value` become a coding. The system can carry a
  version, `https://example.org/cs|1.0`. Without `system`, a value of the form
  `system|code` is split where the element holds a coding. For an
  `ActivityDefinition`, a value with a code system that is neither its `code` nor
  of type `code` is reported: a FHIRPath literal has no code system. In a
  `DataRequirement`, the code system of a date is reported; the date is written.
- **Path without an element**: a path that is only the type and a dot, such as
  `Observation.`, is reported (`element-mapping-not-exported`). The edit functions
  refuse it, but a file can contain it.
- **Path**: relative to the type and without the choice of a type, as FHIR
  requires it here: `Observation.status` → `status`,
  `Observation.value.ofType(Quantity).unit` → `value.unit`. The name of a slice
  is left out and reported (`slice-not-exported`):
  `Observation.component:systolic.code` → `component.code`. A code filter on a
  `CodeableReference` (since R4B) points to its `concept`.

### Lanes

- **R5**: every lane becomes a `PlanDefinition.actor`, and the actions of its
  flow nodes get `participant.actorId`. A lane mapped to a participant type
  (`Patient`, `Practitioner`, `PractitionerRole`, `RelatedPerson`, `Device`,
  `CareTeam`, `Group`, `HealthcareService`, `Location`, `Organization`) gets
  that `type` in the actor's `option`. The name of the lane
  is the `role.text` of the `option`; a lane with neither a name nor such a
  mapping has its id there.
- **R4, R4B**: `action.participant.type` is required and its value set has only
  patient, practitioner, related-person and device. Only a lane mapped to `Patient`,
  `Practitioner`, `RelatedPerson` or `Device` is exported
  (`participant.type` plus `role.text` = lane name); other lanes are reported.
  A lane exists only as the participant of its actions: if no action gets it,
  for example because the lane is empty or a nested lane lists its elements as
  well, that is reported (`lane-not-exported`).
- A participant has only a type. What else the mapping of a lane says is reported
  (`mapping-partly-exported`).
- **Nested lanes**: a flow node belongs to the innermost lane that lists it.
  In R4 and R4B a nested lane that has no participant type of its own passes
  the participant of the enclosing lane on to its flow nodes (and is reported,
  because its own name is not exported).
- Gateway actions get no participant in any release.

## Ids and traceability

FHIR ids allow `[A-Za-z0-9\-\.]{1,64}`; bpmn-js generates ids with
underscores. Every character outside the allowed set becomes `-`; ids longer
than 64 characters are cut and get a hash suffix; collisions get `-2`, `-3`, …
in order of first use. The original BPMN id is kept:

| Where | Original id |
|---|---|
| `Bundle`, `PlanDefinition` | `identifier.value` (system = `identifierSystem`) |
| `ActivityDefinition` | `identifier.value` = `<process id>/<element id>/<mapping id>` |
| `action` | R5: `linkId`. R4, R4B: HL7 cross-version extension `http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId` |
| `DataRequirement` from a data object or store, `ConceptMap.group.element` | extension `…/StructureDefinition/bpmn-element-id` (`valueString`) |

Each action also carries `…/StructureDefinition/bpmn-element-type`
(`valueCode`, for example `bpmn:UserTask`).

The four extensions of this project and the code system of BPMN element types
are published at their canonical URLs, each as a page with the resource as JSON
and XML beside it (`<url>.json`, `<url>.xml`). `…` stands for
`https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping`:

| Canonical URL | Written on | Value |
|---|---|---|
| `…/StructureDefinition/bpmn-element-id` | `DataRequirement`, `ConceptMap.group.element` | `valueString` |
| `…/StructureDefinition/bpmn-element-type` | `PlanDefinition.action` | `valueCode` from the code system below |
| `…/StructureDefinition/mapping-target-extension` | `DataRequirement`, `ActivityDefinition` | `valueCanonical` |
| `…/StructureDefinition/expression-language` | `Expression.language` | `valueCode`, a media type |
| `…/CodeSystem/bpmn-element-types` | source of every ConceptMap, in the BPMN file and exported | element types of BPMN 2.0 |

The files are in `docs-site/public/`, generated by `npm run docs:fhir` from the
URLs the export writes. `npm run verify` fails when they are out of date, and the
link check of the site fails when a URL is not served. The URLs resolve once the
release site with these files is deployed. A validator does not fetch them by
itself; pass the files to it (`-ig` for the HL7 validator).

`Bundle.entry.fullUrl` is the canonical URL of the resource.

The `id` attribute is optional in BPMN. A process, flow element or lane
without one gets a FHIR id from its type and its position in the document
(`Task-1`, `Task-2`, …) and is reported (`element-without-id`); the places for
the original id (`identifier`, `linkId`) are then left out. Such an id changes
when elements are added or removed before it.

## FHIR releases

The differences below are not written down in the code:
`extension/src/export/release-profile.js` derives them from the core package.

| | R4, R4B | R5 (experimental) |
|---|---|---|
| `relatedAction` reference | `actionId` | `targetId` |
| `action.input` / `output` | `DataRequirement` | backbone with `title` and `requirement` |
| Stable element id | cross-version `linkId` extension | `action.linkId` |
| Lanes | `participant.type` only for four types | `PlanDefinition.actor` + `participant.actorId` |
| `action.code` (`includeTerminology`) | repeats | once; further annotations are reported |
| Types `action.definitionCanonical` may reference | `ActivityDefinition`, `PlanDefinition`, `Questionnaire` | also `MessageDefinition`, `ObservationDefinition`, `SpecimenDefinition` |
| `ActivityDefinition.kind` | 15 codes, with `Contract`, without `CoverageEligibilityRequest` | 17 codes, without `Contract`, with `CoverageEligibilityRequest`, `RequestOrchestration`, `Transport` |
| `Expression.language` | R4: three codes, R4B: five; others as extension | any media type |

## Warnings

Every warning is `{ code, elementId?, message }`. In TypeScript, `code` has the
type `ExportWarningCode`, the union of the codes below; a new version can add
codes. In the source they are listed in `extension/src/export/warning-codes.js`.

| Code | Meaning |
|---|---|
| `loop-not-exported` | A sequence flow closes a loop (its ordering constraint is left out), or an activity has a loop marker |
| `multi-instance-not-exported` | Multi-instance marker |
| `unsupported-gateway` | Inclusive, complex or event-based gateway, or one of a type the export does not know, for example of another extension: exported as a plain action (diverging) or contracted (converging) |
| `unstructured-gateway` | The branches of an exclusive or parallel gateway do not rejoin in one place; the group does not enclose the whole region |
| `multiple-conditions` | Several conditional flows lead to one element; FHIR combines the conditions with AND |
| `boundary-event-not-exported` | Boundary event, its attachment and its outgoing flows |
| `boundary-path-unconditional` | Action that is reached only through a boundary event: exported as an ordinary action |
| `expression-language-not-exported` | Language of a condition expression that is not a media type; `expressionLanguage` is written instead |
| `element-without-id` | Process, flow element or lane without an id: the FHIR id is derived from type and position |
| `unsupported-event-definition` | Event definition without counterpart (error, escalation, compensation, link, terminate, cancel; every definition on a throw or end event) |
| `timer-without-expression`, `trigger-not-exported` | A trigger could not be written |
| `unsupported-subprocess` | Event sub-process, ad-hoc sub-process or transaction: content exported, semantics not |
| `compensation-not-exported` | Compensation activity |
| `called-element-not-resolved` | Call activity without a called process in the same file |
| `message-flow-not-exported`, `participant-without-process`, `unsupported-root-element` | Collaboration content without counterpart |
| `lane-not-exported` | Lane that cannot be a participant in R4 / R4B, or whose participant no action gets |
| `dangling-sequence-flow` | Sequence flow without source or target in its scope |
| `mapping-not-exported` | Mapping on an element the export has no rule for (sequence flow, participant, boundary event, …) |
| `mapping-partly-exported` | Mapping of which only one thing is exported: the canonical URL of a definition, the type of a participant or the profile of a process. The message lists the rest |
| `data-mapping-not-connected` | Mapped data object or store without data association to an exported activity |
| `mapping-without-type` | Mapping without `resourceType` whose profile the catalog does not know |
| `definition-without-canonical`, `definition-not-referenceable`, `multiple-definitions` | A Definition or Request target could not become the action's definition |
| `invalid-canonical` | Canonical URL of a profile or of a FHIR extension with white space inside, which FHIR does not allow: left out |
| `activity-kind-not-allowed` | Request type outside the `ActivityDefinition.kind` value set of the release |
| `element-value-not-exported`, `element-mapping-not-exported` | Element mapping, or its value or code system, without a slot in the target; a value next to an `annotationRef`; a path without an element |
| `slice-not-exported` | Element mapping whose path names a slice, for example `Observation.component:systolic.code`: exported for the path without the slice. The message names the slice and the path written |
| `value-type-ambiguous` | Value of an element with a choice of types, without `valueType` and without code system: exported as a plain code or text |
| `annotation-not-found`, `annotation-without-coding`, `terminology-annotation-not-exported` | Terminology binding that could not be written |
| `role-defaulted` | Mapping of an activity or event without role: exported as output |
| `unknown-role` | Mapping of an activity or event whose role is neither `input` nor `output`: exported as output |
| `fhir-version-mismatch` | Mapping of another FHIR release, exported because the element has none for this one |
| `other-version-not-exported` | Mapping of another FHIR release, left out because the element has others for this one, or because one with the same type and role, but other content, is exported |
| `type-not-in-release` | Mapping of another FHIR release to a type this one does not define, left out |
| `type-not-in-core-package` | Mapping for this release to a type its core package does not define: exported, but not valid by the rules of FHIR |
| `catalog-lookup-failed` | The catalog could not look up a profile or a type; the export uses only what the mapping itself states |
| `canonical-base-defaulted` | No `canonicalBase` and no usable `targetNamespace` |
| `experimental-fhir-release` | Export to R5 or to a release that is not in the release table |
| `not-a-moddle-element` | Elements that bpmn-moddle did not create, for example a model copied with JSON: the export cannot tell that a `bpmn:UserTask` is an activity, so activities, events and gateways among them are missing. One warning for the whole model, with the number of such elements and the id of the first. There is none when nothing is missing, for example when only the definitions element is a copy |
| `bpmn-parse-warning` | Warning of bpmn-moddle while parsing (`exportFhirXmlFromBpmnXml`) |

## Not exported, without warning

- Diagram interchange (BPMN-DI).
- Text annotations, associations and groups, including the comments the
  extension generates (`fm:GeneratedComment`).
- Data objects and data stores without mappings (a `DataRequirement` needs a
  type).
- The `default` marker of a sequence flow. A default flow is treated like any
  other flow: with a label it gets the label as condition, without one it has
  no condition.
- Converging exclusive and parallel gateways (implicit, see above).
- Name and documentation of an element that has no action or resource of its own,
  unless a rule above uses them: start and end events without trigger, converging
  gateways, sequence flows, lanes, data objects and data stores.
- A mapping of another FHIR release, when one with the same type and role is
  exported for this one (see [Several FHIR versions in one model](#several-fhir-versions-in-one-model)).
- Of a mapping: its package; the display text and the package of its FHIR
  extensions; a label that only repeats the resource type; the role at elements
  other than activities and events. Its id is written only for an
  `ActivityDefinition`.
- Of an element mapping: a code system without a value; the code system of a
  value of type `code` in an `ActivityDefinition`, because it follows from the
  element; the data type of a path without a value.
- What other software adds to the `ConceptMap`, including a `product` without
  `property`. It is not part of a mapping.

## What the export does not attempt

- No round trip and no "loss-free" claim; the two published bidirectional
  transformations cover only basic patterns and still lose information.
- No execution semantics and no Request or Event instances for patients.
- No interpretation of condition or timer expressions (no DMN, CQL, FEEL).
- No `StructureMap` / FHIR Mapping Language
  ([ADR-0004](adr/0004-structuremap-fml-not-core-conceptmap-optional.md)). FML transforms instances between
  structures defined by StructureDefinitions; BPMN has no published logical
  model, and the mappings are annotation data, not transformation logic.

## ConceptMap (experimental)

`exportConceptMap()` writes all mappings of a diagram as one `ConceptMap` that
stands on its own. A BPMN file holds one `ConceptMap` per mapped element
([ADR-0009](adr/0009-store-mappings-as-conceptmap.md)); the export puts them
together with the same code, so each target has the same content as in the file.

```js
const { conceptMap, xml, warnings } = await exportConceptMap(modeler.getDefinitions());
```

- **Always FHIR R4** (`fhirVersion` of the result is `4.0.1`), whatever versions
  the mappings point to. It needs no FHIR package and no catalog. Of the
  [options](#options) it reads `canonicalBase`, `identifierSystem`, `status` and
  `date`.
- **All mappings are in it**, of every element and every FHIR version. There is
  one group per FHIR version of the targets (`targetVersion`), and one without
  it for mappings that state no version. A diagram without mappings gives a
  `ConceptMap` without group.
- **One `group.element` per BPMN element** and version: `code` is the BPMN type
  in the code system
  `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types`,
  and the extension `…/StructureDefinition/bpmn-element-id` holds the id of the
  element. Its name is not in the resource: the `display` of a code belongs to
  the code, here "User Task". No HL7 or OMG code system
  for BPMN element types exists, so this project
  [publishes one](#ids-and-traceability).
- **Ids of the targets** are the ids of the mappings. FHIR wants them unique in a
  resource, so an id that occurs twice gets the id of the BPMN element in front
  of it.
- **Codes from terminology annotations are written out**: one `product` per
  coding with `system` (and `|version`), `value` and `display`. A version with a
  space is left out and reported (`element-value-not-exported`), because FHIR does
  not allow it there. In the BPMN file
  the `product` refers to the `mt:Annotation`, which only the file has. If the
  annotation is missing or has no code, that is reported
  (`annotation-not-found`, `annotation-without-coding`) and the element is
  exported with the value the mapping states, or without value if it states none.
- The relationship is always `relatedto`: a BPMN element is never equivalent to
  a resource type.

The export contains what `getMappings()` returns. Content that this extension
only preserves in a stored `ConceptMap`, such as a comment, `dependsOn` or
another `equivalence`, is not exported. The function may change in a minor
release.

## XML and validation

`toFhirXml()` follows <https://hl7.org/fhir/R4/xml.html>: namespace
`http://hl7.org/fhir` on the root, primitives as `value` attributes, elements
in StructureDefinition order, repeated elements as siblings, inline resources
wrapped (`Bundle.entry.resource`), extensions on primitives merged into the
element, empty values omitted, line breaks and tabs in values written as
character references. The element order comes from the core package of the
release (`facts`). The serialiser throws on a resource type, datatype or element
the release does not define; it does not write XHTML narrative.

Checks:

- `npm test` compares the export of every diagram in `examples/valid/` with
  the golden files in `examples/export/` (R4), `examples/export/r4b/` and
  `examples/export/r5/`, and one exported ConceptMap. It also compares the XML of the ConceptMap, which is
  written without a FHIR package, with that of `toFhirXml()`. Regenerate after an
  intended change with `UPDATE_FHIR_EXAMPLES=1 npm test` and review the diff.
- `npm run check:fhir-xml` validates the golden files, the ConceptMaps in the
  example diagrams and the published StructureDefinitions and CodeSystem with
  `xmllint` against the official FHIR XML schema (`fhir-single.xsd` from
  `fhir-all-xsd.zip` of the release; the golden files of R4, R4B and R5 each
  against the schema of their release). It downloads the schema on first use into a cache directory
  outside the repository, so it is not part of `npm run verify`. CI runs it in the
  `validate` workflow after `verify`, with the schema from a cache of the workflow; a
  document that is not schema-valid fails the run, also when the schema of
  another release could not be downloaded (exit code 1; 3 only says that a
  schema was missing and everything else is valid).

- `npm run check:fhir-hl7` validates the same files with the
  [HL7 FHIR validator](https://confluence.hl7.org/display/FHIR/Using+the+FHIR+Validator):
  the golden files of R4, R4B and R5 each as their release, and as R4 the
  ConceptMaps in the example diagrams and the published StructureDefinitions and
  CodeSystem. It needs Java. On first use it downloads the release of the
  validator that `tools/lib/hl7-validator.mjs` pins (200 MB, run only with the
  pinned SHA-256) and the validator downloads its FHIR packages, both into a
  cache directory outside the repository, so it is not part of `npm run verify`.
  CI runs it in the `validate` workflow, after the check against the schema. An error of the validator fails the run; warnings are listed.

Schema-valid is not the same as valid FHIR: the schema does not check
invariants, terminology bindings, profiles or extension definitions. The HL7
validator checks the invariants of the specification, the extensions against
their definitions and the codes of the value sets that a FHIR package contains.

What the check with the HL7 validator does not say:

- It runs without a terminology server (`-tx n/a`), so that the result does not
  depend on a server. Codes of code systems that no loaded package contains,
  such as those of a terminology annotation, are not checked.
- The validator gets the resources this project publishes, and no other
  package. A profile that a mapping names is not loaded; the validator notes
  that it could not find the definition.
- Two errors are accepted, both in a `ConceptMap`, which always has the form of
  R4 ([ADR-0009](adr/0009-store-mappings-as-conceptmap.md)): the validator for
  R4 knows neither the URI of the property `role`
  (`http://hl7.org/fhir/conceptmap-properties#relationshipRefinement`, defined
  in R5) nor the code system of the resource types of R5
  (`http://hl7.org/fhir/fhir-types`), the target of a mapping for R5. The list
  with the reasons is `ACCEPTED_FINDINGS` in `tools/lib/hl7-validator.mjs`; the
  check fails when an entry no longer occurs.
- The warnings that remain: a resource without narrative (the export writes
  none), a `code` without system in a `DataRequirement` code filter whose path
  is a `code` element, a reference `#<id>` to a terminology annotation that is
  not in the `ConceptMap`, and for R5 the media type of an expression, which
  cannot be checked without a terminology server.

Validate your own export with your profiles and your terminology server before
relying on it:

```bash
npm run check:fhir-hl7 -- --release r4 path/to/export.xml
```

## Loading an export into a FHIR server

The export writes files; it does not talk to a server. What a server does with
them was tried with [HAPI FHIR](https://hapifhir.io/) 8.12.0
(`hapiproject/hapi:v8.12.0-2`, default configuration, one container each for
R4, R4B and R5) and the golden files in `examples/export/`, on 2026-12-24:

| Question | Result |
|---|---|
| Does the server take the `Bundle` as it is? | Not at its base URL: the type is `collection`, and a server processes only a `transaction` or a `batch` there (HAPI: HTTP 400, `HAPI-0527`). `POST [base]/Bundle` stores the whole `Bundle` as one resource; the `PlanDefinition` in it is then not found by a search |
| Does it take the resources? | Yes, each with `PUT [base]/<type>/<id>`, which keeps the id of the export. Or in one request: the same `Bundle` with the type `transaction` and in every entry a `request` with the method `PUT` and the URL `<type>/<id>` |
| Does it keep the extensions? | Yes. Every `PlanDefinition` and `ActivityDefinition` of R4, R4B and R5 came back with every element and every extension, in the same order. The server adds `meta` |
| Does it accept canonical URLs it cannot resolve? | Yes: the `url` of the resources, the `definitionCanonical` of an action and the profiles are stored as they are |
| Is a resource found by its `url`? | Yes, also the `ActivityDefinition`s by `identifier` |
| Is the `ConceptMap` kept and found? | By a server for R4 or R4B: yes, unchanged, and found by `url`, by `source-code` (the BPMN element type, for example `bpmn:UserTask`), `target-code` (the resource type), `source-system` and `target-system`; `ConceptMap/$translate` answers with the mapped types. The id of a BPMN element is in an extension and cannot be searched |
| And by a server for R5? | **No.** The map has the form of R4 ([ADR-0009](adr/0009-store-mappings-as-conceptmap.md)). The server for R5 answered with HTTP 201 and stored it without `targetVersion`, `equivalence` and `product`, which R5 does not have: the relationship and the element mappings were lost without a message. Load the `ConceptMap` only into a server for R4 or R4B |

Three things to know before loading:

- An id of the export is unique in one diagram, not on a server. Two diagrams
  whose process has the same id (`Process_1`) both write
  `PlanDefinition/Process-1`, and the second `PUT` replaces the first. Give the
  processes ids of their own, or let the server assign ids (`POST`) and refer
  to the resources by their canonical `url`.
- The server did not validate what it stored. Whether it accepts a resource
  says nothing about [validity](#xml-and-validation).
- Other servers, and HAPI FHIR with validation of requests switched on, were
  not tried.

To repeat it, start a server that holds nothing of value and run the smoke test
against it. **It writes to the server** and deletes nothing:

```bash
docker run --rm -p 127.0.0.1:8080:8080 -e hapi.fhir.fhir_version=R4 hapiproject/hapi:v8.12.0-2
npm run fhir:server -- http://localhost:8080/fhir                 # one PUT per resource
npm run fhir:server -- http://localhost:8080/fhir --transaction   # one transaction per Bundle
npm run fhir:server -- http://localhost:8080/fhir path/to/export.xml
```

`tools/fhir-server-smoke.mjs` reads the FHIR version from the server and takes
the golden files of that version (`R4B` or `R5` as `hapi.fhir.fhir_version` for
the other two). It stores each resource, reads it back, compares every element
and attribute with what was sent, and searches for it. It exits with 1 when a
resource was refused, came back changed or was not found. It is not part of
`npm run verify` and does not run in CI: it needs a running server.
