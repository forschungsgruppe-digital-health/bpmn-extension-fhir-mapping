# 5. Building Block View

_Shows the static decomposition into packages, modules, and key runtime components._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

## Level 1: repository building blocks

| Building block | Path | Published |
|---|---|---|
| Extension package | `extension/` | yes |
| bpmnlint plugin | `extension/lint/bpmnlint-plugin-fhir-mapping/` | no (workspace) |
| Demo | `demo/` | no |
| Conformance tools | `tools/` | no |
| XML Schema | `schema/` | generated |

## Level 2: extension package (`extension/src/`)

| Directory | Responsibility | State |
|---|---|---|
| `moddle/` | `fm:` descriptor | available (format proposed, ADR-0002) |
| `core/` | shared type definitions, including the `FhirCatalog` contract | available |
| `services/` | `MappingHelper` (read) and `MappingModeling` (undoable edits) | available |
| `config/` | defaults (`mapping-config.json`) and `createMappingConfig()` | available |
| `properties-panel/` | properties-panel provider and entries | placeholder |
| `diagram/` | generated BPMN comments | placeholder |
| `fhir/` | FHIR package loading and catalog | placeholder |
| `export/` | FHIR XML export | placeholder |
