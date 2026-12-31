# 7. Deployment View

_Describes distribution and execution environments. This repository publishes a library; it does not operate a backend service._

## Artefacts and where they go

```mermaid
graph LR
    subgraph GH["GitHub"]
        REPO["Repository<br/>dev → main"]
        RP["Release Please"]
        PKG["npmjs.com (staged) and<br/>GitHub Packages"]
        PAGES["GitHub Pages<br/>forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping"]
    end
    HOST["Integrator's application<br/>(browser)"]
    REG["FHIR package registry"]

    REPO -->|"main: release PR, tag"| RP
    RP -->|"release tagged → pack, attest, publish"| PKG
    REPO -->|"main → pages.yml"| PAGES
    REPO -->|"dev → docs-preview.yml"| PAGES
    PKG -->|npm install| HOST
    HOST -.->|"load packages, unless scanned at build time"| REG
```

| Artefact | Built from | Published to | Trigger |
|---|---|---|---|
| Package `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` | `extension/` (sources, no build) | npmjs.com, after a maintainer approved the staged version, and GitHub Packages ([Publishing](../publishing.md)) | `release-please.yml`, after Release Please has tagged a release |
| Release site: documentation, API reference, demo | `docs-site/`, `extension/src/`, `demo/` at `main` | GitHub Pages, site root | `pages.yml`, push to `main` |
| Preview site of `dev` | the same at `dev` | GitHub Pages, below `/preview/dev/` | `docs-preview.yml`, push to `dev` |
| Namespace documents (page, moddle descriptor, XSD) | `extension/src/moddle/fhir-mapping.json`, `schema/fhir-mapping.xsd` | release site, `/ns/fhir-mapping/v1/` | part of the release site |
| Pull-request preview | the same at the pull-request head | workflow artifact `site-preview` (not deployed) | `docs-preview.yml`, pull request |

## One Pages site, two trees

GitHub Pages serves one site per repository, and each deployment replaces the
whole site. The release site and the `dev` preview therefore travel in one
artifact: each of the two workflows builds the tree of its own branch and adds
the tree of the other branch, so that neither deployment removes the other.

```text
/bpmn-extension-fhir-mapping/                  release site (main)
├── api/                                       API reference of the main entry point
├── api-entry-points/                          API reference of the other entry points
├── demo/                                      demo modeler
├── ns/fhir-mapping/v1/                        namespace page, fhir-mapping.json, fhir-mapping.xsd
└── preview/dev/                               preview site (dev), same layout
    ├── api/
    └── demo/
```

Until `main` contains the documentation site, the root holds a placeholder page
that links to the preview. A tree whose build fails is never replaced by a
placeholder: the run fails and the deployed site stays as it is. What a maintainer
has to enable is described in
[`CONTRIBUTING.md`](../../CONTRIBUTING.md#documentation-site-and-github-pages).

## Runtime environment of the package

The package runs in the browser of the integrator's application, inside
bpmn-js. It needs no server. The package loader contacts the configured FHIR
package registry directly from the browser, once per package and version: the
compact index is kept in IndexedDB. The default registry redirects downloads to
another host (`packages2.fhir.org` to `packages-cdn.fhir.org`); a content security
policy has to allow both. Both servers see the IP address of the user. An
application that scans its packages at build time needs no registry at runtime;
one that sets `registry` to a server of its own contacts only that. The demo
loads its packages at run time and says so on the page. The loader relies on
`fetch`, `DecompressionStream` and `AbortSignal.timeout()`, which Node.js 22 and
24 and the browsers from Chrome and Edge 103, Firefox 113 and Safari 16.4
provide. The page *Supported environments* of the documentation site lists every
platform feature with its versions, says what is tested, and what happens where
one is missing (NFR-07). The entry points `…/modeler` and `…/properties-panel` need a
bundler in the host's build.

## Development environment

Node.js 22 (22.12 or later) or 24, npm workspaces, `xmllint` for the XSD
checks; a devcontainer definition is provided. The documentation site has its own
`package.json` and lockfile under `docs-site/` and is deliberately not an npm
workspace, so that its dependency tree stays out of every other install.

`compose.yaml` and `docker/Dockerfile` give a local preview of the published
tree of the checked-out branch: the build stage runs
`tools/build-site-tree.sh` on Node.js 22, the runtime stage serves the static
result with an unprivileged nginx on `127.0.0.1:8090`, below
`/bpmn-extension-fhir-mapping/` as on GitHub Pages. It is a development aid and
not a deployment target; see
[`CONTRIBUTING.md`](../../CONTRIBUTING.md#local-preview-in-docker).
