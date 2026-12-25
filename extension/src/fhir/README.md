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
  workflowPatterns: ['request'],
  limit: 20
});
const { categories } = await catalog.facets();       // what the content can be filtered by
```

## Catalog

`createFhirCatalog({ config, fetch, cache, autoLoad, indexes, onError, loadTimeout })`
returns a `FhirCatalog` with package management on top:

| Member | Purpose |
|---|---|
| `search(query, { signal, wait })` | Text search and filters; returns `{ entries, total }` (`total` before `limit`), one entry per canonical URL |
| `facets(query, { signal, wait })` | The values the content can be filtered by, with counts, see [Filters and facets](#filters-and-facets) |
| `get(url, { fhirVersions, signal, wait })` | One entry by canonical URL (a `\|version` suffix is ignored) |
| `fhirVersions`, `fhirVersion` | The active FHIR versions, and the first of them: the default for new mappings and the export |
| `setFhirVersions(versions)` | Activate these FHIR versions and no others, see [Several FHIR versions](#several-fhir-versions) |
| `listPackages()` | Packages loaded so far, with entry count and source (`registry`, `added`) |
| `ready()` | Resolves when no package is loading any more; never rejects |
| `getLoadState()`, `subscribe(listener)` | How far the configured packages are, for a user interface |
| `retry()` | Load the packages that failed or were held back |
| `getReleaseFacts(fhirVersion, { signal })` | How a FHIR release builds its types, see [Release facts](#release-facts) |
| `getTypeFacts(type, { fhirVersion, signal })` | One type, from the core package or another package that defines it |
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
  (300 s by default, `0` for no limit; kind `timeout`), does not break the
  catalog. The load state, `getLoadErrors()` and `onError` report it, and
  `retry()` tries again.
- **No requests.** `autoLoad: false` forbids requests the application does not
  ask for. A package that would need one stays `waiting`; `retry()` and
  `loadPackage()` load it.
- **Identity of a download.** A package loaded from a registry must be the
  package that was asked for: an archive whose `package.json` states another
  name or version is rejected (kind `format`).
- **Same URL in several packages.** Within one FHIR release one definition is
  visible: that of the core package, then of the configured packages in
  configuration order, then of the supplied ones, then of the others by name.
  A core package that is listed in `packages` keeps the place it has there. The
  order in which packages arrive has no influence.
- **Search ranking.** Exact name, then name prefix, then a word inside the
  name (`ServiceRequest` for `request`), then any part of the name; after that
  the resource type of a profile, the title, the URL and finally the
  description. Every word of the query has to match. Ties are ordered resource
  before profile before extension, then by name.

`toFhirMappingData(entry)` and `toFhirExtensionData(entry)` convert an entry to
the plain data that `addMapping()` takes: a mapping and an item of its `extensions`.

### Several FHIR versions

`fhirVersions` of the configuration names the active FHIR versions; `fhirVersion`
is the short form for one. Each active version loads its core package.

```js
const catalog = createFhirCatalog({ config: { fhirVersions: ['R4', 'R5'] } });

const { entries: [first] } = await catalog.search({ text: 'patient', kinds: ['resource'] });
first.releases.map(entry => `${entry.fhirVersion} ${entry.package.name}`);
// ['4.0.1 hl7.fhir.r4.core', '5.0.0 hl7.fhir.r5.core']

