# StructureMap, ConceptMap and FHIR Mapping Language (FML) for BPMN → FHIR mappings — assessment

Status: research note, 2026-12-21. The recommendation of this note is recorded as
[ADR-0004](../adr/0004-structuremap-fml-not-core-conceptmap-optional.md) (proposed). Question: should `bpmn-extension-fhir-mapping` formalise and persist
"BPMN element → FHIR resource/profile" mappings as FHIR mapping artefacts *in addition to* the BPMN XML
extension elements?

**Short answer: Option B, ConceptMap part only, as a one-way export.** Keep the BPMN extension elements as the single
source of truth. Do not build on StructureMap/FML execution (Option C). Details and rationale in section 7.

**Outcome (2026-12-23):** the maintainer decided to store the mappings themselves as a ConceptMap in the BPMN file, see [ADR-0009](../adr/0009-store-mappings-as-conceptmap.md).

How claims were checked: spec pages were downloaded and read on 2026-12-21; maturity levels and element
definitions were read from the official packages `hl7.fhir.r4.core#4.0.1`, `hl7.fhir.r4b.core#4.3.0`,
`hl7.fhir.r5.core#5.0.0`. Items I could not verify against a primary source are listed in section 8.

---

## 1. What each artefact is for

| Artefact | Purpose | Granularity | Source |
|---|---|---|---|
| **StructureMap** | "A Map of relationships between 2 structures that can be used to transform data." Detailed, executable rules; maps are unidirectional. | element-level, instance transformation | https://hl7.org/fhir/R4/structuremap.html |
| **FML** (FHIR Mapping Language) | Concrete text syntax for StructureMap. The StructureMap resource "represents the abstract syntax, and the concrete syntax is the recommended narrative representation". Embeds FHIRPath for conditions/expressions. | same as StructureMap | https://hl7.org/fhir/R4/mapping-language.html |
| **ConceptMap** | "A concept map defines a mapping from a set of concepts defined in a code system … to one or more concepts defined in other code systems." | code-to-code, with a relationship qualifier | https://hl7.org/fhir/R4/conceptmap.html |

