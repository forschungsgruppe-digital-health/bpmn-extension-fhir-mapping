# ADR-0009: Store the mappings as a FHIR ConceptMap

- **Status:** accepted
- **Date:** 2026-12-23
- **Deciders:** maintainer (decision of 2026-12-23)
- **Related:** replaces the mapping types of
  [ADR-0002](0002-namespace-prefix-and-moddle-shape.md) and the part of
  [ADR-0004](0004-structuremap-fml-not-core-conceptmap-optional.md) on the
  `ConceptMap`; [ADR-0008](0008-several-fhir-versions-at-once.md)

## Context

The mappings of a BPMN element were stored in elements of our own
(`fm:mappings`, `fm:mapping`, …). In addition, an experimental export turned them
into a FHIR `ConceptMap`. That were two forms of the same statement, with two
implementations to keep in step, and a file format only this extension could read.

FHIR has a resource for this statement: a `ConceptMap` relates concepts of one
system to concepts of another. What it lacked in R4 exists as an official
extension: HL7 publishes the elements of the R5 `ConceptMap` for use in R4.

## Decision

1. **The mappings of a BPMN element are stored as one FHIR `ConceptMap`** in its
   `bpmn:extensionElements`, as FHIR XML in the namespace `http://hl7.org/fhir`.
   The export writes the same form with the same code.
2. **The form is FHIR R4 (4.0.1), the target can be any FHIR version.** The version
   a mapping points to is the `targetVersion` of its group. What R4 cannot say is
   said with extensions that HL7 publishes for that; no extension of our own is
   needed.
3. **A mapping has the role `input` or `output`, and only at activities and
   events.** At a data object the arrow gives the direction, a gateway only reads.
   The roles `performs`, `creates`, `updates`, `reads` and `subject` are gone: they
   added nothing the export or a reader could use.
4. **The namespace `fm:` stays, with one type:** `fm:GeneratedComment`, the marker of
   generated comments. URI and prefix do not change. `fm:Mappings`, `fm:Mapping`,
   `fm:FhirExtension` and `fm:ElementMapping` are removed. ADR-0002 asks for a new
   namespace version and a migration path in such a case. There was no release with
   these types, so there is neither. Files with `fm:mappings` are not read;
   bpmn-moddle reports the elements as unknown when it loads such a file.

### The form

```xml
<bpmn:userTask id="Task_1" name="Measure blood pressure">
  <bpmn:extensionElements>
    <ConceptMap xmlns="http://hl7.org/fhir">
      <!-- one extension ConceptMap.property per property used below -->
      <status value="draft" />
      <group>
        <source value="https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types" />
        <target value="http://hl7.org/fhir/resource-types" />
        <targetVersion value="4.0.1" />
        <element>
          <code value="bpmn:UserTask" />
          <target id="fm-map-1">
            <!-- role, label and package as extension target.property -->
            <code value="Observation" />
            <equivalence value="relatedto" />
            <product>
              <property value="Observation.status" />
              <value value="final" />
            </product>
          </target>
        </element>
      </group>
    </ConceptMap>
  </bpmn:extensionElements>
</bpmn:userTask>
```

| Statement | Place in the `ConceptMap` |
|---|---|
| BPMN element | `group.element.code`: its type, in the code system of the group (`group.source`) |
| FHIR version of the target | `group.targetVersion`; left out when the mapping states none. A group is for one version. There can be several groups for the same one, because the order of the mappings is kept |
| Code system of the target | `group.target`: `…/resource-types` up to R4B, `…/fhir-types` since R5 |
| Mapping | `group.element.target`; its id is `target.id` |
| Resource type | `target.code` |
| Kind of relation | `target.equivalence`, always `relatedto`: a step or a document of a process is not equivalent to a resource type |
| Profile | `product` with the property `<Type>.meta.profile`, once at most |
| FHIR extension the target uses | `product` with the property `<Type>.extension.url`; its label is `display` |
| Element of the target | `product`: `property` is the path, `value` the value, `system` its code system. The path is a URI in FHIR R4: no spaces, square brackets or bare `%`, and a colon only before the name of a slice. So it cannot have an index (`name[0]`) or a URL (`extension('https://…')`) |
| Data type of the value | `.ofType(<type>)` at the end of the path, as in FHIRPath. Only for elements with a choice of types; `[x]` is never written |
| Value from a terminology annotation | extension `elementSource` on `product.value`: `#<id of the mt:Annotation>` on the same BPMN element |
| Element without a value | extension `data-absent-reason` with `unknown` on `product.value`, which FHIR requires |
| Role, label, package | extension `ConceptMap.group.element.target.property` (R5 element for R4) with the codes `role`, `label`, `package` and, for the package of a FHIR extension, `extension-package`. The role is `in` or `out` of `http://hl7.org/fhir/operation-parameter-use`; a package is written `name#version`. A target has `role`, `label` and `package` once at most |
| Declaration of these properties | extension `ConceptMap.property` (R5 element for R4), only for those that are used |

