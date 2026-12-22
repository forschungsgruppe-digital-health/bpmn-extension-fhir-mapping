---
title: FHIR packages
description: How FHIR specification and implementation-guide packages become the catalog of mapping targets, and how targets are classified.
---

:::caution[Planned]
Loading FHIR packages and the searchable catalog are **not implemented yet**. The
`…/fhir` entry point is a placeholder. This page describes the intended design, as recorded in
[ADR-0006](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0006-fhir-package-loading.md)
(proposed) and the
[technical notes](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/fhir-packages-technical-notes.md).
The catalog contract is already part of the public types.
:::

## What a FHIR package is

FHIR specifications and implementation guides are distributed as npm-format archives, for
example `hl7.fhir.r4.core` (the R4 specification) or an implementation guide of a national
programme. A package contains conformance resources as JSON files; this extension reads only
the `StructureDefinition` resources.

## What is taken from a package

| Catalog kind | Rule on the `StructureDefinition` | Offered |
| --- | --- | --- |
| `resource` | `kind = resource`, `derivation = specialization`, not abstract | by default |
| `profile` | `kind = resource`, `derivation = constraint` | when `kinds` includes `profile` |
| `extension` | `type = Extension`, `derivation = constraint` | when `kinds` includes `extension` |

Data types, logical models, examples and terminology resources are ignored.

## The catalog contract

The properties panel and the export do not read packages. They talk to a
[`FhirCatalog`](/api/interfaces/fhircatalog/), which offers `search(query)`, `get(url)` and
`listPackages()`. A [`FhirCatalogEntry`](/api/interfaces/fhircatalogentry/) carries the
name, type, canonical URL, kind, the package it came from, and its classification.
A [`FhirCatalogQuery`](/api/interfaces/fhircatalogquery/) filters by free text, kind,
level, workflow pattern, FHIR version and package.

## Loading (planned design)

- **At runtime from a registry.** The package tarball is fetched from the configured
  registry (default `https://packages.fhir.org`), decompressed and read in the browser
  without a runtime dependency. Only `StructureDefinition` files are parsed.
- **Offline for the default.** A compact index of the default FHIR R4 core package is meant
  to ship with the extension, so that annotating with R4 resource types works without any
  network access.
- **Your registry.** `registry` accepts any npm-compatible FHIR package registry, for
  example an internal mirror.

The registries were found to allow cross-origin requests from a browser when this was
measured on 2026-12-21. That behaviour is not contractual; an application that must not
depend on it should configure its own mirror or rely on the bundled index.

## Classification of resource types

Each catalog entry is classified so that a long list can be grouped and filtered.

### Level 1–5

The level is the **module level of the FHIR specification's front page**: the specification
groups its modules into five levels, from the basic framework (level 1) to reasoning about
the healthcare process (level 5). A resource type takes the level of the module it is listed
in. This is the decision recorded in
[ADR-0005](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0005-level-1-5-module-levels.md).

| Level | Front page text | Modules (R4) |
| --- | --- | --- |
| 1 | Basic framework on which the specification is built | Foundation |
| 2 | Supporting implementation and binding to external specifications | Implementer Support, Security & Privacy, Conformance, Terminology, Exchange |
| 3 | Linking to real world concepts in the healthcare system | Administration |
| 4 | Record-keeping and Data Exchange for the healthcare process | Clinical, Diagnostics, Medications, Workflow, Financial |
| 5 | Providing the ability to reason about the healthcare process | Clinical Reasoning |

R5 adds Medication Definition to level 5; a Medication Definition module page also exists in R4B.

The FHIR Maturity Model level (FMM 0–5, or normative) is a different thing. It is shown as
metadata of an entry and is not what the level filter means.

### Workflow pattern

The FHIR Workflow module assigns resources to the patterns **Definition** (for example
`PlanDefinition`, `ActivityDefinition`, `Questionnaire`), **Request** (for example
`ServiceRequest`, `MedicationRequest`, `Task`) and **Event** (for example `Observation`,
`Procedure`, `DocumentReference`). The pattern is read from the resource's
`StructureDefinition`, which declares it as a mapping to the workflow patterns. A profile
inherits the classification of the resource type it constrains. Resources that follow no
pattern are grouped as "other".

## FHIR extensions and backports

A mapping can list FHIR extensions that apply to its target (`fm:fhirExtension`). This
covers ordinary extensions and HL7's cross-version extensions, whose URL is derived from the
element they carry, for example an R5 element used in an R4 resource:

```xml
<fm:mapping id="fm-map-4" resourceType="DocumentReference" fhirVersion="4.0.1">
  <fm:fhirExtension url="http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version"
                    label="DocumentReference.version (R5 element used in R4)" />
</fm:mapping>
```

The data model for this is available today. Offering extensions from extension packages
(`hl7.fhir.uv.extensions.r4`, `hl7.fhir.uv.xver-r5.r4`) in the panel is planned.

## Licences of FHIR content

FHIR packages remain under the terms of their publishers; see [Licensing](/licensing/).
