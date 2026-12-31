---
title: XML format and framework-independent use
description: How FHIR mappings are stored in a BPMN file — a FHIR ConceptMap per element — and how to read and write them without bpmn-js.
---

The properties panel is specific to bpmn-js. The stored format is not: any BPMN, XML or
FHIR tool can read and write what this page describes.

The mappings of a BPMN element are **one FHIR `ConceptMap`** in its
`bpmn:extensionElements`. A `ConceptMap` is the FHIR resource that relates concepts of one
system to concepts of another: here the type of the BPMN element, for example `bpmn:Task`,
to a FHIR resource type.

:::note[Format decision]
The format and its reasons are in [ADR-0009](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0009-store-mappings-as-conceptmap.md),
which is accepted. The mappings use no namespace of this project; the `fm:` namespace only
holds the [marker of generated comments](#the-fm-namespace).
:::

## Content model

The smallest mapping, from
[`examples/valid/minimal-valid.bpmn`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/examples/valid/minimal-valid.bpmn):

```xml
<bpmn:task id="Task_1" name="Record synthetic observation">
  <bpmn:extensionElements>
    <ConceptMap xmlns="http://hl7.org/fhir">
      <status value="draft" />
      <group>
        <source value="https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types" />
        <target value="http://hl7.org/fhir/resource-types" />
        <element>
          <code value="bpmn:Task" />
          <target id="fm-map-1">
            <code value="Observation" />
            <equivalence value="relatedto" />
          </target>
        </element>
      </group>
    </ConceptMap>
  </bpmn:extensionElements>
</bpmn:task>
```

The `ConceptMap` always has the form of **FHIR R4**. The FHIR version a mapping points to can
be any other; it is the `targetVersion` of the group.

| Statement | Field in the API | Place in the `ConceptMap` |
| --- | --- | --- |
| BPMN element | — | `group.element.code`: its type, a code of the [published code system](/CodeSystem/bpmn-element-types/) |
| Mapping | `id` | one `target`; the id is an attribute |
| Resource type | `resourceType` | `target.code` |
| FHIR version | `fhirVersion` | `group.targetVersion`; left out when the mapping has none |
| Profile | `profile` | `product` with the property `<Type>.meta.profile`, once at most |
| FHIR extension on the target | `extensions[]` | `product` with the property `<Type>.extension.url`; the label is its `display` |
| Statement about an element of the target | `elements[]` | `product`: `property` is the path, `value` the value, `system` the code system of a coded value |
| Role, label, package | `role`, `label`, `packageName`, `packageVersion` | [properties of the target](#role-label-and-package) |

`group.target` is `http://hl7.org/fhir/resource-types` up to FHIR R4B and
`http://hl7.org/fhir/fhir-types` from R5 on. `equivalence` is always `relatedto`: a step of a
process is related to a resource type, never equivalent to it.

A `group` holds mappings for one FHIR version. There can be several groups for the same version,
because the order of the mappings is kept: read all of them. Each mapping has its own id.

### Statements about elements

```xml
<target id="fm-map-3">
  <!-- left out: role, label and package -->
  <code value="Observation" />
  <equivalence value="relatedto" />
  <product>
    <property value="Observation.status" />
    <value value="final" />
  </product>
  <product>
    <property value="Observation.basedOn" />
    <value>
      <extension url="http://hl7.org/fhir/StructureDefinition/data-absent-reason">
        <valueCode value="unknown" />
      </extension>
    </value>
  </product>
</target>
```

- A path never contains `[x]`. For an element with a choice of data types, the type is
  written as in FHIRPath: `Observation.value.ofType(Quantity)`. In the API it is `valueType`.
- A path is a URI in FHIR R4. It has no spaces, square brackets or bare `%`, and a colon only
  before the name of a slice (`Observation.component:systolic`). An index (`Patient.name[0]`) or
  a URL in the path (`extension('https://…')`) is not possible. It names an element, so it does
  not end with a dot.
- A statement without a value says so with the extension `data-absent-reason`, because FHIR
  requires a value.
- A statement can refer to a terminology annotation of the same BPMN element with the
  extension `elementSource`; see [With medical terminology](/compatibility/).

### Role, label and package

FHIR R4 has no place for these. They are written with extensions that HL7 publishes to use
elements of the R5 `ConceptMap` in R4:

```xml
<extension url="http://hl7.org/fhir/5.0/StructureDefinition/extension-ConceptMap.group.element.target.property">
  <extension url="code">
    <valueCode value="role" />
  </extension>
  <extension url="value">
    <valueCoding>
      <system value="http://hl7.org/fhir/operation-parameter-use" />
      <code value="out" />
    </valueCoding>
  </extension>
</extension>
```

| Property | Value |
| --- | --- |
| `role` | `in` (`input` in the API) when the BPMN element uses the resource, `out` (`output`) when it creates or changes it. Only at activities and events: at a data object the arrow gives the direction, and a gateway only reads |
| `label` | Text |
| `package` | FHIR package of the target, `name#version` |
| `extension-package` | The URL of a FHIR extension on the target, a space, and its package. Once per extension |

`role`, `label` and `package` occur once at most. Each property that is used is declared at the top of the `ConceptMap` with the extension
`…/extension-ConceptMap.property`. The file
[`lab-order.bpmn`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/examples/valid/lab-order.bpmn)
shows all of it.

## Read and write it with other tools

A tool that does not know the format only has to **preserve unknown extension elements** on
load and save, which BPMN 2.0 requires. A tool that reads or writes mappings follows these
rules:

- **Recognise the right `ConceptMap`.** It has a group whose `source` is
  `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types`.
  Leave every other one alone.
- **Keep what you do not know**: other extensions, comments, `dependsOn`, another
  `equivalence`. This extension does the same.
- **Change `group.element.code`** when you change the type of the BPMN element or copy the
  mappings to an element of another type.

### bpmn-js without this extension

bpmn-js keeps the mappings when a diagram is opened and saved. It **drops them when an
element is copied and pasted or changed into another type**, because it does not copy
extension elements it has no descriptor for. The module `FhirMappingCopyModule` prevents that;
see [Getting started](/getting-started/#compose-the-parts-yourself). It keeps every such
extension element, so the data of other tools at the element survives as well, unchanged.

This concerns every application that is built on bpmn-js and does not load this extension, such as
[Camunda Modeler](/camunda-modeler/).

### Copying between browser windows

bpmn-js keeps what was copied in the modeler, so it cannot be pasted into another one.
[bpmn-js-native-copy-paste](https://github.com/nikku/bpmn-js-native-copy-paste) passes it
through the clipboard of the system as JSON, to another tab, window or application. The
mappings go along, and so do the extension elements of other tools that bpmn-js has no
descriptor for:

```js
import NativeCopyPasteModule from 'bpmn-js-native-copy-paste';

const modeler = new BpmnModeler({
  additionalModules: [NativeCopyPasteModule, /* the panel module, the diagram module or FhirMappingCopyModule */],
  /* … */
});
```

- **Both modelers need `FhirMappingCopyModule`,** alone or as part of the panel or the diagram
  module. The one that copies puts the mappings on the clipboard, the one that pastes puts
  them on the new element.
- **The order of the two modules in `additionalModules` does not matter.**
- **A modeler without this extension pastes the elements without their mappings,** and shows
  no message. Nothing of the mappings is in its file.
- **A modeler without this extension copies no mappings.** Pasted into a modeler that has it,
  the elements have none.

This is tested in a browser with bpmn-js-native-copy-paste 0.3.0 and bpmn-js 18: a task with
mappings and a sub-process whose inner task has mappings, copied from one modeler to another.
The package needs bpmn-js 18.10 or later.

### bpmn-moddle, without bpmn-js

```js
import { BpmnModdle } from 'bpmn-moddle';
import { getMappings } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
import FhirMappingModdleDescriptor from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle' with { type: 'json' };

const moddle = new BpmnModdle({ fm: FhirMappingModdleDescriptor });
const { elementsById } = await moddle.fromXML(xml);
getMappings(elementsById.Task_1); // [{ id: 'fm-map-1', resourceType: 'Observation', … }]
```

:::caution[Do not register a descriptor for the FHIR namespace]
bpmn-moddle reads XML of a namespace it has no descriptor for as generic elements and writes
it back. With a descriptor for `http://hl7.org/fhir` it would drop everything the
descriptor does not declare, and `getMappings()` would find nothing.
:::

### Limits

- When a file declares the FHIR namespace on several elements with different prefixes, for
  example next to `<f:Questionnaire xmlns:f="http://hl7.org/fhir">` of another tool,
  bpmn-moddle cannot save it ("no namespace uri given for prefix"). Declare the prefix on
  `bpmn:definitions` instead.
- bpmn-moddle does not keep the order of text and elements that are mixed, such as a narrative
  of another tool with `<p>Task <b>A</b> starts</p>`. After saving, the text comes first. This
  extension writes no narrative.
- The HL7 validator warns that it does not know the code system of the BPMN element types,
  unless you give it the [published resource](/CodeSystem/bpmn-element-types/). A validator
  for R4 does not know resource types that were added in R4B. It reports as an error that it
  finds no definition for `http://hl7.org/fhir/conceptmap-properties#relationshipRefinement`,
  the URI of the property `role`, and for `http://hl7.org/fhir/fhir-types`, the target of a
  mapping for R5: both are defined in R5, and the map has the form of R4.
- Files with elements `fm:mappings`, from before this format, are not read. When the `fm:`
  descriptor is registered, bpmn-moddle reports these elements as unknown and drops them on
  save.

## The fm namespace

```xml
xmlns:fm="https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1"
```

It has one element: `fm:generatedComment`, an empty marker in the `extensionElements` of a
[generated comment](/diagram/#generated-comments). `fm` is the conventional prefix; the URI
identifies the namespace. The [namespace v1 reference](/ns/fhir-mapping/v1/) publishes the
moddle descriptor and the XML Schema that is generated from it.

## What is checked, and by what

| Check | Covers |
| --- | --- |
| bpmnlint rules, see [Getting started](/getting-started/#check-a-diagram) | The form of the `ConceptMap`, ids, targets, roles, paths and URLs |
| FHIR XML Schema, HL7 validator | The `ConceptMap` as a FHIR resource. Neither is part of this package |
| XML Schema of the `fm:` namespace | The marker of generated comments |
| `BPMN20.xsd` | The BPMN core. It accepts any content in `bpmn:extensionElements` |

"Valid against the XSD" therefore does not mean "a valid FHIR mapping".

## Versioning

The form of the `ConceptMap` and the `fm:` namespace are a data contract. Changing the form,
renaming or removing a type of the namespace, or changing its URI or prefix breaks existing
diagrams and requires a maintainer decision and a migration path. `/v1` in the namespace URI
is independent of the package version.
