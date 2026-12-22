# 5. Building Block View

_Shows the static decomposition into packages, modules, and key runtime components._

States: **available** — implemented and covered by the quality gate;
**placeholder** — the entry point exists and exports nothing useful yet;
**planned** — design intent, not built. Descriptions of placeholder and planned
blocks are intent, taken from the issues, the type contracts in
`extension/src/core/types.js` and the ADRs; they are not descriptions of code.

## Level 1: repository building blocks

| Building block | Path | Published | State |
|---|---|---|---|
| Extension package | `extension/` | yes (GitHub Packages) | partly available |
| bpmnlint plugin `bpmnlint-plugin-fhir-mapping` | `extension/lint/bpmnlint-plugin-fhir-mapping/` | no (private workspace) | available |
| XML Schema | `schema/fhir-mapping.xsd` | on the documentation site, under the namespace URI | available (generated) |
| Demo | `demo/` | as part of the Pages site | available; follows the package |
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
        FHIR["fhir/<br/>package loader, catalog (planned)"]
        PANEL["properties-panel/<br/>provider, entries (planned)"]
        DIAG["diagram/<br/>badge, generated comments (planned)"]
        EXP["export/<br/>FHIR XML (planned)"]
    end

    REG["FHIR package registry"]

    IDX --> MODDLE
    IDX --> SVC
    IDX --> CFG
    SVC --> BJS
    PANEL --> SVC
    PANEL --> FHIR
    PANEL --> CFG
    PANEL --> PP
    DIAG --> SVC
    DIAG --> BJS
    EXP --> SVC
    EXP -.->|"element order from StructureDefinitions"| FHIR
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
| `fhir/` | Load FHIR packages from a registry, classify `StructureDefinition`s, provide the searchable catalog; bundled index of the R4 core | reserved: `loadFhirPackage`, `createFhirCatalog`; contract `FhirCatalog` | placeholder — ADR-0006, ADR-0005 |
| `properties-panel/` | Panel group "FHIR mapping": list, add, edit and remove mappings; search and filters; toggles | reserved: `FhirMappingPropertiesPanelModule`; stylesheet | placeholder |
| `diagram/` | "FM" badge overlay; generated `bpmn:TextAnnotation` comments with `fm:GeneratedComment` marker | reserved: `FhirMappingDiagramModule` | placeholder |
| `export/` | Apply the mappings and serialise FHIR XML; report what could not be exported | reserved: `exportFhirXml` | placeholder — ADR-0003 |
| composition root | One call that wires panel, diagram and the default catalog | reserved: `createDefaultFhirMappingModule` | planned |

### Dependency rules

- `core/`, `moddle/` and `config/` depend on nothing else in the package.
- `services/` depends on `core/` and on the bpmn-js services passed in
  (`moddle`, `modeling`); it imports nothing from bpmn-js.
- `properties-panel/` and `diagram/` are the only blocks that depend on bpmn-js
  and the properties-panel libraries at module level. They edit mappings only
  through `services/`.
- `export/` must run without a DOM and without bpmn-js: it works on the moddle
  tree.
- Nothing depends on bpmn-extension-medical-terminology.

## Level 2: catalog (`fhir/`, planned)

| Part | Responsibility |
|---|---|
| Registry client | Resolve `name@version` against the configured registry, fetch the tarball, honour abort |
| Archive reader | Gunzip and untar in the browser without a dependency; read `package.json`, `.index.json` and `StructureDefinition` files only; enforce size limits |
| Classifier | Decide resource / profile / extension from `kind`, `derivation`, `type`; derive module level, module and workflow pattern; read maturity |
| Catalog | Hold compact entries; answer `search`, `get`, `listPackages` |
| Bundled index | Compact entries of `hl7.fhir.r4.core` 4.0.1 for offline use, generated by a repository tool |

## Level 2: export (`export/`, planned)

| Part | Responsibility |
|---|---|
| Model walker | Traverse the moddle tree; collect processes, flow nodes, flows and their mappings |
| Translator | Build `PlanDefinition`, `ActivityDefinition` and data requirements by workflow pattern; collect warnings |
| Version writer | Hide R4 / R4B / R5 differences |
| XML serialiser | Element order from the definitions, primitives as attributes, escaping, deterministic output |

## Repository tools (`tools/`)

| Tool | Purpose |
|---|---|
| `lint-bpmn.mjs`, `check-invalid-fixtures.mjs` | Lint the valid fixtures; make sure each negative fixture fails |
| `moddle-roundtrip.mjs` | `fm:` data survives load and save, alongside foreign extension data |
| `moddle-to-xsd.mjs`, `validate-xsd-ext.mjs`, `validate-xsd.sh` | Generate the XSD, guard it against drift, validate fixtures |
| `check-namespace-consistency.mjs` | One namespace across descriptor, schema, fixtures and documents |
| `check-package-conventions.mjs`, `check-versions.mjs` | Publishing conventions; one version across release artifacts |
| `generate-config-defaults.mjs`, `generate-namespace-docs.mjs`, `generate-version-matrix.mjs` | Generated documentation pages, each with a `--check` mode |
| `check-doc-types.mjs`, `check-api-docs.mjs`, `check-site-links.mjs` | Documentation type gate, API coverage gate, link check of the built site |
