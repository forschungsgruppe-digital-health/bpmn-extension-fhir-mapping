---
title: FHIR packages
description: Which FHIR specification and implementation-guide packages are loaded, from which registry, how they are scanned and cached, and how an application ships them without a request at runtime.
---

FHIR specifications and implementation guides are distributed as packages. The extension
loads the ones you configure, scans them and offers what it finds as mapping targets. This
page says which packages are loaded, from where, and how to avoid requests to a public
server. [FHIR catalog](/fhir-catalog/) describes the catalog that is built from them: search,
filters, FHIR versions and load state. The design of the loader is recorded in
[ADR-0006](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/adr/0006-fhir-package-loading.md).

```js
import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const catalog = createFhirCatalog();                   // loads the core package of FHIR R4
await catalog.loadPackage('de.basisprofil.r4@1.5.0');  // a further package

// Without a version: the newest stable release. This package offers extensions only;
// the catalog finds them only if its configuration has the kind 'extension'.
await catalog.loadPackage({ name: 'hl7.fhir.uv.extensions.r4' });
```

[FHIR extensions and backports](#fhir-extensions-and-backports) shows that configuration.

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

Data types and their profiles, primitive types, logical models, abstract resources and
examples are not offered. For the [export](/export/), the scan also records how the release
builds its types: the elements in their order, their types and targets, and the codes of the
value sets that `code` elements are bound to. The result is a
[compact index](#the-compact-index); the rest of the package is not kept.

The scan reads `package/package.json` and every JSON file directly in `package/` that holds a
`StructureDefinition`, a `ValueSet` or a `CodeSystem`; the `resourceType` in the file decides.
`package/.index.json` is not used: real packages ship it empty or incomplete. Package content
is data. Only JSON is parsed, nothing is executed, and the names of the files in the archive
are never used as paths.

## Loading

- **Automatically.** The configured packages — the core package of FHIR R4 by default — are
  loaded when the catalog is created: from the indexes your application supplies, else from
  the [cache](#cache), else from the configured registry (default
  `https://packages2.fhir.org/packages`, which redirects downloads to
  `https://packages-cdn.fhir.org`). The archive is decompressed with the platform's
  `DecompressionStream` and read in memory.
- **More packages** can be loaded at any time with `catalog.loadPackage()`, as above. In a
  modeler, the [properties panel](/properties-panel/#loading-a-fhir-package) offers the same
  as a form. Without a catalog, `loadFhirPackage({ name, version, registry, … })` returns the
  index of one package, and `readFhirPackageArchive(file)` that of an archive you already
  have: a `File`, `Blob`, `Response`, stream or bytes.
- **Versions.** `latest`, no version and wildcards such as `5.4.x` are resolved through the
  version list of the registry. `latest` means the newest stable version, because registries
  disagree about their `latest` tag: on `packages2.fhir.org` it can be a ballot version. For
  a core package the version is that of the FHIR release.
- **Your registry.** `registry` accepts any npm-compatible FHIR package registry, for
  example `https://packages.fhir.org` or an internal [mirror](#registry-mirrors). Pass your
  own `fetch` when it needs a sign-in.
- **Integrity.** Before a download the loader asks the registry's version list for the
  checksum of the package version and compares the archive with it before unpacking
  anything. An archive that differs — damaged, truncated or exchanged on the way — is
  rejected with the kind `integrity`. A registry that has no version list, or states no
  checksum, is used without the comparison; so is any registry in a page without
  `crypto.subtle`, that is, one served over plain http. The checksum comes from the same
  registry as the file: it does not prove who published the package. A package that is read
  from a cache or scanned at build time is not compared.
- **Identity.** An archive whose `package.json` states another name or version than the one
  that was asked for is rejected with the kind `format`.
- **Errors.** A failure is a `FhirPackageError` with a `kind`: `not-found`, `network`,
  `http`, `aborted`, `timeout`, `too-large`, `integrity`, `format`, `argument`, `unsupported`
  or `missing-package`. Whatever you pass a `signal` to fails with `timeout` when the signal
  comes from `AbortSignal.timeout()`, and with `aborted` when your code cancelled it. A
  configured package that fails does not break the catalog; see
  [FHIR catalog](/fhir-catalog/#members).
- **Limits.** A download is limited to 64 MiB, the unpacked archive to 512 MiB and one file
  to 32 MiB by default. An archive that is compared with a checksum is held in memory until
  it is scanned. Types, value sets and code systems have limits of their own; what exceeds
  them is left out or counts as not enumerable.
- **Responsiveness.** The scan runs on the thread that calls it, in a browser the one that
  draws the editor. It gives the thread back between two files once it has worked for 16 ms,
  and it decompresses the archive in pieces of 64 KiB.
- **Dependencies of a package are not loaded.** An implementation guide lists the packages
  it depends on; the catalog loads only what you name.

### Cache

`cache` takes any object with `get(key)` and `set(key, index)`, synchronous or asynchronous:
a `Map`, `createIndexedDbPackageCache()` in a browser, `createFilePackageCache(directory)`
from `…/fhir/node` in Node.js, or your own. `createDefaultFhirMappingModule()` uses IndexedDB
unless told otherwise, so a package is downloaded once per version; with `createFhirCatalog()`
you pass the cache yourself.

| `fetch` | `cache` | Behaviour |
| --- | --- | --- |
| global | omitted | The index is kept in memory for all catalogs of the page |
| global | a cache | The same, and the cache is read first and filled afterwards |
| own | omitted | Nothing is shared or kept |
| own | a cache | Only this cache is used |
| any | `false` | Nothing is shared or kept |

- **Credentials.** An own `fetch` may sign in. What it loads must not reach another catalog
  or the disk unasked, so it is only kept where the application says so. The global `fetch`
  is called with `credentials: 'omit'`.
- **Key.** Index format, registry, package name and exact version. An update of the
  extension with another index format does not read old entries.
- **Failures.** A cache that throws, hangs or returns something else than the index that was
  asked for is ignored.
- **Concurrent loads.** Catalogs that share get one download, each with its own time limit;
  the download is cancelled only when the last one has given up.
- `clearFhirPackageCache()` empties the memory, `clear()` of the IndexedDB cache the
  database.

### Without a registry in the browser

An application for a restricted network, or one whose users must not contact a public
registry, scans the packages when it is built. Two places are looked at:

- **Installed packages.** FHIR packages are npm packages. Every one found in the
  `node_modules` folders of the project and its parent directories is scanned.
- **Fetched packages.** Packages named as `name@version` are downloaded from the registry and
  kept as indexes in `node_modules/.cache/fdh-fhir-packages`. A package that cannot be
  fetched fails the build with a message that says why.

**With Vite**, add the plugin and import the virtual module:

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

`indexes` is a list of references. Each index becomes a chunk of its own that is loaded when
a catalog needs the package, so the main chunk does not grow. For TypeScript, reference
`…/vite/client` once.

**With another build tool** (webpack, Rollup, esbuild), the command `fdh-fhir-index` writes
the same as files: an `index.js` with the references and one module per package.

```bash
npx fdh-fhir-index --out-dir src/fhir-packages --fetch hl7.fhir.r4.core@4.0.1
```

Import the written `index.js` in your application and pass it on, as with the Vite plugin:

```js
import indexes from './fhir-packages/index.js';

createDefaultFhirMappingModule({}, { indexes, autoLoad: false });
```

Run the command again when you change the packages or update this extension. To import the
file in Node.js without a bundler, state `"type": "module"` in the `package.json` of your
project: without a `type`, Node.js warns and parses the file twice, and with
`"type": "commonjs"` the import fails. `--out <file>` writes all indexes to one file instead,
and `fdh-fhir-index --help` lists the other options.

**In Node.js**, `loadFhirPackageIndexes()` returns the indexes directly:

```js
import { loadFhirPackageIndexes } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir/node';

const indexes = await loadFhirPackageIndexes({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] });
```

`buildFhirPackageIndexes()` and `readFhirPackageDirectory()` read installed packages only and
are synchronous.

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
do for `hl7.fhir.r4.core` 4.0.1. The copy on `packages.fhir.org` has 12.8 MB instead of
4.5 MB, mostly content the scan does not read, and three extension definitions more. The
cache keeps an index per registry.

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

## FHIR version of a package

A catalog can offer [several FHIR versions](/fhir-catalog/#several-fhir-versions) at once;
each active version loads its core package. The FHIR version of any other package is read
from its `package.json`:

1. `fhirVersions`, or `fhir-version-list` in an older package.
2. The core package it depends on. The version of a core package is the FHIR version it
   defines, also for a release without a label: a package that depends on
   `hl7.fhir.r3.core` 3.0.2 is written for `3.0.2`.
3. The version that most of its definitions state.

A package that gives no hint at all counts for the first FHIR version of the configuration.
One that names a core package but not which version (`latest`, `3.0.x`) does not, unless the
configured version can be the one of that core package: it is listed with an empty
`fhirVersion`, and definitions that state no version themselves are not offered.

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

Extension definitions are catalog entries of kind `extension`. Their `contexts` say where
they may be used; `extensionAppliesTo(entry, 'PlanDefinition')` tests that. There are three
ways to use R5 content in an R4 or R4B model:

1. **One R5 element** — its cross-version extension. The URL is derived, not registered:
   `buildCrossVersionExtensionUrl({ path, sourceVersion })` builds it without any package,
   and `parseCrossVersionExtensionUrl(url)` recognises one.
2. **An R5 resource type that R4 lacks** (for example `Transport`) — the cross-version
   package defines a profile on `Basic` for it. In the catalog this is a `profile` entry with
   the type `Basic`; the mapping has the `resourceType` `Basic` and the profile URL.
3. **A purpose-built backport guide**, such as topic-based subscriptions.

The core packages of R4 and R4B contain some extension definitions. The extension packs and
the cross-version packages are loaded on demand because of their size (the cross-version
packages have about 12 MB). `getFhirExtensionPackages(fhirVersion)` lists them; names and
versions were checked against both public registries on 2026-12-22:

| Model | Package | Purpose |
| --- | --- | --- |
| R4 | `hl7.fhir.uv.extensions.r4` 5.4.1 | FHIR Extensions Pack |
| R4 | `hl7.fhir.uv.xver-r5.r4` 0.1.0 | R5 elements and resource types in R4 |
| R4 | `hl7.fhir.uv.subscriptions-backport.r4` 1.1.0 | R5 subscriptions in R4 |
| R4B | `hl7.fhir.uv.extensions.r4b` 5.4.1, `hl7.fhir.uv.xver-r5.r4b` 0.1.0, `hl7.fhir.uv.subscriptions-backport` 1.1.0 | as above, for R4B |
| R5 | `hl7.fhir.uv.extensions.r5` 5.4.1, `hl7.fhir.uv.xver-r4.r5` 0.1.0 | Extensions Pack; R4 elements in R5 |

```js
import { createFhirCatalog, getFhirExtensionPackages } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile', 'extension'] } });
const [xver] = getFhirExtensionPackages('R4', { purpose: 'cross-version' });
await catalog.loadPackage(xver);
const { entries } = await catalog.search({ text: 'PlanDefinition linkId', kinds: ['extension'] });
```

## The compact index

A core package is a large download; its index is small. Measured on 2026-12-22 with the
packages of the default registry and Node.js 22 on an Apple silicon laptop:

| Package | Archive | Scan | Index | Index, gzip |
| --- | --- | --- | --- | --- |
| `hl7.fhir.r4.core` 4.0.1 | 4.5 MB | 0.2 s | 635 kB | 86 kB |
| `hl7.fhir.r4b.core` 4.3.0 | 14.4 MB | 0.3 s | 644 kB | 87 kB |
| `hl7.fhir.r5.core` 5.0.0 | 17.1 MB | 0.3 s | 603 kB | 77 kB |

`formatVersion` (`FHIR_PACKAGE_INDEX_FORMAT`) states the form of an index; one of another
format is rejected with a message that says how to create it again. Indexes are deeply
frozen, because catalogs share them.

## Licences of FHIR content

FHIR packages remain under the terms of their publishers. A package index records the
licence the package declares in its `package.json`: `license` is that text, or an empty string
when the package declares none. `catalog.listPackages()` returns it with each package, and the
properties panel shows it in the package list. See [Licensing](/licensing/#what-the-panel-shows).
