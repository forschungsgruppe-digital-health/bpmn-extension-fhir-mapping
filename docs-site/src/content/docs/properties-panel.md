---
title: Properties panel
description: The FHIR mapping group of the bpmn-js properties panel — search with filters, the mapping editor, FHIR packages and the diagram switches.
---

The extension adds a group **FHIR mapping** to the bpmn-js properties panel. It is part of
the [one-call setup](/getting-started/#one-call-setup-in-a-modeler); to add it on its own, use
`createFhirMappingModule({ catalog, config })` from the `…/properties-panel` entry point.
Try it in the [demo](/demo/).

```js
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
```

## What the group shows

| Entry | Shown for | Purpose |
| --- | --- | --- |
| Show FM badges | every element | Switch for the ["FM" badge](/diagram/) |
| Show FHIR mappings as BPMN comments | every element | Switch for the [generated comments](/diagram/#generated-comments) |
| FHIR version and FHIR packages | annotatable elements | The active FHIR version, the packages of the catalog, and a form that loads another package |
| Mapping list | annotatable elements | The mappings of the selected element: add, edit, remove |

Which elements are annotatable is part of the
[configuration](/configuration/#annotatable-bpmn-element-types). The group appears only when
the host has a properties panel; without one the diagram features still work.

## Adding a mapping

**+ Add mapping** opens a type-ahead search over the catalog. Choosing an entry adds an
`fm:mapping` in one undoable step and records where the target comes from: resource type,
profile URL, FHIR version, package name and package version.

- The search matches name, title, type and canonical URL. It waits 200 ms after the last
  keystroke (`searchDebounceMs`); a newer search supersedes a running one.
- The result list is a keyboard-operable listbox: arrow keys move, Enter selects, Escape
  closes and returns focus to the button.
- At most `searchLimit` results (50) are requested; the status line says how many matched.

### Filters and grouping

| Filter | Values |
| --- | --- |
| Level | 1–5, the module levels of the FHIR specification's front page |
| Workflow | Request, Definition, Event, Other (no pattern) |
| Kind | Resource, Profile, Extension — only the kinds the catalog holds; hidden when there is only one |
| FHIR version | Shown when the catalog holds packages of more than one FHIR version |

Results are grouped by level, by workflow pattern, by kind, or not at all. Filters and
grouping are state of the panel; nothing of it is stored in the diagram. See
[FHIR packages](/fhir-packages/#classification-of-resource-types) for how an entry gets its
level and pattern.

## Editing a mapping

**Edit** opens a mapping. Every change is one undoable step.

- **Label**, **role** (a free token; the panel suggests `input`, `output`, `performs`,
  `creates`, `updates`, `reads` and `subject`, which the [export](/export/#mappings) reads as
  input or output), **kind** and **profile** (canonical URL).
- **FHIR extensions** that apply to the target: chosen from the catalog (when the
  configuration includes the kind `extension`) or entered as a URL, for example a
  cross-version extension. See [FHIR packages](/fhir-packages/#fhir-extensions-and-backports).
- **Element mappings**: a FHIR element path with a fixed value and its datatype, or a
  binding to a terminology annotation of the same BPMN element (`annotationRef`). The
  annotations of [bpmn-extension-medical-terminology](/compatibility/) on the element are
  offered when there are any; a binding whose annotation no longer exists is marked.

## Loading a FHIR package

The form under **FHIR packages** loads a package into the catalog by name and, optionally,
version; without a version the newest stable release is loaded. The panel reports the
resolved version and how many definitions the package contributes, and says so when a
package has none of the configured kinds. The form is shown when the catalog can load
packages (`loadPackage`), which the catalog of `createFhirCatalog()` can.

Packages are fetched from the configured registry, in the browser. This is the only request
the extension makes, and it carries the package name; no model content is sent. The core
packages of R4, R4B and R5 are an exception: they ship with the extension, so loading one of
them by name, with or without its version, needs no request and works offline.

## Errors

An error — a failed search, a package that cannot be loaded, an edit the model rejects — is
shown next to the control it belongs to and announced to assistive technology. It never
blocks editing of existing mappings. The same error is fired on the bpmn-js event bus:

| Event | Payload |
| --- | --- |
| `fhirMapping.error` | `{ element, error, operation }` with `operation` one of `search`, `loadPackage`, `add`, `update`, `remove` |
| `fhirMapping.packages.changed` | `{ package: { name, version } }` after a package was loaded; `{ fhirVersion }` after the catalog was replaced. A host that changes the catalog itself may fire it to refresh the panel |

The event names and the entry ids are exported from `…/properties-panel`
(`FHIR_MAPPING_ERROR_EVENT`, `FHIR_MAPPING_PACKAGES_CHANGED_EVENT`, `FHIR_MAPPING_GROUP_ID`, …).

## Using your own catalog

The panel talks to a [`FhirCatalog`](/api/interfaces/fhircatalog/): `search(query)`,
`get(url)` and `listPackages()`. It detects optional capabilities at runtime:

| Capability | Effect in the panel |
| --- | --- |
| `loadPackage({ name, version })` | The form that loads a package is shown |
| `kinds` | The search offers only these kinds |
| `ready()` | The package list is refreshed when the configured packages are loaded |
| `getLoadErrors()` | Configured packages that failed to load are listed |

## Properties the panel keeps

- Every control is reachable and operable with the keyboard and has an accessible name.
- Text that comes from a FHIR package (names, titles, descriptions, URLs) is rendered as
  text, never as HTML, and URLs are not turned into links.
- All texts go through the bpmn-js `translate` service, so a host can localise them.
- `mt:` data of bpmn-extension-medical-terminology on the same element is read, never changed.
