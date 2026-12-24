---
title: Network and privacy
description: Which requests the extension makes, what it stores in the browser, and how to avoid requests to a third party.
---

The extension contains no FHIR content. It gets the resource types and profiles from FHIR
packages, and **with the defaults the browser of every user downloads them from a public
server on first use**. This page says what that means for your application and how to avoid it.

## What happens by default

When the modeler is created, the extension requests the core package of each active FHIR
version from the configured registry, scans it in the browser and keeps a compact index.

| FHIR version | Package | Download | Kept in the browser |
| --- | --- | --- | --- |
| R4 (default) | `hl7.fhir.r4.core` 4.0.1 | 4.5 MB | 635 kB |
| R4B | `hl7.fhir.r4b.core` 4.3.0 | 14.4 MB | 644 kB |
| R5 | `hl7.fhir.r5.core` 5.0.0 | 17.1 MB | 603 kB |

- **To whom.** The default registry is `packages2.fhir.org`. It redirects every download to
  `packages-cdn.fhir.org`. Both are run by third parties, not by this project.
- **Which requests.** Two per package: its list of versions, which states the checksum of
  the download, and the package itself.
- **What is sent.** The name and version of the package and, as with any web request, the IP
  address and the browser's standard headers. The requests carry no cookies or credentials.
- **When.** On first use, when another FHIR version is switched on for the first time, when a
  configured package is missing, and when a user loads a package by name in the
  [properties panel](/properties-panel/#loading-a-fhir-package).
- **What is never sent.** Nothing from the diagram: no element, no mapping, no search text.
  There is no telemetry.

An IP address can be personal data. Whether you need a notice or a legal basis for these
requests is for you to decide, with the rules that apply to your application.

## What is stored in the browser

`createDefaultFhirMappingModule()` keeps the indexes of loaded packages in the IndexedDB
database `fdh-fhir-packages` of your application's origin. It contains content of FHIR
packages only, nothing about the user or the diagram. A package that is stored there is not
requested again until the browser or the user clears the storage.

```js
// Keep nothing: every page load downloads the packages again.
createDefaultFhirMappingModule({}, { cache: false });
```

```js
// Empty the cache.
import { createIndexedDbPackageCache } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

await createIndexedDbPackageCache().clear();
```

## Avoid requests to a third party

There are two ways. In both, no user contacts the public registry.

### Scan the packages when you build your application

The build fetches the packages once and puts their indexes into your application:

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

createDefaultFhirMappingModule({}, { indexes, autoLoad: false, showPackages: false });
```

- `indexes` answers for the packages you scanned.
- `autoLoad: false` forbids every request the user does not ask for. A package you did not
  scan is then reported as not loaded instead of being requested.
- `showPackages: false` removes the form that loads a package by name, and with it the
  buttons that switch FHIR versions. Leave it out when users may load further packages from
  the registry.

Without Vite, the command `fdh-fhir-index` writes the same indexes as files; see
[Without a registry in the browser](/fhir-packages/#without-a-registry-in-the-browser). The
indexes become part of your application, so check the [licence](/licensing/) of each package.

### Use a registry of your own

`registry` takes any server with the npm layout for FHIR packages, for example a mirror in
your network:

```js
createDefaultFhirMappingModule({ registry: 'https://fhir-packages.example.org' });
```

Everything the extension loads then comes from this server, including the packages a user
loads by name. A mirror that redirects sends the browser to the host it redirects to.
[Registry mirrors](/fhir-packages/#registry-mirrors) says what such a server has to answer,
which headers it needs and how to test it.

## Content security policy

An application with a content security policy has to allow the registry. The default needs
both hosts, because the browser follows the redirect:

```text
connect-src 'self' https://packages2.fhir.org https://packages-cdn.fhir.org
```

## The demo

The [demo](/demo/) on this site uses the defaults: opening it requests the R4 core package
from `packages2.fhir.org` and `packages-cdn.fhir.org`. It says so on the page.
