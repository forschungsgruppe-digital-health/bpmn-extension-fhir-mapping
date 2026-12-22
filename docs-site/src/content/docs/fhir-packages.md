---
title: FHIR packages
description: How FHIR specification and implementation-guide packages are loaded and scanned, how they become the catalog of mapping targets, and how targets are classified.
---

The catalog answers one question for the rest of the extension: *which FHIR resource types,
profiles and extensions can a BPMN element be mapped to?* It lives in the `…/fhir` entry
point, has no dependencies and runs in browsers and in Node.js 22. The design is recorded in
[ADR-0006](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0006-fhir-package-loading.md);
the complete reference is
[`extension/src/fhir/README.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/extension/src/fhir/README.md).

```js
import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const catalog = createFhirCatalog();                 // loads and scans the core package of FHIR R4
const { entries, total } = await catalog.search({    // waits for it
  text: 'request',
  levels: [4],
  workflowPatterns: ['request'],
  limit: 20
});
```

The extension contains no FHIR content and no list of resource types. Whatever can be
selected was found in a package.

## What a FHIR package is

FHIR specifications and implementation guides are distributed as npm-format archives, for
example `hl7.fhir.r4.core` (the R4 specification) or an implementation guide of a national
programme. A package contains conformance resources as JSON files.

## What is taken from a package

Every package is scanned automatically. What can be selected follows from its
`StructureDefinition` resources:

| Catalog kind | Rule on the `StructureDefinition` | Offered |
| --- | --- | --- |
| `resource` | `kind = resource`, `derivation = specialization`, not abstract | by default |
| `profile` | `kind = resource`, `derivation = constraint` | by default |
| `extension` | `kind = complex-type`, `type = Extension`, `derivation = constraint` | when `kinds` includes `extension` |

Data types, logical models and examples are not offered. For the [export](/export/), the scan
also records how the release builds its types: the elements in their order, their types and
targets, and the codes of the value sets bound to them. The result is a compact index — about
0.6 MB for a core package of 13 to 17 MB. The rest of the package is not kept.

## The catalog

[`createFhirCatalog({ config, fetch, cache, autoLoad, indexes, onError, loadTimeout })`](/api/functions/createfhircatalog/)
returns an object with the [`FhirCatalog`](/api/interfaces/fhircatalog/) contract and
package management on top:

| Member | Purpose |
| --- | --- |
| `search(query)` | Text search and filters; returns `{ entries, total }` |
| `get(url)` | One entry by canonical URL |
| `listPackages()` | Packages loaded so far, with entry count and source (`registry`, `added`) |
| `ready()` | Resolves when no package is loading any more |
| `getLoadState()`, `subscribe(listener)`, `retry()` | The state of the configured packages; load again what failed |
| `getReleaseFacts(fhirVersion)` | How a FHIR release builds its types |
| `loadPackage(ref)` | Load a further package and add it |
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

- **Automatically.** The configured packages — the core package of FHIR R4 by default — are
  loaded when the catalog is created: from the indexes your application supplies, else from
  the cache, else from the configured registry (default `https://packages.fhir.org`). The
  archive is decompressed with the platform's `DecompressionStream` and read in memory;
  nothing in it is executed.
- **More packages** can be loaded at any time:

  ```js
  await catalog.loadPackage('de.basisprofil.r4@1.5.0');
  await catalog.loadPackage({ name: 'hl7.fhir.uv.extensions.r4' });   // newest stable release
  ```

  In a modeler, the [properties panel](/properties-panel/#loading-a-fhir-package) offers the
  same as a form.
- **Cache.** `createDefaultFhirMappingModule()` keeps the indexes in the browser's IndexedDB,
  so a package is downloaded once per version. `cache: false` turns that off; any object with
  `get(key)` and `set(key, index)` can take its place. With `createFhirCatalog()` you pass the
  cache yourself, for example `createIndexedDbPackageCache()`.
- **Your registry.** `registry` accepts any npm-compatible FHIR package registry, for
  example an internal mirror. Pass your own `fetch` when it needs a sign-in; what is loaded
  that way is neither shared nor kept unless you also pass a `cache`.
- **Errors and limits.** A failure is a `FhirPackageError` with a `kind` (`not-found`,
  `network`, `http`, `aborted`, `timeout`, `too-large`, `format`, …). A download is limited
  to 64 MiB, the unpacked archive to 512 MiB and one file to 32 MiB by default. A configured
  package that fails, or that does not arrive within `loadTimeout` (120 s by default), does
  not break the catalog; the load state and `getLoadErrors()` report it, and `retry()` tries
  again. An archive that is not the package that was asked for is rejected.
- **Several FHIR releases in one catalog.** The core resource types have the same canonical
  URL in every release. Definitions of different releases stay apart: `search()` separates
  them with `fhirVersion`, and `get()` prefers the release the catalog was created for.
  Within one release, the first package that defines a URL wins.
- **Dependencies of a package are not loaded.** An implementation guide lists the packages
  it depends on; the catalog loads only what you name.

### Without a registry in the browser

An application for a restricted network, or one whose users must not contact a public
registry, scans the packages when it is built. The Vite plugin scans every FHIR package
installed with npm and fetches the ones you name:

```js
// vite.config.js
import { fhirMappingVitePlugin } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite';

export default {
  plugins: [fhirMappingVitePlugin({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] })]
};
```

```js
// application code
import indexes from 'virtual:fdh-fhir-packages';

createDefaultFhirMappingModule({}, { indexes, autoLoad: false });   // no request at runtime
```

Each index becomes a chunk of its own that is loaded when it is needed. Without Vite, the
command `fdh-fhir-index` writes the same as files:

```bash
npx fdh-fhir-index --out-dir src/fhir-packages --fetch hl7.fhir.r4.core@4.0.1
```

The public registries were found to allow cross-origin requests from a browser, as long as
the request carries no custom headers, when this was measured on 2026-12-21, and loading in
a browser was confirmed with the [demo](/demo/). That behaviour is not contractual; an
application that must not depend on it should configure its own mirror or scan its packages
at build time.

### FHIR versions

A catalog serves one configuration. `SUPPORTED_FHIR_VERSIONS` lists the versions with a
known core package: `4.0.1` (R4), `4.3.0` (R4B) and `5.0.0` (R5). To offer another release,
create another catalog — `createFhirCatalog({ config: { fhirVersion: '5.0.0' } })` — or, with
the one-call setup, call
[`setFhirVersion()`](/configuration/#switch-the-fhir-version-at-runtime).

## Classification of resource types

Each catalog entry is classified so that a long list can be grouped and filtered.

### Level 1–5

The level is the **level of the FHIR specification's front page**, which groups the modules of
the specification into five levels, from the basic framework (level 1) to reasoning about the
healthcare process (level 5):

| Level | Front page text |
| --- | --- |
| 1 | Basic framework on which the specification is built |
| 2 | Supporting implementation and binding to external specifications |
| 3 | Linking to real world concepts in the healthcare system |
| 4 | Record-keeping and Data Exchange for the healthcare process |
| 5 | Providing the ability to reason about the healthcare process |

A package does not say to which module a resource type belongs. The level is therefore derived
from the resource-list category in its `StructureDefinition`, for example `Clinical.*` → 4.
**This is a derivation of this project, not an HL7 classification.** For some types it differs
from the module page that lists them: 13 of 146 in R4 (for example `PlanDefinition` 4 → 5,
`Questionnaire` 1 → 5, `List` 1 → 3), 13 of 141 in R4B and 23 of 158 in R5. A type without a
category has no level; in R4B these are `ResearchDefinition` and `ResearchElementDefinition`.
The table is in the reference linked above.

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
