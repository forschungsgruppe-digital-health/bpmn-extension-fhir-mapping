# 5. Building Block View

_Shows the static decomposition into packages, modules, and key runtime components._

All building blocks of the extension package are implemented and covered by
the quality gate (`npm run verify`). "Proposed" marks a block whose design
rests on an ADR that is not accepted yet.

## Level 1: repository building blocks

| Building block | Path | Published | State |
|---|---|---|---|
| Extension package | `extension/` | yes (GitHub Packages) | available, not published yet |
| bpmnlint plugin `bpmnlint-plugin-fhir-mapping` | `extension/lint/bpmnlint-plugin-fhir-mapping/` | no (private workspace) | available |
| XML Schema | `schema/fhir-mapping.xsd` | on the documentation site, under the namespace URI | available (generated) |
| Demo | `demo/` | as part of the Pages site | available; built on the composition root |
| Conformance and documentation tools | `tools/` | no | available |
| Documentation site | `docs-site/` | GitHub Pages | available |
| Fixtures | `examples/valid/`, `examples/invalid/` | no | available |

## Level 2: extension package (`extension/src/`)

```mermaid
graph TB
    subgraph Host["Host application"]
        BJS["bpmn-js modeler<br/>(command stack, element registry, overlays)"]
        PP["bpmn-js properties panel"]
    end

    subgraph Ext["extension/src"]
        IDX["index.js<br/>public API"]
        MODDLE["moddle/<br/>fm: descriptor"]
        CORE["core/types.js<br/>contracts"]
        CFG["config/<br/>defaults, createMappingConfig"]
        SVC["services/<br/>MappingHelper, MappingModeling"]
        FHIR["fhir/<br/>package loader, catalog, bundled indexes"]
        PANEL["properties-panel/<br/>provider, entries"]
        DIAG["diagram/<br/>badge, generated comments"]
        ROOT["modeler/<br/>composition root"]
        EXP["export/<br/>FHIR XML"]
    end

    REG["FHIR package registry"]

    IDX --> MODDLE
    IDX --> SVC
    IDX --> CFG
    IDX --> FHIR
    IDX --> EXP
    ROOT --> PANEL
    ROOT --> DIAG
    ROOT --> FHIR
    ROOT --> CFG
    SVC --> BJS
    PANEL --> SVC
    PANEL --> FHIR
    PANEL --> CFG
    PANEL --> PP
    DIAG --> SVC
    DIAG --> BJS
    EXP --> SVC
    EXP -.->|"FhirCatalog contract, passed in"| FHIR
    FHIR --> CFG
    FHIR -.-> REG
    MODDLE --> BJS
```

| Block | Responsibility | Interface | State |
|---|---|---|---|
| `moddle/` | The `fm:` descriptor: `Mappings`, `Mapping`, `FhirExtension`, `ElementMapping`, `GeneratedComment` | `fhirMappingModdle`; subpath `./moddle` | available (format proposed, ADR-0002) |
| `core/` | Shared type contracts: mapping data, `FhirCatalog`, `FhirCatalogEntry`, `FhirCatalogQuery`, configuration | JSDoc typedefs, `types.d.ts` | available |
| `services/MappingHelper` | Read access: find the container, list mappings, convert to plain data, mint and validate ids | `getMappings`, `getMapping`, `hasMappings`, `toMappingData`, `createMappingId`, … | available |
| `services/MappingModeling` | Edits through the command stack, one step each | `addMapping`, `updateMapping`, `removeMapping` | available |
| `config/` | Defaults (`mapping-config.json`) and validation of user configuration | `createMappingConfig`, `isMappingTarget`, `DEFAULT_MAPPING_CONFIG`, `FHIR_CORE_PACKAGES` | available |
| `fhir/` | Load FHIR packages from a registry, classify `StructureDefinition`s, provide the searchable catalog; bundled indexes of the R4, R4B and R5 core packages | `createFhirCatalog`, `loadFhirPackage`, `toFhirMappingData`, `toFhirExtensionData`, …; contract `FhirCatalog`; subpaths `./fhir`, `./fhir/node`, `./vite` | available — ADR-0006 (proposed), ADR-0005 |
| `properties-panel/` | Panel group "FHIR mapping": list, add, edit and remove mappings; search and filters; package list and loading; toggles | `createFhirMappingModule({ catalog, config })`, the provider module, entry ids, event names; stylesheet; subpath `./properties-panel` | available |
| `diagram/` | "FM" badge drawn into the element graphics; generated `bpmn:TextAnnotation` comments with `fm:GeneratedComment` marker and their placement | diagram module with the services `fhirMappingBadgeRenderer`, `fhirMappingCommentVisibility`; subpath `./diagram` | available |
| `export/` | Apply the mappings and serialise FHIR XML; report what could not be exported | `exportFhir`, `exportFhirXml`, `exportFhirXmlFromBpmnXml`, `exportConceptMap`, `toFhirXml`; subpath `./export` | available — ADR-0003 (proposed); R5 and ConceptMap experimental |
| `modeler/` (composition root) | One call that wires panel, diagram and the default catalog; replaces the catalog when the FHIR version or the configuration changes at runtime | `createDefaultFhirMappingModule(config?, options?)`; service `fhirMappingServices` with `setFhirVersion`, `setConfig`; subpath `./modeler` | available |

### Dependency rules

- `core/`, `moddle/` and `config/` depend on nothing else in the package.
- `services/` depends on `core/` and on the bpmn-js services passed in
  (`moddle`, `modeling`); it imports nothing from bpmn-js.
- `properties-panel/`, `diagram/` and `modeler/` are the only blocks that
  depend on bpmn-js and the properties-panel libraries at module level. They
  edit mappings only through `services/`. `index.js` imports none of them, so
  the main entry point loads in plain Node.js; a test guards this.
