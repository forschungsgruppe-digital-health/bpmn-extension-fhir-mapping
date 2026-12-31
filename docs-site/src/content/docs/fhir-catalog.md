---
title: FHIR catalog
description: The catalog of mapping targets — search, filters and facets, several FHIR versions, load state, classification and the facts of a FHIR release.
---

The catalog answers two questions for the rest of the extension: *which FHIR resource types,
profiles and extensions can a BPMN element be mapped to?* and, for the
[export](/export/), *how does a FHIR release build its types?* Both answers come from
[FHIR packages](/fhir-packages/), which says how they are chosen, loaded and scanned. The
extension contains no FHIR content and no list of resource types.

The catalog lives in the `…/fhir` entry point, has no dependencies and runs in browsers and in
Node.js ([Supported environments](/supported-environments/)). The design is recorded in
[ADR-0007](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0007-no-fhir-content-scan-packages.md)
(no FHIR content, packages are scanned) and
[ADR-0008](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0008-several-fhir-versions-at-once.md)
(several FHIR versions).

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

The properties panel and the export do not read packages. They talk to the catalog, so any
object with the same contract can take its place.

## Members

[`createFhirCatalog({ config, fetch, cache, autoLoad, indexes, onError, loadTimeout })`](/api/functions/createfhircatalog/)
returns an object with the [`FhirCatalog`](/api/interfaces/fhircatalog/) contract and
package management on top:

