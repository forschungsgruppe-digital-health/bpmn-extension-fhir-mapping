# Concepts — what a BPMN extension is and how the pieces fit together

A primer for anyone new to the [bpmn.io](https://bpmn.io) stack. If you already
know bpmn-js and bpmn-moddle, the root [`README.md`](../README.md) is enough —
start there. This page fills in the background the README assumes. Terms are
defined in the [glossary](arc42/12_glossary.md).

---

## 1. Why extensions exist

[BPMN 2.0](https://www.omg.org/spec/BPMN/2.0.2/) is an OMG standard with a fixed
vocabulary: tasks, events, gateways, sequence flows, lanes, and so on. That
vocabulary is deliberately closed — a `bpmn:task` means the same thing
everywhere, which is what makes diagrams portable between tools.

But real projects need to attach data the standard never anticipated: a review
status, a clinical code, a cost estimate, or — in this repository — the FHIR
resource a task maps to. BPMN 2.0 plans for exactly
this with an **extension mechanism**. Every BPMN element can carry a
`<bpmn:extensionElements>` container, and inside it you may place **any
well-formed XML in a namespace other than BPMN's own**. This is a task that is
mapped to the FHIR resource `Observation`, from
[`examples/valid/minimal-valid.bpmn`](../examples/valid/minimal-valid.bpmn):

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

[Section 3](#3-what-is-stored-a-fhir-conceptmap) explains the content.

Two rules make this safe:

- **The data has a namespace of its own**, never `bpmn:`. It can be a namespace the
  extension defines (here `fm:`, for the marker of generated comments) or one of a
  standard it uses (here FHIR, for the mappings). A tool that does not know the
  extension ignores the content, and the rest of the diagram still works.
- **The standard XSD does not check the data.** The interchange schema of BPMN
  accepts anything from a foreign namespace in the container:

  ```xml
  <!-- BPMN 2.0 Semantic.xsd -->
  <xsd:complexType name="tExtensionElements">
    <xsd:sequence>
      <xsd:any namespace="##other" processContents="lax"
               minOccurs="0" maxOccurs="unbounded"/>
    </xsd:sequence>
  </xsd:complexType>
  ```

  `##other` means "any namespace except BPMN's own". `processContents="lax"`
  means "validate against a schema only if the processor already has one,
  otherwise accept without error". A stock BPMN validator therefore never
  rejects, and never checks, extension content, and no XSD is required for an
  extension. The rest of this page calls this "lax".

A "BPMN extension" in the bpmn.io sense is therefore the bundle of artifacts
that **define, validate, and (optionally) edit** that namespaced data.

The OMG specification plans for this in its *Extensibility* section (8.2.3). A
conformant tool *may ignore* any extension, and an extension *must not
contradict the semantics of any BPMN element*: it may add data, never redefine
the standard. The OMG publishes the XSDs but no conformance test suite for
extension content. Establishing that the data is correct is the job of the
extension. Here the **moddle round-trip** and the **bpmnlint plugin** do it, as
Section 4 describes.

---

## 2. The bpmn.io toolchain — who does what

The bpmn.io project is a family of small, composable libraries:

| Library | Layer | Role | Where it appears in this repo |
|---------|-------|------|-------------------------------|
| **[diagram-js](https://github.com/bpmn-io/diagram-js)** | foundation | Generic diagram rendering & interaction engine (shapes, canvas, events). BPMN-agnostic. | Installed with bpmn-js; relevant for the editor behaviour in `extension/src/`. |
| **[bpmn-js](https://github.com/bpmn-io/bpmn-js)** | editor/viewer | The BPMN modeler/viewer built on diagram-js. Renders a `.bpmn` file as an editable diagram. | A `peerDependency`; the modules in `extension/src/` plug into it via `additionalModules`. |
| **[moddle](https://github.com/bpmn-io/moddle)** | meta-model | A library for describing a data model in JSON and mapping it to/from objects. The generic engine. | Indirect — the engine underneath bpmn-moddle. |
| **[bpmn-moddle](https://github.com/bpmn-io/bpmn-moddle)** | meta-model (BPMN) | moddle pre-loaded with the BPMN 2.0 model. Reads BPMN XML into JS objects (`fromXML`) and writes them back (`toXML`). Accepts **extra descriptors** for further namespaces; XML of a namespace without a descriptor becomes generic elements. | `tools/moddle-roundtrip.mjs` registers the descriptor and round-trips every example. |
| **[bpmnlint](https://github.com/bpmn-io/bpmnlint)** | linter | Rule engine that walks the parsed model and reports violations. Ships `recommended` rules; accepts custom **plugins** and **moddleExtensions**. | `extension/lint/bpmnlint-plugin-fhir-mapping/` + `.bpmnlintrc`. |
| **[properties-panel](https://github.com/bpmn-io/properties-panel)** + **[bpmn-js-properties-panel](https://github.com/bpmn-io/bpmn-js-properties-panel)** | editor UI | The properties-panel framework (form entries) and its bpmn-js integration — where the form controls for the mappings live. | Peer deps; the properties-panel module under `extension/src/properties-panel/` builds on them. |

The key idea: **bpmn-moddle is the read/write layer, bpmn-js is the UI layer, and
bpmnlint is the rules layer.** An extension can add to each of them.

---

## 3. What is stored: a FHIR ConceptMap

**For readers who know BPMN.** FHIR is the HL7 standard for exchanging health data.
Its building blocks are *resources*: an `Observation` is a measurement or finding, a
`ServiceRequest` an order. A *profile* narrows a resource type for a use case, for
example "an `Observation` for a laboratory result in this project". This extension
records which resource type or profile a BPMN element is about.

**For readers who know FHIR.** A BPMN element is a step, an event or a document in a
process model. It describes what happens in general, not what happened to one
patient. A mapping therefore names definitions and never holds patient data.

A `ConceptMap` is FHIR's own way to say "this concept of one system relates to that
concept of another". Here the first concept is the type of the BPMN element, for
example `bpmn:UserTask`, and the second is the FHIR resource type:

| You want to say | In the panel and the API | In the `ConceptMap` |
|---|---|---|
| This step is about an `Observation` | `resourceType` | `target.code` |
| … of this profile | `profile` | a `product` with the property `Observation.meta.profile` |
| … in FHIR R4 | `fhirVersion` | `group.targetVersion` |
| The step creates it | `role: 'output'` | a property `role` of the target |
| Its status is `final` | an element statement | a `product` with the property `Observation.status` |

Each BPMN element has its own `ConceptMap`, inside the element. A mapping for another
FHIR version is another group in the same `ConceptMap`.

FHIR content stays readable for FHIR tools this way, and nobody has to learn a format
of ours. The price is length: a full mapping is about 60 lines of XML. It is written by the
editor, not by hand. The complete form and the reasons are in
[ADR-0009](adr/0009-store-mappings-as-conceptmap.md).

---

## 4. Two schemas, two scopes — XSD vs. the moddle descriptor

The **BPMN20.xsd** and the **moddle descriptor** are both "schemas", but they
cover *different parts of the file*:

- **`BPMN20.xsd`** is the official XML Schema for the BPMN **core** — `bpmn:`
  elements only. This repository runs it via `xmllint` (`npm run check:xsd`) to
  prove that the example diagrams are structurally valid BPMN. Because the
  container is lax (Section 1), it stops at the boundary of `extensionElements`.
- **The moddle descriptor** (`extension/src/moddle/fhir-mapping.json`) is
  effectively *the schema for the data in the extension's own namespace*. It
  declares the namespace, the prefix and the typed shape of each element.
  bpmn-moddle uses it to parse and serialise the data; bpmnlint uses it to
  recognise the types.

In this repository the descriptor holds a single type, the marker
`fm:GeneratedComment`. The mappings are in the FHIR namespace, for which there is
**no descriptor, on purpose**. bpmn-moddle keeps XML of an unknown namespace
as generic elements. With a descriptor it would drop everything the
descriptor does not declare, for example FHIR content of another tool. The shape of a
`ConceptMap` is defined by FHIR and its XML Schema.

> **XSD ⇒ "is the BPMN core well-formed?" · moddle descriptor ⇒ "is the data of
> the own namespace well-shaped?"** Neither one validates the other's territory.
> "XSD passed" never means "the extension is valid."

Constraints that neither of them can express, such as "every mapping **must**
have an id and a target", go in the **bpmnlint plugin**. It also checks that the
`ConceptMap` has the form this extension reads.

### The generated extension XSD

An extension needs no XSD (Section 1). One is useful for consumers that validate
BPMN with XML Schema tools and do not run the bpmn.io stack. `npm run xsd:gen`
**derives** it from the moddle descriptor into `schema/fhir-mapping.xsd`, so the
two cannot diverge; the gate fails on drift. `npm run xsd:ext` validates the
examples against `BPMN20.xsd` **and** the generated XSD together, through a small
driver schema that imports both. The runner also feeds a malformed element and
fails if it is accepted, because a lax container is checked only when the
validator holds the schema. The XSD covers **structure only**, and only that of
the `fm:` namespace — the rules for the mappings stay in the lint plugin.

### Changing the data format later

Once a version is published, some changes of the format lose data in older
installations or change what a stored file means. The rules are in
[Changing the data format](changing-the-format.md).

---

## 5. How it all fits together at runtime

When a `.bpmn` file is loaded, edited, and saved, the data flows like this — and
each validation tool inspects a different stage:

```mermaid
flowchart LR
  XML[".bpmn file<br/>XML on disk"]
  OBJ["In-memory model<br/>JS objects"]
  UI["bpmn-js<br/>editor / viewer"]

  XML -->|"fromXML — descriptor registered"| OBJ
  OBJ -->|"toXML"| XML
  OBJ <-->|"render / edit"| UI

  XSD["xmllint + BPMN20.xsd"] -. "checks core structure" .-> XML
  RT["round-trip tool"] -. "checks the data parses + serialises" .-> OBJ
  LINT["bpmnlint + the plugin"] -. "checks the semantics of the data" .-> OBJ
```

- **bpmn-moddle** turns XML into objects and back. Elements of the `fm:` namespace
  become typed objects, the `ConceptMap` becomes generic elements. Both survive the
  trip. The **round-trip tool** asserts exactly this.
- **bpmn-js** (optional) lets a human render and edit those objects. The
  modules in `extension/src/` decide how the mappings are shown and changed.
- **bpmnlint** runs the rules of the plugin over the parsed objects to enforce
  semantics.
- **xmllint + BPMN20.xsd** independently confirm the surrounding BPMN core is
  standard-conformant.

The deterministic tools — not any reading of the diagram — make the pass/fail
call. [The quality gate](../CONTRIBUTING.md#the-quality-gate) lists the commands.

### Wiring it into a modeler — `moddleExtensions` vs `additionalModules`

A consumer plugs the extension into a bpmn-js `Modeler` (or `Viewer`) through
two separate slots:

- **`moddleExtensions: { fm: <descriptor> }`** — the **data layer**. Registers
  the moddle descriptor so bpmn-moddle knows the types of the `fm:` namespace. It
  is needed to create and recognise generated comments. Do not register a
  descriptor for the FHIR namespace.
- **`additionalModules: [ <module> ]`** — the **behaviour and UI layer**. Injects
  bpmn-js modules from `extension/src/` (the properties-panel group, the
  generated-comment module, …). One call, `createDefaultFhirMappingModule()` from
  the `…/modeler` entry point, returns all of them together with the default FHIR
  catalog. An application that uses neither the panel nor the diagram module still
  needs `FhirMappingCopyModule`: without it bpmn-js drops the mappings when a user
  copies an element or changes its type.

The [`demo/`](../demo/) playground is a runnable instance of the diagram above: it
constructs a `Modeler` with **both** slots wired to the real `extension/`
artifacts, and adds the FHIR export.

---

## 6. Glossary

The terms of this page and of the architecture are defined in one place, the
[glossary](arc42/12_glossary.md).

---

## 7. Further reading

**Building a bpmn.io extension — the canonical examples:**

- [bpmn-js-examples](https://github.com/bpmn-io/bpmn-js-examples) — the official
  example collection. The ones that map directly onto this repository:
  - [custom-meta-model](https://github.com/bpmn-io/bpmn-js-examples/tree/main/custom-meta-model) — defining a moddle model extension (the descriptor side).
  - [properties-panel-extension](https://github.com/bpmn-io/bpmn-js-examples/tree/main/properties-panel-extension) — adding a custom properties-panel group (the pattern the properties-panel module follows).
  - [custom-elements](https://github.com/bpmn-io/bpmn-js-examples/tree/main/custom-elements) and [custom-modeling-rules](https://github.com/bpmn-io/bpmn-js-examples/tree/main/custom-modeling-rules) — custom rendering and modeling rules for `extension/src/`.
- [bpmnlint-plugin-example](https://github.com/bpmn-io/bpmnlint-plugin-example) — how to define, test, and consume custom lint rules (scaffold one with `npm init bpmnlint-plugin`).

**The libraries (APIs & sources):**

- [bpmn-js](https://github.com/bpmn-io/bpmn-js) · [diagram-js](https://github.com/bpmn-io/diagram-js) · [bpmn-moddle](https://github.com/bpmn-io/bpmn-moddle) · [moddle](https://github.com/bpmn-io/moddle)
- [@bpmn-io/properties-panel](https://github.com/bpmn-io/properties-panel) · [bpmn-js-properties-panel](https://github.com/bpmn-io/bpmn-js-properties-panel) · [bpmnlint](https://github.com/bpmn-io/bpmnlint)

**The standard:**

- [BPMN 2.0.2 specification (OMG)](https://www.omg.org/spec/BPMN/2.0.2/) — the extensibility mechanism is §8.2.3 (see [Section 1](#1-why-extensions-exist)).

---

Next: the root [`README.md`](../README.md) for the quick start and
[`CONTRIBUTING.md`](../CONTRIBUTING.md) for the workflow.
