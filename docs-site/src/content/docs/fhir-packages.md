---
title: FHIR packages
description: How FHIR specification and implementation-guide packages become the catalog of mapping targets, how they are loaded, and how targets are classified.
---

The catalog answers one question for the rest of the extension: *which FHIR resource types,
profiles and extensions can a BPMN element be mapped to?* It lives in the `…/fhir` entry
point, has no dependencies and runs in browsers and in Node.js 22. The design is recorded in
[ADR-0006](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0006-fhir-package-loading.md);
the complete reference is
[`extension/src/fhir/README.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/extension/src/fhir/README.md).

```js
import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const catalog = createFhirCatalog();                 // FHIR R4, offline
const { entries, total } = await catalog.search({
  text: 'request',
  levels: [4],
  workflowPatterns: ['request'],
  limit: 20
});
```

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
| `extension` | `kind = complex-type`, `type = Extension`, `derivation = constraint` | when `kinds` includes `extension` |

Data types, logical models, examples and terminology resources are ignored. Snapshots and
differentials are not kept.

## The catalog

[`createFhirCatalog({ config, fetch, autoLoad, indexes, onError, loadTimeout })`](/api/functions/createfhircatalog/)
returns an object with the [`FhirCatalog`](/api/interfaces/fhircatalog/) contract and
package management on top:

| Member | Purpose |
| --- | --- |
| `search(query)` | Text search and filters; returns `{ entries, total }` |
| `get(url)` | One entry by canonical URL |
| `listPackages()` | Packages loaded so far, with entry count and source (`bundled`, `registry`, `added`) |
| `ready()` | Resolves when the configured packages are loaded or have failed |
| `loadPackage(ref)` | Load a package from the bundled indexes or the registry and add it |
| `addPackage(index)`, `removePackage(name)` | Add a package index that is already at hand; remove a package |
| `getLoadErrors()` | Configured packages that could not be loaded |

A [`FhirCatalogEntry`](/api/interfaces/fhircatalogentry/) carries the name, type, canonical
URL, kind, the package it came from and its classification. A
[`FhirCatalogQuery`](/api/interfaces/fhircatalogquery/) filters by free text, kind, level,
workflow pattern, FHIR version and package. `toFhirMappingData(entry)` and
`toFhirExtensionData(entry)` convert an entry to the data of an `fm:mapping` or an
`fm:fhirExtension`; the properties panel uses them.

The properties panel and the export do not read packages. They talk to the catalog, so any
object with the same contract can take its place.

## Loading

- **Offline for the core packages.** Compact indexes of `hl7.fhir.r4.core` 4.0.1,
  `hl7.fhir.r4b.core` 4.3.0 and `hl7.fhir.r5.core` 5.0.0 ship with the extension. With the
  default configuration the catalog is filled synchronously and never touches the network.
  The indexes of R4B and R5 and the extension definitions are separate chunks that a bundler
  loads only when a catalog needs them. These packages come from the bundle whether the
  bundled version, `latest` or no version is asked for, in the configured `packages` and in
  `loadPackage()` alike.
- **At runtime from a registry.** Any other package is fetched as a tarball from the
  configured registry (default `https://packages.fhir.org`), decompressed with the
  platform's `DecompressionStream` and read in memory. Only `StructureDefinition` files are
  parsed; nothing is written to disk or executed.

  ```js
  const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] } });
  await catalog.loadPackage('de.basisprofil.r4@1.5.0');
  await catalog.loadPackage({ name: 'hl7.fhir.uv.extensions.r4' });   // newest stable release
  ```

  In a modeler, the [properties panel](/properties-panel/#loading-a-fhir-package) offers the
  same as a form.
- **At build time.** FHIR packages are npm packages. An application can install an
  implementation guide and index it at build time, with the `fdh-fhir-index` command or the
  Vite plugin of the `…/vite` entry point, and pass the result as `indexes`. Both find
  packages in the `node_modules` folder of the project and of its parent directories
  (workspaces).
- **Your registry.** `registry` accepts any npm-compatible FHIR package registry, for
  example an internal mirror.
- **Errors and limits.** A failure is a `FhirPackageError` with a `kind` (`not-found`,
  `network`, `http`, `aborted`, `timeout`, `too-large`, `format`, …). A download is limited
  to 64 MiB, the unpacked archive to 512 MiB and one file to 32 MiB by default. A configured
  package that fails, or that does not arrive within `loadTimeout` (60 s by default), does
  not break the catalog; it is reported by `getLoadErrors()`. An archive that is not the
  package that was asked for is rejected.
- **Several FHIR releases in one catalog.** The core resource types have the same canonical
  URL in every release. Definitions of different releases stay apart: `search()` separates
  them with `fhirVersion`, and `get()` prefers the release the catalog was created for.
  Within one release, the first package that defines a URL wins.
- **Dependencies of a package are not loaded.** An implementation guide lists the packages
  it depends on; the catalog loads only what you name.

The public registries were found to allow cross-origin requests from a browser, as long as
the request carries no custom headers, when this was measured on 2026-12-21, and loading in
a browser was confirmed with the [demo](/demo/). That behaviour is not contractual; an
application that must not depend on it should configure its own mirror, index its packages
at build time, or rely on the bundled indexes.

### FHIR versions

A catalog serves one configuration. `SUPPORTED_FHIR_VERSIONS` lists the versions with a
bundled index: `4.0.1` (R4), `4.3.0` (R4B) and `5.0.0` (R5). To offer another release,
create another catalog — `createFhirCatalog({ config: { fhirVersion: '5.0.0' } })` — or, with
the one-call setup, call
[`setFhirVersion()`](/configuration/#switch-the-fhir-version-at-runtime).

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

Some resource types are listed by no module page (38 of 146 in R4). Their level is derived
from the resource-list category the `StructureDefinition` carries. Such entries have no
`module` and carry `levelSource: 'category-fallback'`. **This fallback is a derivation of
this project, not an HL7 classification.**

The FHIR Maturity Model level (FMM 0–5, or normative) is a different thing. It is metadata
of an entry (`maturity`) and is not what the level filter means.

### Workflow pattern

The FHIR Workflow module assigns resources to the patterns **Definition** (for example
`PlanDefinition`, `ActivityDefinition`, `Questionnaire`), **Request** (for example
`ServiceRequest`, `MedicationRequest`, `Task`) and **Event** (for example `Observation`,
`Procedure`, `DocumentReference`). The pattern is read from the resource's
`StructureDefinition`, which maps its root element to the workflow pattern. A profile
inherits the classification of the resource type it constrains. Resources that follow no
pattern are grouped as "other". `Task` follows two patterns and is found by a filter for
either.

The package content and the list on the specification's Workflow page differ for a few
types. The catalog follows the package; see the reference linked above, and
[FHIR export](/export/#workflow-pattern-of-a-target) for what that means for the export.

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

Extension definitions are catalog entries of kind `extension`. The core packages of R4 and
R4B contain some; the extension packs and the cross-version packages are loaded on demand
because of their size. `getFhirExtensionPackages(fhirVersion)` lists them, and
`buildCrossVersionExtensionUrl({ path, sourceVersion })` builds a cross-version URL without
any package:

```js
import { createFhirCatalog, getFhirExtensionPackages } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
const [pack] = getFhirExtensionPackages('R4');       // hl7.fhir.uv.extensions.r4
await catalog.loadPackage(pack);
```

An R5 resource type that R4 lacks is available as a profile on `Basic` from the
cross-version package; the mapping then stores `resourceType="Basic"` and the profile URL.

## Licences of FHIR content

FHIR packages remain under the terms of their publishers; see [Licensing](/licensing/).
