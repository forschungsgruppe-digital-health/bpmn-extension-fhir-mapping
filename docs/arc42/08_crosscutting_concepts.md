# 8. Crosscutting Concepts

_Explains technical concepts and patterns that apply across multiple building blocks._

## BPMN extension data model

```mermaid
classDiagram
    class BpmnElement["BPMN element"]
    class Mappings["fm:Mappings"]
    class Mapping["fm:Mapping"] {
        id
        resourceType
        profile
        kind
        fhirVersion
        packageName
        packageVersion
        label
        role
    }
    class FhirExtension["fm:FhirExtension"] {
        url
        label
        packageName
        packageVersion
    }
    class ElementMapping["fm:ElementMapping"] {
        path
        value
        valueType
        annotationRef
    }
    class TextAnnotation["bpmn:TextAnnotation"]
    class GeneratedComment["fm:GeneratedComment"]
    class Annotation["mt:Annotation (other extension)"]

    BpmnElement "1" --> "0..1" Mappings : extensionElements
    Mappings "1" --> "*" Mapping : values
    Mapping "1" --> "*" FhirExtension : extensions
    Mapping "1" --> "*" ElementMapping : elements
    ElementMapping ..> Annotation : annotationRef
    TextAnnotation "1" --> "0..1" GeneratedComment : extensionElements
```

The format is specified in
[ADR-0002](../adr/0002-namespace-prefix-and-moddle-shape.md).

## Undoable editing

`MappingModeling` performs every edit as exactly one
`modeling.updateModdleProperties` call. New arrays are assigned instead of
mutating existing ones, because the command stack keeps the old arrays for
undo. Removing the last mapping removes the empty `fm:Mappings` container and,
if nothing else is left, the `bpmn:extensionElements`; foreign extension
elements are never touched.

## Configuration

`createMappingConfig()` merges user settings into the defaults of
`extension/src/config/mapping-config.json` and validates them. The rationale
for the default annotatable BPMN element types is documented in
`extension/src/config/mapping-config.js`.

## Single source of truth and derived views

`fm:Mappings` is the only place where mapping meaning is stored. Three things
are derived from it and never read back:

| Derived view | Persisted? | Rule |
|---|---|---|
| "FM" badge | no — SVG in the element graphics | Shown when an element has at least one mapping; not written to XML or BPMN-DI |
| Generated comment | yes — `bpmn:TextAnnotation` + `bpmn:Association`, marked with `fm:GeneratedComment` | Regenerated from the mappings; removed completely, including BPMN-DI, when comments are hidden |
| FHIR export | no — a separate document | One-way; generated comments are not exported as content |

Only the marker identifies a generated comment. Annotations without it, and
comments marked by another extension (`mt:generatedComment`), are never changed.

## Catalog contract and classification

The properties panel and the export depend on the `FhirCatalog` contract in
`extension/src/core/types.js`, not on package loading. A catalog entry carries:

| Field | Source | Decision |
|---|---|---|
| `kind` (`resource`, `profile`, `extension`) | `kind`, `derivation`, `type` of the `StructureDefinition` | technical notes, section b |
| `category` | Resource-list category of the `StructureDefinition`, for example `Clinical.Diagnostics`; none when it states none | [ADR-0007](../adr/0007-no-fhir-content-scan-packages.md) |
| `workflowPatterns` (`definition`, `request`, `event`, others as stated, none) | The resource's mapping to the FHIR workflow patterns | technical notes, section d |
| `maturity`, `standardsStatus` | FMM level and standards status of the definition | ADR-0007 |
| `fhirVersion`, `package` | The package the entry was loaded from | [ADR-0006](../adr/0006-fhir-package-loading.md) |

A profile inherits category and pattern from the resource type it constrains, as
its own FHIR release defines it. The values a user can filter by are counted from
the loaded packages (`facets()`); the code has no list of them. A mapping whose
package is not loaded stays valid: the diagram is the record, the catalog only
helps to pick.

## FHIR versions

