# 5. Building Block View

_Shows the static decomposition into packages, modules, and key runtime components._

All building blocks of the extension package are implemented and covered by
the quality gate (`npm run validate`).

## Level 1: repository building blocks

| Building block | Path | Published | State |
|---|---|---|---|
| Extension package | `extension/` | yes (npmjs.com and GitHub Packages) | available; published as release candidates |
| bpmnlint plugin `bpmnlint-plugin-fhir-mapping` | `extension/lint/bpmnlint-plugin-fhir-mapping/` | no (private workspace) | available |
| XML Schema | `schema/fhir-mapping.xsd` | on the documentation site, under the namespace URI | available (generated) |
| Demo | `demo/` | as part of the Pages site | available; built on the composition root; loads FHIR packages at run time |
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
        CORE["core/<br/>contracts, roles"]
        CM["concept-map/<br/>storage format"]
        CFG["config/<br/>defaults, createMappingConfig"]
        SVC["services/<br/>MappingHelper, MappingModeling,<br/>FhirMappingServices"]
        FHIR["fhir/<br/>package loader, scanner, catalog, release facts"]
        PANEL["properties-panel/<br/>provider, entries"]
        DIAG["diagram/<br/>badge, generated comments"]
        ROOT["modeler/<br/>composition root"]
        EXP["export/<br/>FHIR XML"]
    end

    REG["FHIR package registry"]

    IDX --> MODDLE
    IDX --> SVC
    IDX --> CM
    IDX --> CFG
    IDX --> FHIR
    IDX --> EXP
    ROOT --> PANEL
    ROOT --> FHIR
    ROOT --> MODDLE
    SVC --> CM
    SVC --> CFG
    CM --> CORE
    SVC --> BJS
    PANEL --> SVC
    PANEL --> FHIR
    PANEL --> CFG
    PANEL --> PP
    PANEL -->|"createFhirMappingModule"| DIAG
    DIAG --> SVC
    DIAG --> BJS
    EXP --> SVC
    EXP --> CM
    EXP -.->|"FhirCatalog contract, passed in"| FHIR
    FHIR --> CFG
    FHIR -.-> REG
    MODDLE --> BJS