- `properties-panel/` and `export/` know the catalog only through the
  `FhirCatalog` contract. The panel converts a catalog entry with
  `toFhirMappingData` / `toFhirExtensionData` of `fhir/`, and detects the
  optional capabilities `loadPackage`, `kinds`, `ready` and `getLoadErrors`.
- `export/` must run without a DOM and without bpmn-js: it works on the moddle
  tree.
- Nothing depends on bpmn-extension-medical-terminology.

## Level 2: catalog (`fhir/`)

| Part | Responsibility |
|---|---|
| Registry client | Resolve `name@version` against the configured registry, fetch the tarball, honour abort |
| Archive reader | Gunzip and untar in the browser without a dependency; read `package.json`, `.index.json` and `StructureDefinition` files only; enforce size limits |
| Classifier | Decide resource / profile / extension from `kind`, `derivation`, `type`; derive module level, module and workflow pattern; read maturity |
| Catalog (`catalog.js`) | The loading policy: which packages are loaded at the start, their time limit, their order and the load errors. Delegates everything else to the three parts below |
| Package sources (`package-sources.js`) | Decide where a package comes from: a pre-built index, a bundled index or the registry. One ordered list of sources, asked for the configured packages and for `loadPackage()` alike; `latest` of a core package is the bundled version |
| Package store (`catalog-store.js`) | Hold the packages in precedence order and answer `search`, `get`, `listPackages`. Everything it answers is derived from the packages held at that moment |
| Entries and search (`catalog-entries.js`, `catalog-search.js`) | Pure functions: from a definition to a classified entry, including what profiles and extensions inherit from their resource type; filtering and ranking |
| Bundled indexes | Compact entries of `hl7.fhir.r4.core` 4.0.1, `hl7.fhir.r4b.core` 4.3.0 and `hl7.fhir.r5.core` 5.0.0 for offline use, generated by `tools/generate-fhir-index.mjs`. R4 resource types are imported statically; the others are separate chunks behind a dynamic import |
| Extensions | Known extension and cross-version packages per release; cross-version extension URLs |
| Build-time helpers | `fhir/node`, the `fdh-fhir-index` command and the Vite plugin index FHIR packages installed with npm |

## Level 2: export (`export/`)

| Part | Responsibility |
|---|---|
| Model walker | Traverse the moddle tree; collect processes, flow nodes, flows and their mappings |
| Scope analysis (`scope-analysis.js`) | Control-flow structure of one process or sub-process: contract converging gateways, remove the flows that close a loop, order the nodes, group diverging gateways with their branches. Works on BPMN and graphs and builds no FHIR; mapping and condition lookups are passed in. A step of the export all the same: what it leaves out is decided by what a `PlanDefinition` can carry, and it reports that in the export's words |
| Translator (`plan-definition.js`) | Turn that structure, the lanes, the events and the mappings into `PlanDefinition`, `ActivityDefinition` and data requirements by workflow pattern; collect warnings |
| Version writer | Hide R4 / R4B / R5 differences |
| XML serialiser | Element order from the definitions, primitives as attributes, escaping, deterministic output |

## Level 2: generated comments (`diagram/`)

| Part | Responsibility |
|---|---|
| Switch (`FhirMappingCommentVisibility`) | The service `fhirMappingCommentVisibility`: `isVisible`, `setVisible`, the changed event, and the reconciliation when a diagram is imported. Composes the parts below around one shared state (`GeneratedCommentState`: visible, syncing) |
| Command handlers (`comment-commands.js`) | The two command-stack handlers that work on all comments: show or hide them, complete missing ones |
| Behaviour (`GeneratedCommentBehavior`) | Keep comments in step with edits, pastes and deletions, within the command that caused the change. Decides when a comment is due; changes the diagram through the factory only |
| Factory (`GeneratedCommentFactory`) | Create, update and remove the annotation, its `fm:GeneratedComment` marker and its association for one element. The only part that calls `modeling`; registers the command that sets the text of one comment |
| Queries, text and placement (`comment-targets.js`, `generated-comment.js`, `comment-placement.js`) | Which elements can carry a comment and which comments exist; the text and size of a comment; where it goes |

The parts are composed in the constructor of the switch and are not bpmn-js
services of their own, so the diagram module keeps its two services.

## Repository tools (`tools/`)

| Tool | Purpose |
|---|---|
| `bpmn-files.mjs` | The file set of the conformance checks: the default set, or the `.bpmn` files named on the command line; a named file that does not exist fails the check. Used by `lint-bpmn.mjs`, `moddle-roundtrip.mjs`, `validate-xsd-ext.mjs` and `validate-xsd.sh` |
| `lib/is-main.mjs` | The one "run only when executed as the main module" guard of the tools; compares real paths, so a tool also runs in a checkout reached through a symbolic link |
| `lint-bpmn.mjs`, `check-invalid-fixtures.mjs` | Lint the valid fixtures; make sure each negative fixture fails |
| `moddle-roundtrip.mjs` | `fm:` data survives load and save, alongside foreign extension data |
| `moddle-to-xsd.mjs`, `validate-xsd-ext.mjs`, `validate-xsd.sh` | Generate the XSD, guard it against drift, validate fixtures |
| `check-namespace-consistency.mjs` | One namespace across descriptor, schema, fixtures and documents |
| `check-package-conventions.mjs`, `check-versions.mjs` | Publishing conventions; one version across release artifacts |
| `generate-config-defaults.mjs`, `generate-namespace-docs.mjs`, `generate-version-matrix.mjs` | Generated documentation pages, each with a `--check` mode |
| `check-doc-types.mjs`, `check-api-docs.mjs`, `check-site-links.mjs` | Documentation type gate, API coverage gate, link check of the built site |
