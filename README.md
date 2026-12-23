# BPMN Extension FHIR Mapping

[![CI](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/actions/workflows/validate.yml/badge.svg)](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/actions/workflows/validate.yml)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Project: MiHUB](https://img.shields.io/badge/Project-MiHUB-blue)](https://mihubx.de/mihub/)
[![Project: MII](https://img.shields.io/badge/Project-MII-blue)](https://www.medizininformatik-initiative.de/)

`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` is a
[bpmn.io](https://bpmn.io) extension that annotates BPMN 2.0 elements with
[HL7 FHIR](https://hl7.org/fhir/) resource types and profiles as *mapping
targets*: this task produces an `Observation`, this data object is a
`DocumentReference` conforming to a given profile.

The mappings are stored in the BPMN file as a FHIR `ConceptMap`, in standard BPMN 2.0
`extensionElements`. BPMN tools that do not know the extension keep the model
intact, and FHIR tools can read the mappings.

The extension is developed in the research project **MiHUB – Medical Informatics
Hub**, funded by the German Federal Ministry of Research, Technology and Space
(BMFTR). See [Project context](#project-context) and [Funding](#funding).

> **Not for production use — AI-generated working basis.** This extension was
> created by *vibe coding* with an AI coding agent, not by *augmented coding*:
> the code, tests and documentation were generated largely autonomously and
> have not been reviewed line by line by a human developer. The repository is
> a working basis and an internal test of the research group. Do not use it in
> production or in any clinical setting.

> **Status: early development.** No version has been published. The XML format is
> [decided](docs/adr/0009-store-mappings-as-conceptmap.md); the API and the
> FHIR export may still change. See [Status](#status) for what exists today.

> **Research software — synthetic data only.** Do not commit or submit real
> patient data to this repository; all examples and tests use synthetic data.
> See [SECURITY.md](SECURITY.md).

## Status

| Capability | State |
|---|---|
| Repository scaffold, conformance tools, CI, release automation | available |
| Mappings stored as a FHIR `ConceptMap` in the BPMN file | available ([format decision](docs/adr/0009-store-mappings-as-conceptmap.md)) |
| `fm:` moddle descriptor for the marker of generated comments, and generated XML Schema | available |
| bpmnlint plugin `bpmnlint-plugin-fhir-mapping` | available (six rules) |
| Programmatic read/write helpers with undo/redo; mappings survive copy, paste and change of the element type | available |
| Configuration: FHIR versions, packages, annotatable BPMN element types | available |
| FHIR extensions on a mapping, including cross-version backports | available |
| FHIR catalog that loads the configured FHIR packages and scans them for resource types, profiles and extensions (R4, R4B, R5 and implementation guides) | available ([reference](extension/src/fhir/README.md)) |
| Loading from an npm-compatible FHIR registry in the browser, with a persistent cache, or scanning at build time for offline use | available |
| Properties panel with search over the loaded FHIR packages | available |
| Filtering and grouping by what the packages state: category, workflow pattern, maturity, standards status, package | available |
| Several FHIR versions at the same time, also on one BPMN element | available |
| "FM" badge and generated BPMN comments that make mappings visible and printable | available |
| One-call setup `createDefaultFhirMappingModule()` with runtime FHIR version switching | available |
| FHIR export (`PlanDefinition` bundle as objects or FHIR XML; R5 experimental) | available ([rules and limits](docs/export.md)) |
| Export of all mappings of a diagram as one `ConceptMap` | experimental |
| Demo modeler with all of the above | available ([`demo/`](demo/README.md)) |
| Documentation site with generated API reference; GitHub Pages preview on every push to `dev` | available ([needs Pages to be enabled](CONTRIBUTING.md#documentation-site-and-github-pages)) |

## Project context

[MiHUB](https://mihubx.de/mihub/) is a Digital Progress Hub (*Digitaler
FortschrittsHub Gesundheit*) of the German
[Medical Informatics Initiative (MII)](https://www.medizininformatik-initiative.de/).
It builds a service-oriented infrastructure for cancer care and research across
the sectors of the health system. The overarching scenario is the care of people
with lung cancer, from early detection through diagnosis and treatment to
aftercare and long-term follow-up.

TU Dresden leads the consortium. The partners are the Medical University
Lausitz – Carl Thiem in Cottbus, Klinikum Chemnitz and Hochschule Mittweida.

**Where this extension fits.** The research group
[Digital Health](https://tu-dresden.de/bu/wirtschaft/winf/digital-health) at TU
Dresden leads work package 3 (AP3), which models the lung cancer pathway in BPMN
2.0 and turns it into a computer-interpretable specification with HL7 FHIR
(task 3.2). The planned result is a FHIR Implementation Guide of the pathway
(deliverable D3.2). The extension is meant to support that step: a modeller
states on the BPMN element which FHIR resource type or profile it maps to, and
the export derives a FHIR `PlanDefinition` bundle from the diagram
([rules and limits](docs/export.md)). The published pathway models do not contain
such mappings yet.

| Repository | What it holds |
|---|---|
| [mihub-lung-cancer-pathway](https://github.com/forschungsgruppe-digital-health/mihub-lung-cancer-pathway) ([DOI](https://doi.org/10.5281/zenodo.20943916)) | The pathway as BPMN models: what happens, when and by whom |
| [mihub-lung-cancer-pathway-data-elements](https://github.com/forschungsgruppe-digital-health/mihub-lung-cancer-pathway-data-elements) | The clinical data elements that are recorded and exchanged along the pathway |
| [bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology) | BPMN extension for the medical meaning of an element: codes such as SNOMED CT or LOINC |
| **bpmn-extension-fhir-mapping** (this repository) | BPMN extension for the FHIR resource type or profile of an element |

This repository contains no models and no data of the project. The extension is
not specific to lung cancer: it works with every BPMN 2.0 model.

## Install

The package will be published to GitHub Packages. Once a release exists:

```ini
# .npmrc
@forschungsgruppe-digital-health:registry=https://npm.pkg.github.com
```

```bash
npm install @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping
```

`bpmn-js`, `bpmn-js-properties-panel` and `@bpmn-io/properties-panel` are peer
dependencies supplied by your application. The package is ESM-only, ships its
sources without a build step, and has no runtime dependencies.

## Quick start

`createDefaultFhirMappingModule()` returns one bpmn-js module with the FHIR
catalog (FHIR R4 by default), the **FHIR mapping** group of the properties
panel, the "FM" badge and the generated comments. With the defaults, the first
use [downloads FHIR packages from a public server](#fhir-packages-what-is-downloaded-and-how-to-avoid-it).
Register the moddle descriptor next to it:

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  createDefaultFhirMappingModule,
  FhirMappingModdleDescriptor
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';

const modeler = new BpmnModeler({
  container: '#canvas',
  propertiesPanel: { parent: '#properties' },
  additionalModules: [
    BpmnPropertiesPanelModule,
    BpmnPropertiesProviderModule,
    createDefaultFhirMappingModule()
  ],
  moddleExtensions: { fm: FhirMappingModdleDescriptor }
});
```

The first argument takes [`createMappingConfig()`](#configuration) overrides,
the second display and catalog options:

```js
createDefaultFhirMappingModule(
  { fhirVersion: '4.3.0', kinds: ['resource', 'profile', 'extension'] },
  { showComments: true }
);
```

The user switches FHIR versions in the properties panel. In code, name the
active ones; mappings already in the diagram keep the version they were created
with:

```js
await modeler.get('fhirMappingServices').setFhirVersions(['R4', 'R5']); // the first is the default
```

Export FHIR XML:

```js
import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';

const { xml, warnings } = await exportFhirXml(modeler.getDefinitions(), {
  catalog: modeler.get('fhirMappingServices').catalog
});
```

`…/modeler` and `…/properties-panel` import the bpmn-js properties-panel
libraries and need a bundler (Vite, webpack, Rollup, esbuild). The main entry
point, `…/fhir` and `…/export` also load in plain Node.js; this is why
`createDefaultFhirMappingModule` is not exported from the main entry point.

### FHIR packages: what is downloaded and how to avoid it

The extension contains no FHIR content and no list of resource types. It scans
FHIR packages for what can be selected and exported
([ADR-0007](docs/adr/0007-no-fhir-content-scan-packages.md)). **With the
defaults, the browser of every user downloads the core package of each active
FHIR version on first use:**

| FHIR version | Package | Download | Index kept in the browser |
|---|---|---|---|
| R4 (default) | `hl7.fhir.r4.core` 4.0.1 | 4.5 MB | 635 kB |
| R4B | `hl7.fhir.r4b.core` 4.3.0 | 14.4 MB | 644 kB |
| R5 | `hl7.fhir.r5.core` 5.0.0 | 17.1 MB | 603 kB |

- The requests go to `packages2.fhir.org`, which redirects to
  `packages-cdn.fhir.org`. These third-party servers see the name of the package
  and the IP address of the user. Nothing from the diagram is sent. A content
  security policy has to allow both hosts.
- The index is kept in the browser's IndexedDB, so a package is downloaded once.
  `cache: false` turns that off.

To avoid every request to a third party, scan the packages when you build your
application:

```js
// vite.config.js
import { fhirMappingVitePlugin } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite';
export default { plugins: [fhirMappingVitePlugin({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] })] };

// application
import indexes from 'virtual:fdh-fhir-packages';
createDefaultFhirMappingModule({}, { indexes, autoLoad: false, showPackages: false });
```

`autoLoad: false` forbids requests the user does not ask for, and
`showPackages: false` removes the form with which a user can load a further
package. Without Vite, the command `fdh-fhir-index` does the same. Alternatively,
point `registry` in the configuration to a server of your own. Details:
[`extension/src/fhir/README.md`](extension/src/fhir/README.md#build-time-indexing).

### Read and edit mappings in code

Edits go through the bpmn-js command stack, so they can be undone:

```js
import {
  addMapping, updateMapping, removeMapping, getMappings
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const ctx = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
const element = modeler.get('elementRegistry').get('Task_1');

const mapping = addMapping(element, {
  resourceType: 'Observation',
  fhirVersion: '4.0.1',
  packageName: 'hl7.fhir.r4.core',
  packageVersion: '4.0.1',
  role: 'output',
  elements: [
    { path: 'Observation.status', value: 'final' },
    { path: 'Observation.code', system: 'https://example.invalid/fhir/CodeSystem/synthetic-codes', value: 'SYN-001' }
  ]
}, ctx);

// One element for several FHIR versions: a list is added in one undo step.
addMapping(element, ['4.0.1', '5.0.0'].map(fhirVersion => ({ resourceType: 'Task', fhirVersion })), ctx);

updateMapping(element, mapping.id, { label: 'Blood pressure' }, ctx);
getMappings(element); // plain objects, new on every call: compare them by id
removeMapping(element, mapping.id, ctx);
```

`role` is `'input'` or `'output'`. Only mappings of activities and events have one.

An application that uses neither the properties panel nor the diagram module adds
`FhirMappingCopyModule` from the main entry point to `additionalModules`. Without it,
bpmn-js drops the mappings when a user copies an element or changes its type.

### Configuration

The defaults are FHIR R4 (`4.0.1`, package `hl7.fhir.r4.core`), resource types
and profiles, and a [default list of annotatable BPMN element types](extension/src/config/mapping-config.json).
`createMappingConfig()` merges your settings into them:

```js
import { createMappingConfig } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const config = createMappingConfig({
  fhirVersions: ['R4', 'R5'],           // both core packages; the first is the default
  packages: ['de.basisprofil.r4@1.5.0'], // loaded in addition
  kinds: ['resource', 'profile', 'extension'],
  includeTypes: ['bpmn:MessageFlow'],
  excludeTypes: ['bpmn:SequenceFlow']
});
```

### Public API by entry point

| Entry point | Names |
|---|---|
| `…/modeler` | `createDefaultFhirMappingModule(config?, options?)`, `FhirMappingModdleDescriptor`; service `fhirMappingServices` with `config`, `catalog`, `ready()`, `setFhirVersions()`, `setFhirVersion()`, `setConfig()` |
| `…/properties-panel` | `createFhirMappingModule({ catalog, config })`, `createFhirMappingServices`, `createFhirMappingPropertiesPanelModule`, the properties-panel module alone (default export), entry ids such as `FHIR_MAPPING_GROUP_ID`, the event names `FHIR_MAPPING_ERROR_EVENT` and `FHIR_MAPPING_PACKAGES_CHANGED_EVENT`, `getTerminologyAnnotations` |
| `…/diagram` | The diagram module (default export) with the services `fhirMappingBadgeRenderer` and `fhirMappingCommentVisibility`; `BADGES_CHANGED_EVENT`, `COMMENTS_CHANGED_EVENT`, `isGeneratedComment`, `getGeneratedCommentLines` |
| `…/fhir` | `createFhirCatalog`, `loadFhirPackage`, `toFhirMappingData`, `toFhirExtensionData`, `getFhirExtensionPackages`, `SUPPORTED_FHIR_VERSIONS`, … ([reference](extension/src/fhir/README.md)) |
| `…/export` | `exportFhirXml`, `exportFhir`, `exportFhirXmlFromBpmnXml`, `exportConceptMap` (experimental), `toFhirXml` ([reference](docs/export.md)) |
| main entry point | `FhirMappingModdleDescriptor`, the mapping helpers above, `FhirMappingCopyModule`, `createMappingConfig`, `isMappingTarget`, and the most used names of `…/fhir` and `…/export` |

The parts can be composed without the default module:
`createFhirMappingModule({ catalog: createFhirCatalog({ config }), config })`.

## XML format

The mappings of a BPMN element are one FHIR `ConceptMap` in its
`extensionElements`, in the form of FHIR R4
([ADR-0009](docs/adr/0009-store-mappings-as-conceptmap.md)). From
[`examples/valid/lab-order.bpmn`](examples/valid/lab-order.bpmn), shortened:

```xml
<bpmn:serviceTask id="Task_Analyse" name="Analyse specimen">
  <bpmn:extensionElements>
    <ConceptMap xmlns="http://hl7.org/fhir">
      <!-- left out: declaration of the properties role, label and package -->
      <status value="draft" />
      <group>
        <source value="https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types" />
        <target value="http://hl7.org/fhir/resource-types" />
        <targetVersion value="4.0.1" />
        <element>
          <code value="bpmn:ServiceTask" />
          <target id="fm-map-3">
            <!-- left out: role, label and package, each as an extension -->
            <code value="Observation" />
            <equivalence value="relatedto" />
            <product>
              <property value="Observation.meta.profile" />
              <value value="https://example.invalid/fhir/StructureDefinition/synthetic-lab-observation" />
            </product>
            <product>
              <property value="Observation.status" />
              <value value="final" />
            </product>
          </target>
        </element>
      </group>
    </ConceptMap>
  </bpmn:extensionElements>
</bpmn:serviceTask>
```

- One `target` is one mapping. Mappings for another FHIR version are in another `group`.
- FHIR tools can read the `ConceptMap`. Do not register a moddle descriptor for the
  FHIR namespace: bpmn-moddle would drop what the descriptor does not declare.
- A `ConceptMap` of another tool, with another `source`, is left alone.
- Files with elements `fm:mappings`, from before this form, are not read.

The lint plugin checks the stored mappings: the `ConceptMap` has the form of FHIR R4
and fits its BPMN element; every mapping has a target and a valid `id`, unique in the
element; roles and element paths are valid; a FHIR extension has a URL and is listed once.

The namespace `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1`
(prefix `fm`) has one element, `fm:generatedComment`. It marks a
`bpmn:TextAnnotation` as generated from mappings. The moddle descriptor
[`extension/src/moddle/fhir-mapping.json`](extension/src/moddle/fhir-mapping.json)
is its source of truth; the XML Schema [`schema/fhir-mapping.xsd`](schema/README.md)
is generated from it.

## Compatibility with bpmn-extension-medical-terminology

This extension is designed to be used together with
[bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
(`mt:` namespace). Both store their data side by side in the same
`bpmn:extensionElements`, and neither depends on the other. A statement about an
element of the target can point at an `mt:Annotation` on the same BPMN element
(`annotationRef`), so that a FHIR resource used as a mapping target can be
typed semantically, for example an `Observation` with a particular code. See
[`examples/valid/terminology-and-fhir-mapping.bpmn`](examples/valid/terminology-and-fhir-mapping.bpmn).
Editing mappings never changes `mt:` data; the tests and the roundtrip gate
check that both survive together. The properties panel offers the `mt:`
annotations of an element for binding, and the export writes the bound coding.

The terminology package is published to GitHub Packages only and is not
installed in this repository: tests and demo use a copy of its moddle
descriptor and pre-annotated diagrams. See
[`demo/README.md`](demo/README.md#use-with-bpmn-extension-medical-terminology).

## Repository layout

| Path | Purpose |
|---|---|
| `extension/` | Published package: `src/`, `test/`, `lint/bpmnlint-plugin-fhir-mapping/` |
| `schema/` | XML Schema of the `fm:` namespace, generated from the moddle descriptor |
| `demo/` | Private bpmn-js demo (npm workspace, not published); loads FHIR packages at run time |
| `examples/valid/`, `examples/invalid/` | Positive and negative BPMN fixtures |
| `tools/` | Deterministic conformance and packaging checks |
| `docs/` | Architecture, decisions, requirements, research, bpmn.io primer |
| `docs-site/` | Documentation site (Astro + Starlight), including the published FHIR extensions of the export |
| `docker/`, `compose.yaml` | Local Docker preview of the documentation site and the demo |
| `skills/` | Agent skills that orchestrate the checks |

## Development

```bash
npm install --legacy-peer-deps
npm run verify     # packages + versions + no FHIR content + conformance + tests
npm run dev        # demo modeler
```

Node.js 22 or later. `xmllint` (libxml2) is needed for the XSD checks. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

The documentation site is built from [`docs-site/`](docs-site/) and published
to GitHub Pages once [Pages is enabled](CONTRIBUTING.md#documentation-site-and-github-pages):

- Release site: <https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/>
- Preview of `dev`: <https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/preview/dev/>

It covers getting started, configuration, the properties panel, the diagram
badge and comments, FHIR packages, network and privacy, the FHIR export, use with
bpmn-extension-medical-terminology, the XML schema and namespace, and a
generated API reference. Build it locally with `npm run docs:install` and
`npm run docs:build`.

To look at the site and the demo without Node.js on the host, start the local
preview in Docker:

```bash
npm run preview:docker        # or: docker compose up --build --detach --wait
npm run preview:docker:down   # or: docker compose down
```

It serves the tree of the checked-out branch at
<http://localhost:8090/bpmn-extension-fhir-mapping/>, with the demo under
`/demo/` and the API reference under `/api/`. This is a preview on your machine,
bound to `127.0.0.1`, not a deployment; see
[CONTRIBUTING.md](CONTRIBUTING.md#local-preview-in-docker).

In the repository:

- [Requirements catalogue](docs/requirements.md)
- [Architecture (arc42)](docs/ARCHITECTURE.md)
- [Architecture decision records](docs/adr/)
- [Research and related work](docs/research/README.md)
- [FHIR export: correspondence rules, warnings and limits](docs/export.md)
- [What a BPMN extension is and how the bpmn.io libraries fit](docs/concepts.md)
- [XML Schema](schema/README.md)

## Funding

This work is part of the joint project **MiHUB – Medical Informatics Hub** in the
German Medical Informatics Initiative (MII). It is funded by the German Federal
Ministry of Research, Technology and Space (Bundesministerium für Forschung,
Technologie und Raumfahrt, BMFTR) under grant number **01ZZ2506A**
(01/2026 – 12/2029). The responsibility for the content of this publication lies
with the authors.

**Förderhinweis:** Dieses Artefakt ist im Rahmen des Verbundprojekts **MiHUB –
Medical Informatics Hub** als Teil der **Medizininformatik-Initiative (MII)**
entstanden. Das diesem Repository zugrunde liegende Vorhaben wurde mit Mitteln des
Bundesministeriums für Forschung, Technologie und Raumfahrt (BMFTR) unter dem
Förderkennzeichen 01ZZ2506A gefördert. Die Verantwortung für den Inhalt dieser
Veröffentlichung liegt bei den Autor:innen.

<p>
  <img src="https://mihubx.de/wp-content/uploads/2025/06/BMFTR.png" width="260" alt="Gefördert durch: Bundesministerium für Forschung, Technologie und Raumfahrt">
  <img src="https://mihubx.de/wp-content/uploads/2026/01/FortschrittsHubs_rgb_mihub.png" width="200" alt="Digitale FortschrittsHubs Gesundheit – MiHUB">
</p>

- Project: <https://mihubx.de/mihub/>
- Funding record: [Förderkatalog des Bundes, FKZ 01ZZ2506A](https://foerderportal.bund.de/foekat/jsp/SucheAction.do?actionMode=view&fkz=01ZZ2506A)
- Funder: BMFTR ([ROR 04pz7b180](https://ror.org/04pz7b180))

## Contact

Technische Universität Dresden, Faculty of Business and Economics, research group
[Digital Health](https://tu-dresden.de/bu/wirtschaft/winf/digital-health):
[digital-health@tu-dresden.de](mailto:digital-health@tu-dresden.de). Please report
bugs and requests as an
[issue](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/issues).

## License

MIT — see [LICENSE](LICENSE). bpmn-js is distributed under the bpmn.io license,
which requires the bpmn.io watermark to stay visible in applications built on
it; see <https://bpmn.io/license/>. FHIR® is a registered trademark of Health
Level Seven International.
