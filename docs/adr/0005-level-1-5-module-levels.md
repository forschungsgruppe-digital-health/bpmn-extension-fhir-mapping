# ADR-0005: Level 1–5 = FHIR front-page module levels; FMM as metadata only

- **Status:** superseded by [ADR-0007](0007-no-fhir-content-scan-packages.md).
  The maintainer decided on 2026-12-22 that the extension classifies FHIR
  resources only by what the packages state. There are no levels any more, and the
  code this record describes was removed
- **Date:** 2026-12-21
- **Deciders:** maintainer (decision of 2026-12-21)
- **Related:** issues [#11](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/11),
  [#14](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/14);
  [technical notes, section c](../research/fhir-packages-technical-notes.md#c-level-15-organisation-of-the-specification)

## Context

The requirements ask that the resource selection can be searched, structured or
filtered "by Level 1–5". The FHIR specification uses "level" for two different
things, and neither is a per-resource property in the packages (technical
notes, section c):

- The **front page** of the specification groups its *modules* into five
  levels:

  | Level | Text on the front page | Modules (R4) |
  |---|---|---|
  | 1 | Basic framework on which the specification is built | Foundation |
  | 2 | Supporting implementation and binding to external specifications | Implementer Support, Security & Privacy, Conformance, Terminology, Exchange |
  | 3 | Linking to real world concepts in the healthcare system | Administration |
  | 4 | Record-keeping and Data Exchange for the healthcare process | Clinical, Diagnostics, Medications, Workflow, Financial |
  | 5 | Providing the ability to reason about the healthcare process | Clinical Reasoning |

  R5 adds Medication Definition to level 5 (the module page also exists in
  R4B) and lists Subscriptions under Exchange.
- The **FHIR Maturity Model** (FMM) rates each resource from 0 to 5, or
  normative. It is present in every resource `StructureDefinition`.

The research note recommended filtering primarily by the resource-list category
and offering levels as a heuristic derived from it, and asked for clarification
of which "level" is meant.

## Decision

The maintainer decided on 2026-12-21:

1. **"Level 1–5" means the module levels of the FHIR specification's front
   page.** A resource type has the level of the module that lists it.
2. **FMM is metadata only.** It is shown with a catalog entry
   (`FhirCatalogEntry.maturity`) and is not what the level filter means.

Following from the decision:

- The level is carried by `FhirCatalogEntry.level` and queried through
  `FhirCatalogQuery.levels`; the module name is carried by
  `FhirCatalogEntry.module`.
- A profile inherits the level of the resource type it constrains.
- Module membership is not in the packages. It comes from a curated table per
  FHIR version, transcribed from the module pages, with the source URLs
  recorded. The research data set
  [`fhir-resource-classification.json`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/fhir-mapping-v0.1.0-rc.1/docs/research/fhir-resource-classification.json)
  (`modules`, `moduleLevels`) is the starting point for R4, R4B and R5.
- The level filter and its labels use the numbers 1–5 and the front-page
  wording. The specification does not name the levels "Foundation … Reasoning".

## Consequences

- The filter matches what a reader of the FHIR front page expects.
- A curated table has to be maintained per FHIR version, because the
  information is not machine-readable. It needs a test that fails when a loaded
  core package contains a resource type the table does not know.
- Two cases need a documented rule in the catalog implementation (#11); the
  decision above does not settle them:
  - **Resource types listed in modules of different levels.** In the research
    data set this affects 8 of 146 resource types in R4 (for example
    `PlanDefinition`: Workflow, level 4, and Clinical Reasoning, level 5),
    4 in R4B and 5 in R5. `FhirCatalogEntry.level` holds a single value, so
    either a deterministic choice is made or the contract is extended.
  - **Resource types listed in no module index.** 40 of 146 in R4 (28 in R4B,
    27 in R5), for example `Communication` and `ResearchStudy`. They either
    have no level and are offered under a "not assigned" filter value, or get a
    level derived from their resource-list category, visibly marked as derived.
- The resource-list category (`structuredefinition-category`) stays available
  as additional metadata; it is complete and machine-readable.

### Implementation note

The catalog settles both cases as data in
`extension/src/fhir/data/fhir-modules.json` (removed with ADR-0007).

- **Several modules.** `level` stays a single value. A `primary` map names one
  module per resource type: the first module, in front-page order, under which
  the front page names the type, else the first module that lists it, with
  four documented exceptions. `getModulesOfResourceType()` returns all modules.
- **No module.** The level is derived from the resource-list category and
  marked with `levelSource: 'category-fallback'`.

The figures above are those of the research data set. The curated table of
the implementation counts 38 of 146 resource types without a module in R4, 20
of 141 in R4B and 15 of 158 in R5. A test checks that every resource type of
the bundled core packages gets a level, from its module or from the fallback.

## Alternatives considered

- **Level = FMM maturity level.** Rejected by the maintainer: maturity says how
  stable a resource is, not where it sits in the specification. Kept as
  metadata.
- **Level derived from the resource-list category by a heuristic** (the
  research note's recommendation). Complete and machine-readable, but it is the
  note author's own mapping, not HL7's, and it disagrees with module membership
  in places. Not the definition of the level; possibly a fallback for resource
  types without a module.
- **Filter by resource-list category instead of levels.** Does not meet the
  requirement as stated; can be offered in addition.
