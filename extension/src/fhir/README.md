# FHIR packages and catalog (`…/fhir`)

This part of the package loads and scans FHIR packages and builds the catalog of
mapping targets from them. It has no dependencies and runs in browsers and in
Node.js. The extension contains no FHIR content and no list of resource types.

```js
import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const catalog = createFhirCatalog();                 // loads and scans the core package of FHIR R4
const { entries, total } = await catalog.search({ text: 'request', limit: 20 });
```

The reference is on the documentation site:

- [FHIR catalog](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-catalog/):
  search, filters and facets, several FHIR versions, load state, classification,
  release facts and the functions of this entry point.
- [FHIR packages](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/):
  registries, integrity, cache, limits, mirrors, extension packages and the
  compact index.

## Build-time indexing

An application that must not contact a registry from the browser scans its
packages when it is built, with the Vite plugin (`…/vite`), the command
`fdh-fhir-index` or `loadFhirPackageIndexes()` from `…/fhir/node`. See
[Without a registry in the browser](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/#without-a-registry-in-the-browser).
