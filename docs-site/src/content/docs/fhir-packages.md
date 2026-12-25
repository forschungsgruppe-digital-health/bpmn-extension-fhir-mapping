---
title: FHIR packages
description: How FHIR specification and implementation-guide packages are loaded and scanned, how they become the catalog of mapping targets, and how targets are classified.
---

The catalog answers one question for the rest of the extension: *which FHIR resource types,
profiles and extensions can a BPMN element be mapped to?* It lives in the `…/fhir` entry
point, has no dependencies and runs in browsers and in Node.js
([Supported environments](/supported-environments/)). The design is recorded in
[ADR-0007](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0007-no-fhir-content-scan-packages.md)
(no FHIR content, packages are scanned),
[ADR-0008](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0008-several-fhir-versions-at-once.md)
(several FHIR versions) and
[ADR-0006](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0006-fhir-package-loading.md)
(loading); the complete reference is
[`extension/src/fhir/README.md`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/extension/src/fhir/README.md).

```js
import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const catalog = createFhirCatalog();                 // loads and scans the core package of FHIR R4
const { entries, total } = await catalog.search({    // waits for it
  text: 'request',
  workflowPatterns: ['request'],
  limit: 20
});
```

The extension contains no FHIR content and no list of resource types. Whatever can be
selected was found in a package. With the defaults the browser downloads that package from a
public server on first use; [Network and privacy](/privacy/) says what this discloses and how
to avoid it.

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
0.6 MB for a core package of 5 to 17 MB. The rest of the package is not kept.

## The catalog

[`createFhirCatalog({ config, fetch, cache, autoLoad, indexes, onError, loadTimeout })`](/api/functions/createfhircatalog/)
returns an object with the [`FhirCatalog`](/api/interfaces/fhircatalog/) contract and
package management on top:

| Member | Purpose |
| --- | --- |
| `search(query)` | Text search and filters; returns `{ entries, total }` |
| `facets(query)` | The values the content can be filtered by, with counts |
| `get(url)` | One entry by canonical URL |
| `fhirVersions`, `setFhirVersions(versions)` | The active FHIR versions; activate others |
| `listPackages()` | Packages loaded so far, with entry count and source (`registry`, `added`) |
| `ready()` | Resolves when no package is loading any more |
| `getLoadState()`, `subscribe(listener)`, `retry()` | The state of the packages and FHIR versions; load again what failed |
| `getReleaseFacts(fhirVersion)` | How a FHIR release builds its types, from its core package |
| `getTypeFacts(type, { fhirVersion })` | One type, from the core package or another loaded package that defines it |
| `loadPackage(ref)` | Load a further package and add it |
| `addPackage(index)`, `removePackage(name)` | Add a package index that is already at hand; remove a package |
| `getLoadErrors()` | Configured packages that could not be loaded |

A [`FhirCatalogEntry`](/api/interfaces/fhircatalogentry/) carries the name, type, canonical
URL, kind, the package it came from and its classification. A
[`FhirCatalogQuery`](/api/interfaces/fhircatalogquery/) filters by free text, kind,
category, workflow pattern, maturity, standards status, resource type, package and FHIR
version. `toFhirMappingData(entry)` and `toFhirExtensionData(entry)` convert an entry to the
data of a mapping or of a FHIR extension of a mapping; the properties panel uses them.

The properties panel and the export do not read packages. They talk to the catalog, so any
object with the same contract can take its place.

## Loading

- **Automatically.** The configured packages — the core package of FHIR R4 by default — are
  loaded when the catalog is created: from the indexes your application supplies, else from
  the cache, else from the configured registry (default `https://packages2.fhir.org/packages`,
  which redirects downloads to `https://packages-cdn.fhir.org`). The archive is decompressed
  with the platform's `DecompressionStream` and read in memory; nothing in it is executed.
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
- **Integrity.** Before a download the loader asks the registry's version list for the
  checksum of the package version and compares the archive with it before unpacking
  anything. An archive that differs — damaged, truncated or exchanged on the way — is
  rejected with the kind `integrity`. A registry that has no version list, or states no
  checksum, is used without the comparison; so is any registry in a page without
  `crypto.subtle`, that is, one served over plain http. The checksum comes from the same
  registry as the file: it does not prove who published the package.
