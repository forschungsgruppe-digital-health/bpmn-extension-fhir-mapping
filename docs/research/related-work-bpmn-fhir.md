# Related Work: Mapping and Transforming BPMN 2.0 to HL7 FHIR

Survey for the `bpmn-extension-fhir-mapping` project (bpmn.io / bpmn-js extension that annotates BPMN elements with FHIR resource types or profiles as mapping targets and exports FHIR XML).

Search date: 2026-12-21.

The conclusions of this survey are mapped to GitHub issues and decisions in the [research index](README.md).

## Key findings in brief

- **No published BPMN extension annotates BPMN elements with FHIR resource types or profiles as a reusable, schema-backed mapping target.** The closest work (Beckmann et al. 2022/2023) attaches FHIR paths to `DataStoreReference` elements through generic name/value properties in Camunda Modeler. This is the gap the project fills.
- **The dominant research line is whole-model transformation between a BPMN process and a FHIR `PlanDefinition`** (Helm et al. 2022 / MSBPMN; Beckmann et al. 2023; HL7 CPG IG; WHO SMART Guidelines). All of it targets FHIR R4, covers only the basic control-flow patterns, and reports the same structural limits: no loops, no explicit merge, no formal decision logic.
- **A second line binds BPMN execution to FHIR at run time** (DSF/HiGHmed, Kober et al., Bergamini et al., Philips workflow-capability). Here the correspondences are different: process ↔ `ActivityDefinition`, message ↔ `Task`, plan instance ↔ `CarePlan`.
- **Authors disagree on almost every construct except three**: process → `PlanDefinition`, sequence flow → `relatedAction`, and XOR/AND gateway → `selectionBehavior` `exactly-one`/`all`.
- **Terminology binding is repeatedly named as the hardest part** of clinical process modeling (Sooter et al. 2019; Lario et al. 2020). That supports pairing this extension with the sibling medical-terminology extension.

---

## 1. Method

### 1.1 Sources

| Source | How it was used |
|---|---|
| Web search (general, standard and extended mode) | Discovery of papers, standards pages and repositories |
| Crossref REST API (`api.crossref.org/works`) | Verification of title, authors, venue, year, volume/pages by DOI or bibliographic query |
| Europe PMC REST API | Verification of PubMed-indexed records and retrieval of abstracts |
| Publisher / repository pages (MDPI, IOS Press proceedings PDF, CEUR-WS, PMC, OSTI, OUP) | Reading full text or abstract |
| HL7 pages (hl7.org/fhir, CPG IG, HL7 blog, chat-archive.fhir.org), WHO SMART Guidelines, dsf.dev, GitHub | Standards work and grey literature |

PubMed, JMIR, Springer and DBLP landing pages blocked automated access (cookie wall, login redirect, bot protection). For those records the metadata was verified through Crossref and Europe PMC instead. Google Scholar and Semantic Scholar were not queried directly; coverage of those indexes is indirect, through general web search.

### 1.2 Search strings (representative)

- `BPMN to FHIR PlanDefinition transformation clinical pathway`
- `"BPMN" "FHIR" mapping clinical pathways "PlanDefinition"`
- `Beckmann bidirectional transformation BPMN FHIR PlanDefinition`
- `Data Sharing Framework DSF HiGHmed BPMN FHIR Task ActivityDefinition`
- `BPM+ Health OMG BPMN CMMN DMN FHIR "Field Guide to Shareable Clinical Pathways"`
- `BPMN4CP clinical pathways BPMN extension`
- `"SNOMED CT" "BPMN" annotation clinical pathway tasks terminology binding`
- `openEHR Task Planning BPMN FHIR workflow comparison`
- `Camunda FHIR integration clinical workflow engine BPMN executable clinical pathways`
- `FHIR process mining event log BPMN`
- `"BPMN" "FHIR" extension elements annotate tasks with FHIR resources "ServiceRequest" OR "Task" OR "Questionnaire"`
- `BPMN extension FHIR "data objects" resource type annotation`
- `"FHIR Mapping Language" StructureMap evaluation study`
- `github BPMN FHIR PlanDefinition converter open source`
- `HL7 BPM Community of Practice BPM+ FHIR workflow`

Backward snowballing was applied to the reference lists of Helm et al. 2022, Kober et al. 2023 and Bergamini et al. 2025.

### 1.3 Inclusion criteria

Included:

1. Peer-reviewed publications that map, transform or bind BPMN constructs to FHIR resources, in either direction.
2. Standards work and significant grey literature on the same topic (HL7 IGs, WHO SMART Guidelines, OMG/HL7 BPM+, DSF documentation, open-source implementations).
3. Closely related context that shapes design decisions: BPMN extensions for clinical pathways, terminology annotation of process models, FHIR-based process mining, FHIR-native mapping formalisms, BPMN versus other clinical process formalisms.

Excluded: generic FHIR or BPMN tutorials, vendor marketing without technical content, works that could not be verified.

### 1.4 Verification rule

A reference counts as **verified** only if its title, authors, year and venue were confirmed against Crossref, Europe PMC or the primary landing page during this survey. The depth of reading is stated per work:

- **Full text**: the paper or page was read.
- **Abstract**: only abstract and metadata were read.
- **Metadata**: bibliographic record confirmed, content known only through citing works or search snippets.

Anything else is in section 7, "Unverified leads".

---

## 2. Summary table

Direction: `B→F` BPMN to FHIR, `F→B` FHIR to BPMN, `B+F` BPMN executed or enriched with FHIR at run time, `—` no FHIR mapping.

### 2.1 Core: BPMN ↔ FHIR mapping, transformation and binding