await catalog.setFhirVersions(['R5', 'R4B']);        // loads R4B; R4 stays loaded, but is hidden
```

- **Spelling.** `R4`, `4.0` and `4.0.1` mean the same wherever a FHIR version is
  accepted. `normalizeFhirVersion()` is the one function that decides this, from
  the one release table in `versions.js`. Entries, packages and the load state
  state the full version of the release (`4.0.1` also for a package written for
  `4.0.0`). A release that is not in the table has no label: it is shown, and
  asked for, by its full version (`6.0.0-ballot3`), and its core package has to be
  named in `packages`. Without `fhirVersions` the version is taken from there
  (`hl7.fhir.r6.core@6.0.0-ballot3`).
- **Version of a package.** `fhirVersions` of its `package.json`; else the core
  package it depends on, whose version is the FHIR version (`hl7.fhir.r3.core`
  3.0.2 gives `3.0.2`); else what most of its definitions state. A package that
  says nothing counts for the first configured version. One that names a core
  package without a version that can be read (`latest`, `3.0.x`) counts for it only
  if the two can belong together; otherwise `listPackages()` gives an empty
  `fhirVersion`, and definitions without a version of their own are not offered.
- **One result per URL.** The core resource types have the same URL in every
  release. A search result has the fields of the first active version that meets
  the criteria, and `releases` with the entry of every version searched.
- **Releases are kept apart.** What a profile inherits from its resource type
  comes from the packages of its own release. It does not change when another
  release is loaded, and not with the loading order.
- **Narrowing.** `fhirVersions` in a query, and in the options of `get()`, names
  the versions to look at, also one that is loaded but not active. `get()` answers
  with the first version that defines the URL.
- **Activating a version** takes effect at once and loads its core package and the
  supplied packages written for it. Packages that are already there are not
  loaded again.
- **Deactivating a version** hides its entries and keeps its packages. Mappings in
  a diagram are not touched; the catalog does not know them.
- **What can be activated** is listed in `getLoadState().versions`: the releases
  of the release table and every other release the catalog holds or was supplied
  a package for. `setFhirVersions()` rejects with a `TypeError`, and changes
  nothing, for any other value.

### Filters and facets

The catalog has no list of categories, patterns or statuses. `facets()` returns
the values that occur in the loaded packages; every value can be put into the
query criterion of the same name.

| Criterion and facet | Read from |
|---|---|
| `kinds` | `kind`, `type` and `derivation` of the StructureDefinition |
| `categories` | `structuredefinition-category`, for example `Clinical.Diagnostics`. The part before the first dot is the group; `Clinical` finds everything in it |
| `workflowPatterns` | The mapping of the root element to the FHIR Workflow module |
| `maturities` | `structuredefinition-fmm` |
| `standardsStatuses` | `structuredefinition-standards-status` |
| `types` | `type`; for a profile the resource type it constrains |
| `packages` | Name of the package |
| `fhirVersions` | FHIR version of the package, or of the definition when that differs |

```js
const { total, categories } = await catalog.facets({ text: 'patient' });
// categories: [{ value: 'Base', count: 8, values: [{ value: 'Base.Individuals', label: 'Individuals', count: 2 }, …] }, …]
await catalog.search({ text: 'patient', categories: ['Base.Individuals', null] });
```

- Criteria are combined with *and*, the values of one with *or*. An empty array
  selects nothing; `null` selects the entries that do not state a value.
- A count is the number of results when this value alone is chosen for its
  criterion and everything else in the query stays. The counts of a filter
  therefore do not change with its own selection. An entry with two workflow
  patterns, or with definitions in two releases that differ, counts for both.
- All values are listed, also with the count 0. Entries that state none are counted
  under `value: null` at the end. `fhirVersions` lists the active
  versions and those the query names.

### Load state

`getLoadState()` returns `{ status, versions, packages }`.

- `packages` has the configured, the core and the supplied packages of the active
  FHIR versions, each with a `status` of its own (`waiting`, `loading`, `loaded`,
  `failed` with `error`). A package whose FHIR version is not known before it is
  loaded is listed without `fhirVersion`.
- `versions` has every FHIR version that can be activated:
  `{ fhirVersion, release, active, status }`. `idle` means that its packages are
  not loaded; activating the version loads them.

The overall status, and that of a version, is the first that applies:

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
| `release-facts.js` | Questions to a package index about the types it defines |
| `catalog-store.js` | Synchronous store of the packages held: precedence, visible entries per FHIR release, `search`, `facets` and `get`. Everything it answers is derived from the packages it holds at that moment |
| `catalog-entries.js` | Pure functions from a definition to a classified entry, including what profiles and extensions inherit from their resource type |
| `catalog-search.js` | Pure filtering, ranking and counting of entries |
| `versions.js` | The release table and the spelling of FHIR versions |
| `package-reference.js` | What a package reference and a registry URL may look like, for the configuration as well |

### Entries

What becomes an entry is decided from the StructureDefinition alone:

| Kind | Rule |
|---|---|
| `resource` | `kind = resource`, `derivation = specialization`, not abstract |
| `profile` | `kind = resource`, `derivation = constraint` |
| `extension` | `kind = complex-type`, `type = Extension`, `derivation = constraint` |

Data types, data type profiles, primitive types, logical models, abstract
resources and the `Extension` type itself are no entries.

## Classification

An entry is classified by what its StructureDefinition states: `category`,
`workflowPatterns`, `maturity` (FHIR Maturity Model) and `standardsStatus`. The
extension adds nothing of its own. In particular it has no table of module
levels: no package says to which module of the specification's front page a
resource type belongs.

The categories are the rows of the resource list
(<https://hl7.org/fhir/R4/resourcelist.html>). In the core packages of R4, R4B
and R5 they belong to the groups Base, Clinical, Financial, Foundation and
Specialized. A resource type may state none; in R4B these are
`ResearchDefinition` and `ResearchElementDefinition`.

A profile that states no category or pattern of its own inherits it from its
resource type (`type`), an extension from the resource type its contexts name,
when that is exactly one. Both take it from a package of the same FHIR release;
when several define the type, the first in the order of precedence speaks for it.
Cross-version content is classified by the type its URL names; when the release
does not have that type — an R5-only type in R4 — the entry states neither.
`maturity` and `standardsStatus` are never inherited: they speak about one
definition.

## Workflow pattern

`workflowPattern` is `definition`, `request`, `event` or `null` with the core
packages. It is read from the StructureDefinition: the mapping with identity
`workflow` on the root element names the pattern. The mere declaration of the
mapping is not used — 18 R4 resources (for example `CodeSystem`) declare it
without mapping their root element.

- A value the FHIR Workflow module does not know is kept as it is.
- `Task` (and `Transport` in R5) follow two patterns. `workflowPatterns` has
  both; `workflowPattern` is the first in the order definition, request,
  event, and a filter for either pattern finds the entry.
- The list on <https://hl7.org/fhir/R4/workflow.html#list> differs from the
  packages. The package decides: `MeasureReport`, and `Condition` in R5, are
  events on that page and have no pattern here; `AuditEvent` and `Provenance`
  have one here and none there.

## Release facts

`catalog.getReleaseFacts()` tells how the first active FHIR version builds its
types. `getReleaseFacts('R5')` does so for another release, active or not, when
its core package is in the catalog or among the supplied `indexes`. Every
release has facts of its own. The method makes no request of its own; without
the core package it rejects with a `FhirPackageError` of kind `missing-package`
that names the package.

```js
const facts = await catalog.getReleaseFacts();

