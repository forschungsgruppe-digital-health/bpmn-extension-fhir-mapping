---
title: Properties panel
description: The FHIR mapping group of the bpmn-js properties panel — search with filters, the mapping editor, FHIR packages and the diagram switches.
---

The extension adds a group **FHIR mapping** to the bpmn-js properties panel. It is part of
the [one-call setup](/getting-started/#one-call-setup-in-a-modeler); to add it on its own, use
`createFhirMappingModule({ catalog, config })` from the `…/properties-panel` entry point.
Try it in the [demo](/demo/). This page is a reference for developers;
[Map a diagram](/map-a-diagram/) leads through a first mapping without code.

The stylesheet of the group comes in addition to the one of `@bpmn-io/properties-panel`:

```js
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
```

## What the group shows

| Entry | Shown for | Purpose |
| --- | --- | --- |
| Show FM badges | every element | Switch for the ["FM" badge](/diagram/) |
| Show FHIR mappings as BPMN comments | every element | Switch for the [generated comments](/diagram/#generated-comments) |
| FHIR versions and FHIR packages | annotatable elements | The FHIR versions to choose from, the packages of the catalog with their load state, and a form that loads another package |
| Mapping list | annotatable elements | The mappings of the selected element: add, edit, remove |
| FHIR mappings of the process | a pool with a process | The mappings of the process in the pool: add, edit, remove |

A process in a pool has no shape of its own, so its mappings are edited at the pool, in the
second list. They are stored in the process, those of the first list in the participant.
With the API, pass the process as `target`:
`addMapping(pool, data, { moddle, modeling, target: pool.businessObject.processRef })`.

Which elements are annotatable is part of the
[configuration](/configuration/#annotatable-bpmn-element-types). The group appears only when
the host has a properties panel; without one the diagram features still work.

## Adding a mapping

**+ Add mapping** opens a type-ahead search over the catalog. Choosing an entry adds a
mapping in one undoable step and records where the target comes from: resource type,
profile URL, FHIR version, package name and package version.

- The search matches name, title, type and canonical URL. It waits 200 ms after the last
  keystroke (`searchDebounceMs`); a newer search supersedes a running one.
- The result list is a keyboard-operable listbox: arrow keys move, Enter selects, Escape
  closes and returns focus to the button.
- At most `searchLimit` results (50) are requested; the status line says how many matched.

### Several FHIR versions

When several FHIR versions are active, a resource type that exists in more than one of them
is **one** result that shows its versions. Under **Map for** you choose the versions a result
is mapped for; the tags with a check mark show which ones a click adds. A click adds one
mapping per version — each with its own id, FHIR version and package — in a single undo
step. A result that none of the chosen versions defines is mapped for the first version it
exists in.

### Filters and grouping

You can filter by kind, workflow pattern and category and, under **More filters**, by
resource type, maturity (FMM), standards status, package and FHIR version. Results are
grouped by any of these, or not at all; for a search text, the group with the best match comes
first.

The values are not built in: they are those the loaded packages state, each with its number
of results. A value the extension has never heard of is offered like any other, a criterion
with a single value is left out, and entries that state nothing are under **Not stated**. See
[FHIR catalog](/fhir-catalog/#classification) for where a package states them.

Filters and grouping are state of the panel; nothing of it is stored in the diagram.

## Editing a mapping

**Edit** opens a mapping. Every change is one undoable step; a text is applied when you leave
its field or press Enter.

- **Label** and **profile** (canonical URL). A profile with spaces is refused, with a message at
  the field; one that a file already has stays until you change it.
- **Role**: `input` when the step uses the resource, `output` when it creates or changes it.
  Only activities and events have a role: at a data object the arrow gives the direction, and
  a gateway only reads. A role from a file that is unknown or does not belong there is shown
  and stays until you change it.
- **FHIR extensions** that apply to the target: chosen from the catalog (when the
  configuration includes the kind `extension`) or entered as a URL, for example a
  cross-version extension. See [FHIR packages](/fhir-packages/#fhir-extensions-and-backports).
- **Element mappings**: a FHIR element path with a fixed value, or a binding to a terminology
  annotation of the same BPMN element (`annotationRef`). Paths are suggested from the loaded
  package that defines the type for the mapping's FHIR version. The panel asks for the data
  type only when the element allows several or the package does not say. For a `Coding`,
  `CodeableConcept` or `CodeableReference`, enter the value as `system|code`. The annotations of
  [bpmn-extension-medical-terminology](/compatibility/) on the element are offered when there
  are any; a binding whose annotation no longer exists is marked. So is a path that names no
  element of the resource type, such as `Observation.statsu`: it is stored and exported all the
  same. Nothing is marked when the package of the type is not loaded, or behind a function such
  as `resolve()`.

A mapping does not depend on the catalog. Its FHIR version, package or resource type may be
in no loaded package: it is listed and can be edited all the same. The list marks it with
**Package not loaded**, or with **FHIR version not loaded** when the mapping names no package
and no loaded package is written for its FHIR version; the editor shows *(not loaded)* next
to the package or the version. Load the package under
[FHIR packages](#loading-a-fhir-package) and the mark goes away.

Nothing is marked while the packages that the catalog loads by itself are still loading: the
configured packages and the core packages of the active FHIR versions. A package you load by
name keeps the mark until it has arrived. In an application with `autoLoad: false`, the
mappings to packages it does not supply are marked until **Load FHIR packages** has loaded them.

## FHIR versions

The buttons under **FHIR versions** switch versions on and off. Offered are the versions with
a known core package and those a loaded package was written for. Switching one on loads its
core package; switching one off hides its entries and keeps the package loaded. The version
that was switched on first is the default for new mappings and for the export. At least one
version stays on, and mappings in the diagram are never changed.

## While packages load

The configured packages load by themselves. The panel can be used at any time:

| State | What the panel shows |
| --- | --- |
| Loading | The packages with **loading…**. The search answers with what is there, says that packages are still loading, and repeats itself when one arrives: text, filters and the selected result stay |
| Loaded | Every package with its FHIR version, its number of definitions and, below it, the licence the package declares (**no licence declared** when it states none; see [Licensing](/licensing/#what-the-panel-shows)) |
| Failed | The reason, and **Retry**, in the package list and in an open search. What did load can be used |
| Not requested | With `autoLoad: false`: **Load FHIR packages** |

In code, `await modeler.get('fhirMappingServices').ready()` waits until nothing is loading any
more and returns the load state, for example before an export.

## Loading a FHIR package

The form under **FHIR packages** loads a package into the catalog by name and, optionally,
version; without a version the newest stable release is loaded. The panel reports the
resolved version and how many definitions the package contributes, and says so when a
package has none of the configured kinds or belongs to a FHIR version that is not switched on.
The form is shown when the catalog can load
packages (`loadPackage`), which the catalog of `createFhirCatalog()` can.

Packages are fetched from the configured registry, in the browser, unless the application
supplies them or the browser has them in its cache. These are the only requests the extension
makes. They carry the name and version of the package and disclose the IP address of the user;
no model content is sent. See [Network and privacy](/privacy/).

## Errors

An error — a failed search, a package that cannot be loaded, an edit the model rejects — is
shown next to the control it belongs to and announced to assistive technology. It never
blocks editing of existing mappings. The same error is fired on the bpmn-js event bus:

| Event | Payload |
| --- | --- |
| `fhirMapping.error` | `{ element, error, operation }` with `operation` one of `search`, `loadPackage`, `setFhirVersions`, `add`, `update`, `remove`. A configured package that fails to load is part of the load state instead |
| `fhirMapping.packages.changed` | `{ fhirVersions, loadState }` whenever a package is loading, loaded, failed or removed, the FHIR versions were switched, or the catalog was replaced. A host whose own catalog has no `subscribe()` may fire it to refresh the panel |
| `fhirMapping.package.loaded` | `{ package: { name, version } }` after the form loaded a package, with the version the catalog resolved. A package of the configuration, or one your code loads, is part of the load state instead |

Before `fhirMapping.package.loaded` existed, `fhirMapping.packages.changed` reported such a
package as `package`. It still has that member after the form loaded a package, until the next
breaking release; do not use it in new code.

The event names and the entry ids are exported from `…/properties-panel`
(`FHIR_MAPPING_ERROR_EVENT`, `FHIR_MAPPING_PACKAGES_CHANGED_EVENT`,
`FHIR_MAPPING_PACKAGE_LOADED_EVENT`, `FHIR_MAPPING_GROUP_ID`, …).

The group answers to the event `propertiesPanel.showEntry` of the properties panel, like the
standard entries: `eventBus.fire('propertiesPanel.showEntry', { id })` with the id of the package
list, the mapping list or the search opens the group and moves the focus there.

### With bpm-plus-diagnostics

[bpm-plus-diagnostics](https://github.com/forschungsgruppe-digital-health/bpm-plus-diagnostics)
collects findings of several extensions in one place. It is optional and no dependency: the
extension looks up its service `bpmPlusDiagnostics` by name, and nothing changes in an editor
without it.

A package that could not be loaded belongs to no BPMN element. With the service, it is reported as a
finding of the source `fhir-mapping` with the scope `application`:

| Finding | It goes away |
| --- | --- |
| A package of the catalog failed to load; the button **Retry** loads it again | When the package is loaded, or its FHIR version is switched off |
| A problem of the package form or of switching a FHIR version | With the next attempt, when the package arrives in another way, or with the button **Dismiss** |

Such a finding does not depend on the selection, and the form keeps its message as long as the
finding exists. Without the service the message is an error of the entry in the properties panel and
ends with it. Errors that do belong to an element, such as an edit the model rejects, are errors of
the entry in both cases.

## Using your own catalog

The panel and the export talk to a [`FhirCatalog`](/api/interfaces/fhircatalog/). Three members
are required:

| Member | What it has to do |
| --- | --- |
| `search(query)` | Return one result per canonical URL, the best match of a text first, and in `total` the number of results before `limit` |
| `get(url, { fhirVersions })` | Return the definition of the first of these FHIR versions that has the URL, by default of the active ones, and `undefined` when none has it. A suffix `\|version` of the URL is ignored, because a mapping keeps the canonical as the user wrote it |
| `listPackages()` | Return the packages that are loaded at the moment, each with `name`, `version` and `fhirVersion` |

A FHIR version can be given in any spelling (`R4`, `4.0`, `4.0.1`). Reject only when the catalog
cannot answer, not when nothing is found: the panel shows the message to the user.

Every other member is optional. A catalog without it works; the panel leaves out what needs it:

| Capability | Effect in the panel |
| --- | --- |
| `loadPackage({ name, version })` | The form that loads a package is shown |
| `kinds` | The search offers only these kinds, as far as `kinds` of the [configuration](/configuration/) includes them; without the member, those of the configuration |
| `facets(query)` | The filters, with values and counts |
| `getLoadState()`, `subscribe(listener)` | The load state is shown and followed; without them the catalog counts as ready |
| `retry()` | The **Retry** and **Load FHIR packages** buttons |
| `fhirVersions`, `setFhirVersions(versions)` | The active FHIR versions, and the buttons that switch them. Without `fhirVersions` the versions of the packages count, and without those the ones of the configuration |
| `getTypeFacts(type, { fhirVersion })` | Suggestions for element paths, the data types an element allows, and the mark at a path the type does not have |

The members are checked once, where you hand the catalog over: `createFhirMappingModule()`,
`createFhirMappingServices()` and `setConfig()` throw a `TypeError` (`setConfig()` rejects with it)
that names every required member that is missing and every optional one that is there but is not a
function, or not an array in the case of `kinds` and `fhirVersions`. `undefined` and `null` count as
missing. The panel then relies on the contract: the check calls no member, so it cannot tell whether
the results have the documented form.

## Accessibility

The group, its switches and the badge were reviewed against WCAG 2.2, level AA, on
2026-12-24, with the default theme of `@bpmn-io/properties-panel`. A test in a real browser
(`extension/test/browser/accessibility.browser.test.js`, part of `npm run test:panel`) keeps
what the review found.

| What | Result |
| --- | --- |
| Keyboard (2.1.1, 2.4.3) | Every control is reached with **Tab**. A mapping is added, edited and removed with the keyboard alone: **Enter** or **Space** on a button, the arrow keys and **Enter** in the result list, **Escape** to close the search. The focus stays in the group afterwards |
| Focus (2.4.7, 1.4.11) | Buttons and chips show a ring of 2 px in the focus colour of the host, 4.7:1 against the background. The result the arrow keys are on has a bar at its left edge, 4.2:1, besides its tint. Fields and switches have the focus style of the host |
| Names and roles (1.3.1, 4.1.2) | Every control has an accessible name. The search is a combobox with a listbox. A chip states whether it is pressed (`aria-pressed`). The two switches are labelled checkboxes |
| Status messages (4.1.3) | The load state, the result of loading a package and the number of results are announced politely (`role="status"`); a package that failed and an error are alerts |
| Text contrast (1.4.3) | At least 4.5:1 for all text, in every state and under the pointer: 15.5:1 for text, 7.5:1 for secondary text, 6.7:1 for the example text in an empty field, 5.3:1 for warnings, 4.7:1 for the accent colour of the host |
| Not by colour alone (1.4.1) | A mapping whose package is not loaded says so in words, a failed package says **failed**, a pressed chip is also bold |
| Target size (2.5.8) | Every button and chip is at least 24 × 24 px |
| Forced colours | With a contrast theme of the operating system, a pressed chip has the system's selection colours and the active result a frame, because the browser removes tints and shadows |
| Badge | It has the role `img` and a name that says how many mappings the element has; dark text on its own white disc (15.9:1) with a dark outline (12.6:1), whatever it lies on. The group and the generated comments say the same in words |

The review changed three things: text in the accent colour on the tinted surface of a hovered
button or of the active result was at 4.2:1 and now has the text colour; a pressed chip under
the pointer was faded to 3.1:1 and is underlined instead; the styles for forced colours are new.

Limits:

- The group takes its colours from the custom properties of the host. With another theme the
  numbers differ; the accent colour of the default theme is at 4.7:1 on the plain background,
  close to the limit. Before version 3.53.0 of `@bpmn-io/properties-panel` it was lighter: with
  such a version, text in that colour has 3.1:1 and the bar of the active result 2.8:1, below
  the 4.5:1 for text and the 3:1 for the bar.
- The border of fields, buttons and unpressed chips is the border colour of the host, 1.9:1.
  The controls are recognisable by their text; the host's own fields have the same border.
- The warning colour is fixed and made for a light background.
- A screen reader was not part of the review.

## Properties the panel keeps

- Every control is reachable and operable with the keyboard and has an accessible name; see
  [Accessibility](#accessibility).
- Text that comes from a FHIR package (names, titles, descriptions, URLs) is rendered as
  text, never as HTML, and URLs are not turned into links.
- All texts go through the bpmn-js `translate` service, so a host can localise them. The
  package ships a German translation; see [Translations](/translations/).
- `mt:` data of bpmn-extension-medical-terminology on the same element is read, never changed.
