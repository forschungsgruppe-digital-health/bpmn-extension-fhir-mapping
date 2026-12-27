---
name: bpmn-conformance
description: Validate a .bpmn file or a FHIR mapping extension change for BPMN 2.0 conformance before commit/PR. Use when editing files under examples/ or docs/, the moddle descriptors (extension/src/moddle/*.json), or any .bpmn. Runs bpmnlint (structure and the rules for the FHIR mappings), the negative-fixture check, the moddle roundtrip (extension data), extension XSD drift/validation, and XSD core validation, then explains the results.
---

# BPMN conformance

The decision is made by deterministic CLI tools, not by you. Your job is to **run
them, read their reports, and explain failures** — never to hand-wave a pass.

## Run

From the repo root:

```bash
npm run check:conformance      # the gate: everything below, in order
```

Or individually:

```bash
npm run lint:bpmn              # BPMN 2.0 plus the rules for the mappings (alias: lint:valid)
npm run check:invalid          # every examples/invalid/ fixture must be rejected by lint
npm run check:roundtrip        # lossless/stable serialization of the FHIR, fm: and foreign data
node tools/moddle-roundtrip.mjs --strict   # also fail on parse warnings that drop no extension data
npm run xsd:gen:check          # schema/fhir-mapping.xsd matches the moddle descriptor
npm run xsd:ext                # examples vs BPMN core + generated fm: XSD (structure)
npm run check:xsd              # BPMN-core XSD validation (informational)
npm run check:namespace        # examples, schema and docs use the identifiers of the format
npm run check:fhir-xml         # ConceptMaps in the examples vs the FHIR R4 schema (not in `verify`: downloads the schema once; CI runs it)
npm run check:fhir-hl7         # the same files with the HL7 FHIR validator (not in `verify`: needs Java, downloads the validator once; CI runs it)
bash tools/validate-xsd.sh --strict        # fail on a schema-invalid core
```

`check:conformance` reads only the diagrams of this repository. To check others,
append their paths to these four:

```bash
node tools/lint-bpmn.mjs path/to/file.bpmn
node tools/moddle-roundtrip.mjs path/to/file.bpmn
node tools/validate-xsd-ext.mjs path/to/file.bpmn
bash tools/validate-xsd.sh --strict path/to/file.bpmn
```

A path is a file, whatever its name, or a directory with all `.bpmn` files below it,
except names that start with a dot and linked directories.
Exit 1 for a path that does not exist, holds no diagram or contains `[ ]`, `{ }`, `*`
or `\`, and exit 2 for an unknown option, mean that nothing was checked: report "not
checked", with the reason.

The mappings of an element are stored as one FHIR `ConceptMap` in the form of FHIR
R4 (`docs/adr/0009-store-mappings-as-conceptmap.md`). The `fm:` namespace has only
the marker of generated comments.

## Division of labour (do not conflate these)

| Layer | Tool | Checks | Blocking? |
|---|---|---|---|
| Structure and extension rules | `bpmnlint` | disconnected nodes, start/end events, implicit splits, dangling refs, and the `fhir-mapping/*` rules for the ConceptMap | **yes** |
| Extension data | moddle roundtrip | FHIR, `fm:` and foreign content survives parse+serialize, stable output | **yes** on instability and on any dropped element or attribute; parse warnings that drop no extension data are non-fatal (use `--strict`) |
| Negative fixtures | `check:invalid` | each `examples/invalid/**/*.bpmn` is rejected by exactly the rule named in its mandatory `expect-lint:` comment | **yes** |
| `fm:` structure | generated XSD (`xsd:gen:check`, `xsd:ext`) | XSD is current; `fm:` elements are structurally valid. Says nothing about the mappings | **yes** |
| FHIR structure | FHIR R4 XSD (`check:fhir-xml`) | the stored ConceptMaps and the exported resources are schema-valid | in CI; locally run separately |
| FHIR invariants and extensions | HL7 validator (`check:fhir-hl7`) | the validator reports no error for the stored ConceptMaps, the exported and the published resources, apart from the accepted findings; no terminology server, no profiles of a mapping | in CI; locally run separately |
| Standard core | XSD (`xmllint`) | BPMN core matches OMG BPMN20.xsd | **no** (informational) |

## Interpreting results

- **bpmnlint error** → a real structural defect. Fix the diagram.
- **roundtrip not stable (`stable=false`)** → serialization is not idempotent — a
  real bug; investigate the moddle model or the file. Always blocking.
- **`fhir-mapping/mapping-structure`** → the ConceptMap does not have the form of
  FHIR R4, or it is stated for another BPMN element type. The message names the
  element. Correct the XML, or remove the mapping and add it again in the panel or
  with `addMapping()`.
- **A mapping is not reported and not shown** → its ConceptMap is foreign data: the
  FHIR namespace or the `source` of the group is wrong. `npm run check:namespace`
  finds this in the examples.
- **roundtrip warning `unparsable content <fm:…>`** → the file uses an extension
  element the moddle model does **not** define (e.g. `fm:mappings`). That content
  is silently dropped on save (data loss). Decide: extend the moddle descriptor, or
  remove the stale content. **Always blocking**, with or without `--strict`: the
  tool counts the dropped element and fails the file. The same holds for dropped
  FHIR and foreign data (for example `mt:`).
- **other roundtrip warnings** (for example `unknown attribute`) → no extension
  data was dropped. Non-fatal by default; `--strict` makes them block. An unknown
  `bpmn:` element is lost on save all the same; the lint and the XSD checks report it.
- Both warnings on `fm:` data mean a typo, or a diagram from a newer version of
  the extension
  ([Changing the data format later](../../docs/concepts.md#changing-the-data-format-later)).
- **roundtrip `parse error` / `serialize error`** → the file could not be read
  or written at all, for example because the `fm:` prefix is bound to a
  different namespace URI, or because the FHIR namespace is declared with several
  prefixes. Always blocking; `npm run check:namespace` names a wrong namespace.
- **XSD `fails to validate`** → a BPMN-core issue (e.g. a `dataInputAssociation`
  missing its `targetRef`). Informational because the standard XSD cannot see
  extension content (it passes via `processContents="lax"`). A green XSD does **not**
  mean the extensions are valid — that is the verdict of the lint rules and the
  roundtrip.

`npm run test:panel` is not part of `check:conformance`. It runs the properties
panel in a real modeler in a browser, and covers only what its test does.

Never claim "XSD green ⇒ extensions valid". State which layers passed. Do not edit files under
`examples/invalid/` so that they pass — they must keep failing lint (ask first).
