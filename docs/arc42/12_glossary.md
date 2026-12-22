# 12. Glossary

_Defines technical and domain terms as they are used in this repository._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

| Term | Definition |
|---|---|
| **BPMN 2.0** | OMG Business Process Model and Notation; the process-model format this package extends without changing its core. |
| **`extensionElements`** | The standard BPMN container for foreign application data. FHIR mapping data is stored here under `fm:`. |
| **bpmn-js** | The bpmn.io modeler/viewer that hosts the extension. |
| **bpmn-moddle / moddle** | The metamodel layer that parses BPMN XML into typed objects and serializes them back. |
| **Moddle descriptor** | The JSON file declaring the `fm:` namespace, prefix and types. |
| **FHIR** | HL7 Fast Healthcare Interoperability Resources. |
| **Resource type** | A FHIR resource definition such as `Observation` or `ServiceRequest`. |
| **Profile** | A FHIR `StructureDefinition` that constrains a resource type, usually published in an implementation guide. |
| **FHIR extension** | A `StructureDefinition` that adds an element to a resource; cross-version extensions make elements of another FHIR version available (for example R5 elements in R4). |
| **FHIR package** | An npm-format archive of FHIR conformance resources, such as `hl7.fhir.r4.core`. |
| **Mapping target** | The FHIR resource type or profile a BPMN element is mapped to (`fm:Mapping`). |
| **Generated comment** | A `bpmn:TextAnnotation` with association, derived from mappings and marked with `fm:GeneratedComment`. |
| **`mt:`** | Namespace prefix of bpmn-extension-medical-terminology. |
