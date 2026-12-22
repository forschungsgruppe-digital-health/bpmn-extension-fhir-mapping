# 8. Crosscutting Concepts

_Explains technical concepts and patterns that apply across multiple building blocks._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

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

Further concepts to document: generated comments and their marker; FHIR package
loading and the catalog; error handling; internationalisation; version
coupling (ADR-0001).
