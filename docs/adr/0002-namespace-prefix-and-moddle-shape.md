# ADR-0002: Namespace, prefix and moddle shape of the FHIR mapping extension

- **Status:** accepted; the mapping types are replaced by
  [ADR-0009](0009-store-mappings-as-conceptmap.md)
- **Date:** 2026-12-21
- **Deciders:** maintainer (decision of 2026-12-22)
- **Related:** [ADR-0001](0001-versioning-and-release-please.md); ADR-0004 of
  [bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology/blob/main/docs/adr/0004-namespace-authority-and-versioning.md)

> **Note (2026-12-23).** Mappings are stored as a FHIR `ConceptMap`
> ([ADR-0009](0009-store-mappings-as-conceptmap.md)). Of the types below, only
> `fm:GeneratedComment` still exists. Namespace URI, prefix and the coupling to
> `mt:Annotation` by id are still valid. The rest of this document records the
> decision as it was made.

> **Note (2026-12-24).** "Adding an optional type or attribute does not" need a
> new namespace version holds for an attribute only. An installation with the
> older descriptor drops a new type and a new child element when it saves
> ([Changing the data format later](../concepts.md#changing-the-data-format-later)).

## Context

The extension annotates BPMN 2.0 elements with HL7 FHIR resource types and
profiles as mapping targets. The annotations are serialised into BPMN XML, so
the XML namespace, its prefix and the element/attribute names form a data
contract: once diagrams exist, changing any of them breaks those diagrams.
`AGENTS.md` therefore requires human sign-off for the `uri`, the `prefix`, and
for renaming or removing a type or property.

Constraints:

- The sibling extension bpmn-extension-medical-terminology (`mt:`) fixed a
  namespace convention for the extension family in its ADR-0004:
  `https://forschungsgruppe-digital-health.github.io/<repository>/ns/<extension>/v<format-major>`,
  and names this repository as the next user of it.
- Both extensions must be usable on the same BPMN element, so that a FHIR
  resource used as a mapping target can be semantically annotated (for example
  a `DocumentReference` or an `Observation` of a particular type).
- The format must cover resource types, profiles from implementation guides,
  FHIR extensions (including cross-version backports such as R5 elements in
  R4), more than one FHIR version, and enough element-level detail for a FHIR
  XML export.
- Generated BPMN comments must be distinguishable from comments a modeller
  wrote by hand, so that they can be removed without residue.

## Decision

The namespace URI, the prefix `fm` and the types and attributes below are
**accepted**. They are a data contract: renaming or removing one of them needs
a new namespace version and a migration path. Adding an optional type or
attribute does not.

### Namespace and prefix

| | |
|---|---|
| Moddle package name | `FhirMapping` |
| Prefix | `fm` |
| Namespace URI | `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1` |
| XML tag style | `xml.tagAlias: lowerCase` (type `Mapping` → `<fm:mapping>`) |

`/v1` is the major version of the serialised format. It is independent of the
package SemVer (ADR-0001) and changes only with an incompatible format, by
hand, with a new ADR. GitHub Pages of this repository is the namespace
authority; the URI is meant to resolve to the format documentation, with the
descriptor and the XSD published beside it.

### Types

All types have `superClass: ["Element"]` and are serialised attribute-only:
every scalar is an XML attribute, and child elements are used only for
repetition. No type uses body text.

| Type | XML | Content |
|---|---|---|
| `fm:Mappings` | `<fm:mappings>` | Container under `bpmn:extensionElements`. `values: Mapping[*]`. The helpers write at most one per BPMN element; when hand-authored or merged XML carries several, reading covers all of them and edits act on the container that owns the mapping. An `fm:mapping` outside a container is rejected by the lint rule `mapping-in-container`. |
| `fm:Mapping` | `<fm:mapping>` | One mapping target. Attributes `id`, `resourceType`, `profile`, `kind`, `fhirVersion`, `packageName`, `packageVersion`, `label`, `role`. Children `extensions: FhirExtension[*]`, `elements: ElementMapping[*]`. |
| `fm:FhirExtension` | `<fm:fhirExtension>` | A FHIR extension that applies to the mapping target. Attributes `url`, `label`, `packageName`, `packageVersion`. |
| `fm:ElementMapping` | `<fm:elementMapping>` | A statement about one element of the target. Attributes `path`, `value`, `valueType`, `annotationRef`. |
| `fm:GeneratedComment` | `<fm:generatedComment>` | Empty marker in the `extensionElements` of a generated `bpmn:TextAnnotation`. |

### Attribute semantics

`fm:Mapping`:

- `id` — identifier, unique among the mappings of one BPMN element; letters,
  digits, `.`, `_`, `-`. The helpers mint `fm-map-<n>`, unique in the diagram.
- `resourceType` — FHIR type name, for example `Observation`.
- `profile` — canonical URL of a `StructureDefinition`.
  At least one of `resourceType` and `profile` is required (lint rule
  `mapping-requires-target`).
- `kind` — `resource` or `profile`; kind `profile` requires `profile`.
- `fhirVersion` — FHIR version of the target, for example `4.0.1`.
- `packageName`, `packageVersion` — FHIR package the target was selected from,
  for example `hl7.fhir.r4.core` / `4.0.1`.
- `label` — display text for people.
- `role` — optional free token saying how the BPMN element relates to the
  resource, for example `input`, `output`, `performs`. The format takes any
  text; see open point 1 for the vocabulary.

`fm:FhirExtension`:

- `url` — canonical URL of the extension's `StructureDefinition` (required by
  lint rule `fhir-extension-requires-url`). This covers
  ordinary extensions and cross-version extensions
  (`http://hl7.org/fhir/5.0/StructureDefinition/extension-…`).
- `label`, `packageName`, `packageVersion` — as above.

`fm:ElementMapping`:

- `path` — FHIR element path, for example `Observation.code` (required by lint
  rule `element-mapping-requires-path`).
- `value` — fixed value as text.
- `valueType` — FHIR datatype name of `value`, for example `code`.
- `annotationRef` — id of an `mt:Annotation` on the **same BPMN element** whose
  codings bind this path.

### Compatibility with bpmn-extension-medical-terminology

`annotationRef` is the only coupling between the two formats. It is a plain
string, not a moddle reference: the `fm:` descriptor does not import the `mt:`
descriptor, neither package depends on the other, and a diagram with both
namespaces loads in a tool that knows only one of them. Code that edits `fm:`
data never modifies or removes foreign extension elements.

### Generated comments

Mapping meaning is stored only in `fm:Mappings`. A generated
`bpmn:TextAnnotation` carries `<fm:generatedComment/>` in its
`extensionElements`; its text is derived and is never read back. Hiding
comments deletes every marked annotation with its association and its BPMN-DI.

### XML Schema

`schema/fhir-mapping.xsd` is generated from the descriptor
(`npm run xsd:gen`) and guarded against drift (`npm run xsd:gen:check`). It
describes structure only. bpmn-moddle writes child elements in descriptor order
(`fm:fhirExtension` before `fm:elementMapping`) but reads them in any order, so
the schema accepts them in any order (a repeatable `xsd:choice`): a diagram
that the JavaScript tooling accepts must not be rejected by XSD consumers.

## Consequences

- One namespace convention across the extension family; `mt:` and `fm:` data
  coexist on one element and round-trip together.
- Attribute-only serialisation keeps the XML compact and the XSD simple, at the
  cost that long values (`value`) are attributes rather than element text.
- A mapping records the package and FHIR version it came from, so a diagram
  stays interpretable when the application later loads other packages.
- `annotationRef` can dangle if the `mt:Annotation` is deleted; that needs a
  cross-extension lint rule or a UI hint (follow-up).
- The repository name and its Pages path become part of the data contract.

## Open points

None of these needs a change of the accepted names; each can be settled by a
lint rule or an additional optional attribute.

1. Settled ([#45](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/45)):
   the vocabulary of `role` is closed — `input`, `output`, `performs`,
   `creates`, `updates`, `reads`, `subject`. The lint rule `mapping-role-known`
   reports other values; the format is unchanged.
2. Should `value`/`valueType` be enough for `/v1`, or does the export need
   structured values (for example FHIRPath expressions or a reference to a FHIR
   `StructureMap`)? Structured values can be added later as optional
   properties without a new namespace.
3. Should mapping ids be unique per element (as linted) or per diagram (as
   minted)?

## Alternatives considered

- **Reuse or extend the `mt:` namespace.** Rejected: it would couple the
  release cycles and the contracts of two packages.
- **A moddle reference (`isReference`) for `annotationRef`.** Rejected: it
  would require the `mt:` descriptor to be registered and would break loading
  in tools that know only `fm:`.
- **Sidecar file (FHIR `StructureMap` / `ConceptMap`) instead of
  `extensionElements`.** Not chosen as the primary store, because the mapping
  would no longer travel with the diagram. It remains a candidate as an
  additional export format; see `docs/research/`.
- **An unversioned namespace or a URN.** Rejected for the reasons given in
  ADR-0004 of the sibling repository.
