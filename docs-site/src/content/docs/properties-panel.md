---
title: Properties panel
description: The planned FHIR mapping group of the bpmn-js properties panel — search, filters and editing.
---

:::caution[Planned]
The properties-panel module is **not implemented yet**. The
`…/properties-panel` entry point currently exports an empty bpmn-js module, so it is safe to
pass to `additionalModules`, and it adds nothing to the panel. This page describes the
intended behaviour from the project's requirements. Until the module lands, edit mappings
through the [programmatic API](/getting-started/#read-and-edit-mappings).
:::

## What the group will do

For an element whose type is an annotatable BPMN element type (see
[Configuration](/configuration/#annotatable-bpmn-element-types)), the panel shows a group
**FHIR mapping** that

- lists the mappings of the selected element,
- adds a mapping by type-ahead search over the resource types — and, when configured, the
  profiles and extensions — of the loaded [FHIR packages](/fhir-packages/),
- edits and removes a mapping, each as one undoable step,
- lets the modeller choose the FHIR version and package the search runs against.

## Filters

The result list can be narrowed and grouped by

| Filter | Values |
| --- | --- |
| Level | 1–5, the module levels of the FHIR specification's front page |
| Workflow pattern | Request, Definition, Event, other |
| Kind | resource, profile, extension |

See [FHIR packages](/fhir-packages/#classification-of-resource-types) for how an entry gets
its level and pattern.

## Toggles

Two switches control how mappings appear in the diagram. They are independent of each other:

- **Badge** — show or hide the "FM" badge on annotated elements.
- **Comments** — generate BPMN text annotations from the mappings, or remove them completely.

Both are described under [Diagram](/diagram/).

## Requirements the panel has to meet

These are requirements, not yet verified behaviour; see the
[requirements catalogue](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/docs/requirements.md).

- Every control is reachable and operable with the keyboard and has an accessible name.
- Text that comes from a FHIR package (names, titles, descriptions) is rendered as text,
  never as HTML.
- Errors, such as a package that cannot be loaded, are reported in the panel and do not
  block editing of existing mappings.
- `mt:` data of bpmn-extension-medical-terminology on the same element is never changed.

## Stylesheet

```js
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
```

The stylesheet is part of the package today, so the import can already be added.