Three independent version axes exist and must not be confused:

| Axis | Example | Owner |
|---|---|---|
| Package version (SemVer) | `0.1.0` | Release Please (ADR-0001) |
| Namespace / format version | `/v1` | Maintainer decision (ADR-0002) |
| FHIR version and FHIR package version | `4.0.1`, `hl7.fhir.r4.core@4.0.1` | Configuration; pinned per mapping |

Several FHIR versions can be active at the same time; R4 alone is the default. One
function (`normalizeFhirVersion`) accepts `R4`, `4.0` and `4.0.1` alike. What is
derived from packages is kept apart per release. A type that several active
versions define is one search result with one definition per version. An element
that is mapped for several versions has one `fm:mapping` per version
([ADR-0008](../adr/0008-several-fhir-versions-at-once.md)).

The releases differ in the resource types, in their classification and in the
structure of `PlanDefinition`. The code has no table of these differences: they
are read from the core package of the release.

## Security and privacy

- **No patient data.** A mapping describes a process definition. The data model
  has no field for patient-specific values, and examples, tests and issues use
  synthetic data only (`SECURITY.md`).
- **Untrusted package content.** Names, titles, descriptions and URLs from a
  FHIR package are rendered as text, never as HTML (requirement NFR-02).
  Archives are size-limited before and during extraction (FHIR-11).
- **Network.** The only outbound requests are package downloads from the
  configured registry and the host it redirects to. They happen automatically on
  first use, name the package and disclose the IP address of the user. An
  application avoids them with packages scanned at build time or a registry of
  its own. No model content is sent anywhere; there is no telemetry (NFR-06).
- **Supply chain.** The package has no runtime dependencies; GitHub Actions are
  pinned by commit SHA.

## Error handling

Configuration errors are programming errors and throw a `TypeError` from
`createMappingConfig` with a message that names the key. Runtime failures of
the package loader (network, CORS, unknown package, malformed archive, limit
exceeded) are `FhirPackageError`s with a `kind`. The panel shows them next to
the control they belong to and fires `fhirMapping.error` on the event bus; a
configured package that fails is listed by `catalog.getLoadErrors()`. They
never block editing of existing mappings. The export reports what it could
not represent as warnings and does not fail on an unsupported construct
(requirement EXP-06).

## Internationalisation and accessibility

Repository language and default texts are English. User-visible texts go
through the bpmn-js `translate` service so that a host can localise them
(NFR-05). The panel group, the toggles and the search are operable by keyboard
and carry accessible names; the badge has a title and is not the only carrier
of information (NFR-04). Contrast has not been measured.

## Generated documentation and drift guards

Where a document repeats what the code defines, it is generated and a `--check`
run fails on drift:

| Generated artefact | Source | Guard |
|---|---|---|
| `schema/fhir-mapping.xsd` | moddle descriptor | `npm run xsd:gen:check` |
| Namespace page `/ns/fhir-mapping/v1` | moddle descriptor | `npm run docs:namespace:check` |
| Default-configuration page | `mapping-config.json`, `mapping-config.js` | `npm run docs:defaults:check` |
| Published FHIR conformance resources, `docs-site/public/{StructureDefinition,CodeSystem}/` | URLs the export writes, element types of the configuration | `npm run docs:fhir:check` |
| Indexes of the core packages in `extension/test/fixtures/fhir/` | the packages in the registry and the scanner | `npm run fhir:fixtures:check` (not part of `verify`, needs the network) |
| Version matrix | release tags, lockfile, `published-versions.json` | `npm run docs:versions:check` (not part of `verify`) |
| API reference | JSDoc of `extension/src/index.js` | `npm run docs:gate` (coverage baseline), `npm run docs:types` |

## Version coupling

One SemVer across the package, the lint plugin, the descriptor's `version`, the
XSD version line, `CITATION.cff`, `codemeta.json` and the lockfile entries;
`npm run check:versions` compares them
([ADR-0001](../adr/0001-versioning-and-release-please.md)).
