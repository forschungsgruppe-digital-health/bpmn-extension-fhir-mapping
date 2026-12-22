---
name: bpmn-conformance
description: Validate a .bpmn file or a FHIR mapping extension change for BPMN 2.0 conformance before commit/PR. Use when editing files under examples/ or docs/, the moddle descriptors (extension/src/moddle/*.json), or any .bpmn. Runs bpmnlint (structure and configured fm: rules), the negative-fixture check, the moddle roundtrip (extension data), extension XSD drift/validation, and XSD core validation, then explains the results.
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
npm run lint:bpmn              # BPMN 2.0 plus configured fm: rules (alias: lint:valid)
npm run check:invalid          # every examples/invalid/ fixture must be rejected by lint
npm run check:roundtrip        # lossless/stable serialization of fm: data
node tools/moddle-roundtrip.mjs --strict   # also fail on parse warnings that drop no element
npm run xsd:gen:check          # schema/fhir-mapping.xsd matches the moddle descriptor
npm run xsd:ext                # examples vs BPMN core + generated fm: XSD (structure)
npm run check:xsd              # BPMN-core XSD validation (informational)
npm run check:namespace        # examples, schema and docs use the descriptor namespace
bash tools/validate-xsd.sh --strict        # fail on a schema-invalid core
```

Scope to specific files by appending paths, e.g.
`node tools/moddle-roundtrip.mjs path/to/file.bpmn`.

## Division of labour (do not conflate these)

| Layer | Tool | Checks | Blocking? |
|---|---|---|---|
| Structure and extension rules | `bpmnlint` | disconnected nodes, start/end events, implicit splits, dangling refs, and configured `fm:` rules | **yes** |
| Extension data | moddle roundtrip | `fm:` content survives parse+serialize, stable output | **yes** on instability and on any dropped `fm:` or foreign element; parse warnings that drop nothing are non-fatal (use `--strict`) |
| Negative fixtures | `check:invalid` | each `examples/invalid/**/*.bpmn` is rejected by the rule named in its mandatory `expect-lint:` comment | **yes** |
| Extension structure | generated XSD (`xsd:gen:check`, `xsd:ext`) | XSD is current; `fm:` elements/attributes are structurally valid | **yes** |
| Standard core | XSD (`xmllint`) | BPMN core matches OMG BPMN20.xsd | **no** (informational) |

## Interpreting results

- **bpmnlint error** → a real structural defect. Fix the diagram.
- **roundtrip not stable (`stable=false`)** → serialization is not idempotent — a
  real bug; investigate the moddle model or the file. Always blocking.
- **roundtrip warning `unparsable content <fm:…>`** → the file uses an extension
  element the moddle model does **not** define (e.g. `fm:target`). That content
  is silently dropped on save (data loss). Decide: extend the moddle descriptor, or
  remove the stale content. **Always blocking**, with or without `--strict`: the
  tool counts the dropped element and fails the file. The same holds for a
  dropped foreign element (for example `mt:`).
- **other roundtrip warnings** (for example `unknown attribute`) → nothing was
  dropped. Non-fatal by default; `--strict` makes them block.
- **roundtrip `parse error` / `serialize error`** → the file could not be read
  or written at all, for example because the `fm:` prefix is bound to a
  different namespace URI. Always blocking; `npm run check:namespace` names a
  wrong namespace.
- **XSD `fails to validate`** → a BPMN-core issue (e.g. a `dataInputAssociation`
  missing its `targetRef`). Informational because the standard XSD cannot see
  extension content (it passes via `processContents="lax"`). A green XSD does **not**
  mean the extensions are valid — that is the roundtrip's verdict.

Never claim "XSD green ⇒ extensions valid". State which layers passed. Do not edit files under
`examples/invalid/` so that they pass — they must keep failing lint (ask first).
