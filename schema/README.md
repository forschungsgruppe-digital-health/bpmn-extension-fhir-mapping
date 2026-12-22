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

The schema describes **structure only**: which elements and attributes exist
and how they nest. Every attribute is optional in the schema. Rules such as
"a mapping needs an id and a target" are enforced by the
[`bpmnlint-plugin-fhir-mapping`](../extension/lint/bpmnlint-plugin-fhir-mapping/)
rules, not here.

Child elements of `fm:mapping` (`fm:fhirExtension`, `fm:elementMapping`) are
accepted in any order, because bpmn-moddle reads them in any order. bpmn-moddle
writes them in descriptor order (`fm:fhirExtension` first).

`BPMN20.xsd` declares `bpmn:extensionElements` with `processContents="lax"`, so
a validator checks `fm:` content only when it has been given this schema. To
validate a diagram against both, import both schemas from a small driver
schema, as [`tools/validate-xsd-ext.mjs`](../tools/validate-xsd-ext.mjs) does.

## Use with bpmn-moddle

```javascript
import { BpmnModdle } from 'bpmn-moddle';
import fhirMappingModdle from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/moddle' with { type: 'json' };

const moddle = new BpmnModdle({ fm: fhirMappingModdle });
```
