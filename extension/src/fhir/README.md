# FHIR packages and catalog (`…/fhir`)

This part of the package answers one question for the rest of the extension:
*which FHIR resource types, profiles and extensions can a BPMN element be
mapped to?* It loads FHIR packages, reduces them to a compact index and offers
a searchable catalog that implements the `FhirCatalog` contract of
`src/core/types.js`.

It has no dependencies and runs in browsers and in Node.js 22.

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

## Catalog

`createFhirCatalog({ config, fetch, autoLoad, indexes, onError, loadTimeout })` returns a
`FhirCatalog` with package management on top:

| Member | Purpose |
|---|---|
| `search(query, { signal })` | Text search and filters; returns `{ entries, total }` (`total` before `limit`) |
| `get(url, { signal })` | One entry by canonical URL (a `\|version` suffix is ignored) |
| `listPackages()` | Packages loaded so far, with entry count and source (`bundled`, `registry`, `added`) |
| `ready()` | Resolves when the configured packages are loaded or have failed; never rejects |
| `loadPackage(ref, { kinds, signal })` | Load a package from the bundled indexes or the registry and add it |
| `addPackage(index, { kinds })` | Add a package index that is already at hand |
| `removePackage(name)` | Remove a package |
| `getLoadErrors()` | Configured packages that could not be loaded |

- **Kinds.** The configuration's `kinds` decide what the catalog holds:
  `resource` (default), optionally `profile` and `extension`.
- **Offline first.** Core packages of R4, R4B and R5 come from bundled
  indexes. With the default configuration the catalog is filled synchronously
  and never touches the network. A core package comes from the bundle whether
  the bundled version, `latest` or no version is asked for, and wherever it is
  asked for: in the configured `packages` (`'hl7.fhir.r5.core@latest'` needs no
  request and is not held back by `autoLoad: false`) and in `loadPackage()`.
  Any other version of a core package is requested from the registry.
- **Configured packages.** Other packages listed in the configuration are
  fetched from the configured registry in the background. `search()` and
  `get()` wait for them, at most until the `signal` passed to them aborts
  (kind `aborted`). A package that fails, or that does not arrive within
  `loadTimeout` (60 s by default, `0` for no limit; kind `timeout`), is
  reported by `getLoadErrors()` and `onError`; it does not break the catalog.
  `autoLoad: false` forbids these requests.
- **Pre-built indexes.** A configured package whose index is passed in
  `indexes` is not requested, provided the index has the configured version.
  An index of another version does not stand in for it: the configured version
  is loaded like any other configured package, within `loadTimeout`. Indexes
  of packages that are not configured are added as they are.
- **Identity of a download.** A package loaded from a registry must be the
  package that was asked for: an archive whose `package.json` states another
  name or version is rejected (kind `format`).
- **Same URL in several packages.** Within one FHIR release the first package
  wins: configured packages in configuration order, then the others in the
  order they were added. Definitions of different releases stay apart — the
  core resource types have the same URL in every release. `search()` separates
  them with `fhirVersion`; `get()` prefers the catalog's own release.
  `listPackages()` and the entries state the version of the release
  (`4.0.1` for a package written for `4.0.0`).
- **FHIR version.** A catalog serves one configuration. To switch between R4,
  R4B and R5, create another catalog:
  `createFhirCatalog({ config: { fhirVersion: '5.0.0' } })`.
  `SUPPORTED_FHIR_VERSIONS` lists the versions with a bundled index.
- **Search ranking.** Exact name, then name prefix, then a word inside the
  name (`ServiceRequest` for `request`), then any part of the name; after that
  the resource type of a profile, the title, the URL and finally the
  description. Every word of the query has to match. Ties are ordered resource
  before profile before extension, then by name.
- **Filters.** `kinds`, `levels`, `workflowPatterns` (with `other` for entries
  without a pattern), `fhirVersion` (any spelling: `4.0.1`, `4.0`, `R4`),
  `packages` (`name` or `name@version`), `limit`.

`toFhirMappingData(entry)` and `toFhirExtensionData(entry)` convert an entry to
the plain-data form of `fm:Mapping` and `fm:FhirExtension`.

### How the catalog is put together

`createFhirCatalog()` in `catalog.js` owns the loading policy only: the
initial packages, their time limit, their order and the load errors. It
delegates the rest to internal modules that are not part of the public API:

