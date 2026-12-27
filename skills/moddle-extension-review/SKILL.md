---
name: moddle-extension-review
description: Review the FHIR mapping bpmn-moddle extension descriptor (extension/src/moddle/fhir-mapping.json) against bpmn.io conventions before merging. Use when adding or changing a moddle type, property, namespace, or prefix. Checks namespace separation, Element superClass, isAttr/isMany, and XSD-extension risks.
---

# Moddle extension review

Reviews the JSON moddle descriptor of the elements this extension adds to BPMN
`<extensionElements>`. The FHIR mappings are not among them: they are stored as a FHIR
`ConceptMap` of generic elements (`docs/adr/0009-store-mappings-as-conceptmap.md`).
Pair this with `bpmn-conformance` (the roundtrip tool
proves the descriptor actually round-trips the example files losslessly).

## Inputs

- `extension/src/moddle/fhir-mapping.json` (`fm:` / `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1`)

## Checklist (verify each, cite the line)

1. **Header** — `name`, `uri`, `prefix` all present. The `uri` is a stable,
   versioned namespace URL; the `prefix` is unique and is **never** `bpmn`/`bpmndi`.
2. **Extension elements hook in correctly** — every type meant to live inside
   `<extensionElements>` declares `"superClass": ["Element"]`. Types that add an
   attribute to an existing BPMN element use `"extends": ["bpmn:FlowNode", …]`.
3. **Property kinds** — attributes use `"isAttr": true`; repeating children use
   `"isMany": true`. A repeating child must reference its own declared type.
4. **Namespace separation** — extension data carries the custom prefix, never
   `bpmn:`. Visual data belongs in `bpmndi`, not in these extensions. A mapping
   belongs in the `ConceptMap`: flag a new type that states what FHIR can say.
5. **No structural changes to the BPMN core** — extensions only add attributes/
   nested elements; they never redefine standard elements.
6. **Top-level extension risk** — flag any attempt to extend `bpmn:definitions`
   itself: the standard XSD does not cleanly allow top-level `extensionElements`
   (known OMG issue), so it will not XSD-validate.
7. **Drift** — anything used in `docs/`, `examples/`, the README, or the
   properties panel must be defined here. (The roundtrip tool reports
   `unparsable content <fm:…>` for undefined-but-used elements and fails,
   because such an element is dropped on save.)

8. **No descriptor for the FHIR namespace** — neither here nor in an application.
   bpmn-moddle would drop all FHIR content such a descriptor does not declare.
9. **Changes after a release** — compare the descriptor with the one of the last
   release tag (`git diff <tag> -- extension/src/moddle/`). No release exists
   yet; until the first one this item finds nothing. Report each of these as
   unsafe: a type or property that is renamed or removed, a changed default, a
   new type, and a new child element (a property without `isAttr` and `isBody`)
   in an existing type. Installations with the older descriptor drop such data
   on save, or stored files change their meaning. Only a new optional attribute
   without a default passes. More structure belongs in the `ConceptMap`, or in a
   new element with its own namespace and descriptor. See
   [Changing the data format later](../../docs/concepts.md#changing-the-data-format-later).

## Prove it round-trips

```bash
npm run check:roundtrip                       # all files; dropped FHIR, fm: or foreign data always fails
node tools/moddle-roundtrip.mjs --strict      # additionally fail on parse warnings that drop no extension data
```

If the descriptor is a **breaking** schema change (renamed/removed type or
property, or a changed `uri`/`prefix`), that is a MAJOR version bump per CONTRIBUTING.md — say so
explicitly. After any descriptor change run `npm run xsd:gen` and commit the regenerated
`schema/fhir-mapping.xsd`.
Descriptor files under review require human sign-off; do not merge autonomously.
