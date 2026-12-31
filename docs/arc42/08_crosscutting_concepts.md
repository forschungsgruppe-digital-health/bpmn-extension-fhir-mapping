# 8. Crosscutting Concepts

_Explains technical concepts and patterns that apply across multiple building blocks._

## BPMN extension data model

```mermaid
classDiagram
    class BpmnElement["BPMN element"]
    class ConceptMap["ConceptMap (FHIR R4)"]
    class Group["group"] {
        source
        target
        targetVersion
    }
    class Target["element.target = one mapping"] {
        id
        code
        equivalence
        role, label, package
    }
    class Product["product"] {
        property
        system
        value
        display
    }
    class TextAnnotation["bpmn:TextAnnotation"]
    class GeneratedComment["fm:GeneratedComment"]
    class Annotation["mt:Annotation (other extension)"]

    BpmnElement "1" --> "0..1" ConceptMap : extensionElements
    ConceptMap "1" --> "1..*" Group : each for one FHIR version
    Group "1" --> "1..*" Target
    Target "1" --> "*" Product : profile, FHIR extensions, element statements
    Product ..> Annotation : elementSource
    TextAnnotation "1" --> "0..1" GeneratedComment : extensionElements
```

The table in [ADR-0009](../adr/0009-store-mappings-as-conceptmap.md) says where
each statement is in the `ConceptMap`. In the API a mapping is plain data
(`FhirMappingData`):

| Field | In the `ConceptMap` |
|---|---|
| `id`, `resourceType` | `target.id`, `target.code` |
| `fhirVersion` | `group.targetVersion` |
| `role`, `label`, `packageName` with `packageVersion` | properties of the target |
| `profile` | product `<Type>.meta.profile` |
| `extensions[]` | product `<Type>.extension.url` each |
| `elements[]`: `path`, `valueType`, `system`, `value`, `annotationRef` | product with the path as property each |

## FHIR content in a BPMN file

bpmn-moddle reads XML of a namespace without a descriptor as generic elements and
writes it back: elements, attributes and text, with the two limits named in
[ADR-0009](../adr/0009-store-mappings-as-conceptmap.md). The extension relies on this:

- No descriptor is registered for the FHIR namespace.
- A `ConceptMap` without the code system of the BPMN element types as source is
  foreign and left alone.
- In the extension's own `ConceptMap`, content it does not write is kept in every edit.
- bpmn-js leaves generic elements behind when an element is copied, pasted or
  changed into another type. `FhirMappingCopyModule` takes the mappings along; the
  modules for the panel and the diagram include it. On the clipboard the mappings
  are plain data beside the element, so they also arrive in another modeler when
  bpmn-js-native-copy-paste passes the clipboard on as JSON; both modelers need
  the module.

## Undoable editing

`MappingModeling` performs every edit as exactly one
`modeling.updateModdleProperties` call. It never mutates the `ConceptMap` in the
model: a changed copy takes its place, and the command stack keeps the original
for undo. Removing the last mapping removes the `ConceptMap` and, if nothing else
is left, the `bpmn:extensionElements`; foreign extension elements are never
touched.

## Configuration

`createMappingConfig()` merges user settings into the defaults of
`extension/src/config/mapping-config.json` and validates them. The rationale
for the default annotatable BPMN element types is documented in
`extension/src/config/mapping-config.js`.

## Single source of truth and derived views

The `ConceptMap` of a BPMN element is the only place where the meaning of its
mappings is stored. Three things are derived from it and never read back:

| Derived view | Persisted? | Rule |
|---|---|---|
| "FM" badge | no — SVG in the element graphics | Shown when an element has at least one mapping; not written to XML or BPMN-DI |
| Generated comment | yes — `bpmn:TextAnnotation` + `bpmn:Association`, marked with `fm:GeneratedComment` | Regenerated from the mappings; removed completely, including BPMN-DI, when comments are hidden |
| FHIR export (`PlanDefinition` bundle, `ConceptMap` of the diagram) | no — a separate document | One-way; generated comments are not exported as content |

Only the marker identifies a generated comment. Annotations without it, and
comments marked by another extension (`mt:generatedComment`), are never changed.

## Catalog contract and classification

The properties panel and the export depend on the `FhirCatalog` contract in
`extension/src/core/types.js`, not on package loading. The members of a catalog
are checked once, where the application hands it over (`assertCatalog()` in
`services/catalog-state.js`): a required member that is missing, or an optional
one of the wrong type, is a `TypeError` and not an empty list in the panel. A
catalog entry carries:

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
helps to pick. The panel marks such a mapping in the list and in its editor
(FHIR-14).

## FHIR versions

Four independent version axes exist and must not be confused:

| Axis | Example | Owner |
|---|---|---|
| Package version (SemVer) | `0.1.0` | Release Please (ADR-0001) |
| Version of the `fm:` namespace | `/v1` | Maintainer decision (ADR-0002) |
| FHIR version of the stored `ConceptMap` | R4, always | Maintainer decision (ADR-0009) |
| FHIR version and FHIR package version | `4.0.1`, `hl7.fhir.r4.core@4.0.1` | Configuration; pinned per mapping |

Several FHIR versions can be active at the same time; R4 alone is the default. One
function (`normalizeFhirVersion`) accepts `R4`, `4.0` and `4.0.1` alike. What is
derived from packages is kept apart per release. A type that several active
versions define is one search result with one definition per version. An element
that is mapped for several versions has one mapping per version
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
  Archives are size-limited before and during extraction, and a download is
  compared with the checksum of the registry it comes from before it is
  unpacked, where the registry states one (FHIR-11).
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

A problem with a package belongs to the application, not to the selected
element. When the editor has the service `bpmPlusDiagnostics` of
bpm-plus-diagnostics, `FhirMappingFindings` reports such problems there. The
service is looked up by name, so the package stays without runtime
dependencies, and without the service the panel shows its errors as before.

## Internationalisation and accessibility

Repository language and default texts are English. User-visible texts go
through the bpmn-js `translate` service so that a host can localise them
(NFR-05). The package ships a German translation and a module that sets the
service (`extension/src/i18n/`); `extension/test/i18n/i18n.test.js` fails when
a text of the sources has no German translation. Content of FHIR packages,
generated BPMN comments and the reason within an error message are not
translated. The panel group, the toggles and the search are operable by keyboard
and carry accessible names; the badge has a title and is not the only carrier
of information (NFR-04). Text has a contrast of at least 4.5:1 with the default
theme of the host, in every state and under the pointer, the focus is visible,
and the group keeps working with forced colours. A test in a real browser
measures this (`extension/test/browser/accessibility.browser.test.js`); the
page *Properties panel* of the documentation site has the review and its
limits.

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
| API references (main entry point, other entry points) | JSDoc of the entry points of the package and their `.d.ts` files | `npm run docs:gate` (coverage baseline), `npm run docs:types` |

## Version coupling

One SemVer across the package, the lint plugin, the descriptor's `version`, the
XSD version line, `CITATION.cff`, `codemeta.json` and the lockfile entries;
`npm run versions` compares them
([ADR-0001](../adr/0001-versioning-and-release-please.md)).
