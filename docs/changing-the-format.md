# Changing the data format

Rules for maintainers who change what the extension stores in a BPMN file: the
FHIR `ConceptMap` of the mappings and the `fm:` namespace of the comment marker.
They apply since `0.1.0-rc.1`, the first version that was published.
[Concepts](concepts.md) explains the two parts of the format.

Once a version is published, two versions of the extension meet each other's files.
An older installation opens a diagram from a newer one, and the other way round.
Some changes then lose data or change what a stored file means. That cannot be
repaired later, because the older versions are already in use. Release
candidates count too: diagrams saved with one stay in use.

## The two parts of the format

They behave differently:

- **The mappings** are a FHIR `ConceptMap` without a descriptor. bpmn-moddle
  keeps every element and attribute in it, known or not. An older installation
  therefore loads and saves content that a newer one added. A change of the
  form this extension reads is still breaking
  ([ADR-0009](adr/0009-store-mappings-as-conceptmap.md)).
- **The `fm:` namespace** has a descriptor, and bpmn-moddle drops what the
  descriptor does not declare.

## An older installation opens a newer diagram

Measured with `extension/src/moddle/fhir-mapping.json` and bpmn-moddle 10. An
**older installation** loads and saves a diagram from a newer version:

| The newer version added | Warning on load | After saving |
|-------------------------|-----------------|--------------|
| an attribute on `fm:generatedComment` | `unknown attribute` | kept |
| a child element in `fm:generatedComment` | `unparsable content` | gone |
| another `fm:` element directly in `extensionElements` | `unparsable content` | gone |
| an element in a new namespace of its own, directly in `extensionElements` | none | kept, with its children |
| the same element inside `fm:generatedComment` | `unparsable content` | gone |
| an element inside the `ConceptMap` that this extension does not know | none | kept, with its children |

`npm run check:roundtrip` of the older version fails on the three rows that say
"gone", and with `--strict` on the first row as well.

## A newer installation opens an older diagram

A **newer installation** loads a diagram from an older version:

| The newer version | Effect |
|-------------------|--------|
| renamed or removed the type `GeneratedComment` | Warning `unparsable content`. The marker is gone after saving. Nothing marks the text annotation as generated any more, so hiding the comments leaves it in the diagram. |
| renamed or removed an attribute | Warning `unknown attribute`. The old attribute stays in the file, but nothing reads it. |
| changed the default of an attribute | No warning. Every element without the attribute now has the new value. |

`fm:GeneratedComment` has no attribute today; the last two rows were measured
with a trial attribute. The last row also hits values that someone set on
purpose. moddle does not write a value that equals the default, so the value is
missing after saving and the new default takes its place.

## The rules

The rules that follow from this:

- **Safe for bpmn.io consumers:** add an optional attribute without a default.
  Older installations warn and keep it. Consumers that validate with the older
  `schema/fhir-mapping.xsd` must update it first.
- **Not safe:** add a child element to a type, add a type to the `fm:`
  namespace, rename or remove a type or property, or change a default. Older
  installations drop the element, or stored files change their meaning.
- **Need more structure later?** A statement about a mapping belongs in the
  `ConceptMap`, in the form FHIR gives it. Anything else goes into a new element
  with its own namespace, next to the existing ones in `extensionElements`. Do
  not nest it in an `fm:` element. It needs a descriptor of its own to be more
  than a generic element.

If none of this fits, break the format on purpose: a new namespace `uri`, by
hand and with a new ADR ([ADR-0001](adr/0001-versioning-and-release-please.md),
[ADR-0002](adr/0002-namespace-prefix-and-moddle-shape.md)).
