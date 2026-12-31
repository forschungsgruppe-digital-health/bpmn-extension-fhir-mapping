---
title: Use with bpmn-extension-medical-terminology
description: How FHIR mappings and mt terminology annotations coexist on one BPMN element, and how a FHIR target is qualified with a code.
---

This extension is designed to be used together with
[bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
(`mt:` namespace). The two packages are independent: **neither depends on the other**, and a
diagram that contains the data of both loads in a tool that knows only one of them.

To edit such a diagram, register both descriptors and at least `FhirMappingCopyModule`, also in
an editor that shows only one of the two groups. Without the module, the mappings and every
extension element that bpmn-js has no descriptor for are lost when an element is copied and, in
most editors, also when its type is changed. The module keeps them, the `mt:` data included where its descriptor is missing.

For diagrams with the data of Camunda 7 or Camunda 8, see
[Use with Camunda Modeler](/camunda-modeler/).

## Why combine them

A resource type alone is often too coarse. "This task yields an `Observation`" says little;
"an `Observation` whose code is this concept" or "a `DocumentReference` of this document
type" says what a consumer needs. The terminology extension supplies the coded concept; this
extension says which element of the FHIR target the concept binds.

## How the two fit together

Both extensions store their data side by side in the same `bpmn:extensionElements`. A
statement about an element of the FHIR target points at an `mt:annotation` **on the same BPMN
element** by its id. This is the example, shortened:

```xml
<bpmn:task id="Task_1" name="Measure synthetic vital sign">
  <bpmn:extensionElements>
    <mt:annotations>
      <mt:annotation id="mt-ann-1" text="Synthetic vital sign">
        <mt:coding system="https://example.invalid/fhir/CodeSystem/synthetic-codes"
                   code="SYN-001" display="Synthetic vital sign" />
      </mt:annotation>
    </mt:annotations>
    <ConceptMap xmlns="http://hl7.org/fhir">
      <!-- left out: status, and source, target and targetVersion of the group -->
      <group>
        <element>
          <code value="bpmn:Task" />
          <target id="fm-map-1">
            <!-- left out: role, label and package -->
            <code value="Observation" />
            <equivalence value="relatedto" />
            <product>
              <property value="Observation.code" />
              <value>
                <extension url="http://hl7.org/fhir/StructureDefinition/elementSource">
                  <valueUri value="#mt-ann-1" />
                </extension>
              </value>
            </product>
          </target>
        </element>
      </group>
    </ConceptMap>
  </bpmn:extensionElements>
</bpmn:task>
```

In code this is `{ path: 'Observation.code', annotationRef: 'mt-ann-1' }`. The full diagram is
[`examples/valid/terminology-and-fhir-mapping.bpmn`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/examples/valid/terminology-and-fhir-mapping.bpmn)
in the repository. All codes in it are synthetic.

## The contract

- The id of the annotation is the **only coupling** between the two formats: `annotationRef`
  in the API, `#<id>` in the FHIR extension `elementSource` in the file.
- Editing a mapping never modifies or removes foreign extension elements. The repository's
  tests and its roundtrip gate check that mappings and `mt:` data survive together.
- A reference can dangle when the `mt:annotation` is deleted later. The properties panel
  marks such a mapping, the export reports it (`annotation-not-found`), and the lint rule
  `annotation-reference-resolves` of the repository's bpmnlint plugin reports it in a file. The
  rule reads the `mt:` annotations with and without the moddle descriptor of that extension.

## Register both in bpmn-js

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  createDefaultFhirMappingModule,
  FhirMappingModdleDescriptor
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';
import {
  createDefaultTerminologyModule,
  TerminologyModdleDescriptor,
  TerminologyPropertiesPanelModule
} from '@forschungsgruppe-digital-health/bpmn-extension-medical-terminology';

// Styles of bpmn-js and the properties panel. Leave them out if your application loads them already.
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
import '@forschungsgruppe-digital-health/bpmn-extension-medical-terminology/properties-panel.css';

const modeler = new BpmnModeler({
  container: '#canvas',
  propertiesPanel: { parent: '#properties' },
  additionalModules: [
    BpmnPropertiesPanelModule,
    BpmnPropertiesProviderModule,
    TerminologyPropertiesPanelModule,
    createDefaultTerminologyModule(),
    createDefaultFhirMappingModule()
  ],
  moddleExtensions: { fm: FhirMappingModdleDescriptor, mt: TerminologyModdleDescriptor }
});

await modeler.createDiagram(); // or importXML(xml)
```

The page needs the elements `#canvas` and `#properties`; see
[Getting started](/getting-started/#one-call-setup-in-a-modeler).

bpmn-extension-medical-terminology is on npmjs.com, so far as release candidates only. npm
installs these by their tag, as in `npm install <package>@rc`; the tag `latest` is an empty
placeholder. It installs bpm-plus-diagnostics. Problems of both extensions then become findings
of that library. For its modules and for the names in other versions, see its
[documentation](https://forschungsgruppe-digital-health.github.io/bpmn-extension-medical-terminology/).

## What works together

| Feature | State |
| --- | --- |
| Mappings and `mt:` annotations on one element, round trip | available, tested |
| `annotationRef` in the data model and the programmatic API | available |
| Panel offers the element's existing `mt:` annotations for binding, and marks a dangling reference | available |
| Lint rule `annotation-reference-resolves` reports a dangling reference in a file | available |
| "FM" badge top-left, "MT" badge top-right, no overlap on shapes | available |
| Generated comments of both extensions carry their own marker and leave each other alone | available |
| Export turns a bound coding into a code filter or the `code` of an `ActivityDefinition`; `includeTerminology` writes annotations to `action.code` | available, see [FHIR export](/export/) |

### How this is verified

bpmn-extension-medical-terminology is **not installed** in this repository. The tests and the
[demo](/demo/) register a verbatim copy of its moddle descriptor and use pre-annotated,
synthetic diagrams. That checks the data format: round trip, `annotationRef`, the panel's
binding, the export. The demo does not contain the terminology editor, and the two
extensions' modules have **not been run together in one modeler** by this project's
automated checks; badge and comment coexistence rest on the documented geometry and markers
of the other extension.

## Peer dependency ranges

Both extensions are bpmn-js modules, and the host application supplies one copy of `bpmn-js`,
`bpmn-js-properties-panel` and `@bpmn-io/properties-panel` for both. Both need at least the same
versions:

| Peer dependency | Minimum |
|---|---|
| `bpmn-js` | 18.9.1 |
| `bpmn-js-properties-panel` | 5.45.0 |
| `@bpmn-io/properties-panel` | 3.35.1 |

The [version matrix](/version-matrix/) lists the peer ranges that each release declares.
`0.1.0-rc.1` still declares lower ones; use the versions above with it as well. With a later
release, npm stops with `ERESOLVE` if one of them is older.

Every pull request is tested with exactly these versions, and with newer ones: the version matrix
names those of each release in the column "Locked demo versions". Two things need more than the
minimum:

- text with enough contrast in the default theme: `@bpmn-io/properties-panel` 3.53.0 or newer, see
  [Accessibility](/properties-panel/#accessibility);
- [copying between browser windows](/schema/#copying-between-browser-windows): the package
  `bpmn-js-native-copy-paste` needs bpmn-js 18.10.0 or newer.
