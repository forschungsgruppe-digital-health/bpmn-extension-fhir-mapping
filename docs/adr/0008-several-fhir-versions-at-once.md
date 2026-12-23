# ADR-0008: Several FHIR versions at once: one mapping per version, one export per version

- **Status:** accepted; the stored form of item 4 follows
  [ADR-0009](0009-store-mappings-as-conceptmap.md)
- **Date:** 2026-12-22
- **Deciders:** maintainer (decision of 2026-12-22)
- **Related:** [ADR-0002](0002-namespace-prefix-and-moddle-shape.md),
  [ADR-0003](0003-fhir-export-target-plandefinition-bundle.md),
  [ADR-0007](0007-no-fhir-content-scan-packages.md);
  issues [#53](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/53),
  [#59](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/59)

## Context

FHIR R4, R4B and R5 are in use side by side. A process model that outlives a
migration, or serves systems with different releases, has to state its FHIR
targets for more than one of them. The first implementation had one FHIR version
per catalog: choosing another one replaced the catalog and dropped the packages
of the first.

A mapping already carries `fhirVersion`, `packageName` and `packageVersion`,
and an element holds any number of mappings. BPMN allows only one
`bpmn:extensionElements` per element, so statements for several versions have to
be separate entries inside it.

## Decision

1. **Several FHIR versions can be active.** The configuration names them in
   `fhirVersions`; the first one is the default for new mappings and for the
   export. `fhirVersion` stays as the short form for one version. Every spelling
   of a release (`R4`, `4.0`, `4.0.1`) is accepted everywhere and brought into one
   form by one function with one release table.
2. **The catalog holds the packages of several releases and keeps the releases
   apart.** What a profile inherits, the patterns and the structure of the types
   come from the packages of the same release, whatever the loading order.
3. **The active versions can change at run time.** Activating a version loads its
   core package and keeps what is there. Deactivating one hides its entries. It
   never touches the mappings in the diagram.
4. **One mapping per version.** An element that is mapped for R4 and R5 has
   two mappings, each with its own `id`, `fhirVersion`, `packageName` and
   `packageVersion`. In the BPMN file they are targets of one `ConceptMap`, each in
   a group whose `targetVersion` is the FHIR version (ADR-0009).
5. **Mapping for several versions is one action and one undo step.** A resource
   type that exists in several active versions is one search result that shows its
   versions; the user chooses for which of them to map it. `addMapping()` accepts
   an array for this.
6. **The version is shown where it matters:** in the list of the panel, in the
   generated comment and in the title of the badge, when more than one version is
   involved.
7. **One export writes one version.** It uses the mappings for the target version
   and those without a version. When an element has only mappings for other
   versions, these are exported with a warning if the target version has the type.
   What is left out is reported, unless a mapping with the same type and role is
   exported.

## Consequences

- One model can describe the R4 state and the R5 state of the same process, and
  the export is called once per version.
- The mappings for different versions are independent. Nothing keeps their element
  mappings the same: who changes one has to change the other.
- The `ConceptMap` has the form of FHIR R4 whatever versions its groups point to, so
  one element needs one resource, not one per version.
- Every active version is a further download on first use (ADR-0007).
- Models that were written for one version stay valid and keep their meaning.

## Alternatives considered

- **One mapping with a list of versions.** Shorter, but package name, package
  version, profile URL and element paths differ between releases.
- **One `bpmn:extensionElements` per version.** Not valid: BPMN allows one per
  element.
- **One model per FHIR version.** Duplicates the process, and the copies drift
  apart.
- **One export with the resources of several versions.** A `Bundle` belongs to one
  FHIR version; no validator or server could read the result.