### Rules for software that reads or writes it

- **A `ConceptMap` belongs to this extension when a group has the code system of the
  BPMN element types as source.** Every other `ConceptMap` is foreign data and is
  left alone.
- **What this extension does not write stays.** Editing a mapping keeps other
  extensions, comments, `dependsOn`, another `equivalence` and the head of the
  resource. It also keeps what an edit does not change when this extension would
  write it differently, such as a path with `[x]` or a role of another code system;
  the lint plugin reports it.
- **The FHIR XML is read as generic elements.** The package registers no moddle
  descriptor for the FHIR namespace, and an application must not register one
  either: bpmn-moddle would drop what such a descriptor does not declare.
- Edits go through `addMapping()`, `updateMapping()` and `removeMapping()`; each
  replaces the `ConceptMap` by a changed copy in one undo step.
- bpmn-js does not copy generic elements when an element is copied, pasted or
  changed into another type. The module `FhirMappingCopyModule` does it; the
  modules for the panel and the diagram include it. On the clipboard the
  `ConceptMap` is plain data beside the BPMN element, because an application that
  passes the clipboard on as JSON, for example to another browser window, can
  create elements only by a type with a descriptor. Tested with
  bpmn-js-native-copy-paste 0.3.0, which does this
  (`extension/test/browser/native-copy-paste.browser.test.js`).

## Consequences

- Any FHIR tool can read the mapping. The FHIR XML Schema and the HL7 validator
  check its form; the lint plugin checks what they cannot know.
- One implementation writes the file and the export. The exported `ConceptMap`
  collects the mappings of all elements and all FHIR versions, names each BPMN
  element by its id, and writes out the codes of terminology annotations.
- The XML is longer: about 60 lines for one mapping where there were 3. It is written and
  read by software; people see the mappings in the panel, in the badge and in the
  comments.
- The generated XML Schema covers only the `fm:` marker. The structure of the
  mapping is that of FHIR.
- The kind of a mapping (`resource` or `profile`) is no longer stored: a mapping
  with a profile is one for a profile.
- The HL7 validator reports the code system of the BPMN element types as unknown
  (a warning) unless it is given the resource.
- **Type names of R4B:** a validator for R4 does not know resource types that were
  added in R4B. The map states the version, but the validator does not evaluate it.
- **Limit of moddle-xml:** when a document declares the FHIR namespace several times
  with different prefixes on elements (for example our `ConceptMap` and a
  `<f:Questionnaire xmlns:f="http://hl7.org/fhir">` of another tool), saving fails
  with "no namespace uri given for prefix". This happens without this extension as
  well. Declaring the prefix on `bpmn:definitions` avoids it.
- **Limit of bpmn-moddle:** it does not keep the order of text and elements that are
  mixed, such as a narrative (`text`) of another tool with `<p>Task <b>A</b> starts</p>`:
  after saving, the text comes first and the elements follow. This happens without this
  extension as well; `check:roundtrip` reports such a file. This extension writes no
  narrative.

## Alternatives considered

- **Keep `fm:mappings` and export a `ConceptMap`.** Shorter XML, but two forms and two
  implementations.
- **The form of FHIR R5.** It needs fewer extensions, but R4 is what is in use, and a
  validator for R4 rejects it. R4 with the extensions says the same.
- **A `StructureMap` or the FHIR Mapping Language.** They transform instances of one
  structure into another. A BPMN element has no instance data to transform
  (ADR-0004).
- **Extensions of our own for role, package and annotation.** Not needed: published
  ones cover them.
- **A typed moddle descriptor for `ConceptMap`.** Convenient to program against, but it
  would lose foreign FHIR content in the same file.
