---
title: Supported environments
description: The Node.js versions and browsers the extension runs in, what is tested, and what happens where a platform feature is missing.
---

The extension has no runtime dependencies and ships its sources without a build step. What
it needs, it takes from the platform. This page says which platforms that are, which of them
are tested, and what happens when a feature is missing.

## Node.js

The package is tested with Node.js 22 and 24 in the continuous integration, on every change.
Use one of these to build an application with it, to run the export in Node.js and to scan FHIR
packages at build time (`…/fhir/node`, `…/vite`, the command `fdh-fhir-index`). Other versions
are not tested. To [work on the repository](/contributing/), Node.js 22 has to be 22.12 or
later.

## Browsers

Supported are the current versions of Chrome, Edge, Firefox and Safari. The table lists the
platform features the code uses and the first browser version that has each of them.

| Feature | Used for | Chrome, Edge | Firefox | Safari |
| --- | --- | --- | --- | --- |
| `fetch`, `ReadableStream.pipeThrough()` | request a FHIR package from the registry and read it as a stream | 59 | 102 | 10.1 |
| `DecompressionStream` | unpack the package archive in the browser | 80 | 113 | 16.4 |
| `AbortSignal.timeout()` | time limit for loading a package | 103 | 100 | 16 |
| IndexedDB | keep the indexes of loaded packages (optional) | 24 | 16 | 8 |
| `crypto.subtle.digest()` | compare a downloaded package with the checksum the registry states; exists in secure contexts only (https, `localhost`) | 41 | 34 | 11 |
| `structuredClone()` | FHIR export | 98 | 94 | 15.4 |
| `Object.hasOwn()`, `Array.prototype.at()`, the `cause` of an `Error`, private methods | language features used throughout | 93 | 92 | 15.4 |
| **All of the above** | | **103** | **113** | **16.4** |
| Import attributes (`with { type: 'json' }`) | only when the package is loaded without a bundler | 123 | 138 | 17.2 |
| `scheduler.postTask()` | optional: give the thread back while a package is scanned; a timer does it where it is missing | 94 | 142 | – |

- The version numbers come from the browser compatibility data of MDN
  (`@mdn/browser-compat-data` 8.1.14, read in December 2026). They say where a feature
  exists; they are **not tested** by this project, with the one exception below.
- Edge means the Edge that is built on Chromium (79 and later); it has the version numbers
  of Chrome.
- Chrome 103 to 123 end `AbortSignal.timeout()` with an `AbortError` instead of a
  `TimeoutError`. A signal of that kind that you pass to `loadFhirPackage()` or to a
  query of the catalog yourself is reported there as cancelled (`aborted`), not as
  `timeout`. The time limit of the catalog (`loadTimeout`) is reported as `timeout`
  everywhere.
- The sources import JSON files with import attributes. A bundler resolves them when you
  build your application; the entry points `…/modeler` and `…/properties-panel` need a
  bundler anyway. Only an application that loads the package unbundled needs the versions
  of the last row.
- bpmn-js and the properties panel have requirements of their own; see the
  [version matrix](/version-matrix/) for the versions this package is used with.

### What is tested

- `npm run test:panel` runs the properties panel in a real bpmn-js modeler in the current
  **Google Chrome** (headless; the Chromium of Playwright in the dev container). It is part
  of `npm run verify` and runs in the continuous integration.
- `npm run fhir:smoke:browser` loads FHIR packages from the public registries in the same
  browser. It needs the network, so it is not part of `npm run verify`; a workflow runs it
  every week. See [Registry mirrors](/fhir-packages/#registry-mirrors).
- All other tests run in Node.js, those of the user interface with jsdom.
- Firefox and Safari are not part of any automated test.

## When a feature is missing

- **No `DecompressionStream`.** A package cannot be unpacked in the browser. Loading it
  fails with a `FhirPackageError` of the kind `unsupported`; the properties panel shows the
  message, and mappings that exist stay listed and editable. Scan the packages when you
  build your application instead: the indexes become part of it, and the browser neither
  downloads nor unpacks anything. See
  [Without a registry in the browser](/fhir-packages/#without-a-registry-in-the-browser).
- **No `crypto.subtle`**, as in a page that is served over plain http from another host than
  `localhost`. A package is loaded without being compared with the checksum of the registry;
  the size limits apply as everywhere. See [Loading](/fhir-packages/#loading).
- **No `scheduler.postTask()`.** Nothing is missing: while a package is scanned, the thread
  is given back with a timer instead.
- **No IndexedDB**, or one that may not be used, as in some private windows and sandboxed
  frames. The extension works; every page load requests the packages again.
- **No network, or a registry that cannot be reached.** The panel says so and offers to
  try again. See [While packages load](/properties-panel/#while-packages-load).
