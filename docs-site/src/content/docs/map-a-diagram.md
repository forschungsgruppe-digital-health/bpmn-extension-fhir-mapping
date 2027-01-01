---
title: Map a diagram
description: A first FHIR mapping in the demo modeler, step by step and without code — add it, save the diagram and export FHIR XML.
---

This page leads through a first mapping in the [demo modeler](/demo/). You need a browser and
no programming. Developers continue with [Getting started](/getting-started/).

:::caution[Synthetic data only]
The demo is not for production use. Do not enter patient data. When it opens, your browser
loads a FHIR package (5 MB) from a public server once; see [Network and privacy](/privacy/#the-demo).
:::

## A few words first

- **FHIR** is a standard for exchanging health data. It describes data as *resources*.
- A **resource type** is a kind of resource: `Observation` for a measurement or finding,
  `Patient`, `ServiceRequest` for an order.
- A **profile** narrows a resource type for one purpose, for example "an `Observation` that is a
  blood pressure".
- A **mapping** states which resource type or profile a BPMN element stands for. Its **role**
  says whether a task or event needs the resource (`input`) or produces it (`output`).
- FHIR exists in several **FHIR versions**. The demo starts with R4, the most widely used one. A
  mapping keeps the version it was created with.

## A first mapping

1. Open the [demo](/demo/). Under **Example**, choose **Empty diagram**. Wait until the line on
   the right of the toolbar says "FHIR packages ready".
2. Click the start event, the circle. In the small menu beside it, click the rounded rectangle
   (**Append task**). Type "Measure blood pressure" and press Enter.
3. The task is selected. In the panel on the right, click the heading **FHIR mapping**, then
   **+ Add mapping** at its end. Type `Observation` into the search field and click the first
   result, the one marked **Resource**.

   ![The demo with the search open in the properties panel: the text "Observation" has 48 results, and the first one is the resource type Observation](../../assets/map-a-diagram/search.png)

4. The new mapping opens. Set **Role** to `output`: the task produces the observation. The task
   now has the badge **FM**.

   ![The task "Measure blood pressure" with the FM badge, and beside it the mapping Observation with the role output, FHIR version R4 and its package](../../assets/map-a-diagram/mapping.png)

5. Switch **Comments** on, at the top of the page. The mapping is now also written beside the
   task, so that it can be read and printed without the panel.
6. **Save BPMN** downloads the diagram as a `.bpmn` file. The mapping is inside it;
   **Open BPMN…** brings it back.
7. **Export FHIR XML** shows what the export writes and what it could not express, the warnings,
   before you download it. The warning in the picture says that the diagram names no address of
   its own, so the export uses `http://example.org/fhir`.

   ![The export dialog with one warning, canonical-base-defaulted, a preview of the FHIR XML and the buttons Download, Copy and Close](../../assets/map-a-diagram/export.png)

To change a mapping later, select its element and open the mapping in the list. **×** removes
it, and Ctrl+Z (⌘Z on a Mac) undoes every step. Not every BPMN element can have a mapping; for
one that cannot, the group shows no list of mappings.

## The controls of the demo

| Control | What it does |
| --- | --- |
| **Example** | Loads a synthetic diagram or an empty one. **Reload** opens it again, without your changes |
| **FHIR versions** | Switches R4, R4B and R5 on and off; several can be on at once. The underlined one is used for new mappings. R4B and R5 load a larger package (14 MB, 17 MB) |
| **Badges**, **Comments** | Show or hide the **FM** badges and the comments generated from the mappings. The same switches are in the panel |
| **Open BPMN…**, **Save BPMN** | Open a `.bpmn` file from your computer; download the current diagram |
| **Export for** | The FHIR version the export writes. One export writes one version |
| **Export FHIR XML** | Shows the warnings and the XML before you download it. Click the id in a warning to select its element |
| **Export ConceptMap (experimental)** | All mappings of the diagram, of every FHIR version, in one file |
| **Findings** below the diagram | Warnings of the export, problems of an opened file and errors of the panel in one list. Click a row to go to its element |
| Panel → **FHIR mapping** | The mappings of the selected element, the search with its filters, the FHIR versions and the loaded FHIR packages |

The demo asks before unsaved changes are lost: when you open another diagram and when you
close the page. Only **Reload** does not ask.

## More

- The example **Two FHIR versions** has one mapping per version on each task. Export it once
  for R4 and once for R5 to see the difference.
- [Properties panel](/properties-panel/) describes every field of a mapping: profiles, FHIR
  extensions and statements about single elements of a resource.
- [FHIR export](/export/) explains each warning.
