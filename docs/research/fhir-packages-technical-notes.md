# FHIR packages — technical notes for `bpmn-extension-fhir-mapping`

Status: research note, 2026-12-21. Everything marked **observed** was measured on that day with `curl`, or read from
packages downloaded into a local working directory and inspected with `python3 -I`. The downloaded packages are not
part of this repository. Unverified items are collected in the last section.

Machine-readable companion (R4, R4B and R5, generated from the packages and spec pages):
[`fhir-resource-classification.json`](fhir-resource-classification.json)

> **Editorial note.** This document is a research note imported unchanged in substance; see the
> [research index](README.md) for the conclusions drawn from it. Decided since it was written, and taking precedence
> over its recommendations: the extension has **no levels** and contains no FHIR content; it groups and filters by what
> the packages state ([ADR-0007](../adr/0007-no-fhir-content-scan-packages.md), which supersedes
> [ADR-0005](../adr/0005-level-1-5-module-levels.md)). The way packages are loaded is described in
> [ADR-0006](../adr/0006-fhir-package-loading.md). First-person statements ("my heuristic") are the note author's.

Three findings that change the design:

1. **All registries allow cross-origin browser `fetch`** (section a). No proxy is needed.
2. **"Level 1–5" is not a per-resource property anywhere in the spec or the packages.** What is machine-readable and
   complete is the *resource-list category* (`structuredefinition-category`, e.g. `Clinical.Diagnostics`). Levels have
   to be derived (section c).
3. **The Definition/Request/Event pattern is machine-readable** in every resource StructureDefinition, but it does not
   match the lists on `workflow.html` exactly (section d).

---

## a) FHIR NPM package registries

