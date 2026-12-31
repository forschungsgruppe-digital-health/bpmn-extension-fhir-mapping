# Demo

A private bpmn-js modeler that uses the extension the way an application does:
the modeler, the properties panel and
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`, wired through
its composition root `createDefaultFhirMappingModule()`.

It is a playground for trying the extension by hand. It is not published, and
it is **not a conformance gate**: conformance is decided by `npm run validate`.
The tests in `test/` cover the [findings](#findings-trial-of-bpm-plus-diagnostics),
the opening of files and, in a browser (Google Chrome, or
`TEST_BROWSER_CHANNEL=chromium`), the built page; they are part of `npm test`.

> **Not for production use — AI-generated working basis.** See the notice in
> the [repository README](../README.md). All examples are synthetic. Do not
> enter patient data.

```bash
npm install --legacy-peer-deps   # at the repository root
npm run dev                      # Vite dev server, http://localhost:5173
npm run build                    # production build to demo/dist
npm test --workspace=demo        # the demo's own tests
```

## What you can try

| Control | What it does |
|---|---|
| **Example** | Loads one of the synthetic diagrams of [`examples/valid/`](../examples/valid/README.md), the demo's own example for two FHIR versions, or an empty diagram. **Reload** opens the example again, without your changes. After you opened a file of your own, the list names no example. The referral pathway has mappings of all three workflow patterns, FHIR extensions, statements about FHIR elements and an `annotationRef` |
| **FHIR versions** | Switches R4, R4B and R5 on and off; several can be on at once. Calls `modeler.get('fhirMappingServices').setFhirVersions([…])`. The first active version (underlined) is the default for new mappings, and the last one cannot be switched off. The properties panel has the same buttons; both follow each other. Mappings in the diagram keep the version they were created with |
| **Badges**, **Comments** | Show or hide the `FM` badges and the generated BPMN comments. The same switches are in the properties panel; both follow each other |
| **Open BPMN…**, **Save BPMN** | Open a `.bpmn` file from disk; download the current diagram. When a file cannot be shown, for example because it has no diagram layout, the open diagram stays and the message says why |
| **Export for** | The FHIR version the export writes: one of the active versions. One export writes one version |
| **Export FHIR XML** | Runs `exportFhirXml()` with the current catalog and shows the warnings and the XML before you download it. A warning names its BPMN element; click the id to select it. The warnings stay in the diagram and in the findings list until the diagram changes, see [Findings](#findings-trial-of-bpm-plus-diagnostics) |
| **Export ConceptMap (experimental)** | Runs `exportConceptMap()`: all mappings of the diagram, for every FHIR version, in one `ConceptMap`. The selection under **Export for** has no influence |
| **Findings** below the diagram | The findings of four sources in one list with filters. Click a row to go to its element. Click the title to open or close the list; it opens by itself after an export with warnings, after opening a file with import warnings and when a file cannot be opened |
| Properties panel → **FHIR mapping** | The mapping list with search and filters, the mapping editor, the FHIR versions and the FHIR package list |

### One element mapped for R4 and R5

Choose the example **Two FHIR versions**
([`src/examples/two-fhir-versions.bpmn`](src/examples/two-fhir-versions.bpmn)).
It switches R4 and R5 on. Each task has one mapping per version:

- "Order synthetic test" and "Analyse synthetic specimen" have the same resource
  type in both versions.
- "Transport synthetic specimen" has `Task` in R4 and `Transport` in R5, a type
  that R4 does not have.

Switch **Comments** on to see the version of every mapping in the diagram, then
export once for R4 and once for R5. The export for one version reports the
mapping of the transport task that belongs to the other version. To create such
mappings yourself, add a mapping while both versions are on and choose both in
the editor.

### Loading a FHIR package

**The demo loads FHIR packages at run time.** When the page opens, it requests
the core package of R4 from `packages2.fhir.org`, which redirects to
`packages-cdn.fhir.org`, scans it in the browser and keeps the resulting index
in the browser's IndexedDB. The next visit needs no request. A bar over the
diagram shows what is being loaded; if that fails, it offers **Retry**.

| Request | When | Download |
|---|---|---|
| `hl7.fhir.r4.core` `4.0.1` | The page opens | 4.5 MB |
| `hl7.fhir.r4b.core` `4.3.0` | R4B is switched on | 14.4 MB |
| `hl7.fhir.r5.core` `5.0.0` | R5 is switched on, or the example with two versions is opened | 17.1 MB |
| A package you name | **FHIR mapping → FHIR packages → Load package** | depends on the package |

These are the only requests the demo makes to other hosts. They carry the
package name and version and, as any web request does, the visitor's IP address;
no model content is sent. The notice on the page says so. Neither the build of
the demo nor the Docker preview downloads a package, so the build works offline
and the page needs a connection on the first visit.

The demo is configured for resource types, profiles and extensions
(`kinds: ['resource', 'profile', 'extension']`). Under **FHIR packages**, enter a
package name and, optionally, a version (without one the newest release is
loaded), for example:

| Package | Version | Content |
|---|---|---|
| `hl7.fhir.uv.extensions.r4` | `5.4.1` | FHIR Extensions Pack for R4 |
| `hl7.fhir.uv.subscriptions-backport.r4` | `1.1.0` | R5 subscriptions in R4 (small) |
| `de.basisprofil.r4` | `1.5.0` | German base profiles |

An application can avoid these requests: it can scan the packages at build time
or point `registry` to a server of its own. See
[FHIR packages](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/)
in the documentation.

## German

Open the demo with `?lang=de` in the address, and the group **FHIR mapping**, the badge title
and the messages of the extension are German. The demo's own texts and those of bpmn-js stay
English. See
[Translations](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/translations/)
in the documentation.

## Findings: trial of bpm-plus-diagnostics

The demo tries out
[bpm-plus-diagnostics](https://github.com/forschungsgruppe-digital-health/bpm-plus-diagnostics),
a layer of the same research group that shows findings of several sources in one
place. **Only the demo installs it.** The extension has no dependency on it: it
looks up the service by name and works without it.

| Source in the list | What it reports |
|---|---|
| `fhir-export` | The warnings of **Export FHIR XML**. A marker on the shape leads to those with an element. They describe the diagram as it was exported: any change, an undo or another file removes them, and the next export brings the current ones |
| `import` | What bpmn-js could not read in a file |
| `fhir-mapping` | Reported by the extension: a FHIR package that could not be loaded, and problems of the package form. They belong to no element and stay whatever is selected, until they are solved. **Retry** loads the package again, **Dismiss** removes a problem of the form |
| `external` | Errors of the group **FHIR mapping** that belong to the selected element: of the search and of adding or changing a mapping. A click also opens the group at the error |

"No findings" is no all-clear. Errors inside an open mapping are shown only there.

The export has no severities, so all of its warnings are shown as warnings. The
warnings of **Export ConceptMap** are only in its dialog.

The package is a release candidate that calls itself experimental. The version in
`package.json` is exact on purpose: the tag `latest` on npmjs.com is an empty
placeholder.

If your `.npmrc` sends the scope `@forschungsgruppe-digital-health` to GitHub
Packages, `npm ci` still works, because the lockfile names npmjs.com. To install
the package elsewhere, name the registry:

```bash
npm install --save-exact @forschungsgruppe-digital-health/bpm-plus-diagnostics@0.1.0-rc.3 --@forschungsgruppe-digital-health:registry=https://registry.npmjs.org
```

What the trial has shown so far:

- **An error of the package form belongs to no element**, but the panel knows only
  errors of the selected one. The extension therefore reports it as a finding of
  the application instead. The group has no red dot for it.
- **On a connection the marker covers part of the FM badge.** The badge sits just
  before the middle of the line and the marker on the middle. On a shape they have
  different corners.

## Use with bpmn-extension-medical-terminology

[bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
(`mt:` namespace) is a package of its own. **It is not a dependency of this
demo, and its terminology editor is not part of it.**

What the demo does show is that the data of both coexists:

- It registers the `mt:` moddle descriptor next to the `fm:` descriptor. The
  descriptor is the copy the extension's tests use,
  [`extension/test/fixtures/medical-terminology.moddle.json`](../extension/test/fixtures/README.md)
  (a verbatim copy of that package's descriptor; origin and version are
  recorded there). It is data, not code.
- The examples "Referral pathway" and "Vital sign" carry pre-annotated,
  synthetic `mt:annotations`. They survive opening, editing and saving.
- An element mapping binds a FHIR element to such an annotation with
  `annotationRef`. Select the data store "Synthetic patient record" in the
  referral pathway and open the `Condition` mapping: `Condition.code` is bound
  to the annotation `mt-ann-1`. When you add an element mapping on an element
  that has annotations, the panel offers them.
- The FHIR export uses the bound coding; how is described in
  [`docs/export.md`](../docs/export.md). The demo also sets
  `includeTerminology`, which writes the annotations of a flow node to
  `action.code`.

In an application that installs both packages, register
`TerminologyModdleDescriptor` of the terminology package instead of the copy,
and add its modules to `additionalModules`.

## Structure

| File | Content |
|---|---|
| `index.html` | Page: header with the selectors and switches, toolbar, notice, modeler, export dialog |
| `src/main.js` | Modeler set-up and the controls |
| `src/fhir-versions.js` | The FHIR version buttons, the version of the export and the loading bar |
| `src/fit-diagram.js` | Shows the whole diagram beside the palette |
| `src/open-diagram.js` | Opens a file, and keeps the open diagram when that fails |
| `src/examples/` | The example with two FHIR versions; the conformance checks of the repository cover it |
| `src/export-dialog.js` | Export preview: warnings, XML, download and copy |
| `src/diagnostics.js` | The modules, options and stylesheets of bpm-plus-diagnostics, and the findings list |
| `src/export-findings.js` | Turns the warnings of the export into findings and removes them when the diagram changes |
| `src/style.css` | Styles of the page; the panel's own styles come from the package |
| `test/` | Tests of the findings and of opening a file, in a real modeler, and of the built page, in a browser; all without a network |

The demo is deployed to GitHub Pages next to the documentation site
(`BASE_PATH` sets the sub-path; see `vite.config.js`).
