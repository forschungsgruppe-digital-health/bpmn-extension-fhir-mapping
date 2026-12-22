---
title: "Default configuration"
description: "Every value the extension uses when you call createMappingConfig with no arguments."
editUrl: false
---

:::note[Generated reference]
This page is generated from `extension/src/config/mapping-config.json` and
`extension/src/config/mapping-config.js` by `tools/generate-config-defaults.mjs`.
`npm run docs:defaults:check` (part of `npm run verify`) fails when the code and this
page disagree, so it is the authoritative list of defaults; the prose pages link here
instead of repeating values.
:::

These are the values of
[`DEFAULT_MAPPING_CONFIG`](/api/variables/default_mapping_config/), which is what
[`createMappingConfig`](/api/functions/createmappingconfig/) returns when it is called
with no arguments. Every value can be overridden; see [Configuration](/configuration/).

## FHIR version and packages

| Setting | Default |
| --- | --- |
| `fhirVersions` | `4.0.1` |
| `fhirVersion` (the first of them) | `4.0.1` |
| `registry` | `https://packages2.fhir.org/packages` |
| `kinds` | `resource`, `profile` |

Packages loaded by default:

| Package | Version |
| --- | --- |
| `hl7.fhir.r4.core` | `4.0.1` |

Which resource types, profiles and extensions there are is read from the packages. Add
`extension` to `kinds` to offer extension definitions as well.

## Core package per FHIR version

Every active FHIR version loads its core package, listed in
[`FHIR_CORE_PACKAGES`](/api/variables/fhir_core_packages/). For any other version,
`packages` must be set explicitly.

| FHIR version | Core package |
| --- | --- |
| `4.0.1` | `hl7.fhir.r4.core` |
| `4.3.0` | `hl7.fhir.r4b.core` |
| `5.0.0` | `hl7.fhir.r5.core` |

## Annotatable BPMN element types

`targetTypes` lists the 28 BPMN element types that can carry a FHIR mapping by default.
An element also matches when its type specialises a listed type (for example
`bpmn:Transaction`, a `bpmn:SubProcess`), unless its own type is listed in `excludeTypes`.

- `bpmn:Process`
- `bpmn:Participant`
- `bpmn:Lane`
- `bpmn:Task`
- `bpmn:UserTask`
- `bpmn:ServiceTask`
- `bpmn:SendTask`
- `bpmn:ReceiveTask`
- `bpmn:ManualTask`
- `bpmn:ScriptTask`
- `bpmn:BusinessRuleTask`
- `bpmn:CallActivity`
- `bpmn:SubProcess`
- `bpmn:ExclusiveGateway`
- `bpmn:ParallelGateway`
- `bpmn:InclusiveGateway`
- `bpmn:EventBasedGateway`
- `bpmn:ComplexGateway`
- `bpmn:DataObjectReference`
- `bpmn:DataStoreReference`
- `bpmn:DataInput`
- `bpmn:DataOutput`
- `bpmn:StartEvent`
- `bpmn:IntermediateThrowEvent`
- `bpmn:IntermediateCatchEvent`
- `bpmn:BoundaryEvent`
- `bpmn:EndEvent`
- `bpmn:SequenceFlow`

Default `excludeTypes`: none.

The reasons for this selection are documented in
`extension/src/config/mapping-config.js`. To change it, use `targetTypes` (replace),
`includeTypes` (add) and `excludeTypes` (remove); see
[Configuration](/configuration/#annotatable-bpmn-element-types).
