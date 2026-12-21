---
title: "Diagram: badge and comments"
description: How FHIR mappings become visible in the diagram — the planned FM badge and generated BPMN comments.
---

:::caution[Planned]
The diagram module is **not implemented yet**. The `…/diagram` entry point currently exports
an empty bpmn-js module. This page describes the intended behaviour and the rules it must
follow, which are already fixed in the repository's hard rules and in
[ADR-0002](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0002-namespace-prefix-and-moddle-shape.md).
:::

Mapping data lives in `fm:mappings` and is invisible in a plain diagram. Two derived views
make it visible. Neither stores meaning: `fm:mappings` stays the single source of truth.

## "FM" badge

An element that carries at least one `fm:mapping` shows a small **FM** badge, in the same way
bpmn-extension-medical-terminology marks annotated elements with **MT**.

- The badge is an overlay. It is **not persisted**: nothing is written to the BPMN XML or to
  BPMN-DI.
- It has a global show/hide switch with a configurable default, independent of the
  generated comments.
- When both extensions are active, the two badges must not overlap.

## Generated comments

For printing and for readers without the extension, the mappings of an element can be
rendered as a BPMN text annotation connected to the element by an association.

- Every generated `bpmn:TextAnnotation` carries an empty `<fm:generatedComment/>` marker in
  its own `bpmn:extensionElements`:

  ```xml
  <bpmn:textAnnotation id="TextAnnotation_fm_1">
    <bpmn:extensionElements>
      <fm:generatedComment />
    </bpmn:extensionElements>
    <bpmn:text>FHIR: Observation (output)</bpmn:text>
  </bpmn:textAnnotation>
  ```

  The comment text shown here is illustrative; the wording is not specified yet.
- The text is derived from the `fm:` data and is never read back.
- **Hiding comments removes them completely**: the annotation, its association and their
  BPMN-DI shapes and edges. No residue stays in the XML.
- Text annotations a modeller wrote by hand carry no marker and are never touched.
- Generated comments of bpmn-extension-medical-terminology carry that extension's own
  marker (`mt:generatedComment`) and are left alone.
- Generated comments are a view. The FHIR export does not treat them as content.

Layout of a generated comment may set BPMN-DI bounds. That is layout, not meaning.