| # | Reference | Year | Type | What is mapped | Direction | Tooling | Maturity | Read |
|---|---|---|---|---|---|---|---|---|
| R1 | Helm et al., FHIR2BPMN | 2022 | Conference paper | Process ↔ `PlanDefinition`; six concepts: sequence flow, XOR split, AND split, data flow, triggers, actors | F→B implemented; framed as bidirectional | Graph Transformation Framework (Java), HAPI FHIR `$bpmn` operation | Research prototype, one guideline validated by domain experts | Full text |
| R2 | Pointner et al., MSBPMN (software and docs) | 2021 | Open-source software | Detailed rules for R1: `relatedAction`, `groupingBehavior`/`selectionBehavior`, `condition`, `trigger`, `actor`/`participant` → lanes, custom `input`/`output` → data objects | F→B | Java, Spring, HAPI FHIR, Docker; MPL-2.0 | Prototype, 19 commits, no releases | Full text (docs) |
| R3 | Beckmann et al., Semantic Integration of BPMN Models and FHIR Data | 2023 | Journal article | 14 BPMN elements → `PlanDefinition` fields; `DataStoreReference` properties → `DataRequirement.codeFilter` | B→F and F→B ("loss-free") | Camunda Modeler, Camunda model API, HAPI FHIR 6.2.1, FHIR-PYrate, bpmnlint | Research prototype, one SOP section, 51 patients | Full text |
| R4 | Beckmann et al., Guideline-Based Context-Sensitive Decision Modeling | 2022 | Conference paper | BPMN decision points annotated with FHIR resources that carry patient context | B+F (annotation) | Camunda Modeler | Concept, expert-validated model | Abstract |
| R5 | Beckmann et al., Real-World FHIR Data Combined with Context-Sensitive Decision Modeling | 2024 | Journal article | 27 BPMN decision points bound to FHIR queries (Patient, Condition, Observation) | B+F | Camunda engine, HAPI FHIR, FHIR-PYrate | Retrospective simulation, 67 patients | Full text |
| R6 | HL7 Clinical Practice Guidelines IG (CPG-on-FHIR) v2.0.0, "Mapping and Other Formalisms" | 2024 (STU2) | HL7 implementation guide | Workflow patterns: sequence, parallel split, exclusive split, timed start ↔ `PlanDefinition` | F→B described; ATL transformation | ATL (described, not shipped) | STU; BPMN section partly placeholder | Full text |
| R7 | WHO SMART Guidelines Starter Kit v2.0.0, L3 processes; SMART Base `BusinessProcessWorkflow` | 2024 / 2026 | WHO implementation guidance | L2 business process (BPMN) → L3 `PlanDefinition` of type `workflow-definition`; activity → `action`; flow → `relatedAction` | B→F (manual authoring) | None stated | Published guidance, FHIR R5 (starter kit), R4 (SMART Base) | Full text |
| R8 | Hund et al., HiGHmed Data Sharing Framework | 2021 | Conference paper | BPMN 2.0 processes executed across organizations; FHIR R4 as data and messaging model | B+F | Distributed BPMN engine + FHIR server; Apache-2.0 | Production roll-out, 8 university hospitals | Abstract |
| R9 | Hund et al., Interoperability Is a Process – The Data Sharing Framework | 2024 (MEDINFO 2023) | Conference paper | Same; process ↔ `ActivityDefinition`, message ↔ `Task` | B+F | As R8 | Production, 38 organizations, 3 consortia | Abstract |
| R10 | DSF developer documentation (dsf.dev) | ongoing | Technical documentation | One `ActivityDefinition` (`kind` = `Task`) per BPMN process; BPMN message event name ↔ `Task.input` `message-name`; field injections `profile`, `messageName`, `instantiatesCanonical` | B+F | DSF process plugin API v1/v2 | Production | Full text (3 pages) |
| R11 | Kober, Robaldo, Paschke, BPMN for medical guidelines with FHIR-RDF | 2023 | Workshop paper | BPMN tasks bound to Java delegates that query `Observation` (LOINC-coded) via SPARQL on FHIR-RDF and write `Observation` / `MedicationAdministration` | B+F | Camunda, RDF triplestore, SPARQL; code on GitHub | Prototype, synthetic data for 25 patients | Full text |
| R12 | Bergamini, Gallo, Micucci, Smart Health Workflows | 2025 | Conference short paper | `PlanDefinition`/`ActivityDefinition` → BPMN via the BBO ontology; `CarePlan` (Request) and Event resources ↔ process instance | F→B plus run time | Business process engine, FHIR Subscription | Early concept | Full text |
| R13 | Philips Labs, workflow-capability | undated | Open-source prototype | BPMN/DMN protocols run in Camunda against a HAPI FHIR store | B+F | Camunda, HAPI FHIR, Flask, Node.js; MIT | Prototype | README only |
| R14 | FHIR chat thread "FHIR Integration with BPM Engine" | 2017 | Community discussion | `PlanDefinition` ↔ process, action/`ActivityDefinition` ↔ task, `relatedAction` ↔ sequence flow, running user task ↔ `Task` | Both | Camunda in a FHIR server, ATL; Activiti with Apache Camel and HAPI | Experience reports | Full text |

### 2.2 Context: BPM+ Health, clinical BPMN extensions, terminology, alternatives, process mining, mapping formalisms

| # | Reference | Year | Type | Relevance | FHIR mapping | Read |
|---|---|---|---|---|---|---|
| R15 | Lario et al., Utilization of BPM+ Health for the Representation of Clinical Knowledge | 2020 | Conference paper (AMIA) | BPMN/DMN/CMMN for a guideline, terms bound to SNOMED CT, LOINC, RxNorm; BPM+ lacks a standard binding of clinical terms to model elements | — (FHIR named only as a neighbouring language) | Full text |
| R16 | Lario et al., The BPM+ Health Consortium | 2024 | Journal article (JAMIA) | Five new OMG languages, including Shared Data Model and Notation and Knowledge Package | — in abstract | Abstract |
| R17 | Sooter et al., Modeling a Clinical Pathway for Contraception | 2019 | Journal article | BPMN + DMN pathway; terminology binding and data elements were the main challenge | — | Abstract |
| R18 | Chae et al., Converting Clinical Pathways to BPM+ Standards | 2020 | Conference paper | Procedure for converting a guideline to BPMN/CMMN/DMN | — | Abstract |
| R19 | OMG Healthcare Domain Taskforce, Field Guide to Shareable Clinical Pathways v2.0 | 2019/2020 | Grey literature | Modeling conventions for BPMN/CMMN/DMN in healthcare | — | Existence confirmed, not read in full |
| R20 | HL7, "HL7 International Launches BPM Community of Practice" | 2025 | Announcement | BPM+ work now has an HL7 home, positioned to contribute to FHIR-based implementation | Intent only | Full text |
| R21 | Braun et al., BPMN4CP | 2014 | Conference paper | BPMN extension for clinical pathways built with the BPMN extension mechanism | — | Metadata |
| R22 | Braun et al., BPMN4CP Revised | 2016 | Conference paper | Revised multi-perspective extension | — | Metadata |
| R23 | Pufahl et al., BPMN in healthcare: Challenges and best practices | 2022 | Journal article | Healthcare modeling challenges and reusable BPMN fragments | — | Abstract |
| R24 | Iglesias, Juarez, Campos, BPMN and openEHR Task Planning | 2022 | Journal article | BPMN lacks temporal semantics, data integration and resource modeling for clinical pathways | — | Full text (first 100k characters) |
| R25 | Ingvar et al., Annotation of Health Care Pathways | 2021 | Journal article | Information model for annotating actions in pathways so one plan definition serves care and research | Plan-definition level | Abstract |
| R26 | Bayo-Montón et al., Structural and Semantic Enrichment of Models | 2025 | Conference paper | SNOMED CT bindings on process model nodes | — | Metadata |
| R27 | Helm et al., Process Mining on FHIR | 2021 (ICPM 2020 workshops) | Conference paper | FHIR `AuditEvent` → event log | F→log | Metadata |
| R28 | Pointner et al., Multi-Perspective Process Mining Interfaces for HL7 AuditEvent Repositories | 2023 | Conference paper | FHIR `AuditEvent` → XES and OCEL | F→log | Abstract |
| R29 | Heidemeyer et al., Pipeline for the MII Core Data Set for Process Mining | 2024 | Conference paper | FHIR queries on MII core data set → event logs | F→log | Abstract |
| R30 | Strasberg et al., Contemporary CDS standards using HL7 FHIR | 2021 | Journal article | Overview of CQL, CDS Hooks, `PlanDefinition`, Clinical Reasoning | Standards overview | Metadata |
| R31 | Hoang et al., Data-Driven Guideline Adherence: Scoping Review | 2026 | Journal article | Of 24 studies, 6 formalized best practice in BPMN, 4 in FHIR, 4 hybrid | Overview | Search excerpt |
| R32 | Bossenko et al., Interoperability of health data using FHIR Mapping Language | 2024 | Journal article | FML needs visual tooling to be usable by domain experts | FML | Abstract |
| R33 | Kruse et al., FML2Mirth | 2024 | Journal article | StructureMap/FML executed via generated Mirth channels; implementation shortcomings remain | FML | Abstract |
| R34 | HL7 FHIR specification: Workflow module (R4); `PlanDefinition` (R4B, R5) | 2019–2023 | Standard | Definition/Request/Event patterns; version differences | Normative basis | Full text (partial for long pages) |

