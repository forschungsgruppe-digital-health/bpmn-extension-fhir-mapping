# Requirements

The requirements catalogue of
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`: every
requirement given at the start of the project and the requirements derived
since, with identifier, priority, rationale and the GitHub issue that tracks it
([#4](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/4)).

## How to read this catalogue

| Column | Meaning |
|---|---|
| **ID** | Stable identifier: group prefix and number. Do not renumber; retire an entry instead. |
| **Origin** | `given` — stated by the requester; `derived` — follows from a given requirement, the [research](research/README.md), a repository rule or the sibling extension. |
| **Prio** | `P0` — without it the extension does not fulfil its purpose; `P1` — needed for a first release that is useful in practice; `P2` — worthwhile, can follow later. Priorities of given requirements follow the labels of their issues. Priorities of derived requirements are a proposal. |
| **Issue** | GitHub issue in this repository that tracks the requirement, open or closed. `—` means that none does. The issues that were created for derived requirements are listed under [Issues for derived requirements](#issues-for-derived-requirements). |
| **State** | `available` — implemented and checked by the quality gate; `partial`; `planned`; `proposed` — depends on a decision that is still open. State as of 2026-12-24. |

Sources cited as `R…` are references of the
[related-work survey](research/related-work-bpmn-fhir.md); "technical notes"
means [research/fhir-packages-technical-notes.md](research/fhir-packages-technical-notes.md).

Groups: [MOD](#mod--data-model-and-xml-format) data model ·
[FHIR](#fhir--fhir-versions-packages-and-catalog) versions, packages, catalog ·
[UI](#ui--properties-panel-and-diagram) panel and diagram ·
[EXP](#exp--fhir-export) export ·
[INT](#int--integration-and-compatibility) integration ·
[NFR](#nfr--cross-cutting-quality-requirements) cross-cutting quality ·
[PRJ](#prj--project-repository-and-documentation) project.

## MOD — data model and XML format

| ID | Requirement | Origin | Prio | Rationale / source | Issue | State |
|---|---|---|---|---|---|---|
| MOD-01 | A BPMN element can be annotated with one or more FHIR resource types or profiles as mapping targets. | given | P0 | Core purpose. The survey found no reusable, schema-backed extension for this (R3–R5). | #5 | available |
| MOD-02 | Mapping data is stored only under `bpmn:extensionElements`, as a FHIR `ConceptMap` (MOD-11); BPMN semantics and BPMN-DI carry no mapping meaning. | derived | P0 | Diagrams must stay valid BPMN for tools that do not know the extension (`AGENTS.md`; survey conclusion 2). | #5 | available |
| MOD-03 | The extension has its own XML Schema. | given | P0 | Validation and documentation of the format outside bpmn-js. | #6 | available for the `fm:` namespace, which holds only the comment marker; the structure of a mapping is that of the FHIR `ConceptMap` (ADR-0009) |
| MOD-04 | The XML Schema is generated from the bpmn.io moddle descriptor, and a check fails when the two drift apart. | given | P0 | One source of truth for the format. | #6 | available |
| MOD-05 | Rules a schema cannot express or bpmnlint does not see otherwise (form of the `ConceptMap`, mapping has an id and a target, element statement has a path, extension has a URL, a reference to a terminology annotation resolves) are checked by lint rules with negative fixtures. | derived | P1 | The schema is structure-only; "XSD passed" must not be read as "valid". | #7 | available |
| MOD-06 | Every mapping records the FHIR version and the package (name and version) it was selected from. | derived | P0 | A diagram must stay interpretable when the configured default changes; no surveyed work handles several versions (survey conclusion 18). | #5 | available |
| MOD-07 | An element can carry several mappings, each with an optional role: `input` or `output`, only at activities and events. | derived | P1 | Tasks both read and write FHIR data in the surveyed models (R3, R11; survey conclusion 5). At a data object the arrow gives the direction, a gateway only reads (ADR-0009, issue #45). | #5, #45 | available |
| MOD-08 | Every edit of a mapping is one command-stack step and can be undone and redone. | derived | P0 | Expected behaviour of a bpmn-js editor; a direct mutation would corrupt undo. | #5, #13 | available (programmatic API and properties panel) |
| MOD-09 | The namespace URI is versioned independently of the package; a breaking format change requires a maintainer decision, a new namespace version and a migration path. | derived | P0 | Namespace, prefix, names and the form of the `ConceptMap` are a data contract (ADR-0002, ADR-0009; ADR-0004 of the sibling repository). | #5, #24 | available. The change to the `ConceptMap` has no migration path, because no release had the earlier types (ADR-0009) |
| MOD-10 | Editing a mapping never modifies or removes other extension elements. This includes a `ConceptMap` of another tool and content of the extension's own `ConceptMap` that it does not write. | derived | P0 | Coexistence with other extensions on the same element. | #5, #20 | available |
| MOD-11 | The mappings of a BPMN element are stored as one FHIR `ConceptMap` in the form of FHIR R4, whatever FHIR versions they point to. Only extensions published by HL7 are used. | given | P0 | One form for the file and the export; readable for FHIR tools (ADR-0009). | — | available |
| MOD-12 | Mappings stay on an element when it is copied, pasted or changed into another type. | derived | P0 | bpmn-js does not copy generic elements. | — | available — `FhirMappingCopyModule`, included in the modules for panel and diagram; also from one modeler to another through the clipboard of the system, tested in a browser with bpmn-js-native-copy-paste (#69) |

## FHIR — FHIR versions, packages and catalog

| ID | Requirement | Origin | Prio | Rationale / source | Issue | State |
|---|---|---|---|---|---|---|
| FHIR-01 | Several FHIR specifications are supported; one or several can be active at the same time. | given | P0 | Projects use R4, R4B and R5 side by side (ADR-0008). | #8, #59 | available — R4, R4B and R5; `fhirVersions` in the configuration, `setFhirVersions` of the catalog at runtime |
| FHIR-02 | The default configuration is FHIR R4 with a predefined list of annotatable BPMN element types. | given | P0 | All surveyed transformation work and the DSF use R4 (survey conclusion 15). | #8 | available |
| FHIR-03 | The FHIR version, the packages and the annotatable BPMN element types can be configured by the integrator. | given | P0 | Different projects, different implementation guides. | #8 | available |
| FHIR-04 | FHIR specification packages are loaded from an npm-compatible FHIR package registry. | given | P0 | The registry is the distribution channel for the specification and for implementation guides. | #9 | available (ADR-0006, proposed) |
| FHIR-05 | From a package, only FHIR resource types are loaded; profiles from implementation guides (`StructureDefinition`) are loaded optionally. | given | P0 | Keeps the selection list relevant. Classification rules: technical notes, section b. | #10 | available |
| FHIR-06 | Catalog entries can be searched, grouped and filtered by what their packages state: category, maturity, standards status, package, FHIR version and constrained resource type. The values offered are those that occur in the packages. | given | P1 | Decided on 2026-12-22 (ADR-0007); replaces the levels 1–5 of ADR-0005. | #11, #14, #59 | available — `facets()` of the catalog |
| FHIR-07 | Catalog entries can be filtered by workflow pattern: Request, Definition, Event (FHIR Workflow module), or none. | given | P1 | The pattern is machine-readable in each resource definition (technical notes, section d). | #11, #14 | available |
| FHIR-08 | FHIR extensions are supported, including cross-version extensions that backport R5 elements to R4. | given | P1 | HL7 publishes them as packages (technical notes, section e). | #12 | available — data model, catalog kind `extension`, extension and cross-version packages on demand, panel, export |
| FHIR-09 | Annotating with the default FHIR R4 resource types works without network access. | derived | P1 | Modelling happens in restricted hospital networks; a registry outage must not block editing. | #9 | available — with packages scanned at build time or already in the browser's cache; otherwise the first use needs the registry, because the extension ships no FHIR content (ADR-0007) |
| FHIR-10 | The registry URL is configurable; loading can be aborted; failures (network, CORS, unknown package, malformed archive) are reported through a defined error contract and never block editing of existing mappings. | derived | P1 | CORS on the public registries was observed in a browser, not guaranteed (technical notes, section a). | #9, #39 | available — `npm run fhir:smoke:browser` loads packages from the public registries in a real browser, and the workflow `registry-smoke.yml` runs it every week; the page *FHIR packages* of the documentation site says what a registry mirror has to serve and how to test one |
| FHIR-11 | A downloaded package is checked before use: declared size limit, limit on archive entries and uncompressed size, and integrity against the registry's checksum where the registry provides one. | derived | P1 | A package is untrusted input; a decompression bomb or a truncated download must fail cleanly. Checksums must not be pinned across registries (technical notes, section a). | #34 | available — size limits for download, unpacked archive and single file; a download is compared with the checksum in the version listing of the registry in use (`dist.integrity`, otherwise `dist.shasum`) before it is unpacked and rejected when it differs; a registry that states none is used without the comparison |
| FHIR-12 | Differences between R4, R4B and R5 in the resource set and in classification are handled from the loaded package, without a hard-coded table per version where the package carries the information. | derived | P1 | Technical notes, sections c and d. | #11 | available — everything comes from the package, separately for each release |
| FHIR-13 | The policy for dependencies of implementation-guide packages (which are loaded, which are not) is documented. | derived | P2 | IG packages depend on core and terminology packages; loading all of them is expensive. | #9 | available — dependencies are not loaded; documented in `extension/src/fhir/README.md` and on the documentation site |
| FHIR-14 | A mapping whose package or FHIR version is not loaded stays valid and editable and is marked as unresolved instead of being dropped. | derived | P1 | Follows from MOD-06: the diagram is the record, the catalog is a convenience. | #35 | available — such a mapping stays valid and editable; the mapping list marks it in words (**Package not loaded**, **FHIR version not loaded**) and its editor says the same |
| FHIR-15 | FHIR packages are scanned dynamically and automatically for resources and profiles, which can then be selected. The extension code contains no static lists or enumerations of FHIR resources. | given | P0 | Decided on 2026-12-22 (ADR-0007). | #59 | available — `npm run check:fhir-names` fails when a resource type is named in the code |

## UI — properties panel and diagram

| ID | Requirement | Origin | Prio | Rationale / source | Issue | State |
|---|---|---|---|---|---|---|
| UI-01 | A properties-panel group annotates BPMN elements, with search over the resources of the loaded FHIR packages. | given | P0 | Modellers must not edit XML. | #13 | available |
| UI-02 | The selection can be searched, structured and filtered by kind (resource, profile, extension) and by what the packages state: workflow pattern, category, maturity, standards status, package, FHIR version and constrained resource type (FHIR-06, FHIR-07). | given | P1 | Long lists need structure. Decided on 2026-12-22 (ADR-0007); replaces the levels 1–5. | #14, #59 | available |
| UI-03 | A toggle in the properties panel shows and hides generated BPMN comments that make the mappings visible and printable. Hiding removes the comments completely, including associations and BPMN-DI. | given | P1 | Printable diagrams without leaving residue in the model. | #15 | available |
| UI-04 | Annotated elements show an "FM" badge, analogous to the "MT" badge of bpmn-extension-medical-terminology; it is not persisted and can be switched off. | given | P1 | Visual feedback in the diagram. | #16 | available |
| UI-05 | Text annotations written by the modeller and generated comments of other extensions are never changed or removed. | derived | P0 | Generated comments are identified only by the `fm:GeneratedComment` marker. | #15 | available |
| UI-06 | Errors are reported in the panel using the host's conventions and do not block editing. | derived | P1 | See FHIR-10. | #13 | available |
| UI-07 | The user chooses the active FHIR versions. A target that exists in several of them is one search result and is mapped for the chosen versions with one action and one undo step; each version gets its own mapping. | given | P1 | Projects use R4, R4B and R5 side by side (ADR-0008). | #59 | available |
| UI-08 | The panel shows that packages are loading, what was found, and why a package failed, with a way to try again. Existing mappings stay visible and editable in every state. | given | P0 | The packages load at run time (ADR-0007). | #59 | available |

## EXP — FHIR export

| ID | Requirement | Origin | Prio | Rationale / source | Issue | State |
|---|---|---|---|---|---|---|
| EXP-01 | FHIR XML is exported on the basis of the annotations (application of the mapping). | given | P0 | Makes the mapping usable by FHIR tooling. | #17 | available; target accepted (ADR-0003) |
| EXP-02 | Exported XML is valid FHIR XML: FHIR namespace, primitives as `value` attributes, element order of the specification, no empty elements; it validates against the FHIR XML Schema of the target version. | derived | P0 | One surveyed implementation knowingly produces invalid FHIR (R2); others only syntax-check (R1, R3). Rules: technical notes, section f. | #17 | available — golden files for R4, R4B and R5, each checked against the FHIR XML Schema of its release by `npm run check:fhir-xml` (outside `verify`; CI runs it in the `validate` workflow) |
| EXP-03 | The export is deterministic: the same model and options yield the same bytes. | derived | P0 | Golden-file tests, reviewable diffs, reproducible research. | #17 | available |
| EXP-04 | FHIR ids satisfy the FHIR `id` datatype. BPMN ids that do not are rewritten deterministically and without collisions, and the original BPMN id stays traceable in the output. | derived | P0 | FHIR `id` does not allow the underscore that bpmn-js generates (survey conclusion 12, an extrapolation to confirm against a validator). | #17 | available |
| EXP-05 | The export is version-aware: R4 by default; the differences of R4B and R5 are read from the core package of the release. | derived | P1 | `PlanDefinition.action` differs between R4/R4B and R5 (technical notes, section g; ADR-0007). | #17 | available — R4, R4B; R5 experimental |
| EXP-06 | Every BPMN construct the export cannot represent (loops, merges, inclusive and event-based gateways, boundary events, message flows, unannotated or ambiguous elements) is reported as a machine-readable warning, and so is every part of a mapping that is not written; `docs/export.md` lists what is left out without a warning. | derived | P0 | Known limits of every published transformation (R1, R3; survey conclusion 10). | #17 | available |
| EXP-07 | The export contains no patient data and creates no Request or Event instances for a patient. | derived | P0 | Definition and instance must stay apart (R12, R34; survey conclusions 3 and 20). | #17 | available |
| EXP-08 | FHIR extensions of a mapping are emitted. | derived | P1 | Follows from FHIR-08. | #12, #17 | available — as references to the extension definition (an extension without value is invalid FHIR) |
| EXP-09 | A coding bound through `annotationRef`, or stated with its code system, is emitted as a `CodeableConcept` or as a code filter of a data requirement. | derived | P1 | Qualifies the target semantically (R3, R11). | #20, #17 | available |
| EXP-10 | Generated comments are not exported as content. | derived | P1 | Survey conclusion 13. | #15, #17 | available |
| EXP-11 | The export has no DOM dependency and runs in Node.js and in the browser. | derived | P1 | Testability and use in pipelines. | #17 | available |
| EXP-12 | The use of FHIR `StructureMap` / `ConceptMap` and the FHIR Mapping Language for formalising and storing the mappings is researched and assessed; what is technically sensible is implemented. | given | P2 | Assessment: [research/fhir-mapping-language-assessment.md](research/fhir-mapping-language-assessment.md). Outcome: no `StructureMap`/FML (ADR-0004, proposed); the mappings are stored as a `ConceptMap` (ADR-0009, accepted). | #3, #18 | available — storage as `ConceptMap`; `exportConceptMap` collects the mappings of a diagram (experimental); no StructureMap / FML |
| EXP-13 | Exported FHIR can be validated beyond the XML Schema (profiles, invariants) with the HL7 validator in CI. | derived | P2 | "Schema-valid" is not "conformant" (technical notes, section f; survey conclusion 14). | #42 | available — `npm run check:fhir-hl7` (outside `verify`; CI runs it in the `validate` workflow) validates the golden files of R4, R4B and R5, the ConceptMaps in the example diagrams and the published resources: invariants and extension definitions, without a terminology server and without the profiles a mapping names; two errors in the `ConceptMap` are accepted ([export.md](export.md#xml-and-validation)) |
| EXP-14 | One export writes one FHIR version. It uses the mappings for this version and those without a version; what it leaves out is reported. | given | P1 | An element can be mapped for several versions (ADR-0008). | #59 | available |

## INT — integration and compatibility

| ID | Requirement | Origin | Prio | Rationale / source | Issue | State |
|---|---|---|---|---|---|---|
| INT-01 | The package has a defined public API for use with the standard bpmn.io packages. | given | P0 | Integrators need a stable, documented surface. | #19 | available — entry points `.`, `./modeler`, `./properties-panel`, `./diagram`, `./fhir`, `./export` |
| INT-02 | The package is compatible with bpmn-extension-medical-terminology, so that a FHIR resource used as a mapping target can be annotated semantically, for example a `DocumentReference` or an `Observation` of a particular type. | given | P1 | A resource type alone is too coarse (R3, R11, R15, R17). | #20, #40 | available for the data format, the panel binding, the export and the lint rule for a dangling `annotationRef` (#40); verified against a copy of the `mt:` moddle descriptor, not against the installed package |
| INT-03 | The package coexists with other bpmn-js extensions and moddle packages (for example engine-specific ones): unknown extension elements are preserved, panel groups and overlays do not collide. | derived | P1 | Real modelers register several extensions. | #19, #20 | partial — preservation checked by the roundtrip gate; badge placement checked against the documented MT geometry; not run together with other extensions |
| INT-04 | The package has no runtime dependencies; bpmn-js and the properties panel are peer dependencies; it is ESM-only and published without a build step. | derived | P0 | Mirrors the sibling extension; keeps the host in control of versions (`AGENTS.md`). | #19 | available |
| INT-05 | TypeScript declarations are shipped and kept in step with the JSDoc contracts. | derived | P1 | Typed integration without a TypeScript source. | #19 | available |
| INT-06 | A demo application shows the extension in a stock bpmn-js modeler with synthetic data. | derived | P1 | Manual testing and showcase; basis of the Pages preview. | #21 | available — [`demo/`](../demo/README.md) |

## NFR — cross-cutting quality requirements

| ID | Requirement | Origin | Prio | Rationale / source | Issue | State |
|---|---|---|---|---|---|---|
| NFR-01 | No patient data in models: the data model and the user interface offer no field for patient-specific values; documentation says so; examples, tests and issues contain only synthetic data. | derived | P0 | One surveyed approach writes patient values into BPMN properties (R3); definition and instance must stay apart. `SECURITY.md`. | #4 | available as a rule; no automated check |
| NFR-02 | Content from FHIR packages (names, titles, descriptions, URLs) is untrusted: it is rendered as text, never as HTML, in the panel, in badges and in generated comments; URLs are never turned into active links without scheme validation. | derived | P0 | Packages can come from any registry; `StructureDefinition.description` is free markdown. | #32 | available — text rendering only, no links; tested with markup and `javascript:` URLs in package and mapping data: panel and diagram in jsdom, and panel, badge and generated comment in a real browser (`extension/test/browser/untrusted-content.browser.test.js`) |
| NFR-03 | Loading a large package does not freeze the editor: parsing is incremental or off the main thread, only the needed fields are kept, parsed results are cached, and search answers within an interactive time on the R4 core. | derived | P1 | R4 core is 4.3–12.2 MiB compressed and tens of MB uncompressed; the cross-version package is as large (technical notes, section a). | #36 | available — a budget is set and checked by tests in Node.js and in a real browser (*Performance budget* in `docs/arc42/10_quality_requirements.md`): no task above 50 ms while a package of 138 MB is scanned, 5 s for that scan, 50 ms for a search over the core packages and 2,000 further definitions. The scan runs on the main thread and gives it back every 16 ms, the compact index is cached, the search is debounced |
| NFR-04 | The panel group, the toggles and the badge are accessible: operable by keyboard, with accessible names and sufficient contrast; the badge is not the only carrier of information. | derived | P1 | Public-sector software is expected to meet accessibility requirements; the issue for the panel names keyboard access only. | #13 (keyboard), #37 | available — reviewed against WCAG 2.2 AA with the default theme of the host (*Accessibility* on the page *Properties panel* of the documentation site): keyboard operation, accessible names, visible focus, target size, text contrast of at least 4.5:1 and forced colours are measured in a real browser (`extension/test/browser/accessibility.browser.test.js`). Not covered: other host themes, a screen reader |
| NFR-05 | All user-visible texts go through the bpmn-js `translate` service so that a host can localise them; the repository language and the default texts are English. | derived | P2 | Target users include German-speaking clinical modellers. | #41 | available — the package ships a German translation and a module that sets the `translate` service (`…/i18n`, page *Translations* of the documentation site); a test fails when a text of the sources has no German translation, and the panel is tested in German in a real browser. Not translated: content of FHIR packages, generated BPMN comments, the reason within an error message, export warnings and lint messages |
| NFR-06 | The extension contacts only the configured registry, only to load packages, and sends no model content and no telemetry. | derived | P0 | Models may be confidential even without patient data. | #33 | available — documented in the page *Network and privacy* of the documentation site; `extension/test/integration/network-contract.test.js` records every request of a session in a modeler |
| NFR-07 | Supported environments are stated: the Node.js versions of CI and the browser features the runtime loader needs. | derived | P2 | The dependency-free loader relies on platform streams. | #43 | available — page *Supported environments* of the documentation site and the section of the same name in `extension/README.md`: Node.js 22 and 24 (tested in CI), minimum browser versions per platform feature, what is tested, what happens without `DecompressionStream` or IndexedDB; a test keeps the Node.js versions in step with CI |
| NFR-08 | The licence terms of FHIR content are respected and visible: a notice for FHIR content shipped with the extension, and the licence a loaded package declares shown to the user. | derived | P1 | The R4 core package declares `CC0-1.0` in the registry metadata (technical notes, section a); implementation-guide packages declare their own terms or none. | #38 | available — the extension ships no FHIR content (`extension/THIRD_PARTY_NOTICES.md` says so, and names the core indexes that are test data of the repository); the package index records the licence a package declares in its `package.json`, and the package list of the panel shows it, or **no licence declared** |

## PRJ — project, repository and documentation

| ID | Requirement | Origin | Prio | Rationale / source | Issue | State |
|---|---|---|---|---|---|---|
| PRJ-01 | Repository structure, contribution rules, licence, release management, versioning and templates are the same as in bpmn-extension-medical-terminology; the implementation is analogous. | given | P0 | One extension family, one way of working. | #1, #24 | available |
| PRJ-02 | The repository language is English. | given | P0 | — | #1 | available |
| PRJ-03 | Scientific publications on similar or prior work on mapping BPMN to FHIR are researched; relevant contributions are summarised and a conclusion for the implementation is documented. | given | P0 | Research software must position itself against prior work. | #2 | available — [research/](research/README.md) |
| PRJ-04 | Further requirements are reviewed, researched and derived. | given | P1 | This catalogue. | #4 | available |
| PRJ-05 | The documentation is analogous to bpmn-extension-medical-terminology, including generated documentation (API reference, configuration defaults, namespace page, version matrix). | given | P1 | — | #22 | available |
| PRJ-06 | A GitHub Pages preview is published on every push to the `dev` branch. | given | P1 | Review of documentation and demo before a release. | #23 | available as workflow; needs repository settings |
| PRJ-07 | The namespace URI resolves to the format documentation, with the moddle descriptor and the XML Schema published beside it. | derived | P1 | Namespace authority (ADR-0002). | #22 | available on the release site once deployed |
| PRJ-08 | The software is citable and findable: `CITATION.cff` and `codemeta.json` are maintained with each release; releases are archived with a persistent identifier. | derived | P2 | FAIR principles for research software; funder expectations. | #24 (metadata), #44 | partial — metadata files exist, no archive DOI |
| PRJ-09 | Architecture decisions are recorded as ADRs; the architecture is documented with arc42. | derived | P1 | Same practice as the sibling repository. | #22 | available |

## Out of scope

Recorded so that they are not re-proposed without new evidence; see
[ADR-0003](adr/0003-fhir-export-target-plandefinition-bundle.md) and
[ADR-0004](adr/0004-structuremap-fml-not-core-conceptmap-optional.md).

- Bidirectional or "lossless" BPMN ↔ `PlanDefinition` transformation.
- Executing processes, and creating FHIR Request or Event resources for patients.
- Validating FHIR instances against profiles inside the extension.
- Terminology search and coding (the job of bpmn-extension-medical-terminology).
- A `StructureMap` / FHIR Mapping Language based transformation.
- Encoding clinical semantics that BPMN lacks (temporal constraints, resource state).

## Issues for derived requirements

The derived requirements that needed work of their own have an issue each. They
were proposed in this catalogue first and created on GitHub afterwards (label
`derived`). The state of a requirement is in its row above; whether an issue is
open or closed is on GitHub.

**Prio** in this table is the priority of the requirement, as in its row above:
how much the extension needs it. The `priority:` label of the issue on GitHub
says when the work is planned and can differ. On 2026-12-24 it did for #32 and
#33 (requirement P0, label P1), for #36, #37 and #40 (P1, label P2) and for #42
(P2, label P1).

| Issue | Title | Requirements | Prio |
|---|---|---|---|
| [#32](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/32) | Safe rendering of untrusted FHIR package content | NFR-02 | P0 |
| [#33](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/33) | Network and privacy contract: configured registry only, no telemetry | NFR-06 | P0 |
| [#34](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/34) | Integrity check and size limits for downloaded FHIR packages | FHIR-11 | P1 |
| [#35](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/35) | Keep mappings to unloaded packages editable and mark them unresolved | FHIR-14 | P1 |
| [#36](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/36) | Performance budget for large FHIR packages | NFR-03 | P1 |
| [#37](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/37) | Accessibility review of panel, toggles and badge | NFR-04 | P1 |
| [#38](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/38) | Licence notices for the bundled FHIR core index and licence display for loaded packages | NFR-08 | P1 |
| [#39](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/39) | Browser smoke test for registry CORS and registry mirror configuration | FHIR-10 | P1 |
| [#40](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/40) | Detect dangling annotationRef (lint rule) | INT-02 | P1 |
| [#41](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/41) | Internationalisation of the extension UI via bpmn-js translate | NFR-05 | P2 |
| [#42](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/42) | Validate exported FHIR with the HL7 validator in CI | EXP-13 | P2 |
| [#43](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/43) | Statement of supported browsers and Node.js versions | NFR-07 | P2 |
| [#44](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/44) | Archive releases with a DOI and keep citation metadata in step | PRJ-08 | P2 |
| [#46](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/46) | Follow the HL7 BPM Community of Practice and BPM+ Health work | — (survey conclusion 25) | P2 |
