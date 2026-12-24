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
| Accessibility | A modeller who uses only the keyboard adds, edits and removes a mapping; all text of the group is readable at a contrast of 4.5:1 and the focus is always visible | NFR-04 | checked by tests in a real browser (`extension/test/browser/accessibility.browser.test.js`), with the default theme of the host |
| Performance | A large package is loaded while the modeller works, and the catalog is searched while typing; the editor does not stall and the search answers without a noticeable pause | NFR-03 | checked by tests against the [performance budget](#performance-budget), in Node.js and in a real browser |
| Maintainability | A property is added to the `fm:` descriptor; the build fails until the XSD and the namespace page are regenerated | MOD-04 | checked by drift guards |

## Performance budget

Requirement NFR-03: loading a large FHIR package does not freeze the editor,
and the search answers within an interactive time. The budget says what that
means in numbers.

**What is measured.** A synthetic implementation guide of the size of the
largest packages the loader meets, the FHIR core packages
(`extension/test/fhir/helpers/large-package.js`): 2,000 profiles and
extensions to keep, each with a full snapshot, some of them files of more than
1 MB, and 2,000 example resources to skip; 138 MB unpacked, 3 MB compressed.
For comparison, `hl7.fhir.r5.core` 5.0.0 is 90 MB unpacked and keeps 221
definitions. The searches run over the core packages together with that guide,
about 2,500 results.

| Budget | What it limits | Limit | Measured (2026-12-24) |
|---|---|---|---|
| `longestTaskMs` | The longest task of the browser's main thread while the package is scanned from memory. 50 ms is where a browser starts to count a task as long: input and drawing wait for it | 50 ms | no long task (Chrome), also with the processor slowed down six times |
| `scanMs` | Scanning the package: gunzip, untar, reading 2,000 definitions, building the compact index | 5,000 ms | 0.3 s (Chrome), 1–2.5 s (Node.js 24) |
| `firstSearchMs` | The first search after the packages of the catalog changed, which prepares what later searches use | 100 ms | 8 ms (Chrome), 30–80 ms (Node.js 24) |
| `searchMs` | Every later search with the limit of 50 results the panel uses, from an empty query to several words | 50 ms | below 2 ms |
| `facetsMs` | Counting the filter values for a query | 100 ms | 25 ms (Node.js 24) |

The times were taken on a developer notebook (Apple M-series) while it ran
other work; they are not a benchmark. The limits are those of the budget file,
`extension/test/fixtures/performance-budget.json`.

**How it is checked.** `extension/test/fhir/performance.test.js` (in
`npm test`) checks the scan, the searches and the facets in Node.js, and that
the table above states the limits of the budget file.
`extension/test/browser/performance.browser.test.js` (in `npm run test:panel`)
checks all five in Chrome, where the long tasks of the main thread can be
observed. A budget is met when one of three attempts meets it, so that a busy
machine does not fail the gate; a regression misses it in every attempt.

**What keeps the budget.**

- The scan reads the archive as a stream and keeps only the fields the catalog
  and the export need. Between two entries of the archive it gives the thread
  back once it has worked for 16 ms (`extension/src/fhir/pace.js`). That
  matters for an archive that is already in memory — a file the user picked,
  or a download that was compared with the registry's checksum first — because
  a browser then answers every read at once and the scan would be one task
  from the first byte to the last.
- The archive is handed to the decompression in pieces of 64 KiB. A browser
  inflates what it is given in one go; an archive in memory that arrived as a
  single chunk would be inflated in one task, and all of it would be held
  unpacked at once.
- One file is one step and is not interrupted. A single definition of several
  megabytes can therefore still take longer than 50 ms to parse; the largest
  of the FHIR core packages do not.
- The compact index is cached (IndexedDB in the default module), so a package
  is scanned once per version.
- The search works on prepared lower-case texts in memory, and the panel waits
  for a pause in typing (`searchDebounceMs`, 200 ms by default) before it asks.

**Not covered.** The download itself, which depends on the network and the
registry (`npm run fhir:smoke` prints the time of each real package), and
memory use.
