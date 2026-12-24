# 11. Risks and Technical Debt

_Lists technically observable risks and debt. Likelihood, impact, and prioritization require maintainer review._

| ID | Item | Consequence | Suggested follow-up |
|---|---|---|---|
| R-2 | Changing the form of the stored `ConceptMap`, or renaming a moddle type or property, silently breaks consumers | Existing diagrams lose data | Human sign-off, an ADR and a MAJOR release |
| R-3 | `annotationRef` can point at an `mt:Annotation` that no longer exists | Dangling reference; the panel marks it, the export warns, and the lint rule `annotation-reference-resolves` reports it | None open: the rule exists (#40) |
| R-4 | The core BPMN XSD gate is informational | A schema-invalid BPMN core does not fail the run | Decide whether strict core validation should gate releases |
| R-5 | The namespace URI does not resolve until the release site is deployed from `main` | No public format documentation at the URI | Enable GitHub Pages and promote the documentation site to `main`; see `CONTRIBUTING.md` |
| R-7 | Cross-origin access to the FHIR package registries works in a browser (checked on 2026-12-22) but is not contractual | Runtime package loading may stop working later | Configurable mirror; persistent cache; scanning at build time (ADR-0006, ADR-0007). `npm run fhir:smoke:browser` loads packages in a real browser, and the workflow `registry-smoke.yml` runs it every week, so a change is noticed |
| R-8 | The registries differ in endpoints, metadata and even in the bytes of the same package version | Loader bugs that show only against one registry; no cross-registry checksum | Test against each supported registry; compare checksums only with the registry used |
| R-9 | Classification depends on what a package states | Entries without a category or workflow pattern are only found under "not stated", for example 2 resource types of R4B | Report missing statements to the publisher of the package |
| R-10 | The translation of mapping targets into the export (by workflow pattern) is an extrapolation with no precedent in the literature; accepted as a first version (ADR-0003) | The export may be judged wrong by FHIR specialists and change | Review with FHIR specialists; the HL7 validator reports no error for the golden files (`npm run check:fhir-hl7`), which says that they are well-formed FHIR, not that the translation is right |
| R-11 | `PlanDefinition` cannot express loops, merges and several gateway and event types | Exports of realistic models are incomplete | Machine-readable warnings; document the limits (ADR-0003) |
| R-12 | FHIR ids are stricter than BPMN ids | Rewritten ids could collide or lose traceability | Deterministic, collision-free rewrite; keep the original id; golden-file tests |
| R-13 | Content of FHIR packages is untrusted and can be large | Markup injection in the panel; a frozen editor; excessive memory use | Text-only rendering, size limits, compact index (NFR-02, NFR-03, FHIR-11) |
| R-14 | Without a cached or supplied index the first start downloads a core package per active FHIR version: 5 MB for R4, 14 MB for R4B, 17 MB for R5 | Nothing can be selected until it is loaded, or at all without a network | Persistent cache; load state and retry; scanning at build time |
| R-19 | The first use requests packages from a public server automatically | The servers see the IP address of every user; an application may need a legal basis or a notice | The documentation and the demo say so; packages scanned at build time or an own registry avoid it |
| R-15 | Two ADRs (0004 except for the `ConceptMap`, 0006) are proposed, not accepted | Building blocks are implemented on decisions that can still change | Maintainer sign-off before the first release |
| R-16 | Building blocks were developed in parallel against type contracts | Seams can fail although each block passes its own tests | Integration tests with indexes of the real core packages (`extension/test/integration/`, `extension/test/modeler/`) and a manual browser check of the demo; the browser check is not automated |
| R-18 | bpmn-extension-medical-terminology is not installed in this repository (GitHub Packages only) | Coexistence is tested against a copy of its moddle descriptor; the two extensions' modules have not run together in one modeler here | Run both in one application before the first release; keep the descriptor copy in step |
| R-20 | moddle-xml cannot save a document that declares the FHIR namespace on elements with different prefixes, for example next to `<f:Questionnaire xmlns:f="http://hl7.org/fhir">` of another tool | Saving fails with "no namespace uri given for prefix"; it does so without this extension as well | Declare the prefix on `bpmn:definitions`; report the defect to moddle-xml |
| R-21 | A BPMN tool that uses bpmn-js without `FhirMappingCopyModule` drops the mappings when an element is copied, pasted or changed into another type. With bpmn-js-native-copy-paste the same holds for each of the two modelers: one without the module copies no mappings, or pastes the elements without them and without a message | Loss of mappings outside this extension | Documented for users of other tools; copying between two modelers that have the module is tested in a browser with bpmn-js-native-copy-paste 0.3.0 |
| R-22 | A stored mapping is about 60 lines of XML | Larger files, hard to review as a text diff | Accepted (ADR-0009); use the panel, the badge or the comments to read mappings |
| R-23 | The HL7 validator does not know the code system of the BPMN element types, and a validator for R4 does not know the resource types added in R4B, the code system of the resource types of R5 or the URI of the property `role`, which R5 defines | Messages of the validator for correct mappings, two of them errors | Give the validator the published `CodeSystem`; the other messages stay (ADR-0009). `npm run check:fhir-hl7` accepts the two errors by name |
| R-17 | The research rests on a limited search (14 of 38 sources read in full; several indexes not queried directly) | Relevant prior work may be missing | Treat negative findings as provisional; re-check before publication |

## Technical debt

| ID | Item | Follow-up |
|---|---|---|
| D-1 | The documentation type gate checks an allowlist of TypeScript error codes only; a full `checkJs` sweep reports further findings | Schedule a typing pass over `extension/src/` |
| D-2 | The version matrix shows the development state until a release exists | Run `npm run docs:versions -- --refresh` after the first release and commit `docs-site/published-versions.json` |
| D-3 | The Pages workflows build the tree of the other branch on every deployment | Acceptable at the current size; revisit if build time becomes a problem |
| D-4 | No automated check that a model contains no patient data | Not decidable in general; kept as a rule and in the documentation |