The StructureMap page itself draws the line that matters for us: ConceptMap "is suitable for representing high level
relationships between models, while this StructureMap resource is intended to describe the full details that need to
be known in order to transform an instance of data from one structure to another."
(https://hl7.org/fhir/R4/structuremap.html#bnr)

A statement like "a `bpmn:UserTask` usually corresponds to a FHIR `Task`/`ServiceRequest`" is a high-level
correspondence between two type vocabularies. That is ConceptMap territory, not StructureMap territory.

## 2. Maturity

FMM and standards status read from `StructureDefinition.extension[structuredefinition-fmm / -standards-status]` in the
core packages; FML page status read from the page header.

| Artefact | R4 (4.0.1) | R4B (4.3.0) | R5 (5.0.0) | R6 / current |
|---|---|---|---|---|
| StructureMap resource | FMM 2, trial-use | FMM 2, trial-use | FMM 4, trial-use | moved out of core, see below |
| ConceptMap resource | FMM 3, trial-use | FMM 3, trial-use | FMM 3, trial-use | — |
| FML specification page | Maturity 0 (Draft), trial use | not checked | Maturity 0 (Draft), trial use | separate IG, FMM 3, trial-use, v0.1.0 CI build |

- From FHIR 6.0 the mapping language is no longer part of the core spec: "as of FHIR version 6.0 it has been removed
  into it's own Implementation Guide" (`hl7.fhir.uv.mapping-language`, 0.1.0, continuous build, "not an authorized
  publication"). The IG states existing R5-conformant FML must stay parseable and executable.
  https://build.fhir.org/ig/HL7/mapping-language-ig/en/index.html
- None of the three is normative in any release. ConceptMap changed its structure incompatibly between R4 and R5
  (section 5).

## 3. Can a BPMN model be a StructureMap source?

**In principle yes, in practice nobody has prepared the ground.**

- StructureMap "assumes that both the source and the target models are fully defined using StructureDefinition
  resources - either resources, or logical models". FML can reference "data types, resources, constraints on those, and
  logical models". The language also works on untyped trees: "It is not necessary for the instances to have formal
  declarations and/or be strongly typed".
  https://hl7.org/fhir/R4/structuremap.html#bnr , https://hl7.org/fhir/R4/mapping-language.html
- Non-FHIR XML as an FML source is established practice for CDA: HL7 publishes CDA as FHIR logical models
  (package `hl7.cda.uv.core`, latest `2.0.3-sd` on packages2.fhir.org), and the R4 spec names "a CDA document and a set
  of FHIR resources" as the motivating example.
- **No published logical model / StructureDefinition for BPMN 2.0 was found.**
  - Catalog search `?name=bpmn` returns `[]` on both `packages2.fhir.org/packages/catalog` and
    `packages.simplifier.net/catalog` (tested 2026-12-21).
  - The closest artefact is WHO SMART Base `BusinessProcessWorkflow`
    (`http://smart.who.int/base/StructureDefinition/BusinessProcessWorkflow`, kind `logical`, v1.0.0). It models a
    business process of a Digital Adaptation Kit (id, description, objectives, tasks) and has a `source` URI that points
    *to* a BPMN file. It is not a model of the BPMN metamodel and cannot be used to parse BPMN XML.
    https://smart.who.int/base/StructureDefinition-BusinessProcessWorkflow.html
- So Option C would require us to author and maintain a BPMN 2.0 logical model (at least `definitions`, `process`, flow
  nodes, `extensionElements` and our own extension namespace) with XML-namespace bindings — a second schema of BPMN next
  to the moddle descriptor and the generated XSD.

There is also a conceptual mismatch. FML rules are static, type-driven transformation logic. Our mapping is
**per-element annotation data** chosen by the modeller ("this task → `Observation` with profile X"). A StructureMap for
this is either (a) one generic map "for every annotated flow node, create the annotated type", which contains no
knowledge and needs dynamic target types, or (b) a map generated per diagram with one rule per element, which only
re-encodes the annotation in a second syntax. Neither adds information that the BPMN extension elements do not already
hold.

## 4. Engines and browser feasibility

| Engine | Language | FML/StructureMap support | Browser? | Notes / source |
|---|---|---|---|---|
| HAPI `org.hl7.fhir.core` (`StructureMapUtilities`) | Java | reference implementation (classes exist for r4, r4b, r5) | no | https://github.com/hapifhir/org.hl7.fhir.core (Apache-2.0) |
| HL7 validator CLI (`validator_cli.jar -transform`) | Java | executes maps loaded via `-ig`, writes `-output` | no (jar is ~206 MB) | usage per https://wiki.hl7.org/Using_the_FHIR_Validator_to_transform_content — seen via search result only, see section 8 |
| Matchbox (ahdis) | Java server | "FHIR Mapping Language endpoints for creation of StructureMaps and support for the StructureMap/$transform operation" | only as a remote service | https://github.com/ahdis/matchbox (Apache-2.0) |
| `brianpos/fhir-net-mappinglanguage` | C# | FML for the Firely .NET SDK | no | https://github.com/brianpos/fhir-net-mappinglanguage (10 stars) |
| `@medplum/core` `fhirmapper` | TypeScript | `parseMappingLanguage(text) → StructureMap`, `structureMapTransform(...)` | **yes** — zero runtime dependencies, Apache-2.0, v5.3.1 (2026-12-17) | https://github.com/medplum/medplum/tree/main/packages/core/src/fhirmapper ; throws `Unsupported transform` for unimplemented transforms |
| `sergeymosyakov/fhir-structuremap-js` | JavaScript | "standalone, browser-capable" StructureMap engine, FHIRPath injected (`fhirpath` peer dependency) | yes | MIT, 0 stars, very young — not production-proven. https://github.com/sergeymosyakov/fhir-structuremap-js |
| FUME (Outburn) `fume-fhir-converter` | TypeScript | **not FML** — its own "FUME mapping language"; server-style package (express, axios) | not as a library | **AGPL-3.0**, v3.3.0. https://github.com/Outburn-IL/fume-community |
| `fhirpath` (HL7/fhirpath.js) | JavaScript | FHIRPath only (prerequisite for any FML engine) | yes | v6.0.0. https://github.com/HL7/fhirpath.js |
| `octofhir/fml-rs`, `fml-engine` crate | Rust | parser + engine | only via a WASM build (not checked) | https://github.com/octofhir/fml-rs , https://docs.rs/fml-engine |

Consequences for a raw-ESM, no-runtime-dependency browser extension:

- A spec-complete engine exists only on the JVM. Using it means a server round-trip or a CLI step, which contradicts
  the browser-only design.
- The two JavaScript engines operate on FHIR JSON trees. Neither advertises parsing arbitrary XML through a logical
  model, so BPMN XML would first have to be converted into a JSON tree by our own code — at which point our code has
  already done the work the map was supposed to do.
- An FML engine needs FHIRPath ("a FHIRPath implementation is required in order to execute a StructureMap"), i.e. at
  least one sizeable runtime dependency. `AGENTS.md` requires asking before adding one.

## 5. ConceptMap for "BPMN element type → FHIR resource type" defaults

Technically a clean fit:

- **Source system**: there is no HL7/OMG code system for BPMN element types in the registries (catalog search above).
  The extension would publish its own small `CodeSystem` (codes = moddle type names such as `bpmn:UserTask`,
  `bpmn:DataObjectReference`) under the extension's canonical base.
- **Target system**: `http://hl7.org/fhir/resource-types` in R4/R4B (CodeSystem present in the R4 core package, 148
  concepts). In R5 the resource type codes live in `http://hl7.org/fhir/fhir-types`.
- **Limit**: ConceptMap targets are *codes*. Resource types fit; **profiles** (canonical URLs of StructureDefinitions)
  do not, except by treating URLs as codes of `urn:ietf:rfc:3986`, which is a workaround. The ConceptMap should
  therefore document *type-level defaults* only, not per-element profile choices.

R4 vs R5 structure differences (read from the ConceptMap StructureDefinitions in the core packages):

| Aspect | R4 / R4B | R5 |
|---|---|---|
| Scope | `source[x]`, `target[x]` (uri \| canonical) | `sourceScope[x]`, `targetScope[x]` |
| Group systems | `group.source`/`group.target` are `uri`, plus `sourceVersion`/`targetVersion` | `group.source`/`group.target` are `canonical` (version inside the canonical), version elements removed |
| Relationship | `group.element.target.equivalence` 1..1, 10 codes: relatedto, equivalent, equal, wider, subsumes, narrower, specializes, inexact, unmatched, disjoint | `group.element.target.relationship` 1..1, 5 codes: related-to, equivalent, source-is-narrower-than-target, source-is-broader-than-target, not-related-to |
| "No mapping" | `equivalence = unmatched` | `group.element.noMap` (boolean) |
| Extra data | `dependsOn`/`product` with `property`, `system`, `value`, `display` | `ConceptMap.property`, `additionalAttribute`, `target.property`, `dependsOn.attribute` + `value[x]`/`valueSet`; `element.valueSet`, `target.valueSet` |

Sources: https://hl7.org/fhir/R4/conceptmap.html , https://hl7.org/fhir/R5/conceptmap.html . The R4 `wider`/`narrower`
codes are stated from the target's point of view and the R5 codes from the source's; use the conversion table on the
R5 page when emitting both — I did not re-derive it here.

An exporter must therefore be version-aware: two small templates (R4/R4B and R5), selected by the configured FHIR
version. For our use almost every row is `relatedto` / `related-to` or `wider`-type; a BPMN element type is never
`equivalent` to a FHIR resource type.

## 6. Prior art: FML / StructureMap with BPMN

**No use of FML or StructureMap for BPMN ↔ FHIR was found.** The published BPMN ↔ FHIR work uses other techniques:

- **HL7 CPG-on-FHIR IG, "BPMN and FHIR"**: "provides mappings between BPMN and PlanDefinition, informed by the workflow
  patterns work"; "the Atlas Transformation Language (ATL) can be used to transform between the two". It documents
  pattern-level correspondences (sequence flow → `relatedAction` `before-start`; parallel/exclusive split →
  `groupingBehavior` + `selectionBehavior`; start/end events have no PlanDefinition counterpart and are implicit).
  https://hl7.org/fhir/uv/cpg/documentation-methodology.html#bpmn-and-fhir
- **MSBPMN (FH Hagenberg / AIST)**: Java, model-to-model transformation between PlanDefinition and BPMN 2.0, MPL-2.0,
  last push 2022-05. https://github.com/FHOOEAIST/MSBPMN ; paper: https://ebooks.iospress.nl/pdf/doi/10.3233/SHTI220311
- StructureMaps that mention PlanDefinition in the registries are FHIR cross-version maps (R4 ↔ R5), not BPMN maps.
  https://build.fhir.org/ig/HL7/fhir-cross-version/StructureMap-PlanDefinition4to5.html

Take-away for the design: the community target for BPMN control flow is `PlanDefinition` + `ActivityDefinition`
(see [section g of the technical notes](fhir-packages-technical-notes.md#g-activitydefinitionkind-and-plandefinitionaction)), produced by purpose-built code, not by FML.

## 7. Options and recommendation

### Option A — no FHIR mapping artefacts

Mappings live only in BPMN `extensionElements`; FHIR XML export is done by the extension's own code.

- Pro: zero extra scope; one source of truth; nothing version-dependent.
- Con: default correspondences (element type → resource type) exist only in JS config and docs; nothing a FHIR
  toolchain can read.
- Effort: none.

### Option B — one-way export of documentation artefacts

B1: export a `ConceptMap` (R4/R4B or R5 shape) documenting the *configured* element-type → resource-type defaults, plus
a small `CodeSystem` of BPMN element types.
B2 (optional, later): generate an FML text file / `StructureMap` JSON per diagram as a human-readable record of the
applied mapping. Never executed or re-imported by the extension.

- Pro: B1 is a correct use of ConceptMap per the spec's own boundary text; tiny, dependency-free (pure JSON/XML
  templating); makes the default configuration citable, diffable and loadable into FHIR terminology tooling; fits the
  existing "export" feature.
- Pro: stays one-way, so no second source of truth and no round-trip obligations.
- Con: ConceptMap cannot carry profile targets cleanly; two templates because of the R4/R5 break.
- Con (B2): without a published BPMN logical model the generated map's `uses … as source` line references a structure
  that does not exist, so no standard engine could run it. It would be documentation that looks executable. FML itself
  is Draft-maturity text in R4/R5 and is mid-move to a separate IG.
- Effort: B1 about 1–2 days including tests and docs. B2 about 3–5 days plus the cost of defining (and then owning) a
  BPMN logical model, which is the larger part.

### Option C — StructureMap-driven transformation

The export itself is expressed as FML and executed by an engine.

- Pro: formally specified transformation; re-usable outside the modeler by JVM tooling.
- Con: needs a self-authored BPMN 2.0 logical model; needs a runtime engine (JVM service, or a young JS engine plus
  FHIRPath) — conflicts with the no-runtime-dependency, browser-only goal; the mapping is annotation data rather than
  transformation logic, so the map adds no knowledge (section 3); no prior art to lean on; StructureMap is FMM 2 in the
  default target version R4.
- Effort: roughly 3–6 weeks, with ongoing maintenance of the logical model and engine compatibility, and a
  dependency decision that needs sign-off.

### Recommendation

**Option B1 now; B2 and C not planned.**

1. The BPMN extension elements remain the only persisted mapping. The FHIR XML export is implemented directly in
   JavaScript, driven by StructureDefinitions from the loaded packages.
2. Add a "ConceptMap (default mappings)" export: one `CodeSystem` + one `ConceptMap`, generated from the active
   configuration, in the shape of the configured FHIR version. Low priority, after the core export works.
3. Record B2/C as a documented non-goal with the reasons above. Revisit only if a BPMN logical model is published by
   HL7/OMG/BPM+ Health or a user needs JVM-side re-execution.

If per-element profile choices also need a FHIR-native record later, the better vehicle is the exported
`PlanDefinition`/`ActivityDefinition` itself (`ActivityDefinition.profile` is `canonical(StructureDefinition)`,
`ActivityDefinition.kind` names the resource type), not a mapping resource.

## 8. Not verified / caveats

- `confluence.hl7.org` returned HTTP 405 to automated fetches, and `wiki.hl7.org` has an expired TLS certificate. The
  validator `-transform` syntax is therefore taken from a search-result summary of the wiki page, not read directly.
- The Medplum and `fhir-structuremap-js` engines were assessed from repository metadata, file lists, exports and
  READMEs. Neither was executed; spec coverage is unknown.
- Whether any JS engine can parse non-FHIR XML through a logical model was not found documented; treated as "no".
- WASM builds of the Rust engines were not checked.
- "No BPMN logical model exists" and "no FML+BPMN prior art exists" are negative findings from two registry catalog
  searches and three web searches; absence cannot be proven. BPM+ Health / OMG publications behind logins were not
  searched.
- The R4B FML page header was not checked separately.
- The R4 → R5 relationship-code conversion table was not transcribed.
