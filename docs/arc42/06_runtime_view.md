# 6. Runtime View

_Describes important runtime interactions in the host bpmn-js application and in the conformance tools._

The package has no server or long-running process. It runs inside a
consumer's bpmn-js modeler; the repository tools run as short-lived Node.js
processes.

All scenarios describe code that exists.

## 6.1 Annotate an element

The panel is one way in; the same functions are public for programmatic use.

```mermaid
sequenceDiagram
    actor M as Modeller
    participant P as Properties panel group
    participant C as FhirCatalog
    participant MM as MappingModeling
    participant CM as concept-map
    participant CS as bpmn-js command stack
    participant BO as Business object

    M->>P: select element, type "obs"
    P->>C: facets(query), search(query) with { signal, wait: false }
    C-->>P: filter values, entries, total
    M->>P: choose "Observation"
    P->>P: toFhirMappingData(release) for every chosen FHIR version
    P->>MM: addMapping(element, [data, …], { moddle, modeling })
    MM->>MM: check the data, mint ids fm-map-n
    MM->>CM: ConceptMap of the element (if any), mappings
    CM-->>MM: new ConceptMap, or a changed copy
    MM->>CS: modeling.updateModdleProperties (one step)
    CS->>BO: extensionElements gets the ConceptMap
    CS-->>P: elements.changed
    P-->>M: mapping listed
    M->>CS: undo
    CS->>BO: previous extensionElements restored
```

Points that hold:

- `addMapping`, `updateMapping` and `removeMapping` each perform exactly one
  `modeling.updateModdleProperties` call. A `ConceptMap` in the model is never
  mutated: the edit works on a copy that takes its place, and the command stack
  keeps the original for undo. A list of mappings is one step as well, and none is
  added when one is invalid.
- Reading returns plain data that shares nothing with the model. After an edit,
  data read before is out of date; its id still finds the mapping.
- Removing the last mapping removes the `ConceptMap` and, if nothing else is left,
  the `bpmn:extensionElements`.
- Other extension elements are never touched, including a `ConceptMap` of another
  tool. Content of the extension's own `ConceptMap` that it does not write is
  copied along.
- The chosen entry's FHIR version, package name and package version are stored
  in the mapping.

## 6.2 Load a FHIR package

```mermaid
sequenceDiagram
    participant H as Host application
    participant L as Package loader
    participant R as FHIR package registry
    participant K as Cache
    participant C as FhirCatalog

    H->>L: createFhirCatalog({ config }), or loadPackage() from the panel
    alt the application supplies the index
        L->>C: add its entries (no network)
    else
        L->>K: get(registry, name, version, index format)
        alt found
            K-->>L: compact index
        else
            L->>R: GET {registry}/{name}
            R-->>L: version listing with the checksum of the version
            L->>R: GET {registry}/{name}/{version}
            R-->>L: tarball (gzip)
            L->>L: compare with the checksum, if the registry states one
            L->>L: gunzip, untar, enforce limits
            L->>L: scan StructureDefinition, ValueSet and CodeSystem files
            L->>K: set(…, compact index)
        end
        L->>C: add the entries
    end
    C-->>H: load state: loading → ready or failed
    Note over L,R: failure (network, CORS, 404, checksum mismatch, malformed archive, limit exceeded)<br/>is a FhirPackageError, shown in the panel. Existing mappings stay editable.<br/>Package of the configuration: status "failed" in the load state, retry() tries again.<br/>Package loaded with the form of the panel: fired as fhirMapping.error
```

Design points from [ADR-0006](../adr/0006-fhir-package-loading.md) and
[ADR-0007](../adr/0007-no-fhir-content-scan-packages.md): simple
`GET` requests without custom headers; read the files, not the index of the
package, which can be missing or empty; resolve wildcards and `latest` in the
loader; packages are untrusted input. A cache that fails is ignored.

## 6.3 Export FHIR XML

