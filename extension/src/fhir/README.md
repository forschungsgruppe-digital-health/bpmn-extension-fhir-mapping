# FHIR packages and catalog (`…/fhir`)

This part of the package answers two questions for the rest of the extension:

- *Which FHIR resource types, profiles and extensions can a BPMN element be
  mapped to?* — the catalog.
- *How does a FHIR release build its types?* — the release facts, for the export.

Both answers come from FHIR packages, which are loaded and scanned
automatically. The extension contains no FHIR content and no list of resource
types; `npm run check:fhir-names` fails when one creeps in.

It has no dependencies and runs in browsers and in Node.js 22.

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

## Catalog

`createFhirCatalog({ config, fetch, cache, autoLoad, indexes, onError, loadTimeout })`
returns a `FhirCatalog` with package management on top:

| Member | Purpose |
|---|---|
| `search(query, { signal, wait })` | Text search and filters; returns `{ entries, total }` (`total` before `limit`) |
| `get(url, { signal, wait })` | One entry by canonical URL (a `\|version` suffix is ignored) |
| `listPackages()` | Packages loaded so far, with entry count and source (`registry`, `added`) |
| `ready()` | Resolves when no package is loading any more; never rejects |
| `getLoadState()`, `subscribe(listener)` | How far the configured packages are, for a user interface |
| `retry()` | Load the packages that failed or were held back |
| `getReleaseFacts(fhirVersion, { signal })` | How a FHIR release builds its types, see [Release facts](#release-facts) |
| `loadPackage(ref, { kinds, signal })` | Load a further package and add it |
| `addPackage(index, { kinds })` | Add a package index that is already at hand |
| `removePackage(name)` | Remove a package |
| `getLoadErrors()` | Configured packages that could not be loaded |

- **Automatic loading.** The packages of the configuration — by default
  `hl7.fhir.r4.core` 4.0.1 — are loaded and scanned as soon as the catalog is
  created. Everything found in them can be selected, as far as the
  configuration's `kinds` include it: `resource` and `profile` by default,
  optionally `extension`.
- **Waiting.** `search()` and `get()` wait for these packages, at most until the
  `signal` passed to them aborts (kind `aborted`). With `wait: false` they
  answer at once from what is there.
- **Where a package comes from.** From the `indexes` the application supplies,
  else from the cache, else from the configured registry.
- **Supplied indexes.** An index in `indexes` answers for a configured package
  when it has the configured version; an exact version is never replaced by
  another one. For `latest`, a wildcard or no version, the supplied one is used,
  because the application decided what it ships. Supplied packages that are not
  configured are added as well, unless they are written for another FHIR
  release: those are kept ready for `loadPackage()` and `getReleaseFacts()`.
- **Failures.** A package that fails, or does not arrive within `loadTimeout`
  (120 s by default, `0` for no limit; kind `timeout`), does not break the
  catalog. The load state, `getLoadErrors()` and `onError` report it, and
  `retry()` tries again.
- **No requests.** `autoLoad: false` forbids requests the application does not
  ask for. A package that would need one stays `waiting`; `retry()` and
  `loadPackage()` load it.
- **Identity of a download.** A package loaded from a registry must be the
  package that was asked for: an archive whose `package.json` states another
  name or version is rejected (kind `format`).
- **Same URL in several packages.** Within one FHIR release the first package
  wins: configured packages in configuration order, then the supplied ones,
  then the others in the order they were added. Definitions of different
  releases stay apart — the core resource types have the same URL in every
  release. `search()` separates them with `fhirVersion`; `get()` prefers the
  catalog's own release. `listPackages()` and the entries state the version of
  the release (`4.0.1` for a package written for `4.0.0`).
- **FHIR version.** A catalog serves one configuration. To switch between R4,
  R4B and R5, create another catalog:
  `createFhirCatalog({ config: { fhirVersion: '5.0.0' } })`.
  `SUPPORTED_FHIR_VERSIONS` lists the releases with a known core package.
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

### Load state

`getLoadState()` returns `{ status, packages }`, where every package of the
start list has a `status` of its own (`waiting`, `loading`, `loaded`, `failed`
with `error`). The overall status is the first that applies:

| Status | Meaning |
|---|---|
| `loading` | At least one package is loading |
| `failed` | None is loading, at least one failed |
| `idle` | At least one was not requested, because of `autoLoad: false` |
| `ready` | All are loaded |

The object is frozen and stays the same until something changes, so it can be
used as a snapshot of an external store. `subscribe(listener)` calls the
listener with it after every change, also when a package is added or removed,
and returns the function that ends the subscription.

### How the catalog is put together

`createFhirCatalog()` in `catalog.js` owns the loading policy only: the start
list, time limits, the load state and retries. The rest is in internal modules
that are not part of the public API:

| Module | Responsibility |
|---|---|
| `package-sources.js` | Decides where a package comes from: a supplied index or the registry. One ordered list of sources, asked for the start list and for `loadPackage()` alike |
| `registry.js` | Requests, sharing of downloads and memory, retries |
| `package-cache.js` | Persistent caches: the key, checks on what a cache returns, the IndexedDB implementation |
| `package.js`, `definitions.js`, `structures.js` | The scan: from the files of a package to its compact index |
| `release-facts.js` | Questions to the index of a core package |
| `catalog-store.js` | Synchronous store of the packages held: precedence, visible entries, `search` and `get`. Everything it answers is derived from the packages it holds at that moment |
| `catalog-entries.js` | Pure functions from a definition to a classified entry, including what profiles and extensions inherit from their resource type |
| `catalog-search.js` | Pure filtering and ranking of entries |

### Entries

An entry has the fields of the `FhirCatalogEntry` contract and these optional
additions: `category`, `workflowPatterns`, `standardsStatus` and, for
extensions, `contexts`.

What becomes an entry is decided from the StructureDefinition alone:

| Kind | Rule |
|---|---|
| `resource` | `kind = resource`, `derivation = specialization`, not abstract |
| `profile` | `kind = resource`, `derivation = constraint` |
| `extension` | `kind = complex-type`, `type = Extension`, `derivation = constraint` |

Data types, data type profiles, primitive types, logical models, abstract
resources and the `Extension` type itself are no entries.

## Level 1–5

"Level" means the **module levels of the FHIR specification front page**
(<https://hl7.org/fhir/R4/index.html>):

| Level | Front page |
|---|---|
| 1 | Basic framework on which the specification is built |
| 2 | Supporting implementation and binding to external specifications |
| 3 | Linking to real-world concepts in the healthcare system |
| 4 | Record-keeping and data exchange for the healthcare process |
| 5 | Providing the ability to reason about the healthcare process |

The front page arranges modules, not resource types, and no FHIR package says
which types belong to a module. What a package does say is the resource-list
category of every resource type, in the `structuredefinition-category`
extension (the rows of <https://hl7.org/fhir/R4/resourcelist.html>). The level is
derived from it:

| Category | Level |
|---|---|
| `Foundation.Conformance`, `Foundation.Terminology`, `Foundation.Security` | 2 |
| other `Foundation.*` | 1 |
| `Base.Workflow` | 4 |
| other `Base.*` | 3 |
| `Clinical.*`, `Financial.*` | 4 |
| `Specialized.*` | 5 |

**This table is a derivation of this project, not an HL7 classification.** For
some types it gives another level than the module page that lists them:

| Release | Types | Other level than the front page | Without a category, so without a level |
|---|---|---|---|
| R4 | 146 | 13 | 0 |
| R4B | 141 | 13 | 2 (`ResearchDefinition`, `ResearchElementDefinition`) |
| R5 | 158 | 23 | 0 |

The 13 types of R4 and R4B: `ActivityDefinition` and `PlanDefinition` (4 → 5),
`CareTeam` (3 → 4), `DeviceDefinition` (3 → 5), `GuidanceResponse` and
`RequestGroup` (5 → 4), `Library` (5 → 3), `List` (1 → 3), `MessageDefinition`
(1 → 2), `Questionnaire` (1 → 5), `QuestionnaireResponse` (1 → 4), `TestReport`
and `TestScript` (2 → 5). R5 has further ones, for example `DocumentReference`
(1 → 4) and `ResearchStudy` (3 → 5). A type that no module page lists is not
counted.

Profiles inherit level and workflow pattern from their resource type (`type`),
extensions from the resource type their contexts name, when that is exactly
one. Cross-version content is classified by the type its URL names; when no
package of the catalog defines that type — an R5-only type in an R4 catalog —
the entry has neither.

What a resource type passes on is taken from the packages the catalog holds at
that moment. When several of them define the type, the first one in the order
of `listPackages()` speaks for it, and it does so for the profiles and
extensions of every package, **whatever FHIR release they are written for**.
Removing or replacing a package can therefore change the classification of the
entries of other packages.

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
  packages. The package decides: `MeasureReport`, and `Condition` in R5, are
  events on that page and have no pattern here; `AuditEvent` and `Provenance`
  have one here and none there.

## Release facts

`catalog.getReleaseFacts()` tells how the catalog's FHIR release builds its
types. `getReleaseFacts('R5')` does so for another release, when its core
package is in the catalog or among the supplied `indexes`. It makes no request
of its own; without the core package it rejects with a `FhirPackageError` of
kind `missing-package` that names the package.

```js
const facts = await catalog.getReleaseFacts();

facts.resourceTypes;                                             // ['Account', …]
facts.getType('Task').workflowPatterns;                          // ['request', 'event']
facts.getElement('ActivityDefinition.kind').binding.codes;       // the codes of the bound value set
facts.getElement('PlanDefinition.action.linkId');                // undefined before R5
facts.getXmlElements('Coding');                                  // Map: child element → type, in schema order
```

`createFhirReleaseFacts(index)` does the same for a package index without a
catalog. Codes are known where the package itself enumerates the value set; a
binding to all languages, currencies or MIME types has a `valueSet` and no `codes`.

## Loading packages

```js
import { loadFhirPackage, readFhirPackageArchive } from '…/fhir';

const index = await loadFhirPackage({ name: 'de.basisprofil.r4', version: '1.5.0' });
const fromFile = await readFhirPackageArchive(file);   // a File, Blob, Response, stream or bytes
```

`loadFhirPackage({ name, version, registry, fetch, cache, retries, signal, maxBytes, … })`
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
  their `latest` tag. For a core package the catalog knows the answer: it is the
  version of the release. `listFhirPackageVersions()` and
  `resolveFhirPackageVersion()` are available on their own.
- **What is read.** `package/package.json` and every JSON file directly in
  `package/` that holds a StructureDefinition, a ValueSet or a CodeSystem. The
  `resourceType` in the file decides. `package/.index.json` is deliberately
  **not** used: real packages ship it empty
  (`hl7.fhir.uv.subscriptions-backport.r4`) or without `derivation` (the core
  packages), and the file naming convention is not guaranteed either.
- **Errors.** `FhirPackageError` with `kind`: `not-found`, `network`, `http`,
  `aborted`, `timeout`, `too-large`, `format`, `argument`, `unsupported`,
  `missing-package`.
- **Guards.** 64 MiB download, 512 MiB unpacked, 32 MiB per file by default.
  Types, value sets and code systems have limits of their own, and so has the
  work value sets can cause by including each other (`structures.js`). What
  exceeds them is left out or counts as not enumerable.
- **Trust.** Package content is data. Only JSON is parsed; nothing is executed,
  and tar entry names are never used as paths.

### The compact index

A core package is a large download; its index is small. Measured on 2026-12-22
with Node.js 22 on an Apple silicon laptop:

| Package | Archive | Scan | Index | Index, gzip |
|---|---|---|---|---|
| `hl7.fhir.r4.core` 4.0.1 | 12.8 MB | 0.2 s | 636 kB | 86 kB |
| `hl7.fhir.r4b.core` 4.3.0 | 14.4 MB | 0.3 s | 644 kB | 87 kB |
| `hl7.fhir.r5.core` 5.0.0 | 17.1 MB | 0.3 s | 603 kB | 77 kB |

It holds the definitions (what can be selected), the elements of every type in
order, with types, targets and bindings, and the codes of the value sets that
`code` elements are bound to. `formatVersion` (`FHIR_PACKAGE_INDEX_FORMAT`) states
the form; an index of another format is rejected with a message that says how to
create it again. Indexes are deeply frozen, because catalogs share them.

Registries serve different tarballs for `hl7.fhir.r4.core` 4.0.1: the copy on
`packages.fhir.org` has three extension definitions more than the one on
`packages2.fhir.org`.

### Cache

`cache` takes any object with `get(key)` and `set(key, index)`, synchronous or
asynchronous: a `Map`, `createIndexedDbPackageCache()` in a browser,
`createFilePackageCache(directory)` in Node.js, or your own.
`createDefaultFhirMappingModule()` uses IndexedDB unless told otherwise.

| `fetch` | `cache` | Behaviour |
|---|---|---|
| global | omitted | The index is kept in memory for all catalogs of the page |
| global | a cache | The same, and the cache is read first and filled afterwards |
| own | omitted | Nothing is shared or kept |
| own | a cache | Only this cache is used |
| any | `false` | Nothing is shared or kept |

- **Credentials.** An own `fetch` may sign in. What it loads must not reach
  another catalog or the disk unasked, so it is only kept where the application
  says so. The global `fetch` is called with `credentials: 'omit'`.
- **Key.** Index format, registry, package name and exact version. An update of
  the extension with another index format does not read old entries.
- **Failures.** A cache that throws, hangs or returns something else than the
  index that was asked for is ignored.
- **Concurrent loads.** Catalogs that share get one download, each with its own
  time limit; the download is cancelled only when the last one has given up.
- `clearFhirPackageCache()` empties the memory, `clear()` of the IndexedDB cache
  the database.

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

An application that must work offline, or must not contact a registry from the
browser, scans the packages at build time. Two places are looked at:

- **Installed packages.** FHIR packages are npm packages. Every one found in the
  `node_modules` folders of the project and its parent directories is scanned.
- **Fetched packages.** Packages named as `name@version` are downloaded from the
  registry, with retries, and kept as indexes in
  `node_modules/.cache/fdh-fhir-packages`. A package that cannot be fetched fails
  the build with a message that says why.

### Vite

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

const catalog = createFhirCatalog({ indexes });
```

`indexes` is a list of references. Each index is a chunk of its own that is
loaded when a catalog needs the package, so the main chunk does not grow and an
application can ship the core packages of several releases. For TypeScript,
reference `…/vite/client` once.

### Other build tools

```bash
npx fdh-fhir-index --out-dir src/fhir-packages --fetch hl7.fhir.r4.core@4.0.1
npx fdh-fhir-index --out src/fhir-packages.json --package de.basisprofil.r4 --kinds profile,extension
```

`--out-dir` writes an `index.js` with the same kind of references and one module
per package; `--out` writes all indexes to one file. `fdh-fhir-index --help`
lists the options.

### From Node.js

```js
import { loadFhirPackageIndexes } from '…/fhir/node';

const indexes = await loadFhirPackageIndexes({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] });
```

`buildFhirPackageIndexes()` and `readFhirPackageDirectory()` read installed
packages only and are synchronous.

## Tests

`test/fixtures/fhir/` holds the indexes of the three core packages, so that the
tests run offline with real content; `createFixtureCatalog()` in
`test/helpers/fhir-fixtures.js` builds a catalog from them. They are not
published. `npm run fhir:fixtures` writes them again after a change to the scanner,
and `npm run fhir:smoke` tests the loader against the real registry.