---

## 3. Per-contribution summaries

### R1 — Helm et al. 2022, FHIR2BPMN

Helm and colleagues argue that BPMN and FHIR are complementary: BPMN offers visualization and execution tooling but no lifecycle management and only generic activities, while FHIR offers a clinical information model, versioning and provenance but no visualization or execution semantics. They treat both a BPMN model and a `PlanDefinition` as graphs and transform through an interim graph structure using their Graph Transformation Framework. Six core concepts are covered: sequence flow, exclusive split, parallel split, data flow, triggers and actors. The paper itself only details sequence flow (`relatedAction` with `before-start` ↔ `sequenceFlow`). Validation used the Austrian federal guideline for preoperative diagnostics: a hand-written `PlanDefinition` was transformed to BPMN and reviewed by domain experts, who found the general flow correct. Three shortcomings are reported: no formalization of decision logic at XOR gateways, swimlanes were not used, and loops are impossible because `PlanDefinition` actions are hierarchical. The authors propose DMN for decisions and either flattening the hierarchy or adding a referencing mechanism for loops, to be discussed with the FHIR Workflow project.

### R2 — MSBPMN documentation and software

The MSBPMN documentation specifies the rules behind R1 in more detail, and only for the direction `PlanDefinition` → BPMN. Every action becomes a `userTask`. A gateway is a parent action with `groupingBehavior` = `logical-group` and `selectionBehavior` = `exactly-one`/`at-most-one` (XOR) or `all` (AND); child actions point back to the group with `before-end`, and a join gateway is generated implicitly. Conditions are only read inside an XOR group. A `named-event` trigger becomes an intermediate catch event with a conditional event definition; `periodic` is named for timers. Actors and `action.participant` become lanes, keyed by the first coding of the participant role, and nested actions inherit the lane of their parent. Data flow uses custom `input`/`output` elements with `relatedRequirement`, and the documentation states that standard FHIR validation fails on these. The project describes its input as an "adapted" `PlanDefinition`. BPMN ids are prefixed with `id_` because BPMN ids must start with a letter.

### R3 — Beckmann et al. 2023, Semantic Integration of BPMN Models and FHIR Data

This is the most complete published BPMN → FHIR mapping. A table maps 14 BPMN elements to `PlanDefinition` fields: task → `action`; user and service task → `action.description` with the literal task type; parallel and exclusive gateway → `action.selectionBehavior` `all` / `exactly-one`; sequence flow → `action.relatedAction`; text annotation → `action.relatedArtifact`; `DataStoreReference` → `action.input.requirement` / `action.output.requirement`; and a name/value property pair on the data store → `DataRequirement.codeFilter.path` / `.searchParam`. Start and end events are implicit (an action nothing refers to, an action with no related action). Patient data is integrated by writing a FHIR path into the property name and the retrieved patient value into the property value at the decision point. The generated `PlanDefinition` is serialized as XML and syntax-checked with HAPI's validate operation. Stated limitations: merge gateways have no FHIR counterpart, original ids of sequence flows and data associations are lost, diagram interchange is not transformed, and only basic control-flow patterns are covered. The work targets FHIR R4; lanes, participants and timer events are not addressed.

### R4 and R5 — Beckmann et al. 2022 and 2024

The 2022 paper introduces the idea that R3 formalizes: a hospital SOP for melanoma is modeled in BPMN, and each decision point is "edited with FHIR resources" that describe the patient data needed there. The 2024 paper evaluates the approach by simulation: 27 decision points are bound to FHIR queries over `Patient`, `Condition` and `Observation`, and the model is executed in Camunda for 67 patients. Data completeness at three reviewed decision points ranged from 84.6% to 100%. Twelve patients left the modeled section early because their treatment was too individualized. The authors report substantial manual effort for data preparation and modeling. Together the three papers show that element-level FHIR annotation of BPMN is useful in practice, and that it was done without a dedicated, reusable extension schema.

### R6 — HL7 Clinical Practice Guidelines IG v2.0.0

The CPG IG (STU2, FHIR 4.0.1) contains the only HL7-published BPMN ↔ `PlanDefinition` correspondence. It is organized by workflow patterns and credits the University of Applied Sciences Upper Austria and CGM Clinical Austria, the same group as R1. Four patterns are shown: sequence (`relatedAction` `before-start`), parallel split (`groupingBehavior` `logical-group`, `selectionBehavior` `all`, implicit merge), exclusive split (`selectionBehavior` `exactly-one`, `condition` of kind `applicability` per branch) and timed start (`trigger` of type `periodic` with `timingTiming` ↔ `timerEventDefinition`). The IG states that `PlanDefinition` has no dedicated start or end action, so these BPMN elements are created implicitly. It proposes the Atlas Transformation Language with control-flow and data-flow patterns as metamodel, but gives no data-flow mappings. It also places BPMN, CMMN and DMN on three guideline layers (pathway, strategy, recommendation) and calls that correspondence "a rough equivalence". The section still contains a TODO placeholder and placeholder condition expressions.

### R7 — WHO SMART Guidelines

The SMART Guidelines Starter Kit (v2.0.0, FHIR R5) tells authors to create one `PlanDefinition` of type `workflow-definition` per L2 business process, with one `action` per activity (title, description, participant) and flow expressed by `relatedAction`, favouring `before-start` and stating each relationship in one direction only. It gives no BPMN element mapping of its own and refers to the CPG IG (R6). The newer SMART Base IG (v1.0.0, FHIR 4.0.1) defines a `BusinessProcessWorkflow` logical model whose `source` element is a link to a BPMN file and whose `task` entries carry only identifier, name and description. BPMN is therefore referenced as an artifact, not decomposed into FHIR.

### R8, R9, R10 — Data Sharing Framework (DSF / HiGHmed)

The DSF is the most mature combination of BPMN and FHIR found. It is a distributed business process engine that executes BPMN 2.0 processes while exchanging data as FHIR R4 resources, released under Apache-2.0. Deployment grew from eight university hospitals (2021) to 38 organizations in three German research consortia (MEDINFO 2023 paper). The DSF does not transform BPMN into `PlanDefinition`. Each BPMN process is described by one `ActivityDefinition` with `kind` = `Task`, carrying an authorization extension that lists, per message, the `message-name`, the `Task` profile, and permitted requesters and recipients. BPMN messaging is implemented as FHIR `Task` resources: sending a message is an HTTP POST of a `Task`, built from the field injections `profile`, `messageName` and `instantiatesCanonical` on the BPMN message element. `Task` input parameters include `message-name`, `business-key` and `correlation-key`. The link between BPMN and FHIR is therefore a naming and canonical-URL convention, held in engine-specific field injections.

### R11 — Kober, Robaldo, Paschke 2023

