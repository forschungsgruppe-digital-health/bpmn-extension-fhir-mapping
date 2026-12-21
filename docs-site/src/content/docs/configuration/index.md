---
title: Configuration options
description: Select the FHIR version and packages, the kinds of mapping targets, and the BPMN element types that can be annotated.
---

The configuration answers three questions: **which FHIR version and packages** mapping
targets come from, **which kinds of targets** are offered, and **which BPMN element types**
can carry a mapping. The values in effect without any configuration are listed on the
generated [Default configuration](/configuration/defaults/) page.

## createMappingConfig

[`createMappingConfig`](/api/functions/createmappingconfig/) merges your settings into the
defaults, validates them and returns a frozen
[`FhirMappingConfig`](/api/interfaces/fhirmappingconfig/):

```js
import { createMappingConfig } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const config = createMappingConfig({
  fhirVersion: '5.0.0',                 // selects hl7.fhir.r5.core
  kinds: ['resource', 'profile'],       // also offer profiles from the packages
  includeTypes: ['bpmn:MessageFlow'],
  excludeTypes: ['bpmn:SequenceFlow']
});
```

A malformed value or an unknown key throws a `TypeError`, so a typing mistake in a
configuration object is reported instead of being ignored.

| Option | Type | Effect |
| --- | --- | --- |
| `fhirVersion` | string, for example `4.0.1` | FHIR version new mappings are created for |
| `packages` | array of `{ name, version }` or `"name@version"` | FHIR packages to load; **replaces** the default list |
| `registry` | http(s) URL | Base URL of the npm-compatible FHIR package registry |
| `kinds` | array of `resource`, `profile`, `extension` | Catalog entry kinds to load from the packages |
| `targetTypes` | array of moddle type names | **Replaces** the annotatable BPMN element types |
| `includeTypes` | array of moddle type names | **Adds** types to the defaults or to `targetTypes` |
| `excludeTypes` | array of moddle type names | **Removes** types after `targetTypes` and `includeTypes` |

## FHIR version and packages

FHIR R4 (`4.0.1`) with `hl7.fhir.r4.core` is the default. When you set only `fhirVersion`,
the matching core package is selected from
[`FHIR_CORE_PACKAGES`](/api/variables/fhir_core_packages/):

```js
createMappingConfig({ fhirVersion: '4.3.0' });   // hl7.fhir.r4b.core@4.3.0
```

For a version without a known core package, or to add implementation guides, list the
packages yourself. A core package should always be part of the list:

```js
createMappingConfig({
  fhirVersion: '4.0.1',
  kinds: ['resource', 'profile', 'extension'],
  packages: [
    'hl7.fhir.r4.core@4.0.1',
    'hl7.fhir.uv.extensions.r4@5.4.1',
    { name: 'example.synthetic.lab', version: '0.0.1' }
  ]
});
```

The configuration is the list of packages an application **intends** to load. Loading them
is the job of the FHIR package module, which is planned; see [FHIR packages](/fhir-packages/).

Every mapping records the FHIR version and the package it was selected from
(`fhirVersion`, `packageName`, `packageVersion`). A diagram therefore stays interpretable
when the configured default changes later.

## Kinds of mapping targets

| Kind | What it is | Default |
| --- | --- | --- |
| `resource` | A concrete FHIR resource type, such as `Observation` | on |
| `profile` | A `StructureDefinition` that constrains a resource type, usually from an implementation guide | off |
| `extension` | An extension definition, including cross-version extensions (R5 elements in R4) | off |

## Annotatable BPMN element types

[`isMappingTarget`](/api/functions/ismappingtarget/) decides whether an element can be
annotated under a configuration. An element matches when its type is listed in
`targetTypes`, or when it specialises a listed type and its own type is not listed in
`excludeTypes`:

```js
import { createMappingConfig, isMappingTarget } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const config = createMappingConfig({ excludeTypes: ['bpmn:SequenceFlow'] });
isMappingTarget(element, config);
```

The default list starts from the default annotation targets of
bpmn-extension-medical-terminology, so that an element that can carry `mt:` annotations can
also carry `fm:` mappings, and adds `bpmn:Process`, `bpmn:Participant`, `bpmn:Lane`,
`bpmn:CallActivity`, `bpmn:BoundaryEvent`, `bpmn:DataInput` and `bpmn:DataOutput`.
`bpmn:Message` is deliberately not a default, because a message has no shape of its own in
bpmn-js; add it with `includeTypes` if your application edits messages elsewhere.

Custom moddle types are accepted as well (`custom:Element`), as long as the name is a
qualified moddle type name.
