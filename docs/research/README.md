# Research

Background research for the BPMN-to-FHIR mapping extension: related scientific
work, prior art, technical groundwork, and the conclusions drawn from them for
this implementation. All three documents were written on 2026-12-21.

| Document | Question | Issue |
|---|---|---|
| [Related work: mapping and transforming BPMN 2.0 to HL7 FHIR](related-work-bpmn-fhir.md) | What has been published on mapping BPMN to FHIR, and what follows for this extension? | [#2](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/2) |
| [StructureMap, ConceptMap and FHIR Mapping Language — assessment](fhir-mapping-language-assessment.md) | Should mappings also be formalised as FHIR mapping artefacts? | [#3](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/3) |
| [FHIR packages — technical notes](fhir-packages-technical-notes.md); the data set of the dropped Level 1–5 classification is kept at the tag of 0.1.0-rc.1: [`fhir-resource-classification.json`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/fhir-mapping-v0.1.0-rc.1/docs/research/fhir-resource-classification.json) | How do FHIR packages, registries, classification, extensions and FHIR XML work in detail? | [#9](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/9)–[#12](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/12), [#17](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/17) |

## How to read the documents

- **Verified / unverified.** The survey counts a reference as verified only if
  title, authors, year and venue were confirmed against Crossref, Europe PMC or
  the primary landing page, and it states per work how deeply it was read (full
  text, abstract, metadata). Leads that could not be confirmed are listed
  separately in its section 7 and must not be cited without checking. The two
  technical documents each end with a "Not verified / caveats" section.
- **Extrapolation.** A recommendation marked *extrapolation* is a design
  proposal derived from the literature, not a finding reported by it.
- **Observed.** Registry behaviour (endpoints, CORS, sizes) was measured on
  2026-12-21 with `curl`. Cross-origin access was confirmed in a browser on
  2026-12-22. Neither is contractual.
- The reference numbers `R1`–`R38` below are those of the related-work survey.

## Executive summary

**The gap.** The survey found no published BPMN extension that annotates BPMN
elements with FHIR resource types or profiles as a reusable, schema-backed
mapping target. The closest work (Beckmann et al., R3–R5) attaches FHIR paths
to data stores through generic name/value properties in a modeler. Element-level
FHIR annotation is shown to be useful there, but without a dedicated extension
schema. This is what the extension adds.

**Two research lines.** One line transforms a whole BPMN process to or from a
FHIR `PlanDefinition` (Helm et al. R1, MSBPMN R2, Beckmann et al. R3, the HL7
Clinical Practice Guidelines IG R6, WHO SMART Guidelines R7). The other binds
BPMN execution to FHIR at run time (Data Sharing Framework R8–R10, Kober et al.
R11, Bergamini et al. R12), where a process corresponds to an
`ActivityDefinition`, a message to a `Task`, and a plan instance to a
`CarePlan`. The two lines answer different questions at different levels of the
FHIR Workflow patterns (Definition, Request, Event).

**What is agreed, and what is not.** Authors agree on three correspondences:
process → `PlanDefinition`, sequence flow → `relatedAction`, and exclusive or
parallel gateway → `selectionBehavior` `exactly-one` / `all`. They disagree on
gateway structure, on how data flow is represented, on task typing, and on
whether a transformation can be lossless. Every transformation work targets
FHIR R4 and covers only basic control flow. Reported structural limits are the
same throughout: no loops, no explicit merge, no formal decision logic.

**Terminology.** Binding clinical terms to process models is repeatedly named
as the hardest part of clinical process modelling (R15, R17). That supports
pairing this extension with bpmn-extension-medical-terminology.

**FHIR mapping artefacts.** No use of `StructureMap` or the FHIR Mapping
Language for BPMN ↔ FHIR was found, and no logical model of BPMN is published
in the FHIR package registries. A spec-complete mapping engine exists only on
the JVM. The mapping is per-element annotation data, not transformation logic,
so a `StructureMap` would add no knowledge. A `ConceptMap` of "BPMN element
type → FHIR resource type" defaults is a correct, cheap use of that resource,
with the limit that it carries resource types but not profiles cleanly.

**Packages and classification.** The FHIR package registries answered
cross-origin requests when measured, so packages can be fetched in the browser
without a proxy. Resource types, profiles and extensions can be told apart by
`kind`, `derivation` and `type` of a `StructureDefinition`. The
Definition/Request/Event pattern is machine-readable in every resource
definition. "Level 1–5" is not a per-resource property anywhere in the
specification or the packages: the front page groups *modules* into five
levels, and module pages list resources incompletely (in the research data
set, 40 of 146 R4 resource types are in no module index and 8 are in modules
of different levels; the curated table of the implementation counts 38
without a module, see the implementation note of
[ADR-0005](../adr/0005-level-1-5-module-levels.md)). This is one reason why the
extension no longer has levels ([ADR-0007](../adr/0007-no-fhir-content-scan-packages.md)).

**Cross-version content.** HL7 publishes cross-version extension packages
(`hl7.fhir.uv.xver-r5.r4`): a backported R5 element is an extension with a
derived URL, and a backported R5 resource type is a profile on `Basic`.

**Limits of the research.** Full text was read for 14 of the 38 verified
sources. Google Scholar, Semantic Scholar, IEEE Xplore and DBLP were not
searched through their own interfaces. Negative findings ("no prior art", "no
BPMN logical model") rest on a limited number of searches and cannot be proven.

## Conclusions for the implementation

Status values: **adopted** — part of the implementation;
**deferred** — sensible, not in the current scope; **rejected** — deliberately
not done. Issue numbers refer to
[this repository's issues](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues).

### From the related-work survey

Numbers are those of section 5 of the [survey](related-work-bpmn-fhir.md#5-conclusions-for-our-implementation).

| # | Recommendation | Issue | Status |
|---|---|---|---|
| 1 | Dedicated, schema-backed annotation element in an own namespace, with typed fields | #5, #6 | adopted with a change — the fields are typed and checked by lint rules, but stored as a FHIR `ConceptMap` instead of elements in an own namespace ([ADR-0009](../adr/0009-store-mappings-as-conceptmap.md)) |
| 2 | Keep the annotation declarative and independent of any export | #5, #17 | adopted |
| 3 | Never store patient data or patient-specific values in the model | #4 | adopted — hard rule in `AGENTS.md` and `SECURITY.md`; requirement NFR-01 |
| 4 | Record the workflow pattern of the target, derived from the resource type | #11 | adopted with a change — the pattern is derived in the catalog and not persisted in the XML, so it cannot go stale |
| 5 | Several annotations per element, each with a stated role | #5 | adopted — `role`, which is `input` or `output` and only at activities and events (ADR-0009), checked by a lint rule |
| 6 | Make annotations composable with the terminology extension | #20 | adopted — implemented: `annotationRef`; the panel offers the annotations of the element for binding, the export writes the bound coding |
| 7 | Export at Definition level: one `PlanDefinition` per process, one `action` per flow node | #17 | adopted — [ADR-0003](../adr/0003-fhir-export-target-plandefinition-bundle.md) |
| 8 | Translate annotations by workflow pattern (*extrapolation*) | #17 | adopted as a first version — ADR-0003 |
| 9 | Use the consensus control-flow encoding and nothing more | #17 | adopted — ADR-0003 |
| 10 | Report every construct the export cannot represent | #17 | adopted — ADR-0003; requirement EXP-06 |
| 11 | Copy condition expressions through unchanged, labelled with their language | #17 | adopted — ADR-0003 |
| 12 | Keep BPMN element ids traceable in the export (*extrapolation*) | #17 | adopted — ADR-0003; requirement EXP-04; to be confirmed against a FHIR validator |
| 13 | Exclude generated visual comments from the export | #15, #17 | adopted |
| 14 | Emit only valid FHIR and validate it in CI | #17 | adopted — FHIR XML Schema (`npm run check:fhir-xml`) and HL7 validator (`npm run check:fhir-hl7`, #42), both in CI |
| 15 | Default to FHIR R4 | #8 | adopted — implemented |
| 16 | Isolate version differences in the `PlanDefinition` writer | #17 | adopted — ADR-0003; the differences are read from the core package of the release (ADR-0007) |
| 17 | For R4, represent R5-only concepts with HL7 cross-version extensions (*extrapolation*) | #12, #17 | adopted — implemented in the R4 and R4B export (`action.linkId`, titles of inputs and outputs); how lanes are written per release is described in [export.md](../export.md#lanes) |
| 18 | Pin package and version in every annotation | #5 | adopted — implemented (`fhirVersion`, `packageName`, `packageVersion`) |
| 19 | No bidirectional or "lossless" BPMN ↔ `PlanDefinition` round trip | #17 | rejected as a feature — non-goal in ADR-0003 |
| 20 | No execution semantics, no Request or Event instances for real patients | #17 | rejected as a feature — non-goal in ADR-0003 |
| 21 | No `StructureMap` / FML as primary storage or export; `ConceptMap` as optional export (*extrapolation*) | #3, #18 | adopted with a change — no `StructureMap` / FML ([ADR-0004](../adr/0004-structuremap-fml-not-core-conceptmap-optional.md)); the `ConceptMap` is the storage format and not only an export (ADR-0009) |
| 22 | No attempt to encode clinical semantics that BPMN lacks | — | rejected as a feature — non-goal |
| 23 | State the gap in the documentation, in the vocabulary of the FHIR Workflow module | #2, #22 | adopted — this document and the documentation site |
| 24 | Choose the default annotatable elements from the recurring correspondences | #8 | adopted — implemented; the default list is a superset |
| 25 | Follow the HL7 BPM Community of Practice | #46 | deferred |
| 26 | Keep process mining in view as a later use case | — | deferred — no issue |

### From the mapping-language assessment

| Recommendation | Issue | Status |
|---|---|---|
| BPMN extension elements remain the only persisted mapping | #5 | adopted with a change — the mapping is persisted only there, but as a FHIR `ConceptMap` instead of elements of our own (ADR-0009) |
| FHIR XML export implemented directly in JavaScript, driven by `StructureDefinition`s | #17 | adopted — ADR-0003, ADR-0007 |
| Option B1: one-way export of a `ConceptMap` plus a small `CodeSystem` of BPMN element types, in the shape of the configured FHIR version | #18 | adopted with a change — the export has the form of FHIR R4 for every FHIR version and collects the mappings as they are stored; `exportConceptMap`, experimental (ADR-0009). The `CodeSystem` is published |
| Option B2: generated FML text or `StructureMap` per diagram | #18 | rejected — documented non-goal; ADR-0004 |
| Option C: `StructureMap`-driven transformation | #3 | rejected — ADR-0004 |

### From the technical notes

| Recommendation | Issue | Status |
|---|---|---|
| Fetch packages at runtime from the registry; no proxy needed | #9 | adopted — [ADR-0006](../adr/0006-fhir-package-loading.md); CORS confirmed in a browser on 2026-12-22 |
| Decompress and untar in the browser without a dependency; read only `package.json`, `.index.json` and `StructureDefinition` files | #9 | adopted with a change — ADR-0006; `.index.json` is not read, `ValueSet` and `CodeSystem` files are |
| Fall back to scanning files when `.index.json` is missing or empty | #9, #10 | adopted with a change — the files are always scanned |
| Do not pin a checksum across registries; resolve version wildcards and `latest` client-side | #9 | adopted |
| Bundled compact index of the default R4 core for offline use | #9, #59 | rejected — the extension ships no FHIR content; offline use needs packages scanned at build time ([ADR-0007](../adr/0007-no-fhir-content-scan-packages.md)) |
| Classify `StructureDefinition`s by `kind`, `derivation`, `abstract`, `type` | #10, #12 | adopted |
| Use the resource-list category as the primary filter and "Level 1–5" as a derived heuristic | #11, #59 | adopted in part — the category is a filter as the packages state it, and there are no levels (ADR-0007, which supersedes [ADR-0005](../adr/0005-level-1-5-module-levels.md)) |
| Derive the workflow pattern from the package mapping, with a small override for the page-only cases | #11, #59 | adopted without the override — the package decides (ADR-0007) |
| Treat extension definitions as a third kind; offer the extension and cross-version packages on demand | #12 | adopted |
| Label `Basic` profiles from the cross-version package as backported R5 resource types | #12, #14 | deferred — depends on the catalog and panel |
| Implement the FHIR XML serialisation rules 1–14 | #17 | adopted |
| Validate exported XML offline with `xmllint` and the FHIR XML Schema | #17 | adopted |
| Validate with the HL7 validator CLI in CI | #42 | adopted — `npm run check:fhir-hl7`, without a terminology server |
| `ActivityDefinition.kind` can only name a Request-pattern resource | #17 | adopted — shapes the translation by pattern in ADR-0003 |

## Decisions

Decisions that follow from the research are recorded as ADRs in
[`../adr/`](../adr/): ADR-0003 (export target), ADR-0004 (FHIR mapping
artefacts), ADR-0005 (meaning of Level 1–5, superseded), ADR-0006 (package
loading), ADR-0007 (no FHIR content in the extension), ADR-0008 (several FHIR
versions at once) and ADR-0009 (mappings stored as a FHIR `ConceptMap`).
The complete requirements catalogue, including the requirements derived from
this research, is [`../requirements.md`](../requirements.md).