| Member | Purpose |
| --- | --- |
| `search(query, { signal, wait })` | Text search and filters; returns `{ entries, total }` (`total` before `limit`), one entry per canonical URL |
| `facets(query, { signal, wait })` | The values the content can be filtered by, with counts, see [Filters and facets](#filters-and-facets) |
| `get(url, { fhirVersions, signal, wait })` | One entry by canonical URL (a `\|version` suffix is ignored) |
| `fhirVersions`, `fhirVersion` | The active FHIR versions, and the first of them: the default for new mappings and the export |
| `setFhirVersions(versions)` | Activate these FHIR versions and no others, see [Several FHIR versions](#several-fhir-versions) |
| `listPackages()` | Packages loaded so far, with entry count, licence and source (`registry`, `added`) |
| `ready()` | Resolves when no package is loading any more; never rejects |
| `getLoadState()`, `subscribe(listener)` | How far the configured packages are, see [Load state](#load-state) |
| `retry()` | Load the packages that failed or were held back |
| `getReleaseFacts(fhirVersion, { signal })` | How a FHIR release builds its types, see [Release facts](#release-facts) |
| `getTypeFacts(type, { fhirVersion, signal })` | One type, from the core package or another loaded package that defines it |
| `loadPackage(ref, { kinds, signal })` | Load a further package and add it |
| `addPackage(index, { kinds })`, `removePackage(name)` | Add a package index that is already at hand; remove a package |
| `getLoadErrors()` | Configured packages that could not be loaded |

A [`FhirCatalogEntry`](/api/interfaces/fhircatalogentry/) carries the name, type, canonical
URL, kind, the package it came from and its classification.
`toFhirMappingData(entry)` and `toFhirExtensionData(entry)` convert an entry to the plain data
that `addMapping()` takes: a mapping and an item of its `extensions`. The properties panel
uses them.

- **Waiting.** `search()`, `facets()` and `get()` wait for the configured packages, at most
  until the `signal` passed to them aborts (kind `aborted`). With `wait: false` they answer at
  once from what is there.
- **Supplied indexes.** An index in `indexes` answers for a configured package when it has the
  configured version; an exact version is never replaced by another one. For `latest`, a
  wildcard or no version, the supplied one is used, because the application decided what it
  ships. Supplied packages that are not configured are added as well, unless they are written
  for another FHIR release: those are kept ready for `loadPackage()` and `getReleaseFacts()`.
- **No requests.** `autoLoad: false` forbids requests the application does not ask for. A
  package that would need one stays `waiting`; `retry()` and `loadPackage()` load it.
- **Failures.** A configured package that fails, or does not arrive within `loadTimeout`
  (300 s by default, `0` for no limit; kind `timeout`), does not break the catalog. The load
  state, `getLoadErrors()` and `onError` report it, and `retry()` tries again.
- **Same URL in several packages.** Within one FHIR release one definition is visible: that
  of the core package, then of the configured packages in configuration order, then of the
  supplied ones, then of the others by name. A core package that is listed in `packages`
  keeps the place it has there. The order in which packages arrive has no influence.
- **Search ranking.** Exact name, then name prefix, then a word inside the name
  (`ServiceRequest` for `request`), then any part of the name; after that the resource type
  of a profile, the title, the URL and finally the description. Every word of the query has
  to match. Ties are ordered resource before profile before extension, then by name.

## Several FHIR versions

`fhirVersions` of the configuration names the active FHIR versions; `fhirVersion` is the short
form for one. Each active version loads its core package.

```js
const catalog = createFhirCatalog({ config: { fhirVersions: ['R4', 'R5'] } });

const { entries: [first] } = await catalog.search({ text: 'patient', kinds: ['resource'] });
first.releases.map(entry => `${entry.fhirVersion} ${entry.package.name}`);
// ['4.0.1 hl7.fhir.r4.core', '5.0.0 hl7.fhir.r5.core']

await catalog.setFhirVersions(['R5', 'R4B']);        // loads R4B; R4 stays loaded, but is hidden
```

- **Spelling.** `R4`, `4.0` and `4.0.1` mean the same wherever a FHIR version is accepted;
  `normalizeFhirVersion()` decides it. Entries, packages and the load state give the full
  version of the release (`4.0.1` also for a package written for `4.0.0`).
- **Known releases.** `SUPPORTED_FHIR_VERSIONS` lists the versions with a known core package:
  `4.0.1` (R4), `4.3.0` (R4B) and `5.0.0` (R5). Any other release has no label: it is shown,
  and asked for, by its full version (`6.0.0-ballot3`), and its core package has to be named
  in `packages` (`hl7.fhir.r6.core@6.0.0-ballot3`). Without `fhirVersions` the version is
  taken from there.
- **One result per URL.** The core resource types have the same URL in every release. A
  search result has the fields of the first active version that meets the criteria, and
  `releases` with the entry of every version searched.
- **Releases are kept apart.** What a profile inherits from its resource type comes from the
  packages of its own release. It does not change when another release is loaded, and not
  with the loading order.
- **Narrowing.** `fhirVersions` in a query, and in the options of `get()`, names the versions
  to look at, also one that is loaded but not active. `get()` answers with the first version
  that defines the URL.
- **Activating a version** takes effect at once and loads its core package and the supplied
  packages written for it. Packages that are already there are not loaded again.
- **Deactivating a version** hides its entries and keeps its packages. Mappings in a diagram
  are not touched; the catalog does not know them.
- **What can be activated** is listed in `getLoadState().versions`: the known releases and
  every other release the catalog holds or was supplied a package for. `setFhirVersions()`
  rejects with a `TypeError`, and changes nothing, for any other value.

For the one-call setup see
[Switch the FHIR version at runtime](/configuration/#switch-the-fhir-version-at-runtime);
[FHIR packages](/fhir-packages/#fhir-version-of-a-package) says how the version of a package
is found.

## Filters and facets

The catalog has no list of categories, patterns or statuses. `facets()` returns the values
that occur in the loaded packages; every value can be put into the criterion of the same name
of a [`FhirCatalogQuery`](/api/interfaces/fhircatalogquery/).

| Criterion and facet | Read from the `StructureDefinition` |
| --- | --- |
| `kinds` | `kind`, `type` and `derivation`: resource type, profile or extension |
| `categories` | `structuredefinition-category`, for example `Clinical.Diagnostics`. The part before the first dot is the group; `Clinical` finds everything in it |
| `workflowPatterns` | The mapping of the root element to the FHIR Workflow module |
| `maturities` | `structuredefinition-fmm`, the FHIR Maturity Model level |
| `standardsStatuses` | `structuredefinition-standards-status`, for example `trial-use` or `normative` |
| `types` | `type`; for a profile the resource type it constrains |
| `packages` | Name of the package |
| `fhirVersions` | FHIR version of the package, or of the definition when that differs |

```js
const { total, categories } = await catalog.facets({ text: 'patient' });
// categories: [{ value: 'Base', count: 8, values: [{ value: 'Base.Individuals', label: 'Individuals', count: 2 }, …] }, …]
await catalog.search({ text: 'patient', categories: ['Base.Individuals', null] });
```

- Criteria are combined with *and*, the values of one with *or*. An empty array selects
  nothing; `null` selects the entries that do not state a value.
- A count is the number of results when this value alone is chosen for its criterion and
  everything else in the query stays. The counts of a filter therefore do not change with its
  own selection. An entry with two workflow patterns, or with definitions in two releases
  that differ, counts for both.
- All values are listed, also with the count 0. Entries that state none are counted under
  `value: null` at the end. `fhirVersions` lists the active versions and those the query
  names.

### Classification

An entry is classified by what its `StructureDefinition` states: `category`,
`workflowPatterns`, `maturity` and `standardsStatus`. The extension adds nothing of its own.
In particular it has no table of module levels: no package says to which module of the
specification's front page a resource type belongs.

The categories are the rows of the
[resource list](https://hl7.org/fhir/R4/resourcelist.html). In the core packages of R4, R4B
and R5 they belong to the groups Base, Clinical, Financial, Foundation and Specialized. A
resource type may state none; in R4B these are `ResearchDefinition` and
`ResearchElementDefinition`.

A profile that states no category or pattern of its own inherits it from its resource type,
an extension from the resource type its contexts name, when that is exactly one. Both take it
from a package of the same FHIR release; when several define the type, the first in the order
of precedence speaks for it. Cross-version content is classified by the type its URL names;
when the release does not have that type — an R5-only type in R4 — the entry states neither.
Maturity and standards status are never inherited: they speak about one definition.

### Workflow pattern

The FHIR Workflow module assigns resources to the patterns **Definition** (for example
`PlanDefinition`, `ActivityDefinition`, `Questionnaire`), **Request** (for example
`ServiceRequest`, `MedicationRequest`, `Task`) and **Event** (for example `Observation`,
`Procedure`, `DocumentReference`). `workflowPattern` of an entry is `definition`, `request`,
`event` or `null` with the core packages. It is read from the `StructureDefinition`: the
mapping with identity `workflow` on the root element names the pattern. The mere declaration
of the mapping is not used — 18 R4 resources (for example `CodeSystem`) declare it without
mapping their root element.

- A value the FHIR Workflow module does not know is kept as the package states it.
- `Task` (and `Transport` in R5) follow two patterns. `workflowPatterns` has both;
  `workflowPattern` is the first in the order definition, request, event, and a filter for
  either pattern finds the entry.
- The list on the [Workflow page](https://hl7.org/fhir/R4/workflow.html#list) differs from
  the packages. The package decides: `MeasureReport`, and `Condition` in R5, are events on
  that page and have no pattern here; `AuditEvent` and `Provenance` have one here and none
  there. [FHIR export](/export/#workflow-pattern-of-a-target) says what that means for the
  export.

## Load state

`getLoadState()` returns `{ status, versions, packages }`.

- `packages` has the configured, the core and the supplied packages of the active FHIR
  versions, each with a `status` of its own (`waiting`, `loading`, `loaded`, `failed` with
  `error`). A package whose FHIR version is not known before it is loaded is listed without
  `fhirVersion`.
- `versions` has every FHIR version that can be activated:
  `{ fhirVersion, release, active, status }`.

The overall status, and that of a version, is the first that applies:

| Status | Meaning |
| --- | --- |
| `loading` | At least one package is loading |
| `failed` | None is loading, at least one failed |
| `idle` | At least one was not requested: because of `autoLoad: false`, or, for a version, because it is not active. Activating the version loads its packages |
| `ready` | All are loaded |

The object is frozen and stays the same until something changes, so it can be used as a
snapshot of an external store. `subscribe(listener)` calls the listener with it after every
change, also when a package is added or removed, and returns the function that ends the
subscription.

## Release facts

`catalog.getReleaseFacts()` tells how the first active FHIR version builds its types.
`getReleaseFacts('R5')` does so for another release, active or not, when its core package is
in the catalog or among the supplied `indexes`. Every release has facts of its own. The method
makes no request of its own; without the core package it rejects with a `FhirPackageError` of
kind `missing-package` that names the package.

```js
const facts = await catalog.getReleaseFacts();

facts.resourceTypes;                                             // ['Account', …]
facts.getType('Task').workflowPatterns;                          // ['request', 'event']
facts.getElement('ActivityDefinition.kind').binding.codes;       // the codes of the bound value set
facts.getElement('PlanDefinition.action.linkId');                // undefined before R5
facts.getXmlElements('Coding');                                  // Map: child element → type, in schema order
```

- The core package of a release that is not among the known ones is recognised by its
  content: it defines the type all resources are based on.
- Another package can define resource types, too. `getTypeFacts(type, { fhirVersion })` gives
  the facts of one type: from the core package, else from the first package of the release
  that defines the type, else `undefined`. It works without a core package. A type whose
  definition has no snapshot has no `elements`.
- `createFhirReleaseFacts(index)` does the same as `getReleaseFacts()` for a package index
  without a catalog.
- Codes are known where the package itself enumerates the value set; a binding to all
  languages, currencies or MIME types has a `valueSet` and no `codes`.

## Other functions of the entry point

The `…/fhir` entry point has no generated reference pages; its TypeScript declarations
describe every function and option. Besides the catalog it exports:

| Function | Purpose |
| --- | --- |
| `loadFhirPackage(options)`, `readFhirPackageArchive(source)` | Load one package from a registry, or read an archive that is at hand, see [Loading](/fhir-packages/#loading) |
| `listFhirPackageVersions({ name, registry, fetch, signal })` | The versions a registry has of a package: `{ name, latest, versions }`, each version with `fhirVersion`, `description` and `prerelease` |
| `resolveFhirPackageVersion({ name, version, includePrerelease, … })` | The exact version that `latest`, no version or a wildcard such as `5.4.x` stands for |
| `createIndexedDbPackageCache()`, `clearFhirPackageCache()` | The [cache](/fhir-packages/#cache) in the browser; empty the shared memory |
| `normalizeFhirVersion(value)`, `getFhirRelease(version)`, `getFhirReleaseLabel(version)`, `isSameFhirRelease(a, b)` | Spelling and release of a FHIR version |
| `getFhirExtensionPackages(fhirVersion)`, `buildCrossVersionExtensionUrl()`, `parseCrossVersionExtensionUrl(url)`, `extensionAppliesTo(entry, type)` | [FHIR extensions and backports](/fhir-packages/#fhir-extensions-and-backports) |
| `isFhirPackageError(error, kind)` | Tell a `FhirPackageError` and its kind |

```js
import { listFhirPackageVersions, resolveFhirPackageVersion } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const { versions } = await listFhirPackageVersions({ name: 'de.basisprofil.r4' });
const version = await resolveFhirPackageVersion({ name: 'de.basisprofil.r4', version: '1.5.x' });
```
