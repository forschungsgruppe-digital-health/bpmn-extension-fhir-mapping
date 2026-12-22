---
title: XML schema and framework-independent use
description: The XML contract for FHIR mapping annotations — moddle descriptor, generated XSD — and how to use it outside bpmn-js.
---

The properties panel is specific to bpmn-js. The serialized format is not: any BPMN or XML
tool can read and write the `fm:` elements described here.

The authoritative generated contract is the [namespace v1 reference](/ns/fhir-mapping/v1/).
It publishes the moddle descriptor and the XML Schema. This page explains how to use them.

:::note[Format decision]
The format is specified in
[ADR-0002](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0002-namespace-prefix-and-moddle-shape.md),
which is accepted. An incompatible change needs a new namespace version and a migration path.
:::

## Namespace

```xml
<bpmn:definitions
  xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:fm="https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1"
  targetNamespace="https://example.invalid/bpmn/process">
```

`fm` is the conventional prefix. The namespace URI, not the prefix spelling, identifies the
format. `/v1` is the major version of the XML contract and is independent of the package
version.

## Content model

Mapping data is stored below a BPMN element's `bpmn:extensionElements`:

```text
fm:mappings                (at most one per BPMN element)
└── fm:mapping             (0..n)  one mapping target
    ├── fm:fhirExtension   (0..n)  a FHIR extension that applies to the target
    └── fm:elementMapping  (0..n)  a statement about one element of the target
```

All scalars are XML attributes; child elements are used only for repetition. No element has
text content.

| Element | Attributes | Meaning |
| --- | --- | --- |
| `fm:mapping` | `id`, `resourceType`, `profile`, `kind`, `fhirVersion`, `packageName`, `packageVersion`, `label`, `role` | One mapping target: a FHIR resource type, a profile (canonical URL), or both |
| `fm:fhirExtension` | `url`, `label`, `packageName`, `packageVersion` | A FHIR extension on the target, including cross-version extensions |
| `fm:elementMapping` | `path`, `value`, `valueType`, `annotationRef` | A fixed value for a FHIR element path, or a reference to an `mt:annotation` on the same BPMN element |
| `fm:generatedComment` | — | Empty marker in the `extensionElements` of a generated `bpmn:TextAnnotation`; see [Diagram](/diagram/#generated-comments) |

`role` is optional and says how the BPMN element relates to the resource: `input`, `output`,
`performs`, `creates`, `updates`, `reads` or `subject`. The XML format takes any text; the lint
rule [`mapping-role-known`](/getting-started/#check-a-diagram) reports other values.

A BPMN element can be mapped for several FHIR versions: it then has one `fm:mapping` per
version, each with its own `id`, `fhirVersion`, `packageName` and `packageVersion`.

## Moddle descriptor and XML Schema

The moddle descriptor `extension/src/moddle/fhir-mapping.json` is the **source of truth**.
The XML Schema `schema/fhir-mapping.xsd` is generated from it, and a drift guard fails the
build when the two disagree:

```bash
npm run xsd:gen         # regenerate after changing the descriptor
npm run xsd:gen:check   # fail if the committed XSD is stale
npm run xsd:ext         # validate the example diagrams against BPMN20.xsd + this schema
```

Both files are published under the namespace URI:

- `…/ns/fhir-mapping/v1/fhir-mapping.json`
- `…/ns/fhir-mapping/v1/fhir-mapping.xsd`

## What the schema checks, and what it does not

The schema describes **structure only**: which elements and attributes exist and how they
nest. Every attribute is optional in the schema. Rules such as "a mapping needs an id and a
target" are checked by the bpmnlint rules listed under
[Getting started](/getting-started/#check-a-diagram).

`BPMN20.xsd` declares `bpmn:extensionElements` with lax processing, so a validator checks
`fm:` content only when it has been given this schema as well. To validate a diagram against
both, import both schemas from a small driver schema:

```xml
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <xsd:import namespace="http://www.omg.org/spec/BPMN/20100524/MODEL"
              schemaLocation="BPMN20.xsd" />
  <xsd:import namespace="https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1"
              schemaLocation="fhir-mapping.xsd" />
</xsd:schema>
```

:::note
"Valid against the XSD" does not mean "a valid FHIR mapping". Structure is the schema's job,
semantics the lint plugin's.
:::

## Use with bpmn-moddle, without bpmn-js

```js
import { BpmnModdle } from 'bpmn-moddle';
import fhirMappingModdle from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle' with { type: 'json' };

const moddle = new BpmnModdle({ fm: fhirMappingModdle });
const { rootElement } = await moddle.fromXML(xml);
```

## Use from other tools

A tool that does not know the namespace only has to **preserve unknown extension elements**
on load and save, which BPMN 2.0 requires of `extensionElements`. To read mappings, select
`fm:mapping` elements below an element's `bpmn:extensionElements` by namespace URI.

## Versioning

Adding an optional type or attribute is backwards compatible and keeps `/v1`. Renaming or
removing one, or changing the URI or prefix, breaks existing diagrams; it requires a
maintainer decision, a new namespace version and a migration path.
