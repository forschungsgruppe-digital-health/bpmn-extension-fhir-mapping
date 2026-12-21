# BPMN Extension FHIR Mapping

[![CI](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/actions/workflows/validate.yml/badge.svg)](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/actions/workflows/validate.yml)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` is a
[bpmn.io](https://bpmn.io) extension that annotates BPMN 2.0 elements with
[HL7 FHIR](https://hl7.org/fhir/) resource types and profiles as *mapping
targets*: this task produces an `Observation`, this data object is a
`DocumentReference` conforming to a given profile.

All mappings are stored as standard BPMN 2.0 `extensionElements` in the `fm:`
namespace, so BPMN tools that do not know the extension keep the model intact.

> **Status: early development.** No version has been published. The XML format
> is [proposed, not yet accepted](docs/adr/0002-namespace-prefix-and-moddle-shape.md)
> and may still change. See [Status](#status) for what exists today.

> **Research software — synthetic data only.** Do not commit or submit real
> patient data to this repository; all examples and tests use synthetic data.
> See [SECURITY.md](SECURITY.md).

## Status

| Capability | State |
|---|---|
| Repository scaffold, conformance tools, CI, release automation | available |
| `fm:` moddle descriptor and generated XML Schema | available ([proposed format](docs/adr/0002-namespace-prefix-and-moddle-shape.md)) |
| bpmnlint plugin `bpmnlint-plugin-fhir-mapping` | available (five rules) |
| Programmatic read/write helpers with undo/redo | available |
| Configuration: FHIR version, packages, annotatable BPMN element types | available |
| FHIR extensions on a mapping, including cross-version backports | data model available |
| Properties panel with search over loaded FHIR packages | planned |
| Loading FHIR packages from an npm-compatible FHIR registry | planned |
| Filtering by maturity level and by workflow pattern (definition, request, event) | planned |
| Generated BPMN comments that make mappings visible and printable | planned |
| FHIR export (`PlanDefinition` bundle as objects or FHIR XML; R5 experimental) | available ([rules and limits](docs/export.md)) |
| Documentation site and GitHub Pages preview | planned |
| FHIR XML export | planned |
| Documentation site with generated API reference; GitHub Pages preview on every push to `dev` | available ([needs Pages to be enabled](CONTRIBUTING.md#documentation-site-and-github-pages)) |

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

Register the moddle descriptor so that bpmn-js reads and writes `fm:` data.
This part works today:

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { fhirMappingModdle } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const modeler = new BpmnModeler({
  container: '#canvas',
  moddleExtensions: { fm: fhirMappingModdle }
});
```

Mappings can be read and edited programmatically. Edits go through the bpmn-js
command stack, so they can be undone:

```js
import {
  addMapping, updateMapping, removeMapping, getMappings, toMappingData
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const ctx = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
const element = modeler.get('elementRegistry').get('Task_1');

const mapping = addMapping(element, {
  resourceType: 'Observation',
  fhirVersion: '4.0.1',
  packageName: 'hl7.fhir.r4.core',
  packageVersion: '4.0.1',
  role: 'output',
  elements: [{ path: 'Observation.status', value: 'final', valueType: 'code' }]
}, ctx);

updateMapping(element, mapping, { label: 'Blood pressure' }, ctx);
getMappings(element).map(toMappingData);
removeMapping(element, mapping.id, ctx);
```

The defaults are FHIR R4 (`4.0.1`, package `hl7.fhir.r4.core`), resource types
only, and a [default list of annotatable BPMN element types](extension/src/config/mapping-config.json).
`createMappingConfig()` merges your settings into them:

```js
import { createMappingConfig } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const config = createMappingConfig({
  fhirVersion: '5.0.0',                 // selects hl7.fhir.r5.core
  kinds: ['resource', 'profile'],       // also offer profiles from the packages
  includeTypes: ['bpmn:MessageFlow'],
  excludeTypes: ['bpmn:SequenceFlow']
});
```

The editing experience in the modeler is **planned**. The intended wiring,
with the planned public names, is:

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  fhirMappingModdle,
  createDefaultFhirMappingModule, // planned: properties panel + diagram module + FHIR R4 catalog
  exportFhirXml
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';

const modeler = new BpmnModeler({
  container: '#canvas',
  propertiesPanel: { parent: '#properties' },
  additionalModules: [
    BpmnPropertiesPanelModule,
    BpmnPropertiesProviderModule,
    createDefaultFhirMappingModule()
  ],
  moddleExtensions: { fm: fhirMappingModdle }
});
```

Planned public API (names are reserved, not implemented):

| Name | Purpose |
|---|---|
| `createDefaultFhirMappingModule` | One-call bpmn-js module with the default configuration (FHIR R4) |
| `FhirMappingPropertiesPanelModule` | Properties-panel group for mappings (`…/properties-panel`) |
| `FhirMappingDiagramModule` | Generated BPMN comments (`…/diagram`) |
| `createFhirCatalog`, `loadFhirPackage` | FHIR package loading and search (`…/fhir`) |

## XML format

```xml
<bpmn:serviceTask id="Task_Analyse" name="Analyse specimen">
  <bpmn:extensionElements>
    <fm:mappings>
      <fm:mapping id="fm-map-1" resourceType="ServiceRequest" kind="resource"
                  fhirVersion="4.0.1" packageName="hl7.fhir.r4.core" packageVersion="4.0.1"
                  role="input" />
      <fm:mapping id="fm-map-2" resourceType="Observation" kind="profile"
                  profile="https://example.invalid/fhir/StructureDefinition/synthetic-lab-observation"
                  fhirVersion="4.0.1" packageName="example.synthetic.lab" packageVersion="0.0.1"
                  label="Synthetic laboratory observation" role="output">
        <fm:fhirExtension url="https://example.invalid/fhir/StructureDefinition/synthetic-extension" />
        <fm:elementMapping path="Observation.status" value="final" valueType="code" />
        <fm:elementMapping path="Observation.code" annotationRef="mt-ann-1" />
      </fm:mapping>
    </fm:mappings>
  </bpmn:extensionElements>
