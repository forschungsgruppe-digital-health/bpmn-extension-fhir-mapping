---
title: Version matrix
description: Published packages and the versions declared or resolved by their release tags.
editUrl: false
---

This table lists the releases and release candidates of the package, read from their
Git tags. *Source* names the registries that had the version when the snapshot was
taken: installing from npmjs.com needs no login, from GitHub Packages a token. The
snapshot is refreshed explicitly after publishing.

| Extension version | Source | Namespace URI | Declared peer ranges | Locked demo versions | CI Node |
| --- | --- | --- | --- | --- | --- |
| 0.1.0-rc.1 | fhir-mapping-v0.1.0-rc.1<br>npmjs.com, GitHub Packages | `fm: https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1` | bpmn-js >=15.0.0<br>bpmn-js-properties-panel >=5.0.0<br>@bpmn-io/properties-panel >=3.2.0 | bpmn-js 18.33.1<br>bpmn-js-properties-panel 5.65.4<br>@bpmn-io/properties-panel 3.62.0<br>vite 8.4.6 | Node 22, 24 |

The table separates declared compatibility ranges from the exact demo dependencies
resolved in the committed lockfile. The lockfile versions are the repository's exercised
integration stack, not an exhaustive compatibility matrix for every version in the peer
ranges.

The CI column lists the Node.js majors configured in `validate.yml`; it does not pin the
runner's exact Node.js or npm patch version.

The namespace URI is versioned separately from the package; see
[Namespace v1](/ns/fhir-mapping/v1/). FHIR versions and FHIR package versions are
configuration, not part of this matrix; see
[Default configuration](/configuration/defaults/).

For how releases are published and how maintainers refresh this snapshot, see
[Contributing](/contributing/#releases).