The authors model an asthma guideline in BPMN and execute it in Camunda. Tasks are bound to Java classes that fetch patient `Observation` resources from distributed FHIR stores, convert them to FHIR-RDF and answer gateway conditions with SPARQL queries keyed by LOINC code. New `Observation` and `MedicationAdministration` resources are written back as FHIR JSON. The contribution is a separation of concerns: the BPMN model states which information a decision needs, technical classes resolve it. The paper observes that in earlier BPMN work, including Beckmann et al., patient data integration is proprietary or unaddressed and the link to medical ontologies is missing. Imprecisely defined XOR gateways caused run-time exceptions. The guideline used sequence, exclusive choice, simple merge and arbitrary cycles, which a `PlanDefinition` hierarchy cannot all express.

### R12 — Bergamini, Gallo, Micucci 2025

This short paper criticizes R1 and R3 for stopping at process definition. It separates definition mapping from instance mapping, following the FHIR Workflow patterns. Definition resources (`PlanDefinition`, `ActivityDefinition`) are mapped to BPMN elements through the BPMN-based ontology BBO, where each ontology element carries rules the mapping must satisfy. At instance level a `CarePlan` acts as the Request resource for a plan assigned to a patient, outcomes are recorded as Event resources, and a mapping is kept between BPMN process definition, `PlanDefinition` and `CarePlan`. A FHIR Subscription triggers BPMN generation when a clinician creates a plan. The authors list open issues: completeness of the mapping, validation of generated models, and fault handling. No mapping table is published.

### R14 — FHIR community discussion 2017

In a thread on the FHIR implementers stream, Bryn Rhodes describes `PlanDefinition` as a way to exchange workflow descriptions that could be turned into BPMN, and Lloyd McKenzie notes that a BPM engine can be used with FHIR but is not required. Oliver Krauss reports a design in which a Camunda engine runs inside a FHIR server, a `PlanDefinition` corresponds to a process, an action definition to a task, related actions to sequence flow, and each running user task becomes a FHIR `Task`. He used ATL for the mapping and remarks that `StructureMap` might replace it. Kevin Mayfield reports the opposite integration: Activiti with Apache Camel and HAPI, turning BPMN tasks into FHIR resources. This thread is the earliest evidence found for the `PlanDefinition` ↔ process correspondence and the origin of the line R1, R2, R6.

### R15, R16 — BPM+ Health (Lario et al. 2020, 2024)

The 2020 AMIA paper translates an obstetric influenza guideline into one BPMN process model, four CMMN case models and four DMN decision models, with knowledge constituents bound to SNOMED CT, LOINC and RxNorm. The exercise exposed omissions and ambiguities in the guideline. The authors identify limits that matter here: BPM+ has no standard way to bind clinical terms to model elements at the metamodel level, the three languages do not share a data model, and complex orders such as medication dosing are hard to express. FHIR is mentioned only as one of several neighbouring knowledge languages. The 2024 JAMIA paper reports five new OMG languages that respond to these gaps, including Shared Data Model and Notation and Knowledge Package Model and Notation. In 2025 HL7 launched a BPM Community of Practice (R20) that builds on BPM+ and is positioned to contribute to FHIR-based implementation efforts; no deliverables are named yet.

### R17 — Sooter et al. 2019

The CDC medical eligibility criteria for contraception were modeled with BPMN and DMN, with decisions externalized into DMN. The abstract states that challenges in terminology bindings were identified and categorized, and that integrating clearly defined data elements was the biggest challenge. The paper supports the claim that the data and terminology side of a clinical BPMN model needs first-class tooling, which a generic modeler does not give.

### R21, R22 — BPMN4CP (Braun et al. 2014, 2016)

BPMN4CP extends BPMN with clinical pathway concepts, such as evidence indicators, by following a methodical extension procedure based on BPMN's own extension mechanism, after a domain analysis and an equivalence check between domain concepts and existing BPMN concepts. The 2016 revision adds further modeling perspectives. BPMN4CP has no FHIR mapping. Its relevance is methodical: it is the reference example of a healthcare BPMN extension that stays within the BPMN metamodel instead of redefining BPMN elements. Only bibliographic data was verified here; content is taken from search excerpts.

### R24 — Iglesias, Juarez, Campos 2022

The authors model a catheter-related bloodstream infection pathway in BPMN and in openEHR Task Planning. They find BPMN readable and mature but not oriented toward complex clinical processes: it has no built-in temporal semantics (task duration, relative constraints, delays between loop iterations), no native data integration, minimal resource modeling and limited run-time overrides. Task Planning covers several of these natively. FHIR is not part of the comparison in the portion read. The paper is a caution about how much clinical semantics a plain BPMN model holds and can therefore pass to a FHIR export.

### R27, R28, R29 — FHIR-based process mining

These works go from FHIR data to process models. Helm et al. map standards-based audit trails (FHIR `AuditEvent`) to event logs; Pointner et al. extend this to XES and OCEL; Heidemeyer et al. derive event logs from the German MII core data set through FHIR queries that run at any data integration centre. None of them maps discovered models back to BPMN elements annotated with FHIR types. They matter for one reason: if BPMN elements declare which FHIR Event resource they produce, conformance checking between a modeled pathway and FHIR-derived logs becomes possible. Helm et al. 2022 name this as their intended next step.

### R32, R33 — FHIR Mapping Language in practice

Bossenko et al. built reusable visual components to author FML rules for CDA → FHIR in Estonia, because raw FML is hard for domain experts. Kruse et al. generate Mirth Connect channels from `StructureMap` resources and report that the mapping language still has implementation-related shortcomings. Both use FML for instance-data transformation between structures described by `StructureDefinition`. No work was found that uses `StructureMap` or FML to express a BPMN → FHIR mapping; the only mention is Krauss's 2017 remark (R14) that `StructureMap` might replace ATL.

---

## 4. Synthesis

### 4.1 Recurring correspondences

| BPMN construct | FHIR target | Supported by | Agreement |
|---|---|---|---|
| Process | `PlanDefinition` (type `workflow-definition` in R7) | R1, R2, R3, R6, R7, R12, R14 | Strong for definition-level export |
| Process (executable, deployed) | `ActivityDefinition` with `kind` = `Task` | R10 | DSF only; a different purpose (process registry and authorization) |
| Task / activity | `PlanDefinition.action` | R1, R2, R3, R6, R7 | Strong |
| Task type (user, service) | `userTask` always (R2); literal string in `action.description` (R3) | R2, R3 | Disagreement; neither is a typed mapping |
| Task → single activity definition | `ActivityDefinition` via the action's definition | R12, R14, FHIR Workflow module (R34) | Named, never specified in detail |
| Running task instance | `Task` | R10, R14 | Run time only |
| Plan assigned to a patient | `CarePlan` | R12 | Single source |
| Sequence flow | `action.relatedAction` | R1, R2, R3, R6, R7 | Strong on the element; `before-start` in R1, R2, R6, R7; R3's example shows `before` |
| Exclusive gateway | `selectionBehavior` = `exactly-one` (also `at-most-one` in R2) | R1, R2, R3, R6 | Strong on the value; structure differs (4.2) |
| Parallel gateway | `selectionBehavior` = `all` | R1, R2, R3, R6 | Strong on the value |
| Branch condition | `action.condition` kind `applicability` | R2, R6 | Agreement; expressions are placeholders |
| Join / merge gateway | Implicit, generated | R2, R6; R3 reports information loss | Known gap |
| Start / end event | Implicit (first action, action without successor) | R3, R6 | Agreement |
| Timer start event | `action.trigger` type `periodic` with timing | R2, R6 | Agreement, thinly specified |
| Conditional intermediate event | `action.trigger` type `named-event` | R2 | Single source |
| Message event / send task | `Task` resource (name in `Task.input`) | R10 | DSF only, run time |
| Lane | `action.participant` (plus `PlanDefinition.actor`) | R2; R7 (participant by persona) | Partial; R1 lists it as a shortcoming, R3 omits it |
| Data object / data store | `action.input` / `action.output` as `DataRequirement` | R3 (standard elements), R2 (custom elements) | Disagreement on representation |
| Data element detail | `DataRequirement.codeFilter` | R3 | Single source |
| Text annotation | `action.relatedArtifact` | R3 | Single source |
| Sub-process | Nested `action` | R2, R3 | Agreement |
| Whole BPMN file | Link from a FHIR logical model | R7 | Reference, not mapping |

