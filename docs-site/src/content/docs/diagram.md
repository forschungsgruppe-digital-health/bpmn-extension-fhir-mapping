---
title: "Diagram: badge and comments"
description: How FHIR mappings become visible in the diagram — the FM badge and the generated BPMN comments.
---

Mappings are stored in the [extension elements](/schema/) of a BPMN element and are invisible
in a plain diagram. Two derived views make them visible. Neither stores meaning: the stored
mappings stay the single source of truth.

Both are part of the [one-call setup](/getting-started/#one-call-setup-in-a-modeler) and of
`createFhirMappingModule()`. The `…/diagram` entry point exports the module alone, for a
modeler without a properties panel. It also keeps the mappings when an element is copied or
changes its type:

```js
import { FhirMappingModdleDescriptor } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
import FhirMappingDiagramModule from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/diagram';

const modeler = new BpmnModeler({
  container: '#canvas',
  additionalModules: [FhirMappingDiagramModule],
  moddleExtensions: { fm: FhirMappingModdleDescriptor }
});
await modeler.importXML(xml);

modeler.get('fhirMappingBadgeRenderer').setVisible(false);
modeler.get('fhirMappingCommentVisibility').setVisible(true);
```

The generated comments need the `fm` descriptor. Without it, showing them fails with
`unknown type <fm:GeneratedComment>`. The badges work without it.

What a diagram shows when it is opened is an option. The one-call setup and
`createFhirMappingModule()` [take both options](/configuration/#where-the-configuration-goes);
for the module alone there is a factory:

```js
import { createFhirMappingDiagramModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/diagram';

createFhirMappingDiagramModule({ showBadges: true, showComments: false }); // the defaults
```

It provides the options as the bpmn-js service `fhirMappingDiagramConfig`. Before, the module
read them from `fhirMappingPropertiesConfig`, the options of the properties panel. An option
you do not give to the diagram module is still taken from there, for one minor release.

Both services have `isVisible()` and `setVisible(boolean)`, and the switches in the
[properties panel](/properties-panel/) use them. What `setVisible()` does is not the same:

| | `fhirMappingBadgeRenderer` | `fhirMappingCommentVisibility` |
| --- | --- | --- |
| `setVisible()` changes | The view | The diagram: the comments are added to the BPMN XML or removed from it |
| Undo | No step | One step |
| In a viewer | Works | Throws an error, because a viewer cannot edit the diagram |
| Event on the event bus, with `{ visible }` | `fhirMapping.badges.changed`, after `setVisible()` | `fhirMapping.comments.changed`, after `setVisible()`, undo, redo and every import |

So switch the comments only when the user wants to change the diagram. In TypeScript both have
the type `FhirMappingVisibilityService`; a later breaking release gives each a type of its own.

## "FM" badge

An element with at least one mapping shows a small round **FM** badge, in the
same way bpmn-extension-medical-terminology marks annotated elements with **MT**.

- The badge is drawn into the element's graphics, so it is part of an SVG export of the
  diagram. It is **not persisted**: nothing is written to the BPMN XML or to BPMN-DI.
- Its title says how many mappings the element has and, when they are for more than one FHIR
  version, for which; the badge is not the only carrier of that information. Its dark text on
  a white disc with a dark outline keeps its contrast on any background
  ([Accessibility](/properties-panel/#accessibility)).
- It is shown by default (`showBadges`) and switched independently of the comments.
- It sits outside the top-left corner of a shape and before the middle of a connection. The
  MT badge sits on the top-right corner and after the middle, so the two do not overlap when
  both extensions are active. On a connection shorter than about 80 px they can touch.
- On a shape it leaves room for the icon that
  [bpmn-js-bpmnlint](https://github.com/bpmn-io/bpmn-js-bpmnlint) puts on the same corner.

## Generated comments

For printing and for readers without the extension, the mappings of an element can be
rendered as a BPMN text annotation connected to the element by an association.

```xml
<bpmn:textAnnotation id="TextAnnotation_1">
  <bpmn:extensionElements>
    <fm:generatedComment />
  </bpmn:extensionElements>
  <bpmn:text>FHIR: Observation "Decision note" (R4) · role output
- Observation.status = final</bpmn:text>
</bpmn:textAnnotation>
```

- Every generated `bpmn:TextAnnotation` carries an empty `<fm:generatedComment/>` marker in
  its own `bpmn:extensionElements`. That marker alone identifies it.
- The text is derived from the mappings: one line per mapping with resource type or
  profile, label, FHIR release and role, followed by its extensions and element mappings.
  It is regenerated when the mappings change and is never read back.
- **Hiding comments removes them completely**: the annotation, its association and their
  BPMN-DI shapes and edges. The XML is then identical to the XML before they were shown.
- Showing or hiding is one step on the command stack. While comments are shown, an edit of
  the mappings updates the comment in the same step, so one undo reverts both. The comment
  is updated in place: it keeps its position — also one you gave it — and its id.
- An element that arrives with mappings while comments are shown, for example by copy and
  paste, gets its comment in the same step.
- A generated comment belongs to its association. Deleting the association deletes the
  comment, and deleting an element deletes its comment.
- Only what is drawn as a shape or a connection has a comment and a badge. A process or a
  collaboration fills the whole canvas, so its mappings are shown in the properties panel
  only. The comment of a collapsed sub-process is at its shape in the parent diagram, also
  when you edit the mappings inside the sub-process.
- Text annotations a modeller wrote by hand carry no marker and are never touched.
- Generated comments of bpmn-extension-medical-terminology carry that extension's own
  marker (`mt:generatedComment`) and are left alone.
- Generated comments are a view. The [FHIR export](/export/) does not treat them as content.
- A diagram saved with generated comments restores the switch when it is opened again.
  Mapped elements that have no comment in the file get one on opening.
- A file saved with an earlier build of the extension can hold a comment shape without values
  (`<dc:Bounds />`), left by a mapped process or collapsed sub-process. It opens with an
  import warning ("unresolved reference"); save it again to remove the shape.

### Placement

A comment is placed next to its element, at a position that overlaps no other element and
from which the association crosses none. Other elements are never moved or resized, a
pool keeps its size, and the label of an event or gateway stays where it is. A comment is
created on the plane of its element — for the content of a collapsed sub-process that is
the plane of the sub-process — whichever plane is displayed. The pool or sub-process of the element and the lanes of the pool are
background, not obstacles. When the pool has no free position the comment is placed outside
of it; when a crowded diagram has none at all, the comment is placed next to the element
and may overlap. Layout sets BPMN-DI bounds; that is layout, not meaning.