Specification: https://hl7.org/fhir/R5/packages.html (R5 "FHIR NPM Packages"). It names `packages.fhir.org` as the
registry, `packages2.fhir.org` as "a secondary package registry", and points to the Simplifier package API
(https://app.swaggerhub.com/apis-docs/firely/Simplifier.net_FHIR_Package_API). The older Confluence page "NPM Package
Specification" could not be fetched (HTTP 405).

### Endpoints (observed)

`packages.fhir.org` and `packages.simplifier.net` are the same service (identical responses, `Server: Microsoft-IIS`).

| Purpose | packages.fhir.org / packages.simplifier.net | packages2.fhir.org |
|---|---|---|
| Version listing | `GET https://packages.fhir.org/{name}` | `GET https://packages2.fhir.org/packages/{name}` |
| Tarball | `GET https://packages.fhir.org/{name}/{version}` → 200, `Content-Type: application/tar+gzip` (also `/{name}/-/{name}-{version}.tgz`) | `GET https://packages2.fhir.org/packages/{name}/{version}` → **302** to `https://packages-cdn.fhir.org/web/{name}-{version}.tgz` (`application/octet-stream`) |
| `latest` as version | 404 | 302 to the latest tarball |
| Version wildcard (`5.4.x`) | 404 (tested on 2026-12-22) | 404 ("not known by this server") — resolve wildcards client-side |
| Catalog search | `GET /catalog?name=…` (also `canonical=`, `fhirversion=`) | `GET /packages/catalog?name=…` (also `canonical=`, `fhirversion=`; `op=` is rejected) |
| Unknown package | 404, empty body | 404, `{"error":"Package \"x\" not found"}` |
| `HEAD` | **405** (use `GET`) | 200 |

Core releases are also served by hl7.org itself, with CORS: `https://hl7.org/fhir/R4/hl7.fhir.r4.core.tgz` (observed
200, 4,531,911 bytes, `access-control-allow-origin: *`).

### Response formats (observed)

Version listing — NPM-registry style, but the two services differ in detail:

```jsonc
// packages.fhir.org/hl7.fhir.r4.core
{ "_id": "hl7.fhir.r4.core", "name": "hl7.fhir.r4.core", "description": "…",
  "dist-tags": { "latest": "4.0.1" },
  "versions": { "4.0.1": { "name": "…", "version": "4.0.1", "description": "None.",
      "dist": { "shasum": "0e4b8d…", "tarball": "https://packages.simplifier.net/hl7.fhir.r4.core/4.0.1" },
      "fhirVersion": "R4", "url": "https://packages.simplifier.net/hl7.fhir.r4.core/4.0.1" } } }

// packages2.fhir.org/packages/hl7.fhir.r4.core
{ "_id": "…", "name": "…", "dist-tags": { "latest": "4.0.1" },
  "versions": { "4.0.1": { "name": "…", "_id": "hl7.fhir.r4.core@4.0.1", "version": "4.0.1",
      "date": "2019-10-30T12:00:00.000Z", "fhirVersion": "4.0.1", "kind": "fhir.core", "count": 96800,
      "canonical": "http://hl7.org/fhir", "url": "https://packages-cdn.fhir.org/web/hl7.fhir.r4.core-4.0.1.tgz",
      "dist": { "shasum": "6365ee…", "tarball": "https://packages-cdn.fhir.org/web/…tgz", "integrity": "sha512-…", "signatures": [ … ] },
      "homepage": "…", "license": "CC0-1.0", "author": { "name": "HL7 Inc" }, "description": "…" } } }
```

Catalog search — a JSON array, **different key casing**:

```jsonc
// packages.fhir.org/catalog?name=hl7.fhir.r4.core
[ { "Name": "hl7.fhir.r4.core", "Description": "…", "FhirVersion": "R4" }, … ]
// packages2.fhir.org/packages/catalog?name=hl7.fhir.r4.core
[ { "name": "hl7.fhir.r4.core", "version": "4.0.1", "fhirVersion": "4.0.1", "canonical": "http://hl7.org/fhir",
    "kind": "fhir.core", "url": "https://packages-cdn.fhir.org/web/…tgz", "date": "…", "count": 96800, "description": "…" }, … ]
```

Implementation notes: `fhirVersion` is `"R4"` on one service and `"4.0.1"` on the other. `dist-tags.latest` can be a
pre-release (`hl7.fhir.uv.subscriptions-backport` → `1.2.0-ballot` on packages2, `1.1.0` on Simplifier). The `versions`
object is not sorted. Catalog `name=` is a substring match.

### CORS (observed with `-H "Origin: https://example.org"`)

| Host | `GET` response headers | Preflight (`OPTIONS`) |
|---|---|---|
| packages.fhir.org | `Access-Control-Allow-Origin: *` (metadata, catalog, tarball, and on 404) | 204, `Allow-Methods: GET`, `Allow-Headers: accept`, `Allow-Origin: *` |
| packages.simplifier.net | same as above | same as above |
| packages2.fhir.org | `Access-Control-Allow-Origin: https://example.org` (echoes the origin; echoes `null` too), `Access-Control-Allow-Credentials: true`, `Vary: Origin` | 204, `Allow-Methods: GET,HEAD,PUT,PATCH,POST,DELETE` |
| packages-cdn.fhir.org | `access-control-allow-origin: *`, `access-control-expose-headers: Content-Length, ETag`; honours `Range` | `OPTIONS` → 405, but a plain `GET` needs no preflight |
| hl7.org/fhir/R4/*.tgz, *.zip | `access-control-allow-origin: *`, `allow-methods: GET, HEAD, OPTIONS` | not tested |

Browser `fetch(url)` works against all of them as long as the request stays "simple" (no custom headers). The
packages2 → CDN redirect is cross-origin; after it the browser sends `Origin: null`, which the CDN's `*` accepts
(tested with `Origin: null`). Simplifier tarball responses carry `Content-Length` but do not expose it via
`Access-Control-Expose-Headers`; only the CDN does, so progress bars are reliable only there.

#### Browser check (2026-12-22)

A page on `http://localhost` in Chromium 156 loaded packages with the loader of the extension and with plain `fetch`:

- `packages2.fhir.org`: version listing 200; tarball 200 after the redirect to `packages-cdn.fhir.org`, readable
  (`response.type` is `cors`, `response.redirected` is `true`); unknown package 404 with a readable body.
- `packages.fhir.org`: tarball 200 without a redirect; unknown package 404 with an empty body.
- R4, R4B, R5 and `de.basisprofil.r4` 1.5.0 were loaded side by side from `packages2.fhir.org` and scanned in 10.5 s. A
  second visit took them from IndexedDB in milliseconds and sent no request.
- With the content security policy `connect-src 'self' https://packages2.fhir.org` the listing works and the tarball is
  blocked at the redirect. A policy has to name `https://packages-cdn.fhir.org` as well.

The check has been automated since: `npm run fhir:smoke:browser` (`extension/test/network/`) loads a package, its version
listing and an unknown package from `packages2.fhir.org` and `packages.fhir.org` in a real browser, and the workflow
`registry-smoke.yml` runs it every week. Against a local server that passes the public registry on without
`Access-Control-Allow-Origin` it fails, with that header it passes.

### Tarball sizes (observed)

| Package | packages.fhir.org / Simplifier | packages2 / CDN | Uncompressed | Files |
|---|---|---|---|---|
| hl7.fhir.r4.core 4.0.1 | 12,815,597 B (12.2 MiB) | **4,531,911 B (4.3 MiB)** | 49.1 MB / 41.2 MB | 5046 / 4742 tar entries |
| hl7.fhir.r4b.core 4.3.0 | 14,379,163 B (13.7 MiB) | identical file | 70.5 MB | 3914 |
| hl7.fhir.r5.core 5.0.0 | 17,057,450 B (16.3 MiB) | identical file | 89.7 MB | 3835 |

The two R4 core tarballs are **different files** (different SHA-1). `StructureDefinition-Patient.json` is byte-identical
in both; the Simplifier one additionally has top-level `openapi/` and `other/` folders and three more
StructureDefinitions. Do not pin a checksum across registries. Prefer the CDN/hl7.org copy for R4 (a third of the size).

Other packages (CDN sizes): `hl7.fhir.uv.extensions.r4#5.4.1` 0.84 MB; `hl7.fhir.uv.extensions.r5#5.4.1` 1.34 MB;
`hl7.fhir.uv.xver-r5.r4#0.1.0` 12.3 MB; `hl7.terminology.r4#7.5.0` 4.9 MB;
`hl7.fhir.uv.subscriptions-backport.r4#1.1.0` 79 kB.

Browser handling without dependencies: `response.body.pipeThrough(new DecompressionStream('gzip'))` plus a small tar
reader (512-byte headers; honour `ustar` prefix and pax/long-name entries). Only read `package/package.json`,
`package/.index.json` and `package/StructureDefinition-*.json`. In R4 core that is 658 of about 4,580 files but two thirds
of the JSON bytes (19.8 MB of 30 MB); the 147 resource-type definitions alone are 11.9 MB, so keep only the fields you
need (name, url, kind, type, derivation, category, fmm, mappings, element paths/types). Cache parsed
results in IndexedDB.

### Tarball layout

Per spec: a tarball with a `package` folder containing `package.json`, the resources, optionally an `example(s)`
folder, and an `.index.json` "in both folders". "Packages may contain additional folders … but their use is not
defined."

Observed:

- R4 core (Simplifier): `package/` (4583 entries, flat), `openapi/`, `other/` at top level.
- R4 core (CDN): `package/` only.
- R5 core: `package/` plus `package/openapi`, `package/other`, `package/xml` (XSD + Schematron per resource).
- File naming: `{ResourceType}-{id}.json`, e.g. `StructureDefinition-Patient.json`,
  `StructureDefinition-patient-birthPlace.json`. This is a convention, not a guarantee; in the xver package the file is
  `StructureDefinition-ext-R5-PlanDefinition.act.linkId.json`. Always go through `.index.json` or the parsed resource.
- R4 core contents: 658 StructureDefinition, 1400 SearchParameter, 1316 ValueSet, 1062 CodeSystem, 80 ConceptMap,
  47 OperationDefinition, 2 StructureMap, …

`package.json` (R4 core, Simplifier copy): `name`, `version`, `fhir-version-list` (older name of `fhirVersions`; the
CDN copy uses `fhirVersions`), `type` (`fhir.core`; IGs use `IG`), `license`, `title`, `description`, `author`, `url`,
`canonical`, `homepage`, `tools-version`. IG packages add `dependencies`, e.g. xver-r5.r4:
`{"hl7.fhir.r4.core":"4.0.1","hl7.terminology.r4":"7.1.0","hl7.fhir.uv.extensions.r4":"5.2.0"}`. A dependency on a core
package is required by the spec and tells you the FHIR version.

`.index.json`: `{ "index-version": 1|2, "files": [ { … } ] }`. Spec field list for version 2: `filename`,
`resourceType`, `id`, `url`, `version`, `kind`, `type`, `supplements`, `content`. Observed:

| Package | index-version | Keys present |
|---|---|---|
| hl7.fhir.r4.core 4.0.1 | 1 | filename, resourceType, id, url, version, kind, type |
| hl7.fhir.r5.core 5.0.0 | 2 | + supplements, content |
| hl7.fhir.uv.extensions.r4 5.4.1, xver-r5.r4 0.1.0 | 2 | + content, **derivation**, valueSet |

Robustness cases seen in real packages:

- The index is "optional" and derived. `hl7.fhir.uv.subscriptions-backport.r4#1.1.0` ships `"files": []` although the
  folder holds 28 resources, and its `package.json` has no `name`. **Fall back to scanning file names / parsing files
  when the index is missing or empty.**
- `derivation` is absent from the core indexes, so "resource vs profile" cannot be decided from the R4 core index
  alone (see b).
- `kind`/`type` in the index are copied from any resource with string properties of that name (for a SearchParameter,
  `type` is `token`).

---

## b) Classifying StructureDefinitions

Counts are from `hl7.fhir.r4.core#4.0.1` (658 StructureDefinitions).

| Category | Rule | R4 count / examples |
|---|---|---|
| **Resource type** (concrete) | `kind = "resource"` and `derivation = "specialization"` and `abstract = false` | 146 |
| Abstract base resources | `kind = "resource"` and `abstract = true` | `Resource` (no `derivation`, no `baseDefinition`), `DomainResource`. R5 adds `CanonicalResource`, `MetadataResource` |
| **Profile on a resource** | `kind = "resource"` and `derivation = "constraint"`; `type` = the constrained resource type; `baseDefinition` = parent profile or the resource | 43 (e.g. `bp`: type `Observation`) |
| **Extension definition** | `kind = "complex-type"`, `type = "Extension"`, `derivation = "constraint"` | 396. `context[]` says where it may be used |
| Extension data type itself | `type = "Extension"`, `derivation = "specialization"` | 1 |
| Complex data types | `kind = "complex-type"`, `derivation = "specialization"`, `type ≠ "Extension"` | 38 (+ abstract `Element`, `BackboneElement`) |
| Data type profiles | `kind = "complex-type"`, `derivation = "constraint"`, `type ≠ "Extension"` | 5 (e.g. `SimpleQuantity`, `MoneyQuantity`) |
| Primitive types | `kind = "primitive-type"` | 20 (R5: 21) |
| **Logical models** | `kind = "logical"` | R4: `Definition`, `Event`, `Request`, `FiveWs`, `MetadataResource`. R5: + `Participant…`, `Product`, `Publishable`, `Shareable` |

Notes:

- `type` is a bare name for FHIR-defined types; logical models in IGs normally use a full URL as `type`.
- With only the R4 core index (no `derivation`): a resource-kind entry is a base resource iff `id === type`; otherwise
  it is a profile. For IG packages read `derivation` from the index when present, else from the file.
- A profile's resource type is `type`; never parse it out of `baseDefinition`, which may be another profile.
- R5 marks interfaces with the extension `structuredefinition-interface`; exclude `abstract = true` from pickers.
- Field definitions: https://hl7.org/fhir/R4/structuredefinition.html (`kind`, `abstract`, `type`, `baseDefinition`,
  `derivation`).

---

## c) "Level 1–5" organisation of the specification

### What the spec defines

The front page groups **modules** (not resources) into five levels. The levels have a number and a descriptive
sentence; they are **not** named "Foundation … Reasoning". Source: https://hl7.org/fhir/R4/index.html ,
https://hl7.org/fhir/R5/index.html . The same diagram is on https://hl7.org/fhir/R4/modules.html , which adds: "the
modules are organized into 3 groups: Infrastructure …, Content …, Reasoning".

| Level | Sentence on the page | Modules (R4) | R5 difference |
|---|---|---|---|
| 1 | Basic framework on which the specification is built | Foundation | — |
| 2 | Supporting implementation and binding to external specifications | Implementer Support, Security & Privacy, Conformance, Terminology, Exchange | Exchange additionally lists Subscriptions |
| 3 | Linking to real world concepts in the healthcare system | Administration | — |
| 4 | Record-keeping and Data Exchange for the healthcare process | Clinical, Diagnostics, Medications, Workflow, Financial | — |
| 5 | Providing the ability to reason about the healthcare process | Clinical Reasoning | **+ Medication Definition** (module page also exists in R4B, not in R4) |

The front page lists only a few example resources per module ("etc."). Each module page
(`https://hl7.org/fhir/R4/{foundation|implsupport|secpriv|conformance|terminology|exchange|administration|clinicalsummary|diagnostics|medications|workflow|financial|clinicalreasoning}-module.html`)
has an "Index" of its resources, but:

- 40 of the 146 R4 resource types appear in **no** module index (e.g. `Communication`, `ChargeItem`,
  `ResearchStudy`, all `MedicinalProduct*`). *(Corrected on import: the note originally said 46 and also named
  `Task` and `SupplyRequest`. The complete table below and the companion JSON, which include the hand-transcribed
  Workflow module index, list both under Workflow and give 40.)*
- Several appear in more than one (e.g. `Account`: Administration + Financial; `PlanDefinition`: Workflow + Clinical
  Reasoning; `ServiceRequest`: Diagnostics + Workflow).

So there is **no official, complete resource → level table**. Any such table is a derivation.

### What is complete and machine-readable: the resource-list category

https://hl7.org/fhir/R4/resourcelist.html arranges every resource in a grid of five rows — **Foundation, Base,
Clinical, Financial, Specialized** — each with sub-columns. The same value is in every resource StructureDefinition:

```json
{ "url": "http://hl7.org/fhir/StructureDefinition/structuredefinition-category", "valueString": "Clinical.Diagnostics" }
```

Present on all 146 R4 resources (missing on 2 of 141 in R4B and on none of the 158 concrete ones in R5). The string
is HTML-escaped in the package (`"Clinical.Request &amp; Response"`) — unescape it. These five rows are probably what a
user means by "levels"; they are close to, but not the same as, the five module levels.

Recommended implementation: filter primarily by **category** (authoritative, complete, read at load time). Offer
"Level 1–5" as a derived convenience with this documented heuristic, used for the `Suggested level` column below:

| Category | Suggested level |
|---|---|
| `Foundation.Conformance`, `Foundation.Terminology`, `Foundation.Security` | 2 |
| `Foundation.Documents`, `Foundation.Other` | 1 if listed in the Foundation module index, else 2 |
| `Base.*` | 3 |
| `Clinical.*`, `Financial.*` | 4 |
| `Specialized.*` | 5 |

This heuristic is mine, not HL7's. It yields 10 / 20 / 26 / 55 / 35 resources for levels 1–5 in R4. It disagrees with
module membership in places (e.g. `Encounter` is `Base.Management` → 3, `Schedule` is `Base.Workflow` → 3,
`PlanDefinition` is `Specialized` → 5 but is also in the level-4 Workflow module). Where it matters, show the module
names too.

### "Level" may also mean maturity (FMM)

The resource list has a "Maturity" tab grouping resources into "Level 0 … Level 5". That is the FHIR Maturity Model:

```json
{ "url": "http://hl7.org/fhir/StructureDefinition/structuredefinition-fmm", "valueInteger": 2 }
```

Present on every resource StructureDefinition in R4, R4B and R5, next to
`structuredefinition-standards-status` (`valueCode`: `normative` | `trial-use` | `draft` | `informative` …) and
`structuredefinition-wg`. FMM runs 0–5, with normative shown as "N". Definition:
https://hl7.org/fhir/R4/versions.html#maturity . **Clarify with the requester which "level" is meant**; both are cheap
to support because both come from the StructureDefinition.

> **Editorial note.** The extension uses neither the front-page module levels (the column `Level(s) of those modules`
> below, `moduleLevels` in the companion JSON) nor the `Suggested level` heuristic of this section. It offers the
> category itself as a filter. See [ADR-0007](../adr/0007-no-fhir-content-scan-packages.md).

### Complete R4 table (146 resource types)

Columns: `Category` is from the package. `Module index` is where the resource is listed in a module page's Index
section. `Module level(s)` are the front-page levels of those modules. `Suggested level` is the heuristic above. `FMM`
and `Status` are from the package. The two workflow columns are explained in section d.

| Resource | Category (`structuredefinition-category`) | Module index membership (module pages) | Level(s) of those modules | Suggested level (heuristic) | FMM | Status | Workflow pattern (package mapping) | Workflow pattern (workflow.html list) |
|---|---|---|---|---|---|---|---|---|
| Account | Financial.General | administration, financial | 3, 4 | 4 | 2 | trial-use | — | — |
| ActivityDefinition | Specialized.Definitional Artifacts | workflow, clinicalreasoning | 4, 5 | 5 | 2 | trial-use | Definition | Definition |
| AdverseEvent | Clinical.Summary | clinicalsummary | 4 | 4 | 0 | trial-use | — | — |
| AllergyIntolerance | Clinical.Summary | clinicalsummary | 4 | 4 | 3 | trial-use | — | — |
| Appointment | Base.Workflow | administration, workflow | 3, 4 | 3 | 3 | trial-use | Request | Request |
| AppointmentResponse | Base.Workflow | administration, workflow | 3, 4 | 3 | 3 | trial-use | Request | Request |
| AuditEvent | Foundation.Security | secpriv | 2 | 2 | 3 | trial-use | Event | — |
| Basic | Foundation.Other | foundation | 1 | 1 | 1 | trial-use | — | — |
| Binary | Foundation.Other | foundation | 1 | 1 | 5 | normative | — | — |
| BiologicallyDerivedProduct | Base.Entities | — | — | 3 | 0 | trial-use | — | — |
| BodyStructure | Clinical.Diagnostics | diagnostics | 4 | 4 | 1 | trial-use | — | — |
| Bundle | Foundation.Other | foundation | 1 | 1 | 5 | normative | — | — |
| CapabilityStatement | Foundation.Conformance | conformance | 2 | 2 | 5 | normative | — | — |
| CarePlan | Clinical.Care Provision | clinicalsummary | 4 | 4 | 2 | trial-use | Request | Request |
| CareTeam | Clinical.Care Provision | clinicalsummary | 4 | 4 | 2 | trial-use | — | — |
| CatalogEntry | Foundation.Documents | — | — | 2 | 0 | trial-use | — | — |
| ChargeItem | Financial.General | — | — | 4 | 0 | trial-use | Event | Event |
| ChargeItemDefinition | Financial.General | — | — | 4 | 0 | trial-use | — | — |
| Claim | Financial.Billing | financial | 4 | 4 | 2 | trial-use | Request | Request |
| ClaimResponse | Financial.Billing | financial | 4 | 4 | 2 | trial-use | Event | Event |
| ClinicalImpression | Clinical.Summary | clinicalsummary | 4 | 4 | 0 | trial-use | Event | Event |
| CodeSystem | Foundation.Terminology | terminology | 2 | 2 | 5 | normative | — | — |
| Communication | Clinical.Request & Response | — | — | 4 | 2 | trial-use | Event | Event |
| CommunicationRequest | Clinical.Request & Response | — | — | 4 | 2 | trial-use | Request | Request |
| CompartmentDefinition | Foundation.Conformance | conformance | 2 | 2 | 1 | trial-use | — | — |
| Composition | Foundation.Documents | foundation | 1 | 1 | 2 | trial-use | Event | Event |
| ConceptMap | Foundation.Terminology | terminology | 2 | 2 | 3 | trial-use | — | — |
| Condition | Clinical.Summary | clinicalsummary | 4 | 4 | 3 | trial-use | Event | Event |
| Consent | Foundation.Security | secpriv | 2 | 2 | 2 | trial-use | Event | Event |
| Contract | Financial.General | financial | 4 | 4 | 1 | trial-use | Request | Request |
| Coverage | Financial.Support | financial | 4 | 4 | 2 | trial-use | Event | Event |
| CoverageEligibilityRequest | Financial.Support | financial | 4 | 4 | 2 | trial-use | Request | Request |
| CoverageEligibilityResponse | Financial.Support | financial | 4 | 4 | 2 | trial-use | Event | Event |
| DetectedIssue | Clinical.Summary | clinicalsummary | 4 | 4 | 1 | trial-use | Event | — |
| Device | Base.Entities | administration | 3 | 3 | 2 | trial-use | — | — |
| DeviceDefinition | Specialized.Definitional Artifacts | administration | 3 | 5 | 0 | trial-use | — | — |
| DeviceMetric | Base.Entities | administration | 3 | 3 | 1 | trial-use | — | — |
| DeviceRequest | Clinical.Request & Response | workflow | 4 | 4 | 1 | trial-use | Request | Request |
| DeviceUseStatement | Clinical.Request & Response | workflow | 4 | 4 | 0 | trial-use | Event | Event |
| DiagnosticReport | Clinical.Diagnostics | diagnostics | 4 | 4 | 3 | trial-use | Event | Event |
| DocumentManifest | Foundation.Documents | foundation | 1 | 1 | 2 | trial-use | Event | Event |
| DocumentReference | Foundation.Documents | foundation | 1 | 1 | 3 | trial-use | Event | Event |
| EffectEvidenceSynthesis | Specialized.Evidence-Based Medicine | — | — | 5 | 0 | trial-use | Definition | — |
| Encounter | Base.Management | administration | 3 | 3 | 2 | trial-use | Event | Event |
| Endpoint | Base.Entities | administration | 3 | 3 | 2 | trial-use | — | — |
| EnrollmentRequest | Financial.Support | financial | 4 | 4 | 0 | trial-use | Request | Request |
| EnrollmentResponse | Financial.Support | financial | 4 | 4 | 0 | trial-use | Event | Event |
| EpisodeOfCare | Base.Management | administration | 3 | 3 | 2 | trial-use | Event | Event |
| EventDefinition | Specialized.Definitional Artifacts | — | — | 5 | 0 | trial-use | Definition | — |
| Evidence | Specialized.Evidence-Based Medicine | — | — | 5 | 0 | trial-use | Definition | — |
| EvidenceVariable | Specialized.Evidence-Based Medicine | — | — | 5 | 0 | trial-use | Definition | — |
| ExampleScenario | Foundation.Conformance | — | — | 2 | 0 | trial-use | — | — |
| ExplanationOfBenefit | Financial.General | financial | 4 | 4 | 2 | trial-use | Event | Event |
| FamilyMemberHistory | Clinical.Summary | clinicalsummary | 4 | 4 | 2 | trial-use | Event | Event |
| Flag | Base.Management | administration | 3 | 3 | 1 | trial-use | — | — |
| Goal | Clinical.Care Provision | clinicalsummary | 4 | 4 | 2 | trial-use | — | — |
| GraphDefinition | Foundation.Conformance | — | — | 2 | 1 | trial-use | — | — |
| Group | Base.Individuals | administration | 3 | 3 | 1 | trial-use | — | — |
| GuidanceResponse | Clinical.Request & Response | clinicalreasoning | 5 | 4 | 2 | trial-use | Event | Event |
| HealthcareService | Base.Entities | administration | 3 | 3 | 2 | trial-use | — | — |
| ImagingStudy | Clinical.Diagnostics | diagnostics | 4 | 4 | 3 | trial-use | Event | Event |
| Immunization | Clinical.Medications | medications | 4 | 4 | 3 | trial-use | Event | Event |
| ImmunizationEvaluation | Clinical.Medications | medications | 4 | 4 | 0 | trial-use | Event | — |
| ImmunizationRecommendation | Clinical.Medications | medications | 4 | 4 | 1 | trial-use | Request | Request |
| ImplementationGuide | Foundation.Conformance | conformance | 2 | 2 | 1 | trial-use | — | — |
| InsurancePlan | Financial.General | — | — | 4 | 0 | trial-use | — | — |
| Invoice | Financial.Billing | — | — | 4 | 0 | trial-use | — | — |
| Library | Base.Management | clinicalreasoning | 5 | 3 | 2 | trial-use | — | — |
| Linkage | Foundation.Other | — | — | 2 | 0 | trial-use | — | — |
| List | Base.Management | foundation | 1 | 3 | 1 | trial-use | — | — |
| Location | Base.Entities | administration | 3 | 3 | 3 | trial-use | — | — |
| Measure | Specialized.Quality Reporting & Testing | clinicalreasoning | 5 | 5 | 2 | trial-use | Definition | Definition |
| MeasureReport | Specialized.Quality Reporting & Testing | clinicalreasoning | 5 | 5 | 2 | trial-use | — | Event |
| Media | Clinical.Diagnostics | diagnostics | 4 | 4 | 1 | trial-use | Event | Event |
| Medication | Clinical.Medications | medications | 4 | 4 | 3 | trial-use | — | — |
| MedicationAdministration | Clinical.Medications | medications | 4 | 4 | 2 | trial-use | Event | Event |
| MedicationDispense | Clinical.Medications | medications | 4 | 4 | 2 | trial-use | Event | Event |
| MedicationKnowledge | Clinical.Medications | medications | 4 | 4 | 0 | trial-use | — | — |
| MedicationRequest | Clinical.Medications | medications | 4 | 4 | 3 | trial-use | Request | Request |
| MedicationStatement | Clinical.Medications | medications | 4 | 4 | 3 | trial-use | Event | Event |
| MedicinalProduct | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductAuthorization | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductContraindication | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductIndication | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductIngredient | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductInteraction | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductManufactured | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductPackaged | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductPharmaceutical | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MedicinalProductUndesirableEffect | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| MessageDefinition | Foundation.Conformance | foundation | 1 | 2 | 1 | trial-use | — | — |
| MessageHeader | Foundation.Other | foundation | 1 | 1 | 4 | trial-use | — | — |
| MolecularSequence | Clinical.Diagnostics | diagnostics | 4 | 4 | 1 | trial-use | — | — |
| NamingSystem | Foundation.Terminology | terminology | 2 | 2 | 1 | trial-use | — | — |
| NutritionOrder | Clinical.Care Provision | workflow | 4 | 4 | 2 | trial-use | Request | Request |
| Observation | Clinical.Diagnostics | diagnostics | 4 | 4 | 5 | normative | Event | Event |
| ObservationDefinition | Specialized.Definitional Artifacts | — | — | 5 | 0 | trial-use | — | — |
| OperationDefinition | Foundation.Conformance | conformance | 2 | 2 | 5 | normative | Definition | Definition |
| OperationOutcome | Foundation.Other | foundation | 1 | 1 | 5 | normative | — | — |
| Organization | Base.Entities | administration | 3 | 3 | 3 | trial-use | — | — |
| OrganizationAffiliation | Base.Entities | — | — | 3 | 0 | trial-use | — | — |
| Parameters | Foundation.Other | foundation | 1 | 1 | 5 | normative | — | — |
| Patient | Base.Individuals | administration, clinicalsummary | 3, 4 | 3 | 5 | normative | — | — |
| PaymentNotice | Financial.Payment | financial | 4 | 4 | 2 | trial-use | Event | Event |
| PaymentReconciliation | Financial.Payment | financial | 4 | 4 | 2 | trial-use | Event | Event |
| Person | Base.Individuals | administration | 3 | 3 | 2 | trial-use | — | — |
| PlanDefinition | Specialized.Definitional Artifacts | workflow, clinicalreasoning | 4, 5 | 5 | 2 | trial-use | Definition | Definition |
| Practitioner | Base.Individuals | administration | 3 | 3 | 3 | trial-use | — | — |
| PractitionerRole | Base.Individuals | administration | 3 | 3 | 2 | trial-use | — | — |
| Procedure | Clinical.Summary | clinicalsummary | 4 | 4 | 3 | trial-use | Event | Event |
| Provenance | Foundation.Security | secpriv | 2 | 2 | 3 | trial-use | Event | — |
| Questionnaire | Specialized.Definitional Artifacts | foundation | 1 | 5 | 3 | trial-use | Definition | Definition |
| QuestionnaireResponse | Clinical.Diagnostics | foundation | 1 | 4 | 3 | trial-use | Event | Event |
| RelatedPerson | Base.Individuals | administration | 3 | 3 | 2 | trial-use | — | — |
| RequestGroup | Clinical.Care Provision | clinicalreasoning | 5 | 4 | 2 | trial-use | Request | — |
| ResearchDefinition | Specialized.Evidence-Based Medicine | — | — | 5 | 0 | trial-use | Definition | — |
| ResearchElementDefinition | Specialized.Evidence-Based Medicine | — | — | 5 | 0 | trial-use | Definition | — |
| ResearchStudy | Specialized.Public Health & Research | — | — | 5 | 1 | trial-use | — | — |
| ResearchSubject | Specialized.Public Health & Research | — | — | 5 | 1 | trial-use | — | — |
| RiskAssessment | Clinical.Care Provision | clinicalsummary | 4 | 4 | 1 | trial-use | Event | Event |
| RiskEvidenceSynthesis | Specialized.Evidence-Based Medicine | — | — | 5 | 0 | trial-use | Definition | — |
| Schedule | Base.Workflow | administration, workflow | 3, 4 | 3 | 3 | trial-use | — | — |
| SearchParameter | Foundation.Conformance | conformance | 2 | 2 | 3 | trial-use | — | — |
| ServiceRequest | Clinical.Care Provision | diagnostics, workflow | 4 | 4 | 2 | trial-use | Request | Request |
| Slot | Base.Workflow | administration, workflow | 3, 4 | 3 | 3 | trial-use | — | — |
| Specimen | Clinical.Diagnostics | diagnostics | 4 | 4 | 2 | trial-use | — | — |
| SpecimenDefinition | Specialized.Definitional Artifacts | — | — | 5 | 0 | trial-use | — | — |
| StructureDefinition | Foundation.Conformance | conformance | 2 | 2 | 5 | normative | — | — |
| StructureMap | Foundation.Conformance | implsupport | 2 | 2 | 2 | trial-use | — | — |
| Subscription | Foundation.Other | foundation | 1 | 1 | 3 | trial-use | — | — |
| Substance | Base.Entities | administration | 3 | 3 | 2 | trial-use | — | — |
| SubstanceNucleicAcid | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| SubstancePolymer | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| SubstanceProtein | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| SubstanceReferenceInformation | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| SubstanceSourceMaterial | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| SubstanceSpecification | Specialized.Medication Definition | — | — | 5 | 0 | trial-use | — | — |
| SupplyDelivery | Clinical.Request & Response | workflow | 4 | 4 | 1 | trial-use | Event | Event |
| SupplyRequest | Clinical.Request & Response | workflow | 4 | 4 | 1 | trial-use | Request | Request |
| Task | Base.Workflow | workflow | 4 | 3 | 2 | trial-use | Event, Request | Request, Event |
| TerminologyCapabilities | Foundation.Terminology | terminology | 2 | 2 | 0 | trial-use | — | — |
| TestReport | Specialized.Quality Reporting & Testing | implsupport | 2 | 5 | 0 | trial-use | — | — |
| TestScript | Specialized.Quality Reporting & Testing | implsupport | 2 | 5 | 2 | trial-use | — | — |
| ValueSet | Foundation.Terminology | terminology | 2 | 2 | 5 | normative | — | — |
| VerificationResult | Base.Workflow | — | — | 3 | 0 | trial-use | — | — |
| VisionPrescription | Clinical.Care Provision | workflow, financial | 4 | 4 | 2 | trial-use | Request | Request |

The same data as compact JSON (`c` category, `m` module indexes, `l` suggested level, `fmm`, `wf` workflow pattern
from the package):

```json
{
 "Account": {"c":"Financial.General","m":["administration","financial"],"l":4,"fmm":2,"wf":[]},
 "ActivityDefinition": {"c":"Specialized.Definitional Artifacts","m":["workflow","clinicalreasoning"],"l":5,"fmm":2,"wf":["Definition"]},
 "AdverseEvent": {"c":"Clinical.Summary","m":["clinicalsummary"],"l":4,"fmm":0,"wf":[]},
 "AllergyIntolerance": {"c":"Clinical.Summary","m":["clinicalsummary"],"l":4,"fmm":3,"wf":[]},
 "Appointment": {"c":"Base.Workflow","m":["administration","workflow"],"l":3,"fmm":3,"wf":["Request"]},
 "AppointmentResponse": {"c":"Base.Workflow","m":["administration","workflow"],"l":3,"fmm":3,"wf":["Request"]},
 "AuditEvent": {"c":"Foundation.Security","m":["secpriv"],"l":2,"fmm":3,"wf":["Event"]},
 "Basic": {"c":"Foundation.Other","m":["foundation"],"l":1,"fmm":1,"wf":[]},
 "Binary": {"c":"Foundation.Other","m":["foundation"],"l":1,"fmm":5,"wf":[]},
 "BiologicallyDerivedProduct": {"c":"Base.Entities","m":[],"l":3,"fmm":0,"wf":[]},
 "BodyStructure": {"c":"Clinical.Diagnostics","m":["diagnostics"],"l":4,"fmm":1,"wf":[]},
 "Bundle": {"c":"Foundation.Other","m":["foundation"],"l":1,"fmm":5,"wf":[]},
 "CapabilityStatement": {"c":"Foundation.Conformance","m":["conformance"],"l":2,"fmm":5,"wf":[]},
 "CarePlan": {"c":"Clinical.Care Provision","m":["clinicalsummary"],"l":4,"fmm":2,"wf":["Request"]},
 "CareTeam": {"c":"Clinical.Care Provision","m":["clinicalsummary"],"l":4,"fmm":2,"wf":[]},
 "CatalogEntry": {"c":"Foundation.Documents","m":[],"l":2,"fmm":0,"wf":[]},
 "ChargeItem": {"c":"Financial.General","m":[],"l":4,"fmm":0,"wf":["Event"]},
 "ChargeItemDefinition": {"c":"Financial.General","m":[],"l":4,"fmm":0,"wf":[]},
 "Claim": {"c":"Financial.Billing","m":["financial"],"l":4,"fmm":2,"wf":["Request"]},
 "ClaimResponse": {"c":"Financial.Billing","m":["financial"],"l":4,"fmm":2,"wf":["Event"]},
 "ClinicalImpression": {"c":"Clinical.Summary","m":["clinicalsummary"],"l":4,"fmm":0,"wf":["Event"]},
 "CodeSystem": {"c":"Foundation.Terminology","m":["terminology"],"l":2,"fmm":5,"wf":[]},
 "Communication": {"c":"Clinical.Request & Response","m":[],"l":4,"fmm":2,"wf":["Event"]},
 "CommunicationRequest": {"c":"Clinical.Request & Response","m":[],"l":4,"fmm":2,"wf":["Request"]},
 "CompartmentDefinition": {"c":"Foundation.Conformance","m":["conformance"],"l":2,"fmm":1,"wf":[]},
 "Composition": {"c":"Foundation.Documents","m":["foundation"],"l":1,"fmm":2,"wf":["Event"]},
 "ConceptMap": {"c":"Foundation.Terminology","m":["terminology"],"l":2,"fmm":3,"wf":[]},
 "Condition": {"c":"Clinical.Summary","m":["clinicalsummary"],"l":4,"fmm":3,"wf":["Event"]},
 "Consent": {"c":"Foundation.Security","m":["secpriv"],"l":2,"fmm":2,"wf":["Event"]},
 "Contract": {"c":"Financial.General","m":["financial"],"l":4,"fmm":1,"wf":["Request"]},
 "Coverage": {"c":"Financial.Support","m":["financial"],"l":4,"fmm":2,"wf":["Event"]},
 "CoverageEligibilityRequest": {"c":"Financial.Support","m":["financial"],"l":4,"fmm":2,"wf":["Request"]},
 "CoverageEligibilityResponse": {"c":"Financial.Support","m":["financial"],"l":4,"fmm":2,"wf":["Event"]},
 "DetectedIssue": {"c":"Clinical.Summary","m":["clinicalsummary"],"l":4,"fmm":1,"wf":["Event"]},
 "Device": {"c":"Base.Entities","m":["administration"],"l":3,"fmm":2,"wf":[]},
 "DeviceDefinition": {"c":"Specialized.Definitional Artifacts","m":["administration"],"l":5,"fmm":0,"wf":[]},
 "DeviceMetric": {"c":"Base.Entities","m":["administration"],"l":3,"fmm":1,"wf":[]},
 "DeviceRequest": {"c":"Clinical.Request & Response","m":["workflow"],"l":4,"fmm":1,"wf":["Request"]},
 "DeviceUseStatement": {"c":"Clinical.Request & Response","m":["workflow"],"l":4,"fmm":0,"wf":["Event"]},
 "DiagnosticReport": {"c":"Clinical.Diagnostics","m":["diagnostics"],"l":4,"fmm":3,"wf":["Event"]},
 "DocumentManifest": {"c":"Foundation.Documents","m":["foundation"],"l":1,"fmm":2,"wf":["Event"]},
 "DocumentReference": {"c":"Foundation.Documents","m":["foundation"],"l":1,"fmm":3,"wf":["Event"]},
 "EffectEvidenceSynthesis": {"c":"Specialized.Evidence-Based Medicine","m":[],"l":5,"fmm":0,"wf":["Definition"]},
 "Encounter": {"c":"Base.Management","m":["administration"],"l":3,"fmm":2,"wf":["Event"]},
 "Endpoint": {"c":"Base.Entities","m":["administration"],"l":3,"fmm":2,"wf":[]},
 "EnrollmentRequest": {"c":"Financial.Support","m":["financial"],"l":4,"fmm":0,"wf":["Request"]},
 "EnrollmentResponse": {"c":"Financial.Support","m":["financial"],"l":4,"fmm":0,"wf":["Event"]},
 "EpisodeOfCare": {"c":"Base.Management","m":["administration"],"l":3,"fmm":2,"wf":["Event"]},
 "EventDefinition": {"c":"Specialized.Definitional Artifacts","m":[],"l":5,"fmm":0,"wf":["Definition"]},
 "Evidence": {"c":"Specialized.Evidence-Based Medicine","m":[],"l":5,"fmm":0,"wf":["Definition"]},
 "EvidenceVariable": {"c":"Specialized.Evidence-Based Medicine","m":[],"l":5,"fmm":0,"wf":["Definition"]},
 "ExampleScenario": {"c":"Foundation.Conformance","m":[],"l":2,"fmm":0,"wf":[]},
 "ExplanationOfBenefit": {"c":"Financial.General","m":["financial"],"l":4,"fmm":2,"wf":["Event"]},
 "FamilyMemberHistory": {"c":"Clinical.Summary","m":["clinicalsummary"],"l":4,"fmm":2,"wf":["Event"]},
 "Flag": {"c":"Base.Management","m":["administration"],"l":3,"fmm":1,"wf":[]},
 "Goal": {"c":"Clinical.Care Provision","m":["clinicalsummary"],"l":4,"fmm":2,"wf":[]},
 "GraphDefinition": {"c":"Foundation.Conformance","m":[],"l":2,"fmm":1,"wf":[]},
 "Group": {"c":"Base.Individuals","m":["administration"],"l":3,"fmm":1,"wf":[]},
 "GuidanceResponse": {"c":"Clinical.Request & Response","m":["clinicalreasoning"],"l":4,"fmm":2,"wf":["Event"]},
 "HealthcareService": {"c":"Base.Entities","m":["administration"],"l":3,"fmm":2,"wf":[]},
 "ImagingStudy": {"c":"Clinical.Diagnostics","m":["diagnostics"],"l":4,"fmm":3,"wf":["Event"]},
 "Immunization": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":3,"wf":["Event"]},
 "ImmunizationEvaluation": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":0,"wf":["Event"]},
 "ImmunizationRecommendation": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":1,"wf":["Request"]},
 "ImplementationGuide": {"c":"Foundation.Conformance","m":["conformance"],"l":2,"fmm":1,"wf":[]},
 "InsurancePlan": {"c":"Financial.General","m":[],"l":4,"fmm":0,"wf":[]},
 "Invoice": {"c":"Financial.Billing","m":[],"l":4,"fmm":0,"wf":[]},
 "Library": {"c":"Base.Management","m":["clinicalreasoning"],"l":3,"fmm":2,"wf":[]},
 "Linkage": {"c":"Foundation.Other","m":[],"l":2,"fmm":0,"wf":[]},
 "List": {"c":"Base.Management","m":["foundation"],"l":3,"fmm":1,"wf":[]},
 "Location": {"c":"Base.Entities","m":["administration"],"l":3,"fmm":3,"wf":[]},
 "Measure": {"c":"Specialized.Quality Reporting & Testing","m":["clinicalreasoning"],"l":5,"fmm":2,"wf":["Definition"]},
 "MeasureReport": {"c":"Specialized.Quality Reporting & Testing","m":["clinicalreasoning"],"l":5,"fmm":2,"wf":[]},
 "Media": {"c":"Clinical.Diagnostics","m":["diagnostics"],"l":4,"fmm":1,"wf":["Event"]},
 "Medication": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":3,"wf":[]},
 "MedicationAdministration": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":2,"wf":["Event"]},
 "MedicationDispense": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":2,"wf":["Event"]},
 "MedicationKnowledge": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":0,"wf":[]},
 "MedicationRequest": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":3,"wf":["Request"]},
 "MedicationStatement": {"c":"Clinical.Medications","m":["medications"],"l":4,"fmm":3,"wf":["Event"]},
 "MedicinalProduct": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductAuthorization": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductContraindication": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductIndication": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductIngredient": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductInteraction": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductManufactured": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductPackaged": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductPharmaceutical": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MedicinalProductUndesirableEffect": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "MessageDefinition": {"c":"Foundation.Conformance","m":["foundation"],"l":2,"fmm":1,"wf":[]},
 "MessageHeader": {"c":"Foundation.Other","m":["foundation"],"l":1,"fmm":4,"wf":[]},
 "MolecularSequence": {"c":"Clinical.Diagnostics","m":["diagnostics"],"l":4,"fmm":1,"wf":[]},
 "NamingSystem": {"c":"Foundation.Terminology","m":["terminology"],"l":2,"fmm":1,"wf":[]},
 "NutritionOrder": {"c":"Clinical.Care Provision","m":["workflow"],"l":4,"fmm":2,"wf":["Request"]},
 "Observation": {"c":"Clinical.Diagnostics","m":["diagnostics"],"l":4,"fmm":5,"wf":["Event"]},
 "ObservationDefinition": {"c":"Specialized.Definitional Artifacts","m":[],"l":5,"fmm":0,"wf":[]},
 "OperationDefinition": {"c":"Foundation.Conformance","m":["conformance"],"l":2,"fmm":5,"wf":["Definition"]},
 "OperationOutcome": {"c":"Foundation.Other","m":["foundation"],"l":1,"fmm":5,"wf":[]},
 "Organization": {"c":"Base.Entities","m":["administration"],"l":3,"fmm":3,"wf":[]},
 "OrganizationAffiliation": {"c":"Base.Entities","m":[],"l":3,"fmm":0,"wf":[]},
 "Parameters": {"c":"Foundation.Other","m":["foundation"],"l":1,"fmm":5,"wf":[]},
 "Patient": {"c":"Base.Individuals","m":["administration","clinicalsummary"],"l":3,"fmm":5,"wf":[]},
 "PaymentNotice": {"c":"Financial.Payment","m":["financial"],"l":4,"fmm":2,"wf":["Event"]},
 "PaymentReconciliation": {"c":"Financial.Payment","m":["financial"],"l":4,"fmm":2,"wf":["Event"]},
 "Person": {"c":"Base.Individuals","m":["administration"],"l":3,"fmm":2,"wf":[]},
 "PlanDefinition": {"c":"Specialized.Definitional Artifacts","m":["workflow","clinicalreasoning"],"l":5,"fmm":2,"wf":["Definition"]},
 "Practitioner": {"c":"Base.Individuals","m":["administration"],"l":3,"fmm":3,"wf":[]},
 "PractitionerRole": {"c":"Base.Individuals","m":["administration"],"l":3,"fmm":2,"wf":[]},
 "Procedure": {"c":"Clinical.Summary","m":["clinicalsummary"],"l":4,"fmm":3,"wf":["Event"]},
 "Provenance": {"c":"Foundation.Security","m":["secpriv"],"l":2,"fmm":3,"wf":["Event"]},
 "Questionnaire": {"c":"Specialized.Definitional Artifacts","m":["foundation"],"l":5,"fmm":3,"wf":["Definition"]},
 "QuestionnaireResponse": {"c":"Clinical.Diagnostics","m":["foundation"],"l":4,"fmm":3,"wf":["Event"]},
 "RelatedPerson": {"c":"Base.Individuals","m":["administration"],"l":3,"fmm":2,"wf":[]},
 "RequestGroup": {"c":"Clinical.Care Provision","m":["clinicalreasoning"],"l":4,"fmm":2,"wf":["Request"]},
 "ResearchDefinition": {"c":"Specialized.Evidence-Based Medicine","m":[],"l":5,"fmm":0,"wf":["Definition"]},
 "ResearchElementDefinition": {"c":"Specialized.Evidence-Based Medicine","m":[],"l":5,"fmm":0,"wf":["Definition"]},
 "ResearchStudy": {"c":"Specialized.Public Health & Research","m":[],"l":5,"fmm":1,"wf":[]},
 "ResearchSubject": {"c":"Specialized.Public Health & Research","m":[],"l":5,"fmm":1,"wf":[]},
 "RiskAssessment": {"c":"Clinical.Care Provision","m":["clinicalsummary"],"l":4,"fmm":1,"wf":["Event"]},
 "RiskEvidenceSynthesis": {"c":"Specialized.Evidence-Based Medicine","m":[],"l":5,"fmm":0,"wf":["Definition"]},
 "Schedule": {"c":"Base.Workflow","m":["administration","workflow"],"l":3,"fmm":3,"wf":[]},
 "SearchParameter": {"c":"Foundation.Conformance","m":["conformance"],"l":2,"fmm":3,"wf":[]},
 "ServiceRequest": {"c":"Clinical.Care Provision","m":["diagnostics","workflow"],"l":4,"fmm":2,"wf":["Request"]},
 "Slot": {"c":"Base.Workflow","m":["administration","workflow"],"l":3,"fmm":3,"wf":[]},
 "Specimen": {"c":"Clinical.Diagnostics","m":["diagnostics"],"l":4,"fmm":2,"wf":[]},
 "SpecimenDefinition": {"c":"Specialized.Definitional Artifacts","m":[],"l":5,"fmm":0,"wf":[]},
 "StructureDefinition": {"c":"Foundation.Conformance","m":["conformance"],"l":2,"fmm":5,"wf":[]},
 "StructureMap": {"c":"Foundation.Conformance","m":["implsupport"],"l":2,"fmm":2,"wf":[]},
 "Subscription": {"c":"Foundation.Other","m":["foundation"],"l":1,"fmm":3,"wf":[]},
 "Substance": {"c":"Base.Entities","m":["administration"],"l":3,"fmm":2,"wf":[]},
 "SubstanceNucleicAcid": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "SubstancePolymer": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "SubstanceProtein": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "SubstanceReferenceInformation": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "SubstanceSourceMaterial": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "SubstanceSpecification": {"c":"Specialized.Medication Definition","m":[],"l":5,"fmm":0,"wf":[]},
 "SupplyDelivery": {"c":"Clinical.Request & Response","m":["workflow"],"l":4,"fmm":1,"wf":["Event"]},
 "SupplyRequest": {"c":"Clinical.Request & Response","m":["workflow"],"l":4,"fmm":1,"wf":["Request"]},
 "Task": {"c":"Base.Workflow","m":["workflow"],"l":3,"fmm":2,"wf":["Event","Request"]},
 "TerminologyCapabilities": {"c":"Foundation.Terminology","m":["terminology"],"l":2,"fmm":0,"wf":[]},
 "TestReport": {"c":"Specialized.Quality Reporting & Testing","m":["implsupport"],"l":5,"fmm":0,"wf":[]},
 "TestScript": {"c":"Specialized.Quality Reporting & Testing","m":["implsupport"],"l":5,"fmm":2,"wf":[]},
 "ValueSet": {"c":"Foundation.Terminology","m":["terminology"],"l":2,"fmm":5,"wf":[]},
 "VerificationResult": {"c":"Base.Workflow","m":[],"l":3,"fmm":0,"wf":[]},
 "VisionPrescription": {"c":"Clinical.Care Provision","m":["workflow","financial"],"l":4,"fmm":2,"wf":["Request"]}
}
```

### R4B and R5 differences in the resource set (from the packages)

- **R4B** (141 concrete types): adds `AdministrableProductDefinition`, `Citation`, `ClinicalUseDefinition`,
  `EvidenceReport`, `Ingredient`, `ManufacturedItemDefinition`, `MedicinalProductDefinition`, `NutritionProduct`,
  `PackagedProductDefinition`, `RegulatedAuthorization`, `SubscriptionStatus`, `SubscriptionTopic`,
  `SubstanceDefinition`; removes `EffectEvidenceSynthesis`, `RiskEvidenceSynthesis`, the ten `MedicinalProduct*`
  resources and `SubstanceNucleicAcid`, `SubstancePolymer`, `SubstanceProtein`, `SubstanceReferenceInformation`,
  `SubstanceSourceMaterial`, `SubstanceSpecification`.
- **R5** (158 concrete types) versus R4: adds `ActorDefinition`, `AdministrableProductDefinition`, `ArtifactAssessment`,
  `BiologicallyDerivedProductDispense`, `Citation`, `ClinicalUseDefinition`, `ConditionDefinition`,
  `DeviceAssociation`, `DeviceDispense`, `DeviceUsage`, `EncounterHistory`, `EvidenceReport`, `FormularyItem`,
  `GenomicStudy`, `ImagingSelection`, `Ingredient`, `InventoryItem`, `InventoryReport`, `ManufacturedItemDefinition`,
  `MedicinalProductDefinition`, `NutritionIntake`, `NutritionProduct`, `PackagedProductDefinition`, `Permission`,
  `RegulatedAuthorization`, `RequestOrchestration`, `Requirements`, `SubscriptionStatus`, `SubscriptionTopic`,
  `SubstanceDefinition`, `TestPlan`, `Transport`; removes `CatalogEntry`, `DeviceUseStatement` (→ `DeviceUsage`),
  `DocumentManifest`, `EffectEvidenceSynthesis`, `Media`, the ten `MedicinalProduct*` resources, `RequestGroup`
  (→ `RequestOrchestration`), `ResearchDefinition`, `ResearchElementDefinition`, `RiskEvidenceSynthesis`,
  `SubstanceSpecification`.
- Category changes for resources present in both R4 and R5: `DocumentReference` `Foundation.Documents` →
  `Clinical.Diagnostics`; `ExampleScenario` `Foundation.Conformance` → `Specialized.Definitional Artifacts`.

Per-version details are in the companion JSON. Because category, FMM and pattern are read from the loaded package, the
extension needs no hard-coded table per version — only the category → level heuristic.

---

## d) Workflow patterns: Definition, Request, Event

### Lists on the workflow page

Source: https://hl7.org/fhir/R4/workflow.html#list (R4B: https://hl7.org/fhir/R4B/workflow.html , identical lists;
R5: https://hl7.org/fhir/R5/workflow.html#list). Extracted from the downloaded HTML.

**R4 and R4B**

- Definition (5): ActivityDefinition, Measure, OperationDefinition, PlanDefinition, Questionnaire
- Request (16): Appointment\*, AppointmentResponse\*, CarePlan, Claim, CommunicationRequest, Contract,
  CoverageEligibilityRequest, DeviceRequest, EnrollmentRequest, ImmunizationRecommendation, MedicationRequest,
  NutritionOrder, ServiceRequest, SupplyRequest, Task‡, VisionPrescription
- Event (34): ChargeItem, ClaimResponse, ClinicalImpression, Communication, Composition, Condition, Consent, Coverage,
  CoverageEligibilityResponse, DeviceUseStatement, DiagnosticReport, DocumentManifest, DocumentReference, Encounter,
  EnrollmentResponse, EpisodeOfCare, ExplanationOfBenefit, FamilyMemberHistory, GuidanceResponse, ImagingStudy,
  Immunization, MeasureReport, Media, MedicationAdministration, MedicationDispense, MedicationStatement, Observation,
  PaymentNotice, PaymentReconciliation, Procedure, QuestionnaireResponse, RiskAssessment, SupplyDelivery, Task‡

\* Appointment/AppointmentResponse "do not follow the same sort of request/response pattern"; included for
completeness. ‡ Task "takes on characteristics of both 'requests' and 'events'".

**R5**

- Definition (6): R4 list + **ObservationDefinition**
- Request (15): R4 list **minus Contract** (Task‡ still listed)
- Event (34): R4 list **minus DocumentManifest, Media**; `DeviceUseStatement` → **DeviceUsage**; **plus Contract,
  Transport‡**

### Machine-readable form in the core package (verified)

Three logical models ship in every core package: `StructureDefinition-Definition.json`, `-Request.json`,
`-Event.json` (`kind: "logical"`, URLs `http://hl7.org/fhir/StructureDefinition/{Definition|Request|Event}`).

Each resource that follows a pattern declares the mapping and maps its root element:

```jsonc
// StructureDefinition-ServiceRequest.json (R4)
"mapping": [ { "identity": "workflow", "uri": "http://hl7.org/fhir/workflow", "name": "Workflow Pattern" }, … ],
"snapshot": { "element": [
  { "path": "ServiceRequest", "mapping": [ { "identity": "workflow", "map": "Request" }, … ] },
  { "path": "ServiceRequest.identifier", "mapping": [ { "identity": "workflow", "map": "Request.identifier" } ] },
  { "path": "ServiceRequest.basedOn",    "mapping": [ { "identity": "workflow", "map": "Request.basedOn" } ] } … ] }
```

Derivation rule: take `snapshot.element[0].mapping[]` where `identity == "workflow"`, split `map` on `,` and trim.
Observed values: `"Definition"`, `"Request"`, `"Event"`, `"Request, Event"` (Task) and in R5 also `"Event,Request"`
(Transport, no space). Do **not** use the mere presence of the `workflow` mapping declaration: 18 R4 resources (e.g.
`CodeSystem`, `ValueSet`, `Library`, `Invoice`) declare it without a root mapping.

The element-level maps (`Request.basedOn`, `Event.partOf`, `Definition.url` …) tell the exporter which element of a
concrete resource plays which pattern role — useful for wiring `basedOn`/`partOf`/`instantiatesCanonical` generically.

### Package mapping vs. page list — they differ

| Version | Pattern | Package count | Page count | Only in package | Only on page |
|---|---|---|---|---|---|
| R4 | Definition | 12 | 5 | EffectEvidenceSynthesis, EventDefinition, Evidence, EvidenceVariable, ResearchDefinition, ResearchElementDefinition, RiskEvidenceSynthesis | — |
| R4 | Request | 17 | 16 | RequestGroup | — |
| R4 | Event | 37 | 34 | AuditEvent, DetectedIssue, ImmunizationEvaluation, Provenance | MeasureReport |
| R4B | Definition | 10 | 5 | EventDefinition, EvidenceVariable, ResearchDefinition, ResearchElementDefinition, SubscriptionTopic | — |
| R4B | Request | 17 | 16 | RequestGroup | — |
| R4B | Event | 37 | 34 | AuditEvent, DetectedIssue, ImmunizationEvaluation, Provenance | MeasureReport |
| R5 | Definition | 14 | 6 | ChargeItemDefinition, ClinicalUseDefinition, EventDefinition, MessageDefinition, Requirements, SubscriptionTopic, TestPlan, TestScript | — |
| R5 | Request | 17 | 15 | RequestOrchestration, Transport | — |
| R5 | Event | 44 | 34 | AdverseEvent, AuditEvent, DetectedIssue, DeviceDispense, GenomicStudy, ImagingSelection, ImmunizationEvaluation, InventoryReport, Invoice, MessageHeader, NutritionIntake, Provenance | Condition, MeasureReport |

Recommendation: derive from the package (works for every loaded core version, no hard-coded list) and ship a tiny
override for the page-only cases: `MeasureReport → Event` (all versions) and `Condition → Event` (R5).

A third, narrower list is the value set bound to `ActivityDefinition.kind` (section g).

---

## e) Extension packages, cross-version extensions, R5 backports

### FHIR Extensions Pack

From R5 on, the globally defined extensions were "moved out of the specification into a separate extensions pack"
(canonical `http://hl7.org/fhir/extensions`). For R4 the classic extensions are still inside `hl7.fhir.r4.core` (396
extension definitions); the pack adds newer ones.

| Package | Latest (both registries, 2026-12-21) | FHIR | Content (index) |
|---|---|---|---|
| `hl7.fhir.uv.extensions.r4` | 5.4.1 (2026-11-26) | 4.0.1 | 724 extension definitions, 97 ValueSets, 67 CodeSystems, 23 SearchParameters |
| `hl7.fhir.uv.extensions.r5` | 5.4.1 | 5.0.0 | not inspected |
| `hl7.fhir.uv.extensions` | 5.4.1 | 5.0.0 | version-neutral source package; use the `.r4`/`.r5` builds |

15 versions exist (1.0.0, 5.1.0, 5.2.0 …; the list is unsorted). Depends on `hl7.fhir.r4.core#4.0.1` and
`hl7.terminology.r4`. Documentation: https://hl7.org/fhir/extensions/

### Cross-version ("xver") extensions

Rule in the core spec (https://hl7.org/fhir/R4/versions.html#extensions): any element of another FHIR version can be
carried as an extension whose URL is derived, not registered:

```
http://hl7.org/fhir/[version]/StructureDefinition/extension-[Path]
```

`[version]` is the major.minor of the version that *defines* the element: `1.0`, `3.0`, `4.0`, `4.3`, `5.0`. Example
for an R5 element in an R4 resource: `http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId`.
Stated limits: elements of type `Resource` (`Bundle.entry.resource`, `contained`) cannot be represented; complex types
without an older equivalent become complex extensions following the same pattern.

These definitions are now published as packages (canonical `http://hl7.org/fhir/uv/xver`, IG "FHIR Cross-Version
Mapping Pack", status Draft, FMM 1; https://build.fhir.org/ig/HL7/fhir-cross-version/). Naming:
`hl7.fhir.uv.xver-r{source}.r{target}`.

| Package | Latest | For use in | Purpose |
|---|---|---|---|
| `hl7.fhir.uv.xver-r5.r4` | 0.1.0 (2026-03-21) | R4 (4.0.1) | "Extensions for Using Data Elements from FHIR R5 in FHIR R4" |
| `hl7.fhir.uv.xver-r5.r4b` | 0.1.0 | R4B | R5 elements in R4B |
| `hl7.fhir.uv.xver-r4.r5`, `-r4b.r5` | 0.1.0 | R5 | removed R4/R4B elements in R5 |
| `-r2.*`, `-r3.*`, `-r4.r4b`, `-r4b.r4`, `-*.r3` | 0.1.0 | … | other version pairs |
| `hl7.fhir.xver-extensions` | 0.1.0 (2023-12) | 4.0.1 | older combined package; superseded by the per-pair packages |

Earlier `0.0.1-snapshot-*` builds used three-part names (`hl7.fhir.uv.xver-r5.r4.r4`); ignore them.

Inside `hl7.fhir.uv.xver-r5.r4#0.1.0` (12.3 MB, 4707 indexed files, inspected):

- **1265 extension definitions** with URL `http://hl7.org/fhir/5.0/StructureDefinition/extension-{R5 path}`,
  `fhirVersion 4.0.1`, `baseDefinition …/Extension|4.0.1`, and a `context` naming the R4 element they attach to. R5
  backbone children hang off the parent, e.g. `extension-PlanDefinition.action.input.title` has context
  `PlanDefinition.action.input`.
- **129 profiles on existing R4 resources**, `http://hl7.org/fhir/5.0/StructureDefinition/profile-{Resource}`, which
  slice in the applicable xver extensions (e.g. `profile-PlanDefinition`: `versionAlgorithm`, `copyrightLabel`, `actor`,
  `asNeeded` …).
- **32 profiles on `Basic` for R5 resource types that do not exist in R4**: ActorDefinition,
  AdministrableProductDefinition, ArtifactAssessment, BiologicallyDerivedProductDispense, Citation,
  ClinicalUseDefinition, ConditionDefinition, DeviceDispense, EvidenceReport, FormularyItem, GenomicStudy,
  ImagingSelection, Ingredient, InventoryItem, InventoryReport, ManufacturedItemDefinition, NutritionIntake,
  NutritionProduct, PackagedProductDefinition, Permission, RegulatedAuthorization, Requirements, SubscriptionStatus,
  SubscriptionTopic, SubstanceNucleicAcid, SubstancePolymer, SubstanceProtein, SubstanceReferenceInformation,
  SubstanceSourceMaterial, TestPlan, **Transport** (+ `profile-Basic`). Example description: "allows R5 Transport
  content to be represented via FHIR R4 Basic resources"; each R5 top-level element is an extension slice on `Basic`.
- 2434 ValueSets, 645 CodeSystems, 201 ConceptMaps (R5 code systems and element maps).

So a "backported R5 resource" in R4 is a **`Basic` resource** conforming to `…/5.0/StructureDefinition/profile-{Type}`,
and a backported R5 **element** is an extension `…/5.0/StructureDefinition/extension-{Path}` on the R4 element.

### Purpose-built backport IGs

| Package | Latest | Notes |
|---|---|---|
| `hl7.fhir.uv.subscriptions-backport` | 1.1.0 (packages2 reports `1.2.0-ballot` as latest) | R4B build; canonical `http://hl7.org/fhir/uv/subscriptions-backport` |
| `hl7.fhir.uv.subscriptions-backport.r4` | 1.1.0 / 1.2.0-ballot | R4 build: profiles + extensions on R4 `Subscription` (`backport-subscription`, `backport-channel-type`, `backport-filter-criteria`, …) and a `Parameters`-based status |

These use their own canonical URLs, not the `…/5.0/…` pattern. IG: https://hl7.org/fhir/uv/subscriptions-backport/

### Implications for the extension

- Treat extension definitions as a third selectable kind next to resources and profiles (rule in section b). To offer
  "extensions applicable to resource X", match `StructureDefinition.context[].expression` against `X` / `X.…`.
- Offer `hl7.fhir.uv.extensions.r4` and `hl7.fhir.uv.xver-r5.r4` as optional packages when the version is R4. The xver
  package is as large as the core package — load on demand.
- In the picker, label `Basic`-profiles from xver as "R5 `{Type}` (backport via Basic)", and export them as
  `<Basic>` with `meta.profile`.

---

## f) FHIR XML serialisation rules

Primary source: https://hl7.org/fhir/R4/xml.html (same rules in R4B/R5). Related: choice types
https://hl7.org/fhir/R4/formats.html#choice , narrative https://hl7.org/fhir/R4/narrative.html , extensions
https://hl7.org/fhir/R4/extensibility.html , JSON differences https://hl7.org/fhir/R4/json.html .

Rules to implement when turning a JSON-shaped object into XML:

1. **Root and namespace.** Root element name = `resourceType`; default namespace `http://hl7.org/fhir` on the root.
   "The only other namespace that occurs in FHIR resources is the XHTML namespace."
2. **Primitives are `value` attributes**: `<status value="active"/>`. Never text content.
3. **Attributes are exactly three things**: primitive `value`, `Extension.url`, and element `id`. The *resource* id is
   an element (`<id value="x"/>`). In StructureDefinitions these carry `representation: ["xmlAttr"]` (verified on
   `Extension.url`, `Extension.id`).
4. **Order is significant**: "Elements must always appear in the order documented." Take the order from
   `StructureDefinition.snapshot.element` of the resource and, recursively, of each data type. JSON key order is
   irrelevant and must not be used. Base elements come first: `id, meta, implicitRules, language` then
   `text, contained, extension, modifierExtension`, then the resource's own elements. Inside any element: `extension`
   before `modifierExtension` before the type's own children.
5. **Repeating elements** are repeated siblings in array order; there is no wrapper element.
6. **Choice types `[x]`**: the element name carries the type, capitalised — `value[x]` + `string` → `<valueString …/>`.
   JSON uses the same property name, so the name carries over; the serializer still needs the snapshot to place it at
   the position of `value[x]` and to know the chosen type.
7. **No empty elements or attributes.** An element needs a `value`, children, or an extension. Drop
   `null`/`""`/`[]`/`{}`. Trim leading/trailing whitespace in attribute values.
8. **Extensions on primitives.** JSON splits them into a sibling `_name` object; XML merges them into the one element:
   `<birthDate id="a1" value="1970-03-30"><extension url="…"><valueDateTime value="…"/></extension></birthDate>`.
   For repeating primitives the JSON arrays `name` and `_name` align by index, with `null` placeholders.
9. **Contained and nested resources** get one wrapper each: `<contained><Patient>…</Patient></contained>`. The same
   applies to `Bundle.entry.resource`, `Parameters.parameter.resource` and any element of type `Resource`. The inner
   resource element does not repeat the namespace declaration.
10. **Bundle**: `<Bundle xmlns="http://hl7.org/fhir"><type value="collection"/><entry><fullUrl value="urn:uuid:…"/><resource><PlanDefinition>…</PlanDefinition></resource></entry></Bundle>`.
    Element order inside `entry`: `link, fullUrl, resource, search, request, response`.
11. **Narrative**: `Narrative.div` has type `xhtml` — it is real XHTML markup in the XHTML namespace, not a `value`
    attribute: `<text><status value="generated"/><div xmlns="http://www.w3.org/1999/xhtml">…</div></text>`. In JSON
    the div is a string containing that markup, so it must be inserted as markup (and must be well-formed and limited to
    the XHTML subset the narrative page allows: no scripts, forms, external references).
12. **Escaping.** Escape `& < "` in attribute values. Also write line breaks and tabs inside values as character
    references (`&#10;`, `&#9;`): XML attribute-value normalisation otherwise turns them into spaces, which corrupts
    `markdown`/`string` content (W3C XML 1.0 §3.3.3 — an XML rule, not stated on the FHIR page).
13. **Numbers.** `decimal` precision is significant; keep decimals as strings so `1.50` is not emitted as `1.5`.
14. **Forbidden / required.** UTF-8; XML declaration optional. No DTD, no `xsi:schemaLocation` ("Exchanged content
    SHALL NOT specify the schema or even contain the schema instance namespace"). Comments and processing instructions
    are not part of the resource. MIME type `application/fhir+xml`.

Because of rule 4 the exporter needs the snapshot of every type it writes. For a generic serializer that is the
resource StructureDefinitions plus all complex data types from the core package; profiles are not needed for
serialisation.

### Offline validation of generated XML

| Tool | Where | Notes |
|---|---|---|
| W3C schemas + Schematron | `https://hl7.org/fhir/R4/fhir-all-xsd.zip` (1.19 MB; R4B 1.39 MB; R5 1.24 MB; all with CORS `*`). Contains `fhir-base.xsd`, per-resource schemas, `fhir-all.xsd`, `fhir-single.xsd` and `.sch` files. Listed on https://hl7.org/fhir/R4/downloads.html | `xmllint --noout --schema fhir-single.xsd out.xml`. Catches structure, order, cardinality, primitive regexes. Does not check invariants, terminology bindings, profiles or extension definitions. "Being valid against the schema and Schematron is not sufficient to be a conformant instance." |
| Code-generation schemas | `https://hl7.org/fhir/R4/fhir-codegen-xsd.zip` | Looser (no `xsd:choice`); not for validation |
| R5 core package | `package/xml/*.xsd`, `*.sch` inside `hl7.fhir.r5.core` | R4 has a separate `hl7.fhir.r4.corexml` package in the catalog (not inspected) |
| HL7 validator CLI | `https://github.com/hapifhir/org.hl7.fhir.core/releases/latest/download/validator_cli.jar` (206 MB, release 7.0.10 on 2026-12-21), Java | `java -jar validator_cli.jar out.xml -version 4.0.1 -ig <package#version> -tx n/a`. Full validation including profiles from IG packages. Offline needs a pre-filled package cache (`~/.fhir/packages`) and `-tx n/a`. Flags from memory of the tool's documentation — see caveats |

This fits the repository's existing pattern (`tools/` checkers decide pass/fail): an `xsd`-style checker for exported
FHIR XML with `xmllint`, and optionally the validator jar in CI. Keep the wording rule from `AGENTS.md` in mind — XSD
valid is not "FHIR valid".

---

## g) ActivityDefinition.kind and PlanDefinition.action

All facts below are read from the StructureDefinitions and code systems in the three core packages.
Pages: https://hl7.org/fhir/R4/activitydefinition.html , https://hl7.org/fhir/R4/plandefinition.html , and the R5
equivalents.

### ActivityDefinition.kind

`code`, 0..1, binding **required** to `http://hl7.org/fhir/ValueSet/request-resource-types`.

| Version | Allowed values |
|---|---|
| R4, R4B (15) — code system `http://hl7.org/fhir/request-resource-types` | Appointment, AppointmentResponse, CarePlan, Claim, CommunicationRequest, Contract, DeviceRequest, EnrollmentRequest, ImmunizationRecommendation, MedicationRequest, NutritionOrder, ServiceRequest, SupplyRequest, Task, VisionPrescription |
| R5 (17) — codes from `http://hl7.org/fhir/fhir-types` | R4 list **minus Contract**, **plus CoverageEligibilityRequest, RequestOrchestration, Transport** |

Consequences:

- `kind` can only name a **Request-pattern** resource. A BPMN task annotated with an Event resource (`Observation`,
  `Procedure`, `DocumentReference`) or a Definition resource cannot be expressed through `kind`. Options: emit
  `kind = Task` or `ServiceRequest` and describe the expected result via `ActivityDefinition.code` /
  `observationResultRequirement` (→ `ObservationDefinition`), or reference a `Questionnaire`/`PlanDefinition` directly
  from the action.
- R4's list omits `CoverageEligibilityRequest` and `RequestGroup` although both are Request-pattern resources.
- `ActivityDefinition.profile` is `canonical(StructureDefinition)`: "What profile the resource needs to conform to".
  This is the natural slot for a profile chosen as mapping target.
- Other relevant elements: `code`, `intent`, `priority`, `doNotPerform`, `timing[x]`, `location`, `participant`,
  `transform` (`canonical(StructureMap)`), `dynamicValue`. R5 adds `asNeeded[x]`, `versionAlgorithm[x]`,
  `copyrightLabel`.

### PlanDefinition.action — elements relevant to BPMN flow

| Element | R4 / R4B | R5 | BPMN use |
|---|---|---|---|
| `action.id` (element id) | target of `relatedAction.actionId` | target of `relatedAction.targetId` | BPMN element id |
| `linkId` | — | `string` 0..1 (new) | stable id for the element |
| `prefix`, `title`, `description`, `textEquivalent` | `string` | `description`/`textEquivalent` are `markdown` | name, documentation |
| `code` | `CodeableConcept` 0..\* | **0..1** | semantic annotation (terminology extension) |
| `trigger` | `TriggerDefinition` 0..\* | same | start, timer, message, signal events |
| `condition.kind` + `condition.expression` | kind required: `applicability`, `start`, `stop`; `Expression` | same | sequence-flow conditions, gateways |
| `input`, `output` | **`DataRequirement` 0..\*** | **BackboneElement**: `title`, `requirement` (`DataRequirement`), `relatedData` | data objects / data associations |
| `relatedAction` | `actionId` 1..1, `relationship` 1..1, `offset[x]` | **`targetId`** (renamed), `relationship`, new **`endRelationship`**, `offset[x]` | sequence flows |
| `relatedAction.relationship` codes | before-start, before, before-end, concurrent-with-start, concurrent, concurrent-with-end, after-start, after, after-end | same nine codes | `after-end` on the target, or `before-start` on the source |
| `timing[x]` | dateTime, Age, Period, Duration, Range, Timing | **Age, Duration, Range, Timing** (dateTime and Period removed) | timer events |
| `location` | — | `CodeableReference(Location)` (new) | — |
| `participant` | `type` 1..1 (code), `role` | `actorId`, `type` 0..1, `typeCanonical`, `typeReference`, `role`, `function` | lanes / pools |
| `type` | `CodeableConcept`, extensible `action-type` | same | create / update / remove / fire-event |
| `groupingBehavior` | visual-group, logical-group, sentence-group | same | sub-process, gateway scope |
| `selectionBehavior` | any, all, all-or-none, exactly-one, at-most-one, one-or-more | same | XOR = `exactly-one`, AND = `all`, OR = `one-or-more` |
| `requiredBehavior`, `precheckBehavior`, `cardinalityBehavior` | required code bindings | same | optional / multi-instance |
| `definition[x]` | `canonical(ActivityDefinition \| PlanDefinition \| Questionnaire)` or `uri` | targets extended: + MessageDefinition, ObservationDefinition, SpecimenDefinition | task → ActivityDefinition; call activity → PlanDefinition |
| `transform` | `canonical(StructureMap)` | same | — |
| `dynamicValue` | `path`, `expression` | same | — |
| `action.action` | nested, 0..\* | same | sub-processes, gateway branches |

Further differences:

- R4 → R4B: `action.subject[x]` additionally allows `canonical`; `action.code` and `action.reason` get example
  bindings. Otherwise the action structure is unchanged. PlanDefinition and ActivityDefinition go from FMM 2 to FMM 3
  (R5: FMM 4).
- R5 adds `PlanDefinition.actor` (referenced by `action.participant.actorId`), `PlanDefinition.asNeeded[x]`,
  `versionAlgorithm[x]`, `copyrightLabel`.
- The element is written `definitionCanonical` / `definitionUri` in instances (choice type `definition[x]`).
- `RequestGroup` (R4/R4B) is renamed `RequestOrchestration` in R5.
- For an R4 export that needs R5-only elements, the cross-version extensions from section e exist, e.g.
  `http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId` and
  `…/extension-PlanDefinition.action.input.title`.

### Published BPMN ↔ PlanDefinition pattern mapping

The HL7 CPG-on-FHIR IG documents these correspondences
(https://hl7.org/fhir/uv/cpg/documentation-methodology.html#bpmn-and-fhir):

| Workflow pattern | BPMN | PlanDefinition |
|---|---|---|
| Sequence flow | start event, end event, sequence flow | `action.relatedAction`, relationship `before-start` |
| Parallel split | `parallelGateway` | `action.groupingBehavior` + `action.selectionBehavior` (merge is implicit) |
| Exclusive split | `exclusiveGateway` (+ condition) | `action.groupingBehavior` + `action.selectionBehavior` (join is implicit) |
| Timed start | start event with timer | as sequence; "PlanDefinition does not offer a specific action for either start or end", so these BPMN elements are implicit |

Design consequences: PlanDefinition is a tree of nested actions with ordering constraints, not a graph. Gateways become
group actions, start/end events disappear, and loops or unstructured flows have no direct representation — the export
is lossy and should say so.

---

## Not verified / caveats

- `confluence.hl7.org` ("NPM Package Specification", "Using the FHIR Validator", "FHIR Package Cache") returned HTTP
  405. Package rules are cited from the R5 spec page instead. The validator flags (`-version`, `-ig`, `-tx n/a`) are
  from memory and should be checked against `java -jar validator_cli.jar -help` before use in CI.
- The Simplifier package API (SwaggerHub) was not read; endpoint behaviour is from direct requests. On
  `packages.fhir.org/catalog`, `canonical=` returned loosely related results; treat its semantics as unknown.
- CORS was first measured with `curl` and verified in a browser on 2026-12-22; see
  [Browser check](#browser-check-2026-12-22). CORS behaviour is not contractual and may change.
- `Content-Length` values are point-in-time; the registries may re-pack tarballs (the R4 core already differs between
  them).
- Module index membership was extracted with a script from each module page's "Index" section (Workflow module
  transcribed by hand); the Exchange module lists no resources in its index. Free-text mentions elsewhere on the pages
  were ignored.
- The `Suggested level` column is my heuristic, not an HL7 classification.
- XML rules 9–11 and 13 summarise the spec pages linked above from prior knowledge; only `xml.html` was re-read today.
  The exact contents of `fhir-all-xsd.zip` and of `hl7.fhir.r4.corexml` were not unpacked.
- `hl7.fhir.uv.extensions.r5` and the R4B/R5 xver packages were only looked up in the registry, not opened.
- Downloaded package content was treated as data only; nothing from it was executed.