### 4.2 Where authors disagree

1. **What a process maps to.** The transformation line maps a process to `PlanDefinition`. The DSF maps it to `ActivityDefinition`, because it needs a registry entry and authorization rules for an executable process, not a description of its steps. Bergamini et al. add `CarePlan` for the instance. These are answers to different questions, at different levels of the Definition/Request/Event patterns.
2. **Gateway structure.** MSBPMN and the CPG IG nest branch actions under a group action and connect them with `before-end`. Beckmann et al. keep the gateway as an action of its own with `selectionBehavior` and connect it by `relatedAction`. The first form is closer to how `PlanDefinition` is meant to be used; the second keeps a one-to-one element correspondence and is what makes their reverse transformation possible.
3. **Data flow.** MSBPMN invents `input`/`output` elements with `relatedRequirement` that fail FHIR validation. Beckmann et al. use `DataRequirement` with `codeFilter`. Their table writes `action.input.requirement`, which is the R5 structure, while the paper states R4; in R4 and R4B `action.input` is itself a `DataRequirement`.
4. **Lossless or not.** Beckmann et al. call their transformation loss-free yet list lost ids, lost diagram interchange and merge ambiguity. Helm et al. and the CPG IG treat the transformation as partial.
5. **Direction of authoring.** Helm et al., the CPG IG and Bergamini et al. author in FHIR and generate BPMN. Beckmann et al., WHO SMART Guidelines and the BPM+ community author in BPMN. For a bpmn.io extension only the second matters.
6. **Where the binding lives.** Engine-specific field injections (DSF), generic name/value properties (Beckmann), Java delegates (Kober), an external ontology (Bergamini). None uses a dedicated extension namespace with a schema.

### 4.3 Known gaps and limitations

- **Loops and arbitrary cycles** cannot be expressed in the `PlanDefinition` action hierarchy (R1). Real guidelines need them (R11).
- **Merges and joins** have no FHIR counterpart; sequential merges lose information (R3).
- **Decision logic** is not formalized. Conditions are placeholders (R6) or absent (R1). DMN and CQL are proposed, not integrated.
- **Inclusive and event-based gateways, boundary events, compensation, multi-instance, message flows and pools** are not covered by any surveyed mapping.
- **Lanes and participants** are covered by one implementation with a non-standard R4 structure (R2).
- **Only the Definition level is transformed.** Request and Event resources appear only in run-time integrations (R10, R12).
- **Only FHIR R4** is targeted by all transformation work. No work discusses R4B, R5 or profiles from implementation guides as mapping targets.
- **No element-level typing.** No surveyed work lets a modeler state "this task yields an `Observation` conforming to profile X" in a reusable schema.
- **Terminology binding** is acknowledged as essential (R11, R15, R17) but not standardized for BPMN models (R15).
- **Evaluation is thin.** One guideline (R1), one SOP section (R3), synthetic data (R11), no evaluation (R12).
- **Validation.** Where reported, generated FHIR was only syntax-checked (R1, R3); one implementation knowingly produces invalid FHIR (R2).

---

## 5. Conclusions for our implementation

Each recommendation names the works it rests on. Where a recommendation goes beyond what the literature shows, it is marked as **extrapolation**.

### Annotation model

1. **Define a dedicated, schema-backed annotation element in an own namespace** under `bpmn:extensionElements`, with typed fields instead of free name/value pairs: FHIR resource type, optional canonical profile URL with version, source package id and version, and FHIR version. Generic properties (R3), engine field injections (R10) and code-level bindings (R11) are the three alternatives in the literature, and none is portable or validatable. BPMN4CP (R21, R22) is the precedent for staying inside the BPMN extension mechanism.
2. **Keep the annotation declarative and independent of any export.** The annotation states a mapping target; the export is one consumer. The literature couples the two, which is why bindings are lost on round trips (R3). A diagram with annotations must remain plain, valid BPMN for any other tool.
3. **Never store patient data or patient-specific values in the model.** Beckmann et al. write retrieved patient values into BPMN properties (R3); that mixes definition and instance, which Bergamini et al. (R12) and the FHIR Workflow module (R34) keep apart.
4. **Record the workflow pattern of the target (Definition, Request, Event) with each annotation, derived from the resource type and not entered by hand.** The FHIR Workflow module assigns every relevant resource to a pattern (R34), and the two research lines differ exactly along this axis (4.2, point 1). This also gives the properties panel its grouping and filter criterion.
5. **Let one element carry several annotations with a stated role** (for example: consumes, produces, is defined by). Tasks in the surveyed models both read and write FHIR data (R3 input and output requirements; R11 reads `Observation`, writes `MedicationAdministration`). **Extrapolation** for the exact role vocabulary.
6. **Make annotations composable with the terminology extension.** A resource type alone is too coarse: Kober et al. select `Observation` by LOINC code (R11), Beckmann et al. by `codeFilter` (R3), and BPM+ lacks a standard term binding (R15, R17). A coding from the sibling extension on the same element should refine the FHIR target, for example an `Observation` of a given LOINC code or a `DocumentReference` of a given type.

### Export

7. **Export at Definition level by default: one `PlanDefinition` per process, type `workflow-definition`, one `action` per flow node.** This is the only correspondence with broad agreement (R1, R2, R3, R6, R7) and it matches WHO authoring guidance (R7).
8. **Translate annotations by pattern.** **Extrapolation**, built from R3 and R34:
   - Definition-pattern target (`ActivityDefinition`, `Questionnaire`, `PlanDefinition`): reference it from the action's definition.
   - Request-pattern target (`ServiceRequest`, `MedicationRequest`, `Task`, …): generate an `ActivityDefinition` whose `kind` is that resource type and reference it from the action.
   - Event-pattern target (`Observation`, `Procedure`, `DocumentReference`, …): express it as an `action.input` or `action.output` `DataRequirement` with `type`, `profile` and, when a terminology coding is present, a `codeFilter`. This follows Beckmann et al. (R3) but with typed data.
