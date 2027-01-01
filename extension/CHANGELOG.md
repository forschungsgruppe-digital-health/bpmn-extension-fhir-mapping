# Changelog

## [0.1.0-rc.2](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/compare/fhir-mapping-v0.1.0-rc.1...fhir-mapping-v0.1.0-rc.2) (2026-12-31)


### ⚠ BREAKING CHANGES

* raise the minimum bpmn.io versions and test the packed package ([#247](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/247))

### Bug Fixes

* **export:** keep the code system of element mappings for a slice ([#239](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/239)) ([930eabe](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/930eabe46be058c9cbe5e7d7e13070f46efcf7c0))
* keep extension data of other tools on copy and change of type ([#241](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/241)) ([930eabe](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/930eabe46be058c9cbe5e7d7e13070f46efcf7c0))
* **panel:** edit the FHIR mappings of a process at its pool ([#240](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/240)) ([930eabe](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/930eabe46be058c9cbe5e7d7e13070f46efcf7c0))
* raise the minimum bpmn.io versions and test the packed package ([#247](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/247)) ([930eabe](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/930eabe46be058c9cbe5e7d7e13070f46efcf7c0))


### Miscellaneous

* release 0.1.0-rc.2 ([930eabe](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/930eabe46be058c9cbe5e7d7e13070f46efcf7c0))

## [0.1.0-rc.1](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/compare/fhir-mapping-v0.1.0...fhir-mapping-v0.1.0-rc.1) (2026-12-26)


### Features

* add helpers to read and edit mappings (getMappings, addMapping, updateMapping, removeMapping), each edit being one undo step ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **config:** add createMappingConfig for the FHIR versions, packages, registry and annotatable BPMN element types ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **diagram:** add createFhirMappingDiagramModule with options of its own ([#137](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/137)) ([215c830](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/215c830dbb4bacf75acd4b56b4c57a51434d3a69))
* **diagram:** draw FM badges on mapped elements and generate BPMN comments that summarise their mappings ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **export:** export annotated BPMN models as FHIR PlanDefinition bundles in FHIR XML, one FHIR release per call, with a warning for everything that is not written ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **export:** export the mappings of a model as a FHIR ConceptMap (exportConceptMap) ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **export:** type the code of an export warning as the union of the known codes ([#128](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/128)) ([215c830](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/215c830dbb4bacf75acd4b56b4c57a51434d3a69))
* **fhir:** add a FHIR catalog that loads the configured FHIR packages from an npm-compatible registry and scans them for resource types, profiles and extensions ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **fhir:** scan FHIR packages at build time with the Vite plugin or the fdh-fhir-index command, for applications that make no request to a registry ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **fhir:** serve several FHIR versions (R4, R4B, R5) from one catalog, with search, facets, load states and a persistent cache ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* keep mappings when an element is copied, pasted or changed into another type (FhirMappingCopyModule) ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **modeler:** add createDefaultFhirMappingModule as the composition root, with the service fhirMappingServices to switch FHIR versions at runtime ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **panel:** add the event fhirMapping.package.loaded ([#138](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/138)) ([215c830](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/215c830dbb4bacf75acd4b56b4c57a51434d3a69))
* **properties-panel:** add the FHIR mapping group with search over the loaded packages, FHIR versions, roles, FHIR extensions and element mappings ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **properties-panel:** mark mappings whose package or FHIR version is not loaded ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **properties-panel:** report package problems as findings when the editor has the service bpmPlusDiagnostics ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **properties-panel:** show which packages are loading, loaded or failed, with retry and a form to load a further package ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* ship a German translation of the user interface ([#106](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/106)) ([215c830](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/215c830dbb4bacf75acd4b56b4c57a51434d3a69))
* show the licence a loaded FHIR package declares ([#100](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/100)) ([215c830](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/215c830dbb4bacf75acd4b56b4c57a51434d3a69))
* store the FHIR mappings of a BPMN element as a FHIR ConceptMap in its extensionElements, with the moddle descriptor FhirMappingModdleDescriptor for the fm namespace ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* **types:** add TypeScript declarations for every entry point ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
* verify downloaded FHIR packages against the registry's checksum ([#101](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/101)) ([215c830](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/215c830dbb4bacf75acd4b56b4c57a51434d3a69))


### Performance

* let a bundler leave out the parts an application does not use ([#139](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/139)) ([215c830](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/215c830dbb4bacf75acd4b56b4c57a51434d3a69))


### Miscellaneous

* release 0.1.0-rc.1 ([a716930](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/commit/a7169307236ce27463110cffa292609b5fb6bdf0))
