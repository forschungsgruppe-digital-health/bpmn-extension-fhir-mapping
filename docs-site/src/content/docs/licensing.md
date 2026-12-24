---
title: Licensing
description: The licence of the package, of bpmn-js, and of the FHIR content the extension refers to or loads.
---

## This package

The source code is licensed under the
[MIT License](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/LICENSE).

The published package contains **no third-party content**, in particular no content of the FHIR
specification, and has no runtime dependencies. The authoritative statement is the package's
[`THIRD_PARTY_NOTICES.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/extension/THIRD_PARTY_NOTICES.md),
which is updated whenever third-party content is added to the package.

## bpmn-js

`bpmn-js`, `bpmn-js-properties-panel` and `@bpmn-io/properties-panel` are peer dependencies
supplied by your application under their own licences. The bpmn.io licence requires the
bpmn.io watermark to stay visible in applications built on bpmn-js; see
<https://bpmn.io/license/>.

## FHIR

FHIR® is a registered trademark of Health Level Seven International (HL7).

A mapping stores **references** to FHIR content: the name of a resource type and the
canonical URL of a `StructureDefinition`. It does not copy the definition. The package does
not redistribute the FHIR specification or any implementation guide.

### Packages loaded at runtime

FHIR packages that an application loads — the core specification or an implementation
guide — remain under the terms of their publishers.

- The registry metadata of `hl7.fhir.r4.core` 4.0.1 declares the licence `CC0-1.0`
  (observed on 2026-12-21, see the
  [technical notes](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/research/fhir-packages-technical-notes.md)).
- Implementation-guide packages declare their own licence in their `package.json`, or none
  at all. A missing declaration is not a permission. Check the terms of the publisher before
  you redistribute content from such a package, for example by bundling an index of it with
  your application.
- Implementation guides often depend on terminology content with separate licence terms.
  This extension keeps only the codes that FHIR elements of type `code` are bound to, and only
  from value sets a package enumerates itself; working with terminologies is the subject of
  [bpmn-extension-medical-terminology](https://forschungsgruppe-digital-health.github.io/bpmn-extension-medical-terminology/licensing/).

### Indexes of FHIR packages

A package loaded at runtime is read in the user's browser, which keeps a compact index of it;
the extension does not redistribute it. When you scan packages at build time, the indexes
become part of **your** application: check that the licence of each package allows that.
The repository uses indexes of the three core packages as test data.

### What the panel shows

The index of a package records the licence its `package.json` declares (`license`), as it is
written there. The package list of the properties panel shows it below each loaded package:
**licence: CC0-1.0**, or **no licence declared** when the package states none. An application
reads the same from `catalog.listPackages()`.

- The text is what the publisher of the package wrote, usually an SPDX identifier. The
  extension shows it as text, cut after 200 characters, and does not interpret or check it.
- **No licence declared** is not a permission; ask the publisher.
- An index that was created by a version of the extension before the licence was recorded
  has no `license`. The panel then says nothing about the licence. Create such an index
  again, or clear the package cache of the browser (`clearFhirPackageCache()`), to see it.

## Exported FHIR

A FHIR export is derived from your model. It references FHIR definitions by
canonical URL and contains the names and descriptions you modelled. Whether you may publish
it depends on your model and on the terms of any implementation guide whose profiles it
references, not on this package.

## Data

The repository, its examples and its tests contain synthetic data only. Do not put patient
data into a BPMN model, an issue or a pull request.

## Citation and funding

To cite the software, use the metadata in
[`CITATION.cff`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/CITATION.cff).
Funding information is in the repository's
[README](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping#funding).