9. **Use the consensus control-flow encoding and nothing more**: sequence flow → `relatedAction` `before-start`, stated in one direction (R1, R6, R7); XOR → group with `selectionBehavior` `exactly-one` and `condition` of kind `applicability` per branch; AND → `selectionBehavior` `all` (R2, R6); start and end events implicit (R3, R6); timer start → `trigger` with timing (R2, R6); lanes → `action.participant` (R2, R7).
10. **Report every construct the export cannot represent; never drop it silently.** Loops, merges with lost order, inclusive and event-based gateways, boundary events and message flows are known gaps (R1, R3, 4.3). A machine-readable list of warnings is more useful than an optimistic "loss-free" label (4.2, point 4).
11. **Copy condition expressions through unchanged and label their language; do not interpret them.** Decision logic is unsolved in every surveyed work (R1, R6). DMN and CQL integration is out of scope.
12. **Keep BPMN element ids traceable in the export.** Beckmann et al. lose ids (R3); MSBPMN needs an `id_` prefix in the other direction (R2). `relatedAction.actionId` is of FHIR type `id`, which does not allow the underscore that bpmn-js puts in generated ids, so ids need a deterministic rewrite and the original id should be kept in an extension. **Extrapolation**; confirm against the FHIR validator.
13. **Exclude generated visual comments from the export.** Beckmann et al. map BPMN text annotations to `action.relatedArtifact` (R3). Text annotations that the extension generates to make mappings visible must be marked as generated so they are not exported as content and can be removed completely.
14. **Emit only valid FHIR and validate it in CI.** MSBPMN's adapted `PlanDefinition` fails validation (R2); R1 and R3 only syntax-check. The repository should validate export fixtures with the official FHIR validator for each supported version.

### FHIR versions

15. **Default to R4.** Every transformation work and the DSF use R4 (R1, R3, R6, R8–R10); the CPG IG is on 4.0.1 (R6).
16. **Isolate version differences in the `PlanDefinition` writer.** Confirmed differences relevant to the mapping (R34): in R4 and R4B `action.input`/`output` are `DataRequirement` and the related action is identified by `actionId`, with no `PlanDefinition.actor`; in R5 `input`/`output` are backbone elements with `requirement`, the identifier is `targetId`, and `actor` plus `participant.actorId` exist. R4B equals R4 for these elements. Lanes therefore map cleanly only in R5.
17. **For R4, represent R5-only concepts with HL7's cross-version (backport) extensions, not custom elements.** MSBPMN's custom actor and data-flow elements are the negative example (R2). **Extrapolation** on the mechanism; the availability of each specific cross-version extension must be checked.
18. **Pin package and version in every annotation** so that a diagram stays interpretable when the configured default changes. No surveyed work handles profiles or multiple versions (4.3); this is new ground, so the stored data should be explicit.

### What not to attempt

19. **No bidirectional or "lossless" BPMN ↔ `PlanDefinition` round trip.** The two published attempts cover only basic patterns and still lose information (R1, R3).
20. **No execution semantics and no generation of Request or Event instances for real patients.** That is the territory of engines such as the DSF (R8–R10) and of run-time architectures (R11, R12). Example or skeleton instances for documentation are a different, optional feature.
21. **No `StructureMap` / FHIR Mapping Language as the primary storage or export mechanism in the first releases.** FML transforms instance data between structures defined by `StructureDefinition`; using it here would require a logical model of BPMN and a mapping engine, tooling is still immature (R32, R33), and no prior work uses it for BPMN (R14 only speculates). A `ConceptMap` that lists BPMN element type → FHIR resource type correspondences is cheap and can be offered as an optional, experimental export. **Extrapolation.**
22. **No attempt to encode clinical semantics that BPMN lacks** (temporal constraints between tasks, resource state, overrides; R24). The extension annotates; it does not turn BPMN into a guideline language.

### Positioning and follow-up

23. **State the gap in the documentation**: prior work transforms whole models or binds data in engine- or tool-specific ways; this extension adds reusable, typed, element-level FHIR targets. Use the vocabulary of the FHIR Workflow module (R34) and the CPG IG (R6) so the mapping tables are comparable with section 4.1.
24. **Choose default annotatable elements from section 4.1**: process, tasks of all types, sub-processes and call activities, start/intermediate/end events, data objects and data store references, lanes and participants.
25. **Follow the HL7 BPM Community of Practice** (R20). It is the venue where a standard BPMN–FHIR binding would be defined, and the CPG IG section is unfinished (R6).
26. **Keep process mining in view as a later use case.** Annotated Event-pattern targets would allow conformance checking against FHIR-derived event logs (R27–R29), which Helm et al. name as their goal (R1).

---

## 6. References (verified)

Verified references: **38** (R1–R34, with R10 and R34 each comprising several pages of one source, plus R35–R38 below, which are cited by the surveyed works and were verified by metadata only).

