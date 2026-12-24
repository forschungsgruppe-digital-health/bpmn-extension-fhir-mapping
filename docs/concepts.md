# Concepts — what a BPMN extension is and how the pieces fit together

A primer for anyone new to the [bpmn.io](https://bpmn.io) stack. If you already
know bpmn-js and bpmn-moddle, the root [`README.md`](../README.md) is enough —
start there. This page fills in the background the README assumes.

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

- **The data has a namespace of its own**, never `bpmn:`. It can be a namespace you
  define (here `fm:`, for the marker of generated comments) or one of a standard
  you use (here FHIR, for the mappings). A tool that doesn't know your extension
  simply ignores the content and the rest of the diagram still works.
- **The standard XSD does not police your data.** The schema declares
  `extensionElements` with `processContents="lax"`, which tells an XML validator
  "validate this child only if you happen to have its schema; otherwise accept
  it." So a stock BPMN validator will *never* reject — or check — your custom
  content. Establishing that your data is correct is *your* job, and that is
  what this repository automates.

A "BPMN extension" in the bpmn.io sense is therefore the bundle of artifacts
that **define, validate, and (optionally) edit** that namespaced data.

### What the OMG spec says about this

The OMG BPMN 2.0 specification builds this escape hatch in deliberately (its
*Extensibility* section, 8.2.3). Two consequences matter here.

**A formal extension model, but no required XSD.** The spec defines four
meta-model classes for describing extension data — `Extension`,
`ExtensionDefinition`, `ExtensionAttributeDefinition`, and
`ExtensionAttributeValue` — but that description is *not* an XML Schema, and the
spec does not require you to publish one. In the interchange schema the
container is declared to accept anything from a foreign namespace, **unchecked**:

```xml
<!-- BPMN 2.0 Semantic.xsd -->
<xsd:complexType name="tExtensionElements">
  <xsd:sequence>
    <xsd:any namespace="##other" processContents="lax"
             minOccurs="0" maxOccurs="unbounded"/>
  </xsd:sequence>
</xsd:complexType>
```

`tBaseElement` likewise permits `<xsd:anyAttribute namespace="##other"
processContents="lax"/>`. `##other` means "any namespace except BPMN's own";
`processContents="lax"` means "validate against a schema **only if** the
processor already has one, otherwise accept without error." So a standard BPMN
validator neither needs nor checks a schema for your extension — which is
precisely **why no XSD is required** for a custom extension.

**Conformance treats extensions as optional and non-binding.** A conformant
tool *may ignore* any extension — the `Extension` class's `mustUnderstand` flag
defaults to `false` — and an extension *must not contradict the semantics of any
BPMN element*; it may add data, never redefine the standard. The OMG publishes
the XSDs but **no normative conformance test suite or CLI** that validates
extension content: establishing that correctness is the extension author's job.
In this repository that job is done by the **moddle round-trip** and the
**bpmnlint plugin**, exactly as Section 4 describes.

---

## 2. The bpmn.io toolchain — who does what

The bpmn.io project is a family of small, composable libraries. You rarely touch
all of them, but it helps to know the layers:

| Library | Layer | Role | Where it appears in this repo |
|---------|-------|------|-------------------------------|
| **[diagram-js](https://github.com/bpmn-io/diagram-js)** | foundation | Generic diagram rendering & interaction engine (shapes, canvas, events). BPMN-agnostic. | Installed with bpmn-js; relevant for the editor behaviour in `extension/src/`. |
| **[bpmn-js](https://github.com/bpmn-io/bpmn-js)** | editor/viewer | The BPMN modeler/viewer built on diagram-js. Renders a `.bpmn` file as an editable diagram. | A `peerDependency`; your optional `extension/src/` modules plug into it via `additionalModules`. |
| **[moddle](https://github.com/bpmn-io/moddle)** | meta-model | A library for describing a data model in JSON and mapping it to/from objects. The generic engine. | Indirect — the engine underneath bpmn-moddle. |
| **[bpmn-moddle](https://github.com/bpmn-io/bpmn-moddle)** | meta-model (BPMN) | moddle pre-loaded with the BPMN 2.0 model. Reads BPMN XML into JS objects (`fromXML`) and writes them back (`toXML`). Accepts **extra descriptors** for further namespaces; XML of a namespace without a descriptor becomes generic elements. | `tools/moddle-roundtrip.mjs` registers your descriptor and round-trips every example. |
| **[bpmnlint](https://github.com/bpmn-io/bpmnlint)** | linter | Rule engine that walks the parsed model and reports violations. Ships `recommended` rules; accepts custom **plugins** and **moddleExtensions**. | `extension/lint/bpmnlint-plugin-fhir-mapping/` + `.bpmnlintrc`. |
| **[properties-panel](https://github.com/bpmn-io/properties-panel)** + **[bpmn-js-properties-panel](https://github.com/bpmn-io/bpmn-js-properties-panel)** | editor UI | The properties-panel framework (form entries) and its bpmn-js integration — where custom form controls for your data live. | Peer deps; the properties-panel module under `extension/src/properties-panel/` builds on them. |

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

The single most common point of confusion is the relationship between the
**BPMN20.xsd** and your **moddle descriptor**. They are both "schemas," but they
cover *different parts of the file*:

- **`BPMN20.xsd`** is the official XML Schema for the BPMN **core** — `bpmn:`
  elements only. This repository runs it via `xmllint` (`npm run check:xsd`) to prove
  your example diagrams are structurally valid BPMN. Because of
  `processContents="lax"`, it stops at the boundary of `extensionElements`.
- **The moddle descriptor** (`extension/src/moddle/fhir-mapping.json`) is effectively
  *the schema for the data in your own namespace*. It declares your namespace,
  prefix, and the typed shape of each custom element (which attributes, which child
  elements, which are repeatable). bpmn-moddle uses it to parse and serialise
  your data; bpmnlint uses it to recognise your types.

In this repository the descriptor holds a single type, the marker
`fm:GeneratedComment`. The mappings are in the FHIR namespace, for which there is
**no descriptor, on purpose**. bpmn-moddle keeps XML of an unknown namespace
as generic elements. With a descriptor it would drop everything the
descriptor does not declare, for example FHIR content of another tool. The shape of a
`ConceptMap` is defined by FHIR and its XML Schema.

So the two schemas are complementary, not competing:

> **XSD ⇒ "is the BPMN core well-formed?" · moddle descriptor ⇒ "is my custom
> data well-shaped?"** Neither one validates the other's territory. "XSD passed"
> never means "the extension is valid."

What about constraints neither of them can express — e.g. "every mapping **must**
have an id and a target"? Those go in the **bpmnlint plugin**. That is the whole
reason the plugin exists. Here it also checks that the `ConceptMap` has the form
this extension reads.

### Optional: an extension XSD for XSD-native consumers

You don't *need* an XSD for your extension (Section 1 explains why — `lax`). But
you can generate one, and sometimes it's worth it:

- **Worth it when** consumers validate BPMN with XML-Schema tooling (Java/.NET/
  `lxml`/`xmllint`, an ESB, a document-validation gate) and aren't running the
  bpmn.io/JS stack, or when you want a stricter structural gate than moddle's
  permissive parse (moddle tolerates typo'd attributes and wrong cardinality; an
  XSD rejects them), or simply a formal, language-agnostic contract to publish.
- **Skip it when** the consumers are all bpmn.io-based — the moddle descriptor
  plus round-trip already cover them, and a second hand-maintained schema would
  just drift.

This repository takes the safe path: `npm run xsd:gen` **derives** the XSD from
the moddle descriptor into `schema/fhir-mapping.xsd` (`tools/moddle-to-xsd.mjs`), so the descriptor stays the
single source of truth and the two cannot diverge (CI fails on drift). Then
`npm run xsd:ext` validates the examples against `BPMN20.xsd` **and** the
generated XSD together, using a small *driver schema* that imports both — the
stock `BPMN20.xsd` is never modified. Because `extensionElements` is `lax`, the
extension schema is consulted only when the validator actually holds it, so the
runner includes a self-check that deliberately feeds a malformed element and
fails if it sneaks through. Even then the XSD covers **structure only**, and only
that of the `fm:` namespace — the rules for the mappings stay in the lint plugin.

### Changing the data format later

After the first release, two versions of the extension meet each other's files.
An older installation opens a diagram from a newer one, and the other way round.
Some changes then lose data or change what a stored file means. That cannot be
repaired later, because the older versions are already in use. No release has
been published yet, so today all of this is still free.

The two parts of the format behave differently:

- **The mappings** are a FHIR `ConceptMap` without a descriptor. bpmn-moddle
  keeps every element and attribute in it, known or not. An older installation
  therefore loads and saves content that a newer one added. A change of the
  form this extension reads is still breaking
  ([ADR-0009](adr/0009-store-mappings-as-conceptmap.md)).
- **The `fm:` namespace** has a descriptor, and bpmn-moddle drops what the
  descriptor does not declare.

Measured with `extension/src/moddle/fhir-mapping.json` and bpmn-moddle 10. First,
an **older installation** loads and saves a diagram from a newer version:

| The newer version added | Warning on load | After saving |
|-------------------------|-----------------|--------------|
| an attribute on `fm:generatedComment` | `unknown attribute` | kept |
| a child element in `fm:generatedComment` | `unparsable content` | gone |
| another `fm:` element directly in `extensionElements` | `unparsable content` | gone |
| an element in a new namespace of its own, directly in `extensionElements` | none | kept, with its children |
| the same element inside `fm:generatedComment` | `unparsable content` | gone |
| an element inside the `ConceptMap` that this extension does not know | none | kept, with its children |

`npm run check:roundtrip` of the older version fails on the three rows that say
"gone", and with `--strict` on the first row as well.

Then a **newer installation** loads a diagram from an older version:

| The newer version | Effect |
|-------------------|--------|
| renamed or removed the type `GeneratedComment` | Warning `unparsable content`. The marker is gone after saving. Nothing marks the text annotation as generated any more, so hiding the comments leaves it in the diagram. |
| renamed or removed an attribute | Warning `unknown attribute`. The old attribute stays in the file, but nothing reads it. |
| changed the default of an attribute | No warning. Every element without the attribute now has the new value. |

`fm:GeneratedComment` has no attribute today; the last two rows were measured
with a trial attribute. The last row also hits values that someone set on
purpose. moddle does not write a value that equals the default, so the value is
missing after saving and the new default takes its place.

The rules that follow from this:

- **Safe for bpmn.io consumers:** add an optional attribute without a default.
  Older installations warn and keep it. Consumers that validate with the older
  `schema/fhir-mapping.xsd` must update it first.
- **Not safe:** add a child element to a type, add a type to the `fm:`
  namespace, rename or remove a type or property, or change a default. Older
  installations drop the element, or stored files change their meaning.
- **Need more structure later?** A statement about a mapping belongs in the
  `ConceptMap`, in the form FHIR gives it. Anything else goes into a new element
  with its own namespace, next to the existing ones in `extensionElements`. Do
  not nest it in an `fm:` element. It needs a descriptor of its own to be more
  than a generic element.

If none of this fits, break the format on purpose: a new namespace `uri`, by
hand and with a new ADR ([ADR-0001](adr/0001-versioning-and-release-please.md),
[ADR-0002](adr/0002-namespace-prefix-and-moddle-shape.md)).

---

## 5. How it all fits together at runtime

When a `.bpmn` file is loaded, edited, and saved, the data flows like this — and
each validation tool inspects a different stage:

```mermaid
flowchart LR
  XML[".bpmn file<br/>XML on disk"]
  OBJ["In-memory model<br/>JS objects"]
  UI["bpmn-js<br/>editor / viewer"]

  XML -->|"fromXML — your descriptor registered"| OBJ
  OBJ -->|"toXML"| XML
  OBJ <-->|"render / edit"| UI

  XSD["xmllint + BPMN20.xsd"] -. "checks core structure" .-> XML
  RT["round-trip tool"] -. "checks your data parses + serialises" .-> OBJ
  LINT["bpmnlint + your plugin"] -. "checks your data's semantics" .-> OBJ
```

- **bpmn-moddle** turns XML into objects and back. Elements of the `fm:` namespace
  become typed objects, the `ConceptMap` becomes generic elements. Both survive the
  trip. The **round-trip tool** asserts exactly this.
- **bpmn-js** (optional) lets a human render and edit those objects. Your
  `extension/src/` modules decide how your data is shown and changed.
- **bpmnlint** runs your rules over the parsed objects to enforce semantics.
- **xmllint + BPMN20.xsd** independently confirm the surrounding BPMN core is
  standard-conformant.

The deterministic tools — not any reading of the diagram — make the pass/fail
call. See [`README.md`](../README.md) for the exact commands and the CI wiring.

### Wiring it into a modeler — `moddleExtensions` vs `additionalModules`

A consumer plugs your extension into a bpmn-js `Modeler` (or `Viewer`) through
two separate slots, and the distinction *is* the mental model:

- **`moddleExtensions: { fm: <descriptor> }`** — the **data layer**. Registers
  your moddle descriptor so bpmn-moddle knows the types of your namespace. Here it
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

| Term | Meaning |
|------|---------|
| **BPMN 2.0** | The OMG Business Process Model and Notation standard; the closed core vocabulary and the XML serialisation your diagrams use. |
| **bpmn.io** | The open-source project (by Camunda) providing bpmn-js, bpmn-moddle, bpmnlint, diagram-js, and friends. |
| **diagram-js** | The generic, BPMN-agnostic diagramming engine bpmn-js is built on. |
| **bpmn-js** | The BPMN modeler/viewer — the thing that draws and edits the diagram. |
| **moddle** | A library for defining a data model in JSON and binding it to objects. |
| **bpmn-moddle** | moddle loaded with the BPMN model; reads/writes BPMN XML (`fromXML` / `toXML`) and accepts your extension descriptor. |
| **moddle descriptor** | The JSON file (`extension/src/moddle/*.json`) that declares your namespace, prefix, and typed element shapes. |
| **generic element** | What bpmn-moddle makes of XML without a descriptor: a name, attributes, text and children. It is written back, except for the order of mixed text and elements. |
| **descriptor type** | One entry in the descriptor's `types` array — a custom element (e.g. `GeneratedComment`) with its `properties`. |
| **`superClass: ["Element"]`** | Marks a descriptor type as something that can live under `extensionElements`. |
| **`isAttr` / `isMany` / `isBody`** | Property flags: XML attribute / repeatable child element / element text content. |
| **bpmnlint** | The BPMN linter; runs `recommended` plus your plugin's rules over the parsed model. |
| **lint plugin** | A package (`bpmnlint-plugin-*`) of custom rules enforcing semantics the descriptor and XSD cannot express. |
| **`extensionElements`** | The standard BPMN container under any element that holds foreign-namespace custom data. |
| **namespace / prefix / URI** | Extension data lives in an XML namespace other than BPMN's, identified by a stable URI. Here: `fm:` for the comment marker, `http://hl7.org/fhir` for the mappings. |
| **`processContents="lax"`** | The XSD setting on `extensionElements` that makes a validator skip (rather than reject) content it has no schema for — why the XSD never checks your data. |
| **round-trip** | Parsing XML to objects and serialising back; proves that nothing is lost. |
| **XSD (BPMN20.xsd)** | The official XML Schema for the BPMN core; validates `bpmn:` structure only. |
| **DI / `bpmndi` / `dc` / `di`** | Diagram Interchange — the standard namespaces that store shape positions and waypoints (the visual layout), separate from the semantic model. |
| **FHIR** | HL7 Fast Healthcare Interoperability Resources; the standard for exchanging health data. R4, R4B and R5 are its releases. |
| **resource type / profile** | A FHIR building block such as `Observation` / a definition that narrows it for a use case. The target of a mapping. |
| **`ConceptMap`** | The FHIR resource that relates concepts of one system to concepts of another; the form in which mappings are stored. |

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