facts.resourceTypes;                                             // ['Account', …]
facts.getType('Task').workflowPatterns;                          // ['request', 'event']
facts.getElement('ActivityDefinition.kind').binding.codes;       // the codes of the bound value set
facts.getElement('PlanDefinition.action.linkId');                // undefined before R5
facts.getXmlElements('Coding');                                  // Map: child element → type, in schema order
```

The core package of a release that is not in the release table is recognised by
its content: it defines the type all resources are based on.

Another package can define resource types, too. `getTypeFacts(type, { fhirVersion })`
gives the facts of one type: from the core package, else from the first package of
the release that defines the type, else `undefined`. It works without a core
package. A type whose definition has no snapshot has no `elements`.

`createFhirReleaseFacts(index)` does the same as `getReleaseFacts()` for a package
index without a catalog. Codes are known where the package itself enumerates the value set; a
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

- **Registries.** Default `https://packages2.fhir.org/packages`. It answers a
  package request with a redirect to `https://packages-cdn.fhir.org`. Any registry
  with the npm layout works, for example `https://packages.fhir.org` (the same
  service as `https://packages.simplifier.net`) or a private one; set `registry`
  in the configuration.
- **In a browser.** The public registries send CORS headers that allow a browser
  `fetch` as long as the request has no custom headers, which is why the loader
  sends none. Checked in a browser (Chromium 156) on 2026-12-22 for both
  registries, including the redirect; `npm run fhir:smoke:browser` in the
  repository repeats the check in a real browser, every week in CI and for a
  mirror of your own with `FHIR_REGISTRY=<url>`. A mirror on another origin has
  to send `Access-Control-Allow-Origin` on every answer, on a `404` too; the
  page *FHIR packages* of the documentation site lists what it has to serve. An application with a content security
  policy needs both hosts:
  `connect-src https://packages2.fhir.org https://packages-cdn.fhir.org`.
- **Versions.** `latest` (or no version) and wildcards such as `5.4.x` are
  resolved through the version listing (`GET {registry}/{name}`);
  `latest` means the newest stable version, because registries disagree about
  their `latest` tag: on `packages2.fhir.org` it can be a ballot version. For a
  core package the catalog knows the answer: it is the version of the release.
  `listFhirPackageVersions()` and `resolveFhirPackageVersion()` are available on
  their own.
