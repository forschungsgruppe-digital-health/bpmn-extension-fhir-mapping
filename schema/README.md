# BPMN FHIR mapping extension — XML Schema

`fhir-mapping.xsd` is the XML Schema for the `fm:` extension namespace

```text
https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1
```

It is **generated** from the moddle descriptor
[`extension/src/moddle/fhir-mapping.json`](../extension/src/moddle/fhir-mapping.json),
which is the source of truth. Do not edit the XSD by hand.

```bash
npm run xsd:gen         # regenerate after changing the descriptor
npm run xsd:gen:check   # fail if the committed XSD is stale (part of npm run verify)
npm run xsd:ext         # validate examples/valid against BPMN20.xsd + this schema
```

## Scope

The namespace has one element, `fm:generatedComment`. It marks a text annotation
that the extension generated, and it has no attributes and no content.

**The FHIR mappings are not covered.** They are stored as a FHIR `ConceptMap` in
the namespace `http://hl7.org/fhir`
([ADR-0009](../docs/adr/0009-store-mappings-as-conceptmap.md)). Two other checks
are about them:

- the rules of
  [`bpmnlint-plugin-fhir-mapping`](../extension/lint/bpmnlint-plugin-fhir-mapping/)
  (`npm run lint:bpmn`), for example "a mapping needs an id and a target";
- the XML Schema of FHIR R4 (`npm run check:fhir-xml`, downloads the schema on
  first use; CI runs it).

A schema describes **structure only**. "XSD passed" does not mean "extension
valid".

`BPMN20.xsd` declares `bpmn:extensionElements` with `processContents="lax"`, so
a validator checks `fm:` content only when it has been given this schema. To
validate a diagram against both, import both schemas from a small driver
schema, as [`tools/validate-xsd-ext.mjs`](../tools/validate-xsd-ext.mjs) does.

## Use with bpmn-moddle

```javascript
import { BpmnModdle } from 'bpmn-moddle';
import FhirMappingModdleDescriptor from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle' with { type: 'json' };

const moddle = new BpmnModdle({ fm: FhirMappingModdleDescriptor });
```