**R1.** Helm E, Pointner A, Krauss O, Schuler A, Traxler B, Arthofer K, Halmerbauer G. FHIR2BPMN: Delivering Actionable Knowledge by Transforming Between Clinical Pathways and Executable Models. *Studies in Health Technology and Informatics* 292 (Healthcare of the Future 2022):9–14. 2022. doi:[10.3233/SHTI220311](https://doi.org/10.3233/SHTI220311). Full text read in the proceedings PDF: <https://healthcareofthefuture.ch/wp-content/uploads/2022/05/Proceedings_HOF_2022.pdf>

**R2.** Pointner A, Helm E, Krauss O, Aldea P. MSBPMN: Model and Standards-Based Process-simulation in MediciNe. Software, 2021. Repository: <https://github.com/FHOOEAIST/MSBPMN>. Transformation documentation: <https://aist.fh-hagenberg.at/MSBPMN/transformation.html>. Zenodo doi:10.5281/zenodo.4590013 as cited in R1 (the DOI resolves to a Zenodo record; the record page refused automated access, so authors and year are taken from R1's reference list).

**R3.** Beckmann CL, Keuchel D, Soleman WOIA, Nürnberg S, Böckmann B. Semantic Integration of BPMN Models and FHIR Data to Enable Personalized Decision Support for Malignant Melanoma. *Information* 14(12):649. 2023. doi:[10.3390/info14120649](https://doi.org/10.3390/info14120649)

**R4.** Beckmann CL, Lodde G, Livingstone E, Schadendorf D, Böckmann B. Guideline-Based Context-Sensitive Decision Modeling for Melanoma Patients. *Studies in Health Technology and Informatics* 296:50–57. 2022. doi:[10.3233/SHTI220803](https://doi.org/10.3233/SHTI220803). PMID 36073488.

**R5.** Beckmann CL, Lodde G, Swoboda J, Livingstone E, Böckmann B. Use of Real-World FHIR Data Combined with Context-Sensitive Decision Modeling to Guide Sentinel Biopsy in Melanoma. *Journal of Clinical Medicine* 13(11):3353. 2024. doi:[10.3390/jcm13113353](https://doi.org/10.3390/jcm13113353)

**R6.** HL7 International, Clinical Decision Support Work Group. Clinical Practice Guidelines Implementation Guide (CPG-on-FHIR), v2.0.0 STU2, section "Mapping and Other Formalisms". <https://hl7.org/fhir/uv/cpg/documentation-methodology.html> (continuous build, 3.0.0-ballot: <https://build.fhir.org/ig/HL7/cqf-recommendations/documentation-methodology.html>)

**R7.** World Health Organization. SMART Guidelines Starter Kit v2.0.0, "L3 Processes". <https://smart.who.int/ig-starter-kit/l3_processes.html>. And: WHO SMART Base v1.0.0, logical model `BusinessProcessWorkflow`. <https://smart.who.int/base/StructureDefinition-BusinessProcessWorkflow-definitions.html>

**R8.** Hund H, Wettstein R, Heidt CM, Fegeler C. Executing Distributed Healthcare and Research Processes – The HiGHmed Data Sharing Framework. *Studies in Health Technology and Informatics* 278:126–133. 2021. doi:[10.3233/SHTI210060](https://doi.org/10.3233/SHTI210060). PMID 34042885.

**R9.** Hund H, Wettstein R, Kurscheidt M, Schweizer ST, Zilske C, Fegeler C. Interoperability Is a Process – The Data Sharing Framework. *Studies in Health Technology and Informatics* 310 (MEDINFO 2023):28–32. 2024. doi:[10.3233/SHTI230921](https://doi.org/10.3233/SHTI230921). PMID 38269759.

**R10.** Data Sharing Framework developer documentation. "Creating ActivityDefinitions" <https://dsf.dev/process-development/api-v1/guides/creating-activity-definitions.html>; "Messaging" <https://dsf.dev/process-development/api-v2/dsf/messaging.html>; Task guide <https://dsf.dev/process-development/api-v2/fhir/task.html>. Source: <https://github.com/datasharingframework/dsf>

**R11.** Kober G, Robaldo L, Paschke A. Using BPMN for medical guidelines that integrate with FHIR-RDF. In: SWAT4HCLS 2023, 14th International Conference on Semantic Web Applications and Tools for Health Care and Life Sciences. *CEUR Workshop Proceedings* vol. 3415. 2023. <https://ceur-ws.org/Vol-3415/paper-1.pdf>. Code: <https://github.com/gkober/MedicalGuidelineCamunda>

**R12.** Bergamini F, Gallo GD, Micucci D. Smart Health Workflows: Integrating FHIR Standard with BPMN Process Models. Italian Conference on ICT for Smart Cities and Communities (I-CiTies 2025). 2025. <https://icities25.unicas.it/papers/27.pdf>; repository record <https://boa.unimib.it/handle/10281/562184>

**R13.** Philips Labs. workflow-capability. Open-source prototype, MIT license. <https://github.com/philips-labs/workflow-capability>

**R14.** FHIR chat archive, stream "implementers", topic "FHIR Integration with BPM Engine", February 2017. <https://chat-archive.fhir.org/stream/179166-implementers/topic/FHIR.20Integration.20with.20BPM.20Engine.html>

**R15.** Lario R, Hasley S, White SA, Eilbeck K, Soley R, Huff S, Kawamoto K. Utilization of BPM+ Health for the Representation of Clinical Knowledge: A Framework for the Expression and Assessment of Clinical Practice Guidelines (CPG) Utilizing Existing and Emerging Object Management Group (OMG) Standards. *AMIA Annual Symposium Proceedings* 2020:687–696. Published 2021. PMID 33936443. <https://pmc.ncbi.nlm.nih.gov/articles/PMC8075494/>

**R16.** Lario R, Soley R, White S, Butler J, Del Fiol G, Eilbeck K, Huff S, Kawamoto K. The Business Process Management for Healthcare (BPM+ Health) Consortium: motivation, methodology, and deliverables for enabling clinical knowledge interoperability (CKI). *Journal of the American Medical Informatics Association* 31(4):797–808. 2024. doi:[10.1093/jamia/ocad242](https://doi.org/10.1093/jamia/ocad242). PMID 38237123.

**R17.** Sooter LJ, Hasley S, Lario R, Rubin KS, Hasić F. Modeling a Clinical Pathway for Contraception. *Applied Clinical Informatics* 10(5):935–943. 2019. doi:[10.1055/s-0039-3400749](https://doi.org/10.1055/s-0039-3400749). PMID 31860113.

**R18.** Chae J, Park BH, Jones M, Ward M, Nebeker J. Converting Clinical Pathways to BPM+ Standards: A Case Study in Stable Ischemic Heart Disease. 2020 IEEE 33rd International Symposium on Computer-Based Medical Systems (CBMS):453–456. 2020. doi:[10.1109/CBMS49503.2020.00092](https://doi.org/10.1109/CBMS49503.2020.00092)

**R19.** OMG Healthcare Domain Taskforce / BPM+ Health. Field Guide to Shareable Clinical Pathways, Version 2.0. 2019/2020. <https://www.trisotech.com/wp-content/uploads/OMG-Field-Guide-to-sharable-Clinical-Pathways.pdf> (URL resolves; cited as reference 4 in R1; the document itself was not read in full).

**R20.** HL7 International. HL7 International Launches BPM Community of Practice. Blog post, 17 July 2025. <https://blog.hl7.org/hl7-international-launches-bpm-community-of-practice>

**R21.** Braun R, Schlieter H, Burwitz M, Esswein W. BPMN4CP: Design and implementation of a BPMN extension for clinical pathways. 2014 IEEE International Conference on Bioinformatics and Biomedicine (BIBM):9–16. 2014. doi:[10.1109/BIBM.2014.6999261](https://doi.org/10.1109/BIBM.2014.6999261)

**R22.** Braun R, Schlieter H, Burwitz M, Esswein W. BPMN4CP Revised – Extending BPMN for Multi-perspective Modeling of Clinical Pathways. 2016 49th Hawaii International Conference on System Sciences (HICSS):3249–3258. 2016. doi:[10.1109/HICSS.2016.407](https://doi.org/10.1109/HICSS.2016.407)

**R23.** Pufahl L, Zerbato F, Weber B, Weber I. BPMN in healthcare: Challenges and best practices. *Information Systems* 107:102013. 2022. doi:[10.1016/j.is.2022.102013](https://doi.org/10.1016/j.is.2022.102013)

**R24.** Iglesias N, Juarez JM, Campos M. Business Process Model and Notation and openEHR Task Planning for Clinical Pathway Standards in Infections: Critical Analysis. *Journal of Medical Internet Research* 24(9):e29927. 2022. doi:[10.2196/29927](https://doi.org/10.2196/29927). <https://pmc.ncbi.nlm.nih.gov/articles/PMC9523526/>

**R25.** Ingvar M, Blom MC, Winsnes C, Robinson G, Vanfleteren L, Huff S. On the Annotation of Health Care Pathways to Allow the Application of Care-Plans That Generate Data for Multiple Purposes. *Frontiers in Digital Health* 3:688218. 2021. doi:[10.3389/fdgth.2021.688218](https://doi.org/10.3389/fdgth.2021.688218). PMID 34713160.

**R26.** Bayo-Montón JL, Martínez-Salvador B, Fernández-Llatas C, Marcos M. Structural and Semantic Enrichment of Models for the Interactive Discovery of Clinical Processes. *Lecture Notes in Business Information Processing*:434–446. Springer, 2025. doi:[10.1007/978-3-031-82225-4_32](https://doi.org/10.1007/978-3-031-82225-4_32)

**R27.** Helm E, Krauss O, Lin A, Pointner A, Schuler A, Küng J. Process Mining on FHIR – An Open Standards-Based Process Analytics Approach for Healthcare. ICPM 2020 International Workshops, *Lecture Notes in Business Information Processing* 406:343–355. Springer, 2021. doi:[10.1007/978-3-030-72693-5_26](https://doi.org/10.1007/978-3-030-72693-5_26)

**R28.** Pointner A, Krauss O, Erhard A, Schuler A, Helm E. Multi-Perspective Process Mining Interfaces for HL7 AuditEvent Repositories: XES and OCEL. *Studies in Health Technology and Informatics* 301 (dHealth 2023):168–173. 2023. doi:[10.3233/SHTI230034](https://doi.org/10.3233/SHTI230034). PMID 37172175.

**R29.** Heidemeyer H, Auhagen L, Majeed RW, Pegoraro M, Bienzeisler J, Peeva V, Beyel H, Röhrig R, van der Aalst WMP, Puladi B. A Pipeline for the Usage of the Core Data Set of the Medical Informatics Initiative for Process Mining – A Technical Case Report. *Studies in Health Technology and Informatics* 317:30–39. 2024. doi:[10.3233/SHTI240835](https://doi.org/10.3233/SHTI240835). PMID 39234704.

**R30.** Strasberg HR, Rhodes B, Del Fiol G, Jenders RA, Haug PJ, Kawamoto K. Contemporary clinical decision support standards using Health Level Seven International Fast Healthcare Interoperability Resources. *Journal of the American Medical Informatics Association* 28(8):1796–1806. 2021. doi:[10.1093/jamia/ocab070](https://doi.org/10.1093/jamia/ocab070)

**R31.** Hoang MT, Donnelly C, Igasto C, Shetty A, Pradhan M, Shaw T. Data-Driven Guideline Adherence in Data Representation and Compliance Measurement: Scoping Review. *Journal of Medical Internet Research* 28:e79937. 2026. doi:[10.2196/79937](https://doi.org/10.2196/79937)

**R32.** Bossenko I, Randmaa R, Piho G, Ross P. Interoperability of health data using FHIR Mapping Language: transforming HL7 CDA to FHIR with reusable visual components. *Frontiers in Digital Health* 6:1480600. 2024. doi:[10.3389/fdgth.2024.1480600](https://doi.org/10.3389/fdgth.2024.1480600)

**R33.** Kruse J, Wiedekopf J, Kock-Schoppenhauer AK, Essenwanger A, Ingenerf J, Ulrich H. A Generic Transformation Approach for Complex Laboratory Data Using the Fast Healthcare Interoperability Resources Mapping Language: Method Development and Implementation. *JMIR Medical Informatics* 12:e57569. 2024. doi:[10.2196/57569](https://doi.org/10.2196/57569). PMID 39423342.

**R34.** HL7 International. FHIR specification. Workflow module, R4: <https://hl7.org/fhir/R4/workflow.html>. `PlanDefinition`, R4B: <https://hl7.org/fhir/R4B/plandefinition.html>. `PlanDefinition`, R5: <https://hl7.org/fhir/R5/plandefinition.html>. `StructureMap`, R4: <https://www.hl7.org/fhir/R4/structuremap.html>

Cited by the surveyed works, verified by metadata only, not used for recommendations:

**R35.** Kober G, Robaldo L, Paschke A. Modeling Medical Guidelines by Prova and SHACL Accessing FHIR/RDF. Use Case: The Medical ABCDE Approach. *Studies in Health Technology and Informatics* (dHealth 2022). 2022. doi:[10.3233/SHTI220348](https://doi.org/10.3233/SHTI220348)

**R36.** de Bruin JS, Adlassnig KP, Leitich H, Rappelsberger A. Separating Business Logic from Medical Knowledge in Digital Clinical Workflows Using Business Process Model and Notation and Arden Syntax. *Studies in Health Technology and Informatics* 248. 2018. doi:[10.3233/978-1-61499-858-7-17](https://doi.org/10.3233/978-1-61499-858-7-17)

**R37.** Rodriguez-Loya S, Aziz A, Chatwin C. A Service Oriented Approach for Guidelines-based Clinical Decision Support using BPMN. *Studies in Health Technology and Informatics* 205. 2014. doi:[10.3233/978-1-61499-432-9-43](https://doi.org/10.3233/978-1-61499-432-9-43)

**R38.** Wettstein R, Hund H, Fegeler C, Heinze O. Data Sharing in Distributed Architectures – Concept and Implementation in HiGHmed. *Studies in Health Technology and Informatics* (German Medical Data Sciences 2021). 2021. doi:[10.3233/SHTI210548](https://doi.org/10.3233/SHTI210548)

---

## 7. Unverified leads

These surfaced during the search but could not be confirmed to the standard of section 1.4. Do not cite them without checking.

| Lead | Why unverified |
|---|---|
| "Transforming BPM+ Models to CPG-on-FHIR", Care Management Implementation Guide, Logica Confluence (`logica.atlassian.net/wiki/spaces/CMIG/pages/1267302448`) | Page returned HTTP 404 on fetch; only the search-result title was seen. Potentially the most relevant grey-literature mapping of BPM+ to `PlanDefinition` and CQL. |
| OMG press release of 25 June 2024 on BPM+ Health moving into HL7 as the HL7 BPM Community (`omg.org/news/releases/pr2024/06-25-24.htm`) | Server refused automated access (HTTP 403); content known only from a search excerpt. |
| "Clinical Author — HL7 FHIR PlanDefinition & BPMN 2.0 Modeler" (`app.clinical-author.sheldija.net`) | Vendor tool claiming lossless bidirectional sync; marketing claim only, not opened or evaluated. |
| HL7 Connectathon presentation on a VHA mental health scenario using CPG-on-FHIR with BPM+ (Google Slides link in search results) | Not opened; author, date and event not confirmed. |
| Annane A, Aussenac-Gilles N, Kamel M. BBO: BPMN 2.0 Based Ontology for Business Process Representation. ECKM 2019. doi:10.34190/KM.19.113 | Title and DOI found in Crossref, but the Crossref record lists no authors; authors and pages come only from the reference list of R12. |
| Schuler A, Pointner A, Praschl C. GTF – Graph Transformation Framework. Zenodo, doi:10.5281/zenodo.4314722 | DOI resolves to a Zenodo record that refused automated access; details from R1's reference list only. |
| Subirats et al., Springer paper on semantic annotation of BPMN neurorehabilitation processes with SNOMED CT, ICF and ICD (UOC repository file `Subirats_Springer_semantic.pdf`) | Seen only in a search excerpt; title, authors, year and venue not confirmed. |
| PMC article PMC12536430 (appeared in a search for BPMN–FHIR workflows) | Page showed a browser verification screen; title and topic unknown. |
| Estonian thesis comparing FHIR Mapping Language with Whistle and FUME (TalTech repository) | Seen only in a search excerpt. |
| RIL-workflow technical note (PMC11169146), Camunda collecting data from FHIR and DICOM sources | Seen only in a search excerpt; venue not confirmed. |
| Burwitz M. Dissertation on integrated clinical pathways, with BPMN4CP versions 1.0–2.1 in the appendices | Seen only in a search excerpt. |
| Szelągowski and Biernacki (2022), BPMN extensions for clinical pathways, *Business Process Management Journal* (doi:10.1108/BPMJ-11-2021-0743) | Seen only in a search excerpt; not checked against Crossref. |

## 8. Limits of this survey

- Full text was read for 14 of the 38 verified sources (R24 and the long FHIR specification pages only in part); the rest were read as abstract, README or search excerpt, or confirmed as metadata only, as marked in section 2.
- The full texts of the two DSF papers (R8, R9) were not accessible; DSF details come from the project's developer documentation (R10).
- BPMN4CP content (R21, R22) and R26 are described from search excerpts and should be read before being cited for more than their existence.
- Google Scholar, Semantic Scholar, IEEE Xplore and DBLP were not searched through their own interfaces. A librarian-grade systematic review would add those and forward citation tracking on R1 and R3.
- Recommendations marked "extrapolation" are design proposals derived from the literature, not findings reported by it.
