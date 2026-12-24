# 10. Quality Requirements

_Defines the quality properties that are enforced or explicitly supported by the current repository._

| ID | Goal | Evidence | Blocking behavior |
|---|---|---|---|
| Q1 | BPMN structural and FHIR mapping conformance | `npm run lint:bpmn`, `.bpmnlintrc` | Fails on lint errors |
| Q2 | Negative fixtures stay rejected | `npm run check:invalid` | Fails when a fixture under `examples/invalid/` is not rejected by exactly the rule its `expect-lint:` comment names |
| Q3 | Lossless, stable serialization of the extension data | `npm run check:roundtrip` | Fails on non-idempotence or dropped extension elements |
| Q4 | Generated schema consistency | `npm run xsd:gen:check`, `npm run xsd:ext` | Fails when the XSD is stale or an example is structurally invalid |
| Q5 | Namespace consistency | `npm run check:namespace` | Fails when examples, schema or documentation disagree with the descriptor |
| Q6 | Publishing conventions | `npm run check:packages` | Fails on convention errors |
| Q7 | Release version consistency | `npm run versions` | Fails on drift between release artifacts |
| Q8 | Behaviour | `npm test` (Vitest) | Fails on test failures |
| Q9 | Generated documentation agrees with the code | `npm run docs:defaults:check`, `npm run docs:namespace:check`, `npm run docs:fhir:check` (all in `verify`) | Fails when a generated page is stale |
| Q10 | The public API is documented | `npm run docs:gate` (coverage against `tools/api-docs-baseline.json`), `npm run docs:types` | Fails in the Pages workflows when coverage falls or a page lacks a summary |
| Q11 | The published site has no broken internal links | `npm run docs:links` | Fails in the Pages workflows |

| Q12 | The package contains no FHIR content | `npm run check:fhir-names` | Fails when code or data in `extension/src` or `extension/lint` names a FHIR resource type that ADR-0007 does not allow |

BPMN-core XSD validation (`npm run check:xsd`) is informational.

Q10 and Q11 run in the documentation workflows, not in `npm run verify`,
because they need the documentation site's dependencies and a full build.

## Quality scenarios

The requirement ids refer to
[`docs/requirements.md`](../requirements.md).

| Quality | Scenario | Requirement | State |
|---|---|---|---|
| Interoperability | A diagram with mappings is opened and saved in a BPMN tool that does not know the extension; the mappings are unchanged | MOD-02 | checked for bpmn-moddle by the roundtrip gate |
| Portability | One element is mapped for R4 and R5; the export for each version writes the mapping of that version and reports what it leaves out | UI-07, EXP-14 | checked by tests with the demo's example |
| Compatibility | A diagram with `mt:` data and mappings on the same element is edited through the API of this package; the `mt:` data is byte-for-byte the same afterwards | MOD-10, INT-02 | checked by tests and the roundtrip gate |
| Reliability | A modeller adds, edits and removes a mapping, then undoes each step; the model returns to each earlier state | MOD-08 | checked by tests |
| Robustness | The registry is unreachable; annotating works with the packages in the cache or supplied by the application, and existing mappings stay editable | FHIR-09, FHIR-10 | checked by tests (supplied indexes, failing cache and registry; load errors in the panel) |
| Security | A package contains markup in a `StructureDefinition` title; the panel shows it as text | NFR-02 | implemented (panel, badge and generated comments render text nodes only); tested in jsdom and in a real browser |
| Correctness | An exported document validates against the FHIR XML Schema of its version | EXP-02 | checked for the golden files by `npm run check:fhir-xml`, outside `verify`; CI runs it |
| Correctness | The HL7 validator reports no error for an exported document | EXP-13 | checked for the golden files by `npm run check:fhir-hl7`, without a terminology server, outside `verify`; CI runs it |
| Reproducibility | The same model exported twice yields identical bytes | EXP-03 | checked by tests (golden files) |
| Transparency | A model with a loop is exported; the result names the loop as not represented | EXP-06 | checked by tests |
| Performance | The R4 core catalog answers a search without a noticeable pause while typing | NFR-03 | implemented (in-memory index, debounced search); not measured, no budget set |
| Maintainability | A property is added to the `fm:` descriptor; the build fails until the XSD and the namespace page are regenerated | MOD-04 | checked by drift guards |
