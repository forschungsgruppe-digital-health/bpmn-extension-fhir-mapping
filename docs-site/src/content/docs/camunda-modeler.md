---
title: Use with Camunda Modeler
description: What is known about diagrams with FHIR mappings in Camunda Modeler, a checklist to try it by hand, and the results.
---

[Camunda Modeler](https://camunda.com/download/modeler/) is a desktop application that is built
on bpmn-js. It does not know this extension: it has no "FHIR mapping" group, no badges and no
export, and there is no plugin that adds them. This page is about what happens to the mappings
when someone edits a diagram there.

:::caution[Not tried in Camunda Modeler yet]
This project has not gone through the checklist below in Camunda Modeler so far. What this page
says about the behavior is tested in bpmn-js with the moddle descriptors of Camunda. Camunda
Modeler adds behaviors of its own, above all for Camunda 8, so it can differ.
:::

## What is tested automatically

Two synthetic diagrams have a service task with two mappings next to the data of an execution
platform:
[`camunda-7.bpmn`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/extension/test/fixtures/camunda/camunda-7.bpmn)
with `camunda:` data and
[`camunda-8.bpmn`](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/extension/test/fixtures/camunda/camunda-8.bpmn)
with `zeebe:` data. The tests of the repository open them in bpmn-js with the descriptors
`camunda-bpmn-moddle` and `zeebe-bpmn-moddle`. The result is the same for both:

| Action | Mappings | `camunda:` or `zeebe:` data |
| --- | --- | --- |
| Open and save, bpmn-js alone | kept | kept |
| Copy and paste, or change the type of the task, bpmn-js alone | **lost** on the copy or the changed task | kept |
| The same with `FhirMappingCopyModule` of this extension | kept | kept |
| Add, change or remove a mapping with this extension | – | unchanged |

The [XML format](/schema/#bpmn-js-without-this-extension) explains the loss. bpmn-js shows no
message when it happens. Until someone has tried Camunda Modeler, be careful there: keep a copy of
the file, and do not copy a mapped element or change its type.

## Try it by hand

You need the current stable version of Camunda Modeler without plugins, a text editor and the two
diagrams linked above. On the page of a file, GitHub offers it for download.

Go through the steps for `camunda-7.bpmn` and then for `camunda-8.bpmn`. Begin every step with the
original file, and save under a new name.

1. **Open** the diagram. Write down every message that Camunda Modeler shows, also those in the
   log and in the list of problems.
2. **Save** it without a change.
3. **Copy and paste:** copy the task "Record synthetic observation", paste it into the same
   diagram, and save.
4. **Change the type** of the task from service task to send task with the menu next to it, and
   save.

After steps 2 to 4, open the saved file in the text editor and look at the
`bpmn:extensionElements` of the task, in step 3 at those of both tasks:

- **Mappings:** is there a `ConceptMap` with the two targets `fm-map-1` and `fm-map-2`? After
  step 4, does its `code` still say `bpmn:ServiceTask`?
- **Data of Camunda:** are the elements with the prefix `camunda:` or `zeebe:` still there, and in
  `camunda-7.bpmn` also the attributes `camunda:asyncBefore`, `camunda:type` and `camunda:topic`?

## Results

**No results yet: the trial by a person has not been done.** The table shows what is to be filled
in. The state of the work is in
[issue 67](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues/67).

| | |
| --- | --- |
| Version of Camunda Modeler | not tried |
| Operating system | not tried |
| Date | not tried |

| Step | Camunda 7: mappings | Camunda 7: `camunda:` data | Camunda 8: mappings | Camunda 8: `zeebe:` data | Messages |
| --- | --- | --- | --- | --- | --- |
| 1. Open | – | – | – | – | not tried |
| 2. Save | not tried | not tried | not tried | not tried | not tried |
| 3. Copy and paste | not tried | not tried | not tried | not tried | not tried |
| 4. Change the type | not tried | not tried | not tried | not tried | not tried |

A result holds for the one version of Camunda Modeler that is named. The automatic checks of this
repository do not repeat the trial, so do it again for a later version.
