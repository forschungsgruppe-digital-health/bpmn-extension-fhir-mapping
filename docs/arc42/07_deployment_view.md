# 7. Deployment View

_Describes distribution and execution environments. This repository publishes a library; it does not operate a backend service._

## Artefacts and where they go

- **Package:** GitHub Packages (`https://npm.pkg.github.com`), published by
  `publish.yml`, which `release-please.yml` calls after Release Please has
  created a release (see [CONTRIBUTING](../../CONTRIBUTING.md#releases-and-publishing)).
- **Demo and documentation:** GitHub Pages (`pages.yml`); the documentation
  site and per-push previews are planned.
- **Namespace documents:** the `fm:` namespace URI is intended to resolve on
  GitHub Pages to the format documentation, descriptor and XSD (planned).
```mermaid
graph LR
    subgraph GH["GitHub"]
        REPO["Repository<br/>dev → main"]
        RP["Release Please"]
        PKG["GitHub Packages<br/>npm.pkg.github.com"]
        PAGES["GitHub Pages<br/>forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping"]
    end
    HOST["Integrator's application<br/>(browser)"]
    REG["FHIR package registry"]

    REPO -->|"main: release PR, tag"| RP
    RP -->|"release published → publish.yml"| PKG
    REPO -->|"main → pages.yml"| PAGES
    REPO -->|"dev → docs-preview.yml"| PAGES
    PKG -->|npm install| HOST
    HOST -.->|"load packages (planned)"| REG
```

| Artefact | Built from | Published to | Trigger |
|---|---|---|---|
| Package `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` | `extension/` (sources, no build) | GitHub Packages | `publish.yml`, when a GitHub Release created by Release Please is published |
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
├── api/                                       API reference
├── demo/                                      demo modeler
├── ns/fhir-mapping/v1/                        namespace page, fhir-mapping.json, fhir-mapping.xsd
└── preview/dev/                               preview site (dev), same layout
    ├── api/
    └── demo/
```

Until `main` contains the documentation site, the root holds a placeholder page
that links to the preview. What a maintainer has to enable is described in
[`CONTRIBUTING.md`](../../CONTRIBUTING.md#documentation-site-and-github-pages).

## Runtime environment of the package

The package runs in the browser of the integrator's application, inside
bpmn-js. It needs no server. The planned package loader contacts the configured
FHIR package registry directly from the browser; with the bundled R4 core index
(planned) the default configuration needs no network at all.

## Development environment

Node.js 22 or later, npm workspaces, `xmllint` for the XSD checks; a
devcontainer definition is provided. The documentation site has its own
`package.json` and lockfile under `docs-site/` and is deliberately not an npm
workspace, so that its dependency tree stays out of every other install.