</bpmn:serviceTask>
```

| Element | Meaning |
|---|---|
| `fm:mappings` | Container, at most one per BPMN element |
| `fm:mapping` | One mapping target: a FHIR `resourceType`, a `profile` (canonical URL), or both |
| `fm:fhirExtension` | A FHIR extension that applies to the target, including cross-version extensions (R5 elements in R4) |
| `fm:elementMapping` | A statement about one element of the target: a fixed `value`, or an `annotationRef` |
| `fm:generatedComment` | Marker on a generated `bpmn:TextAnnotation` |

The lint plugin checks what the XML Schema cannot: every mapping has a valid,
per-element unique `id` and a target; every element mapping has a `path`;
every FHIR extension has a `url`.

Namespace: `https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/ns/fhir-mapping/v1`
(prefix `fm`). The moddle descriptor
[`extension/src/moddle/fhir-mapping.json`](extension/src/moddle/fhir-mapping.json)
is the source of truth; the XML Schema [`schema/fhir-mapping.xsd`](schema/README.md)
is generated from it. The complete proposed format is described in
[ADR-0002](docs/adr/0002-namespace-prefix-and-moddle-shape.md).

## Compatibility with bpmn-extension-medical-terminology

This extension is designed to be used together with
[bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
(`mt:` namespace). Both store their data side by side in the same
`bpmn:extensionElements`, and neither depends on the other. An element-level
mapping can point at an `mt:Annotation` on the same BPMN element
(`annotationRef`), so that a FHIR resource used as a mapping target can be
typed semantically, for example an `Observation` with a particular code. See
[`examples/valid/terminology-and-fhir-mapping.bpmn`](examples/valid/terminology-and-fhir-mapping.bpmn).
Editing `fm:` data never changes `mt:` data; the tests and the roundtrip gate
check that both survive together.

## Repository layout

| Path | Purpose |
|---|---|
| `extension/` | Published package: `src/`, `test/`, `lint/bpmnlint-plugin-fhir-mapping/` |
| `schema/` | XML Schema generated from the moddle descriptor |
| `demo/` | Private bpmn-js demo (npm workspace, not published) |
| `examples/valid/`, `examples/invalid/` | Positive and negative BPMN fixtures |
| `tools/` | Deterministic conformance and packaging checks |
| `docs/` | Architecture, decisions, requirements, research, bpmn.io primer |
| `docs-site/` | Documentation site (Astro + Starlight) |
| `skills/` | Agent skills that orchestrate the checks |

## Development

```bash
npm install --legacy-peer-deps
npm run verify     # packages + versions + conformance + tests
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
badge and comments, FHIR packages, the FHIR export, use with
bpmn-extension-medical-terminology, the XML schema and namespace, and a
generated API reference. Build it locally with `npm run docs:install` and
`npm run docs:build`.

In the repository:

- [Requirements catalogue](docs/requirements.md)
- [Architecture (arc42)](docs/ARCHITECTURE.md)
- [Architecture decision records](docs/adr/)
- [Research and related work](docs/research/README.md)
- [FHIR export: correspondence rules, warnings and limits](docs/export.md)
- [What a BPMN extension is and how the bpmn.io libraries fit](docs/concepts.md)
- [XML Schema](schema/README.md)

## Funding

This work is part of **MiHUB – Medical Informatics Hub**, a Digital Progress Hub
(Digitaler FortschrittsHub Gesundheit) of the German Medical Informatics
Initiative (MII).

MiHUB is funded by the German Federal Ministry of Research, Technology and Space
(Bundesministerium für Forschung, Technologie und Raumfahrt, BMFTR) under grant
number **01ZZ2506A** (01/2026 – 12/2029). The responsibility for the content of
this publication lies with the authors.

- Project: <https://mihubx.de/mihub/>
- Funding record: [Förderkatalog des Bundes, FKZ 01ZZ2506A](https://foerderportal.bund.de/foekat/jsp/SucheAction.do?actionMode=view&fkz=01ZZ2506A)
- Funder: BMFTR ([ROR 04pz7b180](https://ror.org/04pz7b180))

<details>
<summary>Förderhinweis (deutsch)</summary>

Das diesem Repository zugrunde liegende Vorhaben wurde mit Mitteln des
Bundesministeriums für Forschung, Technologie und Raumfahrt (BMFTR) unter dem
Förderkennzeichen 01ZZ2506A gefördert. Die Verantwortung für den Inhalt dieser
Veröffentlichung liegt bei den Autor:innen.

</details>

## License

MIT — see [LICENSE](LICENSE). bpmn-js is distributed under the bpmn.io license,
which requires the bpmn.io watermark to stay visible in applications built on
it; see <https://bpmn.io/license/>. FHIR® is a registered trademark of Health
Level Seven International.
