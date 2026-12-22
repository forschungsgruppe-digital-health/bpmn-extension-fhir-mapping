# 10. Quality Requirements

_Defines the quality properties that are enforced or explicitly supported by the current repository._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

| ID | Goal | Evidence | Blocking behavior |
|---|---|---|---|
| Q1 | BPMN structural and FHIR mapping conformance | `npm run lint:bpmn`, `.bpmnlintrc` | Fails on lint errors |
| Q2 | Negative fixtures stay rejected | `npm run check:invalid` | Fails when a fixture under `examples/invalid/` passes lint |
| Q3 | Lossless, stable `fm:` serialization | `npm run check:roundtrip` | Fails on non-idempotence or dropped extension elements |
| Q4 | Generated schema consistency | `npm run xsd:gen:check`, `npm run xsd:ext` | Fails when the XSD is stale or an example is structurally invalid |
| Q5 | Namespace consistency | `npm run check:namespace` | Fails when examples, schema or documentation disagree with the descriptor |
| Q6 | Publishing conventions | `npm run check:packages` | Fails on convention errors |
| Q7 | Release version consistency | `npm run check:versions` | Fails on drift between release artifacts |
| Q8 | Behaviour | `npm test` (Vitest) | Fails on test failures |

BPMN-core XSD validation (`npm run check:xsd`) is informational.
