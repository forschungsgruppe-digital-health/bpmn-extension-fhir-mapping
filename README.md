# BPMN Extension FHIR Mapping

[![CI](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/actions/workflows/validate.yml/badge.svg)](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/actions/workflows/validate.yml)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` is a
[bpmn.io](https://bpmn.io) extension that annotates BPMN 2.0 elements with
[HL7 FHIR](https://hl7.org/fhir/) resource types and profiles as *mapping
targets*: this task produces an `Observation`, this data object is a
`DocumentReference` conforming to a given profile.

The mappings are stored in the BPMN file as a FHIR `ConceptMap`, in standard BPMN 2.0
`extensionElements`. Tools that preserve unknown extension elements can open and
save such a diagram without loss. An editor based on bpmn-js but without this
extension [deletes the mappings](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/schema/#bpmn-js-without-this-extension)
of an element when its type is changed, and does not copy them. FHIR tools can
read the mappings.

**[Try the demo](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/demo/)** ·
**[Documentation](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/)** ·
**[Map a diagram, step by step](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/map-a-diagram/)**

![The demo modeler: a task "Measure blood pressure" with the FM badge, and its mapping to Observation with the role output in the properties panel](docs-site/src/assets/map-a-diagram/mapping.png)

> **Not for production use — AI-generated working basis.** This extension was
> created by *vibe coding* with an AI coding agent, not by *augmented coding*:
> the code, tests and documentation were generated largely autonomously and
> have not been reviewed line by line by a human developer. The repository is
> a working basis and an internal test of the research group. Do not use it in
> production or in any clinical setting.

> **Research software — synthetic data only.** Do not commit or submit real
> patient data to this repository; all examples and tests use synthetic data.
> See [SECURITY.md](SECURITY.md).

## Status

Early development: there are release candidates only. The XML format is
[decided](docs/adr/0009-store-mappings-as-conceptmap.md); the API and the FHIR
export may still change. The properties panel, the `FM` badge, the generated
comments, the FHIR catalog for R4, R4B and R5 and the FHIR XML export exist;
the export of all mappings as one `ConceptMap` is experimental. The bpmnlint
plugin is available in the repository, not on npm. The documentation lists
[what exists today](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/#what-exists-today).

## Install

```bash
npm install @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping@rc
```

Keep the `@rc` until a stable version is out: without it, npm installs an empty
placeholder version. The package is ESM-only, ships its sources without a build
step and has no runtime dependencies. Your application supplies the peer
dependencies:

| Peer dependency | Minimum |
|---|---|
| `bpmn-js` | 18.9.1 |
| `bpmn-js-properties-panel` | 5.45.0 |
| `@bpmn-io/properties-panel` | 3.35.1 |

Every pull request is tested with these versions and with newer ones.

## Quick start

The page needs the two containers, and the canvas needs a height:

```html
<div style="display: flex; height: 100vh">
  <div id="canvas" style="flex: 1"></div>
  <div id="properties" style="width: 320px; overflow: auto"></div>
</div>
```

`createDefaultFhirMappingModule()` returns one bpmn-js module with the FHIR
catalog (FHIR R4 by default), the **FHIR mapping** group of the properties
panel, the `FM` badge and the generated comments:

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  createDefaultFhirMappingModule,
  FhirMappingModdleDescriptor
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';

// Styles of bpmn-js and the properties panel. Leave them out if your application loads them already.
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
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

await modeler.createDiagram(); // or importXML(xml)
```

This entry point needs a bundler such as Vite.

**With the defaults, the browser of every user downloads the FHIR R4 core
package (4.5 MB) from `packages2.fhir.org` on first use.** To avoid that, scan
the packages when you build your application:
[Network and privacy](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/privacy/).

Where to go from here:

- [Getting started](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/getting-started/): read and edit mappings in code,
  export FHIR XML, check a diagram, and the names of every entry point.
- [Configuration](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/configuration/): FHIR versions, packages and the
  annotatable BPMN element types.
- [FHIR catalog](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-catalog/): search, filters, several FHIR versions
  and the functions of the entry point `…/fhir`.
- [FHIR packages](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/): registries, loading, and scanning at
  build time with the Vite plugin or the command
  [`fdh-fhir-index`](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/#without-a-registry-in-the-browser).
- [XML format](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/schema/): the `ConceptMap` of an element. The namespace
  `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1`
  (prefix `fm`) only marks generated comments.
- [FHIR export](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/export/): what is written and what is reported.

## Compatibility

- Node.js 22 (22.12 or later) or 24; current Chrome, Edge, Firefox and Safari.
  See [Supported environments](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/supported-environments/).
- Designed for use with
  [bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology):
  both store their data side by side, and neither depends on the other. See
  [Use with bpmn-extension-medical-terminology](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/compatibility/).
- [Several extensions in one editor](https://github.com/forschungsgruppe-digital-health/bpm-plus-diagnostics/blob/dev/docs/several-extensions.md):
  a modeler with this extension, bpmn-extension-medical-terminology,
  bpmn-extension-synthea-module and bpm-plus-diagnostics, and the versions they need together.
- [Use with Camunda Modeler](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/camunda-modeler/).

## Development

```bash
npm install --legacy-peer-deps
npm run validate   # the full gate, the same one CI runs
npm run dev        # demo modeler
```

`xmllint` (libxml2) is needed for the XSD checks. [CONTRIBUTING.md](CONTRIBUTING.md)
has the rest, including a
[local preview in Docker](CONTRIBUTING.md#local-preview-in-docker). In the
repository: [architecture](docs/ARCHITECTURE.md), [decisions](docs/adr/),
[requirements](docs/requirements.md), [research](docs/research/README.md),
[concepts](docs/concepts.md), [demo](demo/README.md) and
[XML Schema](schema/README.md).

## Citation

To cite this software, use the metadata in [`CITATION.cff`](CITATION.cff);
GitHub shows it under "Cite this repository".

## Funding

This extension was developed as part of the research project
**[MiHUB – Medical Informatics Hub](https://mihubx.de/mihub/)**, a Digital Progress
Hub of the German
[Medical Informatics Initiative (MII)](https://www.medizininformatik-initiative.de/).

This work is funded by the German Federal Ministry of Research, Technology and
Space (Bundesministerium für Forschung, Technologie und Raumfahrt, BMFTR) under
grant number **01ZZ2506A** (01/2026 – 12/2029). The responsibility for the content
of this publication lies with the authors.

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
