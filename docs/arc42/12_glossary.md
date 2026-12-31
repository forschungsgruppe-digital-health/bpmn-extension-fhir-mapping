# 12. Glossary

_Defines technical and domain terms as they are used in this repository._

| Term | Definition |
|---|---|
| **BPMN 2.0** | OMG Business Process Model and Notation; the process-model format this package extends without changing its core. |
| **BPMN20.xsd** | The official XML Schema of the BPMN core. It validates the `bpmn:` structure only, because of `processContents="lax"`. |
| **DI / `bpmndi` / `dc` / `di`** | Diagram Interchange: the standard namespaces that store shape positions and waypoints, separate from the semantic model. |
| **`extensionElements`** | The standard BPMN container for foreign application data. The mappings are stored here as a FHIR `ConceptMap`. |
| **`processContents="lax"`** | The XSD setting on `extensionElements` that makes a validator skip, and not reject, content it has no schema for. This is why BPMN20.xsd never checks extension data. |
| **Namespace / prefix / URI** | Extension data lives in an XML namespace other than that of BPMN, identified by a stable URI. Here: `fm:` for the comment marker, `http://hl7.org/fhir` for the mappings. |
| **bpmn.io** | The open-source project that provides bpmn-js, bpmn-moddle, bpmnlint and diagram-js. |
| **diagram-js** | The generic diagram engine bpmn-js is built on; it knows nothing about BPMN. |
| **bpmn-js** | The bpmn.io modeler/viewer that hosts the extension. |
| **bpmn-moddle / moddle** | The metamodel layer that parses BPMN XML into typed objects and serializes them back. |
| **Moddle descriptor** | The JSON file declaring an XML namespace, its prefix and its types for moddle. This package has one for `fm:` and none for FHIR. |
| **Descriptor type** | One entry of the `types` array of a descriptor: an element such as `GeneratedComment` with its `properties`. `superClass: ["Element"]` marks a type that can be stored under `extensionElements`. |
| **`isAttr` / `isMany` / `isBody`** | Flags of a descriptor property: XML attribute, repeatable child element, text content of the element. |
| **Generic element** | How moddle represents XML of a namespace without a descriptor: element name, attributes, text and children, without types. It is written back, except for the order of mixed text and elements. |
| **Round-trip** | Parsing XML into objects and serialising them back; proves that nothing is lost (`npm run check:roundtrip`). |
| **bpmnlint** | The BPMN linter. It runs its recommended rules and those of plugins over the parsed model. |
| **Lint plugin** | A package `bpmnlint-plugin-*` with rules for what a descriptor and an XSD cannot express; here `bpmnlint-plugin-fhir-mapping`. |
| **FHIR** | HL7 Fast Healthcare Interoperability Resources. |
| **Resource type** | A FHIR resource definition such as `Observation` or `ServiceRequest`. |
| **Profile** | A FHIR `StructureDefinition` that constrains a resource type, usually published in an implementation guide. |
| **FHIR extension** | A `StructureDefinition` that adds an element to a resource; cross-version extensions make elements of another FHIR version available (for example R5 elements in R4). |
| **FHIR package** | An npm-format archive of FHIR conformance resources, such as `hl7.fhir.r4.core`. |
| **Mapping target** | The FHIR resource type or profile a BPMN element is mapped to. One mapping has one target. |
| **Element statement** | Part of a mapping that says something about one element of the target: a path with a fixed value, a data type or a reference to a terminology annotation. |
| **Generated comment** | A `bpmn:TextAnnotation` with association, derived from mappings and marked with `fm:GeneratedComment`. |
| **`mt:`** | Namespace prefix of bpmn-extension-medical-terminology. |
| **`StructureDefinition`** | The FHIR resource that defines a resource type, a profile, an extension or a data type. The catalog is built from these. |
| **Implementation guide (IG)** | A published set of FHIR profiles, extensions and terminology for a use case, distributed as a FHIR package. |
| **FHIR package registry** | An npm-compatible service that serves FHIR packages, for example `packages2.fhir.org`, the default. |
| **Catalog** | The searchable collection of resource types, profiles and extensions from the loaded packages (`FhirCatalog`). |
| **Category** | Row of the specification's resource list a resource type belongs to, as group and subgroup, for example `Clinical.Diagnostics`; stated in its `StructureDefinition`. |
| **Core package** | The FHIR package with the specification of one release, for example `hl7.fhir.r4.core`. Every active FHIR version loads its own. |
| **Compact index** | What the scanner keeps of a FHIR package: definitions, elements of the types and codes of bound value sets (`FhirPackageIndex`). |
| **Release facts** | The structure of the types of a FHIR release as its core package states it; the export reads them (`getReleaseFacts()`). `getTypeFacts()` gives those of one type, also of a type another package defines. |
| **Active FHIR version** | A FHIR version whose content the catalog offers. Several can be active; the first is the default for new mappings and the export. |
| **Facet** | The values a search can be filtered by in one respect, with the number of results for each, as they occur in the loaded packages. |
| **FMM** | FHIR Maturity Model: a rating from 0 to 5, or normative, of how mature a resource is. Shown as metadata. |
| **Workflow pattern** | Definition, Request or Event: the pattern of the FHIR Workflow module a resource follows. |
| **`PlanDefinition`** | FHIR resource that describes a plan as a tree of actions; the centre of the FHIR export (ADR-0003). |
| **`ActivityDefinition`** | FHIR resource that describes one activity that can be turned into a request resource. |
| **Cross-version extension** | An extension with a derived URL that carries an element of another FHIR version, for example an R5 element in an R4 resource. |
| **Backport** | Making content of a later FHIR version usable in an earlier one, through cross-version extensions or purpose-built implementation guides. |
| **`StructureMap` / FML** | FHIR resource and text language for executable transformations between structures; not used by this extension (ADR-0004). |
| **`ConceptMap`** | FHIR resource that relates concepts of one system to concepts of another. The storage format of the mappings (ADR-0009); the export can collect those of a diagram in one. |
| **`elementSource`** | FHIR extension that says where a value comes from. It links an element statement to an `mt:Annotation` on the same BPMN element. |
| **"FM" badge** | Overlay that marks an element carrying FHIR mappings; not persisted. |
| **Role** | Optional statement of a mapping at an activity or event: `input` when the step uses the resource, `output` when it creates or changes it. |
| **Namespace version** | The `/v1` segment of the namespace URI; versions the `fm:` namespace, independently of the package version. |