- **Errors and limits.** A failure is a `FhirPackageError` with a `kind` (`not-found`,
  `network`, `http`, `aborted`, `timeout`, `too-large`, `integrity`, `format`, …). Whatever you
  pass a `signal` to fails with `timeout` when the signal comes from `AbortSignal.timeout()`,
  and with `aborted` when your code cancelled it. A download is limited to 64 MiB, the
  unpacked archive to 512 MiB and one file to 32 MiB by default. A configured package that
  fails, or that does not arrive within `loadTimeout` (300 s by default), does not break the
  catalog; the load state and `getLoadErrors()` report it, and `retry()` tries again. An
  archive that is not the package that was asked for is rejected.
- **Several packages.** Within one FHIR release, the core package wins when two packages define
  the same URL, then the configured packages in their order, then the others by name.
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

### Cross-origin requests

A browser lets a page read a response from another host only when that host allows it
(CORS). The public registries do, as long as the request carries no custom headers, which is
why the loader sends none.

- This was checked in a browser on 2026-12-22 for `packages2.fhir.org`, including the
  redirect to `packages-cdn.fhir.org`, and for `packages.fhir.org`.
- `npm run fhir:smoke:browser` in the repository repeats the check: it loads packages from
  both registries in a real browser. A workflow runs it every week.
