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
        FHIRSYS["FHIR tooling and servers<br/>(consume exported FHIR XML)"]
    end

    MODDLE --> EXT
    MODDLE -->|generates| XSD
    EXT -->|"moddleExtensions: fm"| MODEL
    EXT -->|additionalModules| MODEL
    EXT -->|"properties-panel provider (planned)"| PANEL
    APP --> EXT
    DEMO --> MODEL
    EXT -.->|"load packages (planned)"| REG
    EXT -.->|"annotationRef to mt:Annotation"| MT
    EXT -.->|"FHIR XML export (planned)"| FHIRSYS
    TOOLS --> FIX
    LINT --> FIX
```

## External interfaces

| Interface | Direction | Format | State |
|---|---|---|---|
| BPMN 2.0 XML with `fm:` extension elements | read and write | XML; described by the moddle descriptor and `schema/fhir-mapping.xsd` | available; format proposed |
| bpmn-js dependency injection (`moddleExtensions`, `additionalModules`) | provided to the host | JavaScript (ESM) | descriptor available; modules planned |
| FHIR package registry | outbound, read | npm registry protocol; FHIR packages (`package.tgz` with `StructureDefinition` JSON) | planned |
| FHIR XML export | outbound | FHIR XML | planned |
| `mt:` data of bpmn-extension-medical-terminology | read (reference by id) | BPMN `extensionElements` on the same element | data model available |

## In scope

- The `fm:` data model, its XML Schema and its lint rules.
- Reading and editing mappings in bpmn-js, including undo and redo.
- Loading FHIR packages and searching their resource types, profiles and
  extensions.
- Generated BPMN comments and FHIR XML export.

## Out of scope

- Executing BPMN processes or FHIR workflows.
- Validating FHIR instances against profiles (left to FHIR validators).
- Terminology search and coding; that is the job of
  bpmn-extension-medical-terminology.
- Hosting a FHIR server or a package registry.
- Processing real patient data.