- **What is read.** `package/package.json` and every JSON file directly in
  `package/` that holds a StructureDefinition, a ValueSet or a CodeSystem. The
  `resourceType` in the file decides. `package/.index.json` is deliberately
  **not** used: real packages ship it empty
  (`hl7.fhir.uv.subscriptions-backport.r4`) or without `derivation` (the core
  packages), and the file naming convention is not guaranteed either.
- **Integrity.** A download needs two requests: the version listing, which
  states the checksum of the package version, and the package. The listing
  that resolved `latest` or a wildcard is used again. When the registry states
  a checksum (`dist.integrity`, as `packages2.fhir.org` does, otherwise
  `dist.shasum`, which every public registry has), the archive is read
  completely and compared before anything of it is unpacked; one that differs
  is rejected with the kind `integrity` and is not kept. A registry that has
  no listing (404), or no checksum for the version, states none: the archive
  is then unpacked while it arrives, with the guards below only. A listing
  that cannot be reached (network, HTTP 5xx), or that does not arrive
  completely because the connection is lost, fails the load instead, because
  it may state one. In a page without `crypto.subtle` (served over plain http)
  nothing can be compared and the listing is not requested. The checksum is
  that of the registry in use — the registries serve different files for the
  same version of `hl7.fhir.r4.core` — and it comes from the same place as the
  file: it finds a damaged, truncated or exchanged download, it does not prove
  who published the package. A package that is read from a cache or scanned at
  build time by another tool is not compared.
- **Errors.** `FhirPackageError` with `kind`: `not-found`, `network`, `http`,
  `aborted`, `timeout`, `too-large`, `integrity`, `format`, `argument`,
  `unsupported`, `missing-package`.
- **Guards.** 64 MiB download, 512 MiB unpacked, 32 MiB per file by default.
  An archive that is compared with a checksum is held in memory until it is
  scanned, so the download guard is also the most memory that takes.
  Types, value sets and code systems have limits of their own, and so has the
  work value sets can cause by including each other (`structures.js`). What
  exceeds them is left out or counts as not enumerable.
- **Responsiveness.** The scan runs on the thread that calls it, in a browser
  the one that draws the editor. It gives the thread back between two files
  once it has worked for 16 ms, and it hands the archive to the decompression
  in pieces of 64 KiB. An archive that is already in memory is therefore
  neither read in one long task nor inflated at once. One file is one step. The budget for the
  scan and for the search, and how it is checked, is in the repository:
  *Performance budget* in `docs/arc42/10_quality_requirements.md`.
- **Trust.** Package content is data. Only JSON is parsed; nothing is executed,
  and tar entry names are never used as paths.

### The compact index

A core package is a large download; its index is small. Measured on 2026-12-22
with the packages of the default registry and Node.js 22 on an Apple silicon laptop:

| Package | Archive | Scan | Index | Index, gzip |
|---|---|---|---|---|
| `hl7.fhir.r4.core` 4.0.1 | 4.5 MB | 0.2 s | 635 kB | 86 kB |
| `hl7.fhir.r4b.core` 4.3.0 | 14.4 MB | 0.3 s | 644 kB | 87 kB |
| `hl7.fhir.r5.core` 5.0.0 | 17.1 MB | 0.3 s | 603 kB | 77 kB |

It holds the definitions (what can be selected), the elements of every type in
order, with types, targets and bindings, and the codes of the value sets that
`code` elements are bound to. `license` is the licence the package declares in
its `package.json`, or an empty string when it declares none; an index created
before it was recorded has no such member. `formatVersion` (`FHIR_PACKAGE_INDEX_FORMAT`) states
the form; an index of another format is rejected with a message that says how to
create it again. Indexes are deeply frozen, because catalogs share them.

Registries serve different tarballs for `hl7.fhir.r4.core` 4.0.1. The copy on
`packages.fhir.org` has 12.8 MB instead of 4.5 MB, mostly content the scan does
not read, and three extension definitions more
(`structuredefinition-json-type`, `-rdf-type` and `-xml-type`).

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
tests that. A mapping holds them in `extensions`.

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
were checked against both public registries on 2026-12-22:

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

With the defaults, the browser of every user downloads the core packages from
`packages2.fhir.org` and `packages-cdn.fhir.org` on first use, and these servers see
the user's IP address. An application that must work offline, or must not contact
a registry from the browser, scans the packages at build time. Two places are
looked at:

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

const catalog = createFhirCatalog({ indexes, autoLoad: false });   // no request at run time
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