- An application with a content security policy names both hosts of the default registry in
  `connect-src`; see [Network and privacy](/privacy/#content-security-policy).
- The behaviour is not contractual. An application that must not depend on it configures a
  [mirror](#registry-mirrors) or [scans its packages at build time](#without-a-registry-in-the-browser).

### Registry mirrors

`registry` takes the base URL of any server that answers like the public registries, for
example a mirror in your network:

```js
createDefaultFhirMappingModule({ registry: 'https://fhir-packages.example.org' });
```

The extension sends two kinds of request, both `GET`, without credentials and without custom
headers:

| Request | Answer | Used for |
|---|---|---|
| `{registry}/{name}/{version}` | The package as a gzip-compressed tar archive (`.tgz`) with the folder `package/`. A redirect is followed | Every package |
| `{registry}/{name}` | JSON in the npm layout: an object `versions` whose keys are the published versions, each optionally with `dist.integrity` or `dist.shasum`, and optionally `dist-tags.latest` | Before every download, for the checksum of the version; and to resolve `latest`, no version or a wildcard such as `5.4.x` |

- **A mirror without version lists** serves packages by exact version only, so a static file
  server is enough. It has to answer the second request with `404` (or another status from 400 to
  499 except 408 and 429): the package is then used without the comparison. A server error, a
  request that does not get through, or a list that does not arrive completely (an empty
  answer included) fails the load, because the list might state a checksum.
- **A mirror that states checksums** has to state those of the archives it serves. One that
  passes on the list of a public registry and serves other bytes — a re-packed archive, or
  the copy of another registry — is rejected with the kind `integrity`.

When the mirror is another origin than your application, it has to allow cross-origin
requests:

- **`Access-Control-Allow-Origin`** with the origin of your application, or `*`, on every
  answer.
- **On errors too.** Without the header on a `404`, the browser hides the status. The user
  then reads that the registry could not be reached instead of that it does not know the
  package, and a mirror without version lists cannot be used at all: its `404` for the list
  looks like a failure of the network.
- **After a redirect to another host,** that host has to send the header as well, and it has
  to accept the origin `null`, which a browser sends after a cross-origin redirect; `*` does.
- **No preflight.** The requests are simple ones, so the mirror does not have to answer
  `OPTIONS`.
- **Content security policy.** Name the mirror, and every host it redirects to, in
  `connect-src`.
- **Sign-in.** The global `fetch` sends no cookies. For a mirror that needs a sign-in, pass
  your own `fetch`; the mirror then has to allow the headers or credentials that your `fetch`
  sends.

A mirror on the origin of your application, for example behind a path of the same server,
needs none of this.

Mirrors may serve different archives of the same package version: the two public registries
do for `hl7.fhir.r4.core` 4.0.1. The cache keeps an index per registry.

To test a mirror, clone the repository and run the checks against it. The first one loads
packages in a real browser from a page on another origin, as your application does; the
second one runs in Node.js, which does not apply CORS, and loads the core packages and two
implementation guides:

```bash
FHIR_REGISTRY=https://fhir-packages.example.org npm run fhir:smoke:browser
npm run fhir:smoke -- https://fhir-packages.example.org
```

The browser check asks the mirror for `hl7.fhir.uv.subscriptions-backport.r4` 1.1.0, its
version list and a package that does not exist. A mirror without version lists fails the one
test that reads the list and passes the others.

### FHIR versions

A catalog can offer several FHIR versions at once. The configuration names the active ones,
and each of them loads its core package:

```js
const catalog = createFhirCatalog({ config: { fhirVersions: ['R4', 'R5'] } });

const { entries } = await catalog.search({ text: 'patient' });
entries[0].releases.map(entry => entry.fhirVersion);   // ['4.0.1', '5.0.0']

await catalog.setFhirVersions(['R5']);                 // R4 stays loaded, but is hidden
```

- `R4`, `4.0` and `4.0.1` mean the same wherever a FHIR version is accepted.
- The first version is the default for new mappings and for the export.
- The core resource types have the same canonical URL in every release. A search returns one
  result per URL; its `releases` have the definition of every version searched.
- Definitions of different releases stay apart. What a profile inherits from its resource
  type comes from its own release, whatever else is loaded.
- `fhirVersions` in a query, or in the options of `get()`, narrows the search to certain
  versions.
- Activating another version keeps the packages that are loaded. Deactivating one hides its
  entries; mappings in the diagram are not changed.

`SUPPORTED_FHIR_VERSIONS` lists the versions with a known core package: `4.0.1` (R4),
`4.3.0` (R4B) and `5.0.0` (R5). A package loaded for another version makes that version
selectable as well. For the one-call setup see
[Switch the FHIR version at runtime](/configuration/#switch-the-fhir-version-at-runtime).

The FHIR version of a package is read from its `package.json`:

1. `fhirVersions`, or `fhir-version-list` in an older package.
2. The core package it depends on. The version of a core package is the FHIR version it
   defines, also for a release without a label: a package that depends on
   `hl7.fhir.r3.core` 3.0.2 is written for `3.0.2`.
3. The version that most of its definitions state.

A package that gives no hint at all counts for the first FHIR version of the configuration.
One that names a core package but not which version (`latest`, `3.0.x`) does not, unless the
configured version can be the one of that core package: it is listed with an empty
`fhirVersion`, and definitions that state no version themselves are not offered.

## Classification

A long list can be grouped and filtered by what each `StructureDefinition` states. The
extension has no list of these values: `facets()` returns those that occur in the loaded
packages, with the number of results for each.

| Facet | Meaning |
| --- | --- |
| `kinds` | Resource type, profile or extension |
| `categories` | Row of the specification's resource list, as group and subgroup, for example `Clinical.Diagnostics` |
| `workflowPatterns` | Pattern of the FHIR Workflow module |
| `maturities` | FHIR Maturity Model level |
| `standardsStatuses` | For example `trial-use` or `normative` |
| `types` | The resource type; for a profile the one it constrains |
| `packages`, `fhirVersions` | Where the definition comes from |

```js
const { categories } = await catalog.facets({ text: 'patient' });
await catalog.search({ text: 'patient', categories: ['Clinical'], workflowPatterns: ['event', null] });
```

Entries that do not state a value are counted under `null`, and `null` in a query finds them.
A profile inherits category and workflow pattern from the resource type it constrains, unless
it states its own. Maturity and standards status are never inherited.

### Workflow pattern

The FHIR Workflow module assigns resources to the patterns **Definition** (for example
`PlanDefinition`, `ActivityDefinition`, `Questionnaire`), **Request** (for example
`ServiceRequest`, `MedicationRequest`, `Task`) and **Event** (for example `Observation`,
`Procedure`, `DocumentReference`). The pattern is read from the resource's
`StructureDefinition`, which maps its root element to the workflow pattern. `Task` follows two
patterns and is found by a filter for either. A pattern this extension does not know is kept
as the package states it.

The package content and the list on the specification's Workflow page differ for a few
types. The catalog follows the package; see the reference linked above, and
[FHIR export](/export/#workflow-pattern-of-a-target) for what that means for the export.

## FHIR extensions and backports

A mapping can list FHIR extensions that apply to its target. This covers ordinary extensions
and HL7's cross-version extensions, whose URL is derived from the element they carry, for
example an R5 element used in an R4 resource:

```js
addMapping(element, {
  resourceType: 'DocumentReference',
  fhirVersion: '4.0.1',
  extensions: [{
    url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version',
    label: 'DocumentReference.version (R5 element used in R4)'
  }]
}, ctx);
```

[XML format](/schema/#content-model) says how it is stored.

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
cross-version package; the mapping then has the `resourceType` `Basic` and the profile URL.

## Licences of FHIR content

FHIR packages remain under the terms of their publishers. A package index records the
licence the package declares in its `package.json`: `license` is that text, or an empty string
when the package declares none. `catalog.listPackages()` returns it with each package, and the
properties panel shows it in the package list. See [Licensing](/licensing/#what-the-panel-shows).