```mermaid
sequenceDiagram
    participant H as Host application
    participant E as exportFhirXml
    participant C as FHIR catalog
    participant W as Model walker
    participant T as Translator
    participant S as XML serialiser

    H->>E: exportFhirXml(definitions, options)
    E->>C: getReleaseFacts(fhirVersion)
    C-->>E: facts of the core package, or FhirPackageError (missing-package)
    E->>W: walk processes, flow nodes, flows
    W-->>E: elements with their mappings (generated comments skipped)
    E->>E: choose the mappings of the release
    E->>T: build PlanDefinition per process
    T->>T: sequence flow → relatedAction, gateways → selectionBehavior
    T->>T: mapping by workflow pattern → ActivityDefinition or data requirement
    T->>T: unsupported construct → warning
    T-->>E: resources, warnings
    E->>S: serialise Bundle for the target FHIR version
    S-->>E: FHIR XML (deterministic)
    E-->>H: { xml, warnings }
```

The result is `{ xml, warnings, fhirVersion }`. The workflow pattern of a
target comes from `options.getWorkflowPattern`, else from the FHIR package, of
the profile first and then of the resource type. Rules, warnings and limits:
[`docs/export.md`](../export.md); target structure and non-goals:
[ADR-0003](../adr/0003-fhir-export-target-plandefinition-bundle.md).

`exportConceptMap()` takes a shorter way. It collects the stored mappings of the
diagram in one `ConceptMap` and needs neither the catalog nor a FHIR version.

## 6.4 Toggle generated comments

1. The modeller switches comments on. For every element with mappings the
   diagram module creates a `bpmn:TextAnnotation` with an
   `<fm:generatedComment/>` marker and a `bpmn:Association`, through the
   command stack.
2. When a mapping changes, the comment text is regenerated from the mappings.
   The text is never read back.
3. The modeller switches comments off. Every marked annotation is removed with
   its association and its BPMN-DI. Annotations without the marker, and
   comments generated by other extensions, are left alone.

## 6.5 Switch FHIR versions while packages load

The catalog decides which FHIR versions are active. The service
`fhirMappingServices` holds the catalog and the configuration of one modeler;
its configuration always names the versions of the catalog.

1. The user switches a version in the panel, or the host calls
   `setFhirVersions(['R4', 'R5'])`. The catalog changes its versions at once and
   loads the core packages that are missing. Loaded packages stay.
2. The catalog tells its subscribers about every change: a package is loading,
   loaded or failed. The panel renders the load state, and an open search
   repeats itself with the same text, filters and selected result. It never
   waits for a package (`wait: false`).
3. The service relays each change as `fhirMapping.packages.changed`, and
   resolves the promise of `setFhirVersions()` with the load state when nothing
   is loading any more. When the version is switched again in the meantime, both
   promises resolve with the last state.
4. When a package fails, the panel shows the reason and a Retry button, which
   calls `retry()` of the catalog.
5. Mappings in the diagram are not touched: each keeps the FHIR version and
   package it was created with.

`setConfig(config, { catalog }?)` replaces the configuration. The catalog is then
the given one, else a new one when the module can create it (`createCatalog`),
else the current one with the FHIR versions of the new configuration: such a
catalog does not load the `packages` of the new configuration. The call fires
`propertiesPanel.providersChanged`, because other elements may be annotatable.
When the modeler is destroyed, the service and the panel stop
listening and cancel a running search. A package under way is still loaded,
because another catalog may wait for the same download.

## 6.6 Conformance pipeline

`npm run validate` runs the package and version checks, the tests of the release
tools, the conformance checks of the fixtures, the Vitest suites and the panel
test in a browser, one after the other, and stops at the first failure.
[The quality gate](../../CONTRIBUTING.md#the-quality-gate) lists the steps and
what each proves.

The same command runs in the pre-push hook and in CI. The documentation site
build (`npm run docs:build`) is not part of `validate`; it runs in the Pages
workflows.