| Module | Responsibility |
|---|---|
| `package-sources.js` | Decides where a package comes from: a pre-built index, a bundled index or the registry. One ordered list of sources, asked for the initial packages and for `loadPackage()` alike |
| `catalog-store.js` | Synchronous store of the packages held: precedence, visible entries, `search` and `get`. Everything it answers is derived from the packages it holds at that moment |
| `catalog-entries.js` | Pure functions from a definition to a classified entry, including what profiles and extensions inherit from their resource type |
| `catalog-search.js` | Pure filtering and ranking of entries |

### Entries

An entry has the fields of the `FhirCatalogEntry` contract and these optional
additions: `levelSource`, `moduleId`, `category`, `workflowPatterns`,
`standardsStatus` and, for extensions, `contexts`.

What becomes an entry is decided from the StructureDefinition alone:

| Kind | Rule |
|---|---|
| `resource` | `kind = resource`, `derivation = specialization`, not abstract |
| `profile` | `kind = resource`, `derivation = constraint` |
| `extension` | `kind = complex-type`, `type = Extension`, `derivation = constraint` |

Data types, data type profiles, primitive types, logical models, abstract
resources and the `Extension` type itself are ignored. Snapshots and
differentials are never retained.

## Level 1–5

"Level" means the **module levels of the FHIR specification front page**
(<https://hl7.org/fhir/R4/index.html>):

| Level | Front page | Modules |
|---|---|---|
| 1 | Basic framework on which the specification is built | Foundation |
| 2 | Supporting implementation and binding to external specifications | Implementer Support, Security & Privacy, Conformance, Terminology, Exchange |
| 3 | Linking to real-world concepts in the healthcare system | Administration |
| 4 | Record-keeping and data exchange for the healthcare process | Clinical, Diagnostics, Medications, Workflow, Financial |
| 5 | Providing the ability to reason about the healthcare process | Clinical Reasoning, Medication Definition (from R4B) |

The front page arranges modules, not resources. **A resource type gets the
level of its module.** `data/fhir-modules.json` records, for R4, R4B and R5,
which resource types the index of each module page lists and which ones the
front page names; `listFhirModules()` and `classifyResourceType()` read it.

Two cases need a decision, and both are recorded as data:

1. **Several modules list the type** (11 types in R4, for example
   `PlanDefinition`: Workflow and Clinical Reasoning). The `primary` map names
   one module. Rule: take the modules under which the front page names the
   type — if there are none, all modules listing it — and choose the first in
   front-page order. Four exceptions keep a type in one module across releases:
   `AppointmentResponse` and `Slot` follow `Appointment` and `Schedule`
   (Workflow); `ServiceRequest` and `VisionPrescription` are Workflow in every
   release. `getModulesOfResourceType()` returns all modules of a type.
2. **No module lists the type** (38 of 146 in R4, 20 of 141 in R4B, 15 of 158
   in R5 — `Communication`, `ResearchStudy`, the R4 `MedicinalProduct*`
   resources, …). The level is then derived from the resource-list category
   that every resource StructureDefinition carries in the
   `structuredefinition-category` extension (the rows of
   <https://hl7.org/fhir/R4/resourcelist.html>):

   | Category | Level |
   |---|---|
   | `Foundation.Conformance`, `Foundation.Terminology`, `Foundation.Security` | 2 |
   | other `Foundation.*` | 1 |
   | `Base.Workflow` | 4 |
   | other `Base.*` | 3 |
   | `Clinical.*`, `Financial.*` | 4 |
   | `Specialized.*` | 5 |

   Such entries have no `module` and carry `levelSource: 'category-fallback'`,
   so a user interface can mark them. **This fallback is a derivation of this
   project, not an HL7 classification.**

Profiles inherit level, module and workflow pattern from their resource type
(`type`). Extensions inherit from the resource type their contexts name, when
that is exactly one. Cross-version content that stands in for a resource type
the release lacks (a profile on `Basic`) is classified as that type in its own
release.

What a resource type passes on is taken from the packages the catalog holds at
that moment. When several of them define the type, the first one in the order
of `listPackages()` speaks for it, and it does so for the profiles and
extensions of every package, **whatever FHIR release they are written for**:
the definitions of a type are not kept apart by release here, although the
entries are. Two consequences:

- Removing or replacing a package can change the classification of the
  entries of other packages.
- `addPackage()` and `loadPackage()` put a package at the end of the order,
  also one that is already held. In a catalog that holds the core packages of
  two releases, loading the first one again lets the other one speak for the
  resource types they share. Loading an unchanged package is therefore not
  always without effect: with R4 and R5 held, reloading R4 changes the
  workflow pattern of the R4 extension `messageheader-response-request` from
  none to `event`, because `MessageHeader` follows that pattern in R5 only.

`maturity` (FHIR Maturity Model, `0`–`5`) and `standardsStatus` are extra
metadata read from the package; they are not the "level".

## Workflow pattern

`workflowPattern` is `definition`, `request`, `event` or `null`. It is read
from the StructureDefinition: the mapping with identity `workflow` on the root
element names the pattern. The mere declaration of the mapping is not used —
18 R4 resources (for example `CodeSystem`) declare it without mapping their
root element.

- `Task` (and `Transport` in R5) follow two patterns. `workflowPatterns` has
  both; `workflowPattern` is the first in the order definition, request,
  event, and a filter for either pattern finds the entry.
- The list on <https://hl7.org/fhir/R4/workflow.html#list> differs from the
  packages. Where the page names a pattern the package lacks, the override
  list `WORKFLOW_PATTERN_OVERRIDES` adds it: `MeasureReport` and `Condition`
  are events. Where the package names a pattern the page lacks (for example
  `AuditEvent`, `Provenance`, `RequestGroup`), the package wins.

## Loading packages

```js
import { loadFhirPackage, readFhirPackageArchive } from '…/fhir';

const index = await loadFhirPackage({ name: 'de.basisprofil.r4', version: '1.5.0' });
const fromFile = await readFhirPackageArchive(file);   // a File, Blob, Response, stream or bytes
```

`loadFhirPackage({ name, version, registry, kinds, fetch, signal, cache, maxBytes, … })`
fetches `{registry}/{name}/{version}`, unpacks the tarball in memory (gzip with
`DecompressionStream`, tar in plain JavaScript) and returns a
`FhirPackageIndex`.

- **Registries.** Default `https://packages.fhir.org` (the same service as
  `https://packages.simplifier.net`). Any registry with the npm layout works,
  for example `https://packages2.fhir.org/packages` or a private one; set
  `registry` in the configuration. The public registries send CORS headers
  that allow a browser `fetch` as long as the request has no custom headers,
  which is why the loader sends none.
- **Versions.** An exact version needs one request. `latest` (or no version)
  and wildcards such as `5.4.x` are resolved through the version listing;
  `latest` means the newest stable version, because registries disagree about
  their `latest` tag. `listFhirPackageVersions()` and
  `resolveFhirPackageVersion()` are available on their own.
- **What is read.** `package/package.json` and every JSON file directly in
  `package/`. Each file is checked for `resourceType: "StructureDefinition"`.
  `package/.index.json` is deliberately **not** used: real packages ship it
  empty (`hl7.fhir.uv.subscriptions-backport.r4`) or without `derivation`
  (the core packages), and the file naming convention is not guaranteed
  either.
- **Errors.** `FhirPackageError` with `kind`: `not-found`, `network`, `http`,
  `aborted`, `timeout`, `too-large`, `format`, `argument`, `unsupported`.
- **Guards.** 64 MiB download, 512 MiB unpacked, 32 MiB per file by default.
- **Cache.** Results are cached in memory per registry, package, version and
  options; `clearFhirPackageCache()` empties it. There is no persistent cache.
- **Trust.** Package content is data. Only JSON is parsed; nothing is written
  to disk or executed, and tar entry names are never used as paths.

## Bundled offline indexes

`index-data/` holds one compact index per core package:

| File | Content |
|---|---|
| `hl7.fhir.r4.core.json` | R4 resource types and core profiles — imported statically |
| `hl7.fhir.r4.core.extensions.json` | R4 core extension definitions — loaded on demand |
| `hl7.fhir.r4b.core.json`, `…extensions.json` | R4B — loaded on demand |
| `hl7.fhir.r5.core.json` | R5 — loaded on demand (R5 core has no extension definitions) |

Everything but the R4 main index sits behind a dynamic `import()`, so a
bundler splits it into chunks that are fetched only when a catalog needs them.
The dynamic imports go through one-line JavaScript modules in `index-chunks/`
that import the JSON statically: a dynamic `import()` of a JSON file needs an
import attribute, which Vite's dev server does not handle for a linked package.

The files are generated, not edited:

```bash
npm run fhir:index          # regenerate from the published core packages
npm run fhir:index:check    # fail when the committed files differ
```

The generator downloads the tarballs once into `.cache/fhir-packages`
(ignored by git). Because of that download, `fhir:index:check` is not part of
`npm run verify`; `test/fhir/bundled-index.test.js` checks the committed files
offline instead. Note that registries serve different tarballs for
`hl7.fhir.r4.core` 4.0.1 — the copy on `packages.fhir.org` has three
extension definitions more than the one on `packages2.fhir.org` — so
regenerate against the default registry.

## Extensions and R5 backports

Extension definitions are catalog entries of kind `extension`. Their
`contexts` say where they may be used; `extensionAppliesTo(entry, 'PlanDefinition')`
tests that. A mapping stores them as `fm:FhirExtension`.

To use R5 content in an R4 (or R4B) model:

1. **One R5 element** — use its cross-version extension. The URL is derived,
   not registered:
   `http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId`
   carries the R5 element `PlanDefinition.action.linkId` in an R4
   `PlanDefinition`. `buildCrossVersionExtensionUrl({ path, sourceVersion })`
   builds such a URL without any package;
   `parseCrossVersionExtensionUrl(url)` recognises one.
2. **An R5 resource type that R4 lacks** (for example `Transport`) — the
   cross-version package defines a profile on `Basic` for it
   (`http://hl7.org/fhir/5.0/StructureDefinition/profile-Transport`). In the
   catalog this is a `profile` entry with `type: 'Basic'`; the mapping stores
   `resourceType="Basic"` and the profile URL.
3. **A purpose-built backport guide**, such as topic-based subscriptions.

The packages are not loaded by default (the cross-version packages are about
12 MB). `getFhirExtensionPackages(fhirVersion)` lists them; names and versions
were checked against `packages.fhir.org` on 2026-12-21:

| Model | Package | Purpose |
|---|---|---|
| R4 | `hl7.fhir.uv.extensions.r4` 5.4.1 | FHIR Extensions Pack |
| R4 | `hl7.fhir.uv.xver-r5.r4` 0.1.0 | R5 elements and resource types in R4 |
| R4 | `hl7.fhir.uv.subscriptions-backport.r4` 1.1.0 | R5 subscriptions in R4 |
| R4B | `hl7.fhir.uv.extensions.r4b` 5.4.1, `hl7.fhir.uv.xver-r5.r4b` 0.1.0, `hl7.fhir.uv.subscriptions-backport` 1.1.0 | as above, for R4B |
| R5 | `hl7.fhir.uv.extensions.r5` 5.4.1, `hl7.fhir.uv.xver-r4.r5` 0.1.0 | Extensions Pack; R4 elements in R5 |

```js
const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
const [xver] = getFhirExtensionPackages('R4', { purpose: 'cross-version' });
await catalog.loadPackage(xver);
const { entries } = await catalog.search({ text: 'PlanDefinition linkId', kinds: ['extension'] });
```

## Build-time indexing

FHIR packages are npm packages. An application can install an implementation
guide as a dependency and index it at build time instead of downloading it in
the browser.

```bash
npx fdh-fhir-index --out src/fhir-packages.json --package de.basisprofil.r4 --kinds profile,extension
```

```js
import indexes from './fhir-packages.json' with { type: 'json' };
const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] }, indexes });
```

With Vite, the plugin does the same without a generated file:

```js
// vite.config.js
import { fhirMappingVitePlugin } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite';
export default { plugins: [fhirMappingVitePlugin({ packages: ['de.basisprofil.r4'] })] };

// application
import indexes from 'virtual:fdh-fhir-packages';
```

TypeScript learns the virtual module from the `…/vite/client` declarations.
Reference them once, for example in `src/vite-env.d.ts`:

```ts
/// <reference types="@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite/client" />
```

`…/fhir/node` exports the underlying functions (`discoverFhirPackages`,
`readFhirPackageDirectory`, `buildFhirPackageIndexes`). It imports `node:fs`
and is not for the browser.

Packages are looked up the way Node.js resolves them: in the `node_modules`
folder of the project root and in those of its parent directories, so that
dependencies a workspace hoists are found; the nearest installation of a
package wins. The command and the plugin warn when they find no FHIR package.
