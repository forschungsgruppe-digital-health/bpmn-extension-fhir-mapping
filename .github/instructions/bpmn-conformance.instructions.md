---
applyTo: "**/*.bpmn,**/src/moddle/*.json"
---
You are editing a BPMN diagram or the FHIR mapping moddle descriptor.

Follow `skills/bpmn-conformance/SKILL.md` and, for descriptor changes,
`skills/moddle-extension-review/SKILL.md`.

Before proposing a commit or PR, run the deterministic gate and explain any failures — do not
assert a pass without the tool output:

```bash
npm run check:conformance
```

This runs bpmnlint (BPMN structure and the rules for the mappings), the negative-fixture check, the
moddle roundtrip (the extension data is lossless and stable — the authoritative check for a moddle
descriptor), the generated-XSD drift guard and extension XSD validation, and an informational
XSD-core validation.

Hard rules (see `AGENTS.md`): FHIR mapping data lives in `<extensionElements>` as a FHIR
`ConceptMap` in the form of R4 (`docs/adr/0009-store-mappings-as-conceptmap.md`). The extension may generate `bpmn:TextAnnotation` and `bpmn:Association` artifacts
as comments; their `bpmn:text` is a derived plain-text snapshot so other BPMN editors can render
it. An `fm:GeneratedComment` marker identifies generated comments; hiding comments removes them
completely. Generated-comment layout may adjust BPMN-DI bounds, but must not change BPMN process
semantics or store mapping meaning in BPMN-DI. Changing the form of the `ConceptMap`, renaming or
removing an `fm:` type/property, or changing the `uri`/`prefix`, is a breaking (MAJOR) change and needs human sign-off.
