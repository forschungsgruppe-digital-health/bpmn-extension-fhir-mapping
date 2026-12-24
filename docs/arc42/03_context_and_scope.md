# 3. Context and Scope

_Defines system boundaries, external interfaces, and what is inside versus
outside the extension._

## Technical context

```mermaid
graph TB
    subgraph Repo["This repository"]
        EXT["@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping<br/>extension/"]
        MODDLE["fm: moddle descriptor<br/>extension/src/moddle/fhir-mapping.json"]
        XSD["Generated XML Schema<br/>schema/fhir-mapping.xsd"]
        LINT["bpmnlint-plugin-fhir-mapping"]
        DEMO["Private bpmn-js demo<br/>demo/"]
        FIX["Synthetic BPMN fixtures<br/>examples/"]
        TOOLS["Conformance and package tools<br/>tools/"]
    end

    subgraph Host["Consumer application"]
        MODEL["bpmn-js modeler"]
        PANEL["bpmn-js properties panel"]
        APP["Integrator application code"]
    end

    subgraph External["External systems"]
        REG["npm-compatible FHIR package registry"]
        MT["bpmn-extension-medical-terminology<br/>(optional, mt: namespace)"]
        FHIRSYS["FHIR tooling and servers<br/>(consume exported FHIR XML,<br/>can read the stored ConceptMap)"]
    end

    MODDLE --> EXT
    MODDLE -->|generates| XSD
    EXT -->|"moddleExtensions: fm"| MODEL
    EXT -->|additionalModules| MODEL
    EXT -->|"properties-panel provider"| PANEL
    APP --> EXT
    DEMO --> MODEL
    EXT -.->|"load packages"| REG
    EXT -.->|"annotationRef to mt:Annotation"| MT
    EXT -.->|"FHIR XML export"| FHIRSYS
    TOOLS --> FIX
    LINT --> FIX
```

## External interfaces

| Interface | Direction | Format | State |
|---|---|---|---|
| BPMN 2.0 XML with mappings | read and write | FHIR XML in `extensionElements`: a `ConceptMap` of FHIR R4 ([ADR-0009](../adr/0009-store-mappings-as-conceptmap.md)) | available |
| BPMN 2.0 XML with generated comments | read and write | marker `fm:generatedComment`; described by the moddle descriptor and `schema/fhir-mapping.xsd` | available |
| bpmn-js dependency injection (`moddleExtensions`, `additionalModules`) | provided to the host | JavaScript (ESM) | available; composition root `createDefaultFhirMappingModule` (`…/modeler`) |
| FHIR package registry | outbound, read | npm registry protocol; FHIR packages (`package.tgz` with `StructureDefinition`, `ValueSet` and `CodeSystem` JSON) | available; not needed when the application supplies the packages it scanned at build time |
| FHIR XML export | outbound | FHIR XML | available (R4, R4B; R5 experimental) |
| `mt:` data of bpmn-extension-medical-terminology | read (reference by id) | BPMN `extensionElements` on the same element | available (panel binding, export) |

## Neighbouring work

Published approaches either transform a whole BPMN model to or from a FHIR
`PlanDefinition`, or bind BPMN execution to FHIR inside a process engine. None
of the surveyed works offers reusable, typed, element-level FHIR targets in a
schema-backed BPMN extension; that is the position of this package. See the
[related-work survey](../research/related-work-bpmn-fhir.md).

## In scope

- The stored form of the mappings, the `fm:` marker with its XML Schema, and the
  lint rules.
- Reading and editing mappings in bpmn-js, including undo and redo.
- Loading FHIR packages and searching their resource types, profiles and
  extensions.
- The "FM" badge, generated BPMN comments and a definition-level FHIR XML export.

## Out of scope

- Executing BPMN processes or FHIR workflows, and creating FHIR resources for patients.
- Transforming FHIR `PlanDefinition` back into BPMN.
- Validating FHIR instances against profiles (left to FHIR validators).
- Terminology search and coding; that is the job of
  bpmn-extension-medical-terminology.
- Hosting a FHIR server or a package registry.
- Processing real patient data.