```

| Block | Responsibility | Interface | State |
|---|---|---|---|
| `moddle/` | The `fm:` descriptor. Its only type is `GeneratedComment` | `FhirMappingModdleDescriptor`; subpath `./moddle` | available (ADR-0002, ADR-0009) |
| `core/` | Shared type contracts (mapping data, `FhirCatalog`, `FhirCatalogEntry`, `FhirCatalogQuery`, configuration), the roles of a mapping, the kinds of catalog entries, detection of `mt:` annotations, XML escaping | JSDoc typedefs, `types.d.ts`; `hasMappingRole` | available |
| `concept-map/` | The storage format: the `ConceptMap` of a BPMN element, read, written and copied | `FhirMappingCopyModule`; otherwise internal | available (ADR-0009) |
| `services/MappingHelper` | Read access: find the `ConceptMap`s of an element, return the mappings as plain data, mint and validate ids | `getMappings`, `getMapping`, `hasMappings`, `getConceptMaps`, `createMappingId`, … | available |
| `services/MappingModeling` | Edits through the command stack, one step each | `addMapping`, `updateMapping`, `removeMapping` | available |
| `services/FhirMappingServices` | The service `fhirMappingServices`: configuration and catalog of one modeler, changes of both at runtime, the catalog's changes as events until the modeler is destroyed | `ready`, `setFhirVersions`, `setConfig`; created by `createFhirMappingModule` | available |
| `config/` | Defaults (`mapping-config.json`) and validation of user configuration | `createMappingConfig`, `isMappingTarget`, `DEFAULT_MAPPING_CONFIG`, `FHIR_CORE_PACKAGES` | available |
| `fhir/` | Load FHIR packages from a registry, a cache or the application, scan them, provide the searchable catalog and the facts of a FHIR release; contains no FHIR content | `createFhirCatalog`, `loadFhirPackage`, `toFhirMappingData`, `toFhirExtensionData`, …; contract `FhirCatalog`; subpaths `./fhir`, `./fhir/node`, `./vite` | available — ADR-0006, ADR-0007, ADR-0008 |
| `properties-panel/` | Panel group "FHIR mapping": list, add, edit and remove mappings; search and filters; FHIR versions; packages with their load state; toggles | `createFhirMappingModule({ catalog, config })`, the provider module, entry ids, event names; stylesheet; subpath `./properties-panel` | available |
| `diagram/` | "FM" badge drawn into the element graphics; generated `bpmn:TextAnnotation` comments with `fm:GeneratedComment` marker and their placement | diagram module with the services `fhirMappingBadgeRenderer`, `fhirMappingCommentVisibility`, `createFhirMappingDiagramModule(options?)`; subpath `./diagram` | available |
| `export/` | Apply the mappings and serialise FHIR XML; report what could not be exported | `exportFhir`, `exportFhirXml`, `exportFhirXmlFromBpmnXml`, `exportConceptMap`, `toFhirXml`; subpath `./export` | available — ADR-0003; R5 and the `ConceptMap` of a diagram (ADR-0009) experimental |
| `modeler/` (composition root) | One call that wires panel, diagram and the default catalog with its browser cache | `createDefaultFhirMappingModule(config?, options?)`; subpath `./modeler` | available |

### Dependency rules

- `core/` and `moddle/` depend on nothing else in the package. `config/` and
  `concept-map/` need the table of FHIR versions of `fhir/` (`versions.js`), and
  `config/` its `package-reference.js`; neither module imports anything. Both also
  use `core/`.
- In the package, only `concept-map/` knows how a mapping looks in the file.
  Everything else works with plain mapping data. The lint plugin has its own copy
  of the names and its own reader in `lib/`, because its CommonJS rules cannot
  load the ES modules in every supported environment. Change both;
  `extension/test/lint/rules.test.js` fails when they differ.
- `services/` depends on `core/`, `concept-map/`, `config/`, the FHIR versions of
  `fhir/` and the bpmn-js services passed in (`moddle`, `modeling`, `eventBus`). It
  imports nothing from bpmn-js and nothing from the blocks of the user interface; a
  test guards this. `createFhirMappingModule()`, which joins `FhirMappingServices`,
  the panel and the diagram in one bpmn-js module, is part of `properties-panel/`.
- `properties-panel/`, `diagram/` and `modeler/` are the only blocks that
  depend on bpmn-js and the properties-panel libraries at module level. They
  edit mappings only through `services/`. `index.js` imports none of them, so
  the main entry point loads in plain Node.js; a test guards this.
- `properties-panel/` and `export/` know the catalog only through the
  `FhirCatalog` contract. The panel converts a catalog entry with
  `toFhirMappingData` / `toFhirExtensionData` of `fhir/`, uses its functions
  for FHIR versions and categories, and does without the optional members of the
  contract when a catalog lacks them (`services/catalog-state.js`). Which FHIR
  versions are active and which kinds can be searched is decided there as well,
  from the catalog and the configuration.
- `export/` must run without a DOM and without bpmn-js: it works on the moddle
  tree.
- Nothing depends on bpmn-extension-medical-terminology.

## Level 2: storage format (`concept-map/`)

| Part | Responsibility |
|---|---|
| Vocabulary (`vocabulary.js`) | The URLs and codes of the format: code systems, extensions published by HL7, the target properties `role`, `label`, `package` and `extension-package` |
| FHIR nodes (`fhir-nodes.js`) | FHIR XML in a BPMN model: create, read and copy generic moddle elements. Knows nothing about mappings |
| Mapping (`mapping-target.js`) | One mapping as a `target` of the map and back; brings mapping data into the one form it is stored in |
| Map (`concept-map.js`) | The `ConceptMap` of an element: recognise it, keep its groups per FHIR version, add, change and remove mappings in a copy, declare the target properties in use |
| Copy (`copy-module.js`) | `FhirMappingCopyModule`: takes the mappings along when bpmn-js copies, pastes or changes the type of an element, and writes the new BPMN type into the copy |

## Level 2: lint plugin (`extension/lint/bpmnlint-plugin-fhir-mapping/`)

| Part | Responsibility |
|---|---|
| `index.js` | The plugin and its `recommended` configuration: every rule as an error |
| `rules/` | One file per rule |
| `lib/vocabulary.js` | The names of the storage format and the rule for a mapping id, a copy of those in `extension/src/` |
| `lib/concept-map.js` | Reads the mappings of a BPMN node from its `ConceptMap`; the plugin's own reader |
| `lib/terminology.js` | Reads the `mt:` annotations of a node, for `annotation-reference-resolves` |

`extension/test/lint/rules.test.js` compares the copies with the package.

## Level 2: catalog (`fhir/`)

| Part | Responsibility |
|---|---|
| Registry client (`registry.js`) | Resolve `name@version` against the configured registry, fetch the tarball with retries, honour abort; share one download between catalogs |
| Scanner (`package.js`, `definitions.js`, `structures.js`) | Gunzip and untar in the browser without a dependency; reduce `StructureDefinition`, `ValueSet` and `CodeSystem` files to the compact index: definitions, elements of every type, codes of bound value sets; enforce size limits |
| FHIR versions (`versions.js`) | The one release table and the one function that normalises the spelling of a FHIR version |
| Package references (`package-reference.js`) | Read a package reference and a registry URL, for the configuration, the catalog and the registry client alike |
| Classification (`classification.js`) | Read category and workflow patterns from a `StructureDefinition`; no table of values |
| Catalog (`catalog.js`) | The active FHIR versions and the loading policy: which packages they need, their time limit, the load state, retries. Delegates everything else to the parts below |
| Package sources (`package-sources.js`) | Decide where a package comes from: an index the application supplies, or the registry. One ordered list of sources, asked for the configured packages and for `loadPackage()` alike |
| Package store (`catalog-store.js`) | Hold the packages in precedence order and answer `search`, `facets`, `get`, `listPackages`. Everything it answers is derived, per FHIR release, from the packages held at that moment |
| Entries and search (`catalog-entries.js`, `catalog-search.js`) | Pure functions: from a definition to a classified entry, including what profiles and extensions inherit from their resource type; filtering, ranking and counting |
| Caches (`package-cache.js`) | Contract of the persistent cache, checks on what it returns, the IndexedDB implementation; content loaded with the application's own `fetch` is only kept when the application says so |
| Release facts (`release-facts.js`, `element-types.js`) | Answer questions about the types of a FHIR release from the index of its core package, for the export; find the data types an element path allows |
| Extensions | Known extension and cross-version packages per release; cross-version extension URLs |
| Build-time helpers | `fhir/node`, the `fdh-fhir-index` command and the Vite plugin scan FHIR packages installed with npm or fetched by name, as chunks that are loaded on demand |

## Level 2: export (`export/`)

| Part | Responsibility |
|---|---|
| Model walker | Traverse the moddle tree; collect processes, flow nodes, flows and their mappings |
| Scope analysis (`scope-analysis.js`) | Control-flow structure of one process or sub-process: contract converging gateways, remove the flows that close a loop, order the nodes, group diverging gateways with their branches. Holds the table that says how each gateway type is exported. Works on BPMN and graphs and builds no FHIR; mapping and condition lookups are passed in. A step of the export all the same: what it leaves out is decided by what a `PlanDefinition` can carry, and it reports that in the export's words |
| Translator (`plan-definition.js`) | Turn that structure, the lanes, the events and the mappings into `PlanDefinition`, `ActivityDefinition` and data requirements by workflow pattern; collect warnings |
| Mapping selection (`mapping-selection.js`) | Choose the mappings of the release that is written; find the type and workflow pattern of their targets |
| ConceptMap (`concept-map.js`) | Collect the mappings of all elements and FHIR versions in one `ConceptMap`, with the functions of `concept-map/`; write out the codes of terminology annotations |
| Release profile (`release-profile.js`) | Derive the differences between R4, R4B and R5 from the release facts of the core package; fail when the package is missing |
| Warning codes (`warning-codes.js`) | The one list of the codes of the warnings, which are public |
| XML serialiser (`xml/serialize.js`) | Element order from the release facts, primitives as attributes, escaping, deterministic output |

## Level 2: generated comments (`diagram/`)

| Part | Responsibility |
|---|---|
| Switch (`FhirMappingCommentVisibility`) | The service `fhirMappingCommentVisibility`: `isVisible`, `setVisible`, the changed event, and the reconciliation when a diagram is imported. Composes the parts below around one shared state (`GeneratedCommentState`: visible, syncing) |
| Command handlers (`comment-commands.js`) | The two command-stack handlers that work on all comments: show or hide them, complete missing ones |
| Behaviour (`GeneratedCommentBehavior`) | Keep comments in step with edits, pastes and deletions, within the command that caused the change. Decides when a comment is due; changes the diagram through the factory only |
| Factory (`GeneratedCommentFactory`) | Create, update and remove the annotation, its `fm:GeneratedComment` marker and its association for one element. The only part that calls `modeling`; registers the command that sets the text of one comment |
| Queries, text and placement (`comment-targets.js`, `generated-comment.js`, `comment-placement.js`) | Which elements can carry a badge or a comment, which comments exist, and how a comment and its element find each other; the text and size of a comment; where it goes. The badge renderer asks here as well |

The parts are composed in the constructor of the switch and are not bpmn-js
services of their own, so the diagram module keeps its two services.

## Repository tools (`tools/`)

| Tool | Purpose |
|---|---|
| `bpmn-files.mjs` | The file set of the conformance checks: the default set, or the files and directories named on the command line; a path that does not exist or holds no diagram fails the check. Used by `lint-bpmn.mjs`, `moddle-roundtrip.mjs`, `validate-xsd-ext.mjs` and `validate-xsd.sh` |
| `lib/diagrams.mjs` | What a diagram is, and which paths are refused, for `bpmn-files.mjs`; an unchanged copy from the template |
| `lib/is-main.mjs` | The one "run only when executed as the main module" guard of the tools; compares real paths, so a tool also runs in a checkout reached through a symbolic link |
| `lint-bpmn.mjs`, `check-invalid-fixtures.mjs` | Lint the valid fixtures; make sure each negative fixture is rejected by exactly the rule it names |
| `moddle-roundtrip.mjs` | Mappings and comment markers survive load and save, alongside foreign extension data |
| `moddle-to-xsd.mjs`, `validate-xsd-ext.mjs`, `validate-xsd.sh` | Generate the XSD of the `fm:` marker, guard it against drift, validate fixtures |
| `check-namespace-consistency.mjs` | One namespace across descriptor, schema, fixtures and documents |
| `check-package-conventions.mjs`, `check-versions.mjs` | Publishing conventions; one version across release artifacts |
| `check-fhir-resource-names.mjs` | No FHIR resource type is named in the code or data of `extension/src` and `extension/lint`, except the few of ADR-0007; takes the names from the test fixtures |
| `generate-fhir-fixtures.mjs` | The indexes of the three core packages for the offline tests; needs the registry. `--check` compares without writing |
| `fhir-registry-smoke.mjs`, `validate-fhir-xml.mjs`, `validate-fhir-hl7.mjs` | Checks that need the network: the loader against the real registry (by hand), exported XML against the FHIR XML Schema and with the HL7 validator (in CI, with the schema and the validator from a cache) |
| `fhir-server-smoke.mjs` | By hand, against a running FHIR server: stores the exported golden files, reads them back, compares them and searches for them ([Load it into a FHIR server](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/export/#load-it-into-a-fhir-server)) |
| `generate-config-defaults.mjs`, `generate-namespace-docs.mjs`, `generate-version-matrix.mjs` | Generated documentation pages, each with a `--check` mode |
| `generate-conformance-resources.mjs` | The StructureDefinitions and the CodeSystem behind the URLs the export writes, as JSON, XML and page; with a `--check` mode |
| `check-doc-types.mjs`, `check-api-docs.mjs`, `check-site-links.mjs` | Documentation type gate, API coverage gate, link check of the built site |

Which files belong to a typical change, such as a new lint rule or a new option of
the panel, is listed in
[Where to change what](../../CONTRIBUTING.md#where-to-change-what).
