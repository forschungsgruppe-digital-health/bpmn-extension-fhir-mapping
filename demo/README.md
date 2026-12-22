# Demo

A private bpmn-js modeler that uses the extension the way an application does:
the modeler, the properties panel and
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`, wired through
its composition root `createDefaultFhirMappingModule()`.

It is a playground for trying the extension by hand. It is not published, and
it is **not a pass/fail gate**: conformance is decided by `npm run validate`.

> **Preview and evaluation only.** All examples are synthetic. Do not enter
> patient data.

```bash
npm install --legacy-peer-deps   # at the repository root
npm run dev                      # Vite dev server, http://localhost:5173
npm run build                    # production build to demo/dist
```

## What you can try

| Control | What it does |
|---|---|
| **Example** | Loads one of the synthetic diagrams of [`examples/valid/`](../examples/valid/README.md), or an empty diagram. The referral pathway has mappings of all three workflow patterns, FHIR extensions, element mappings and an `annotationRef` |
| **FHIR version** | R4, R4B or R5. Calls `modeler.get('fhirMappingServices').setFhirVersion(…)`: a new catalog for that release replaces the current one, and the export writes that release. Mappings already in the diagram keep the version they were created with; packages loaded for the previous release are dropped |
| **Badges**, **Comments** | Show or hide the `FM` badges and the generated BPMN comments. The same switches are in the properties panel; both follow each other |
| **Open BPMN…**, **Save BPMN** | Open a `.bpmn` file from disk; download the current diagram |
| **Export FHIR XML** | Runs `exportFhirXml()` with the current catalog and shows the warnings and the XML before you download it. A warning names its BPMN element; click the id to select it |
| **Export ConceptMap (experimental)** | Runs `exportConceptMap()`: BPMN element types to FHIR resource types, as documentation |
| Properties panel → **FHIR mapping** | The mapping list with search, filters for level, workflow pattern and kind, the mapping editor, and the FHIR package list |

### Loading a FHIR package

The demo loads the core package of the selected FHIR release from the registry
<https://packages.fhir.org> when it starts and when you select another release
(13–17 MB each), scans it in the browser and keeps the compact index in the
browser's IndexedDB, so the next visit needs no download. Under **FHIR mapping →
FHIR packages** the panel loads a further package in the same way. Enter a package name and, optionally, a version (without one the
newest release is loaded), for example:

| Package | Version | Content |
|---|---|---|
| `hl7.fhir.uv.extensions.r4` | `5.4.1` | FHIR Extensions Pack for R4 |
| `hl7.fhir.uv.subscriptions-backport.r4` | `1.1.0` | R5 subscriptions in R4 (small) |
| `de.basisprofil.r4` | `1.5.0` | German base profiles |

These are the only requests the demo makes. They carry the package name and, as
any web request does, your IP address; no model content is sent. The demo is
configured for resource types, profiles and extensions
(`kinds: ['resource', 'profile', 'extension']`).

## Use with bpmn-extension-medical-terminology

[bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
(`mt:` namespace) is published to GitHub Packages only, which needs an
authenticated registry. **It is therefore not a dependency of this demo, and
its terminology editor is not part of it.**

What the demo does show is that the two formats coexist:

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
| `src/export-dialog.js` | Export preview: warnings, XML, download and copy |
| `src/style.css` | Styles of the page; the panel's own styles come from the package |

The demo is deployed to GitHub Pages next to the documentation site
(`BASE_PATH` sets the sub-path; see `vite.config.js`).
