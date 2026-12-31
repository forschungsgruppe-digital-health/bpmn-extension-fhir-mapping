# @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping

A [bpmn.io](https://bpmn.io) extension that annotates BPMN 2.0 elements with
[HL7 FHIR](https://hl7.org/fhir/) resource types and profiles as mapping
targets. The mappings of an element are stored as a FHIR `ConceptMap` in its standard
BPMN `extensionElements`.

> **Not for production use — AI-generated working basis.** This extension was
> created by *vibe coding* with an AI coding agent, not by *augmented coding*:
> the code, tests and documentation were generated largely autonomously and
> have not been reviewed line by line by a human developer. It is a working
> basis and an internal test of the research group. Do not use it in
> production or in any clinical setting.

> **Status: early development.** There are release candidates only, and the API and
> FHIR export may still change. See the
> [repository README](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping#status)
> for the current status.

## Install

There are release candidates only. npm installs them by their tag:

```bash
npm install @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping@rc
```

Keep the `@rc` until a stable version is out: without it, npm installs an empty
placeholder version. Your application supplies the peer dependencies:
`bpmn-js` 18.9.1, `bpmn-js-properties-panel` 5.45.0 and
`@bpmn-io/properties-panel` 3.35.1, or newer. Every pull request is tested with
these versions and with newer ones.

## Use

One call wires the FHIR catalog (FHIR R4 by default), the **FHIR mapping** group
of the properties panel, the `FM` badge and the generated comments. With the
defaults, the first use
[downloads FHIR packages from a public server](#fhir-packages-what-is-downloaded-and-how-to-avoid-it).
The page needs the two containers, and the canvas needs a height:

```html
<div style="display: flex; height: 100vh">
  <div id="canvas" style="flex: 1"></div>
  <div id="properties" style="width: 320px; overflow: auto"></div>
</div>
```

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

// Other FHIR versions at runtime, the default first; the open panel follows.
await modeler.get('fhirMappingServices').setFhirVersions(['R5', 'R4']);
```

`createDefaultFhirMappingModule(config?, options?)`: `config` takes the
overrides of `createMappingConfig()` (`fhirVersions` or `fhirVersion`,
`packages`, `registry`, `kinds`, `targetTypes`, `includeTypes`, `excludeTypes`);
`options` takes `showBadges`, `showComments`, `showMappings`, `showPackages`,
`searchDebounceMs`, `searchLimit`, and for the catalog `catalog`, `fetch`,
`cache`, `autoLoad`, `indexes`, `onError`, `loadTimeout`. The service
`fhirMappingServices` has `config`, `catalog`, `ready()`,
`setFhirVersions(versions)`, `setFhirVersion(version)` and
`setConfig(config, { catalog }?)`. `ready()` waits until nothing is loading any
more, for example before an export.

### FHIR packages: what is downloaded and how to avoid it

The package contains no FHIR content; it scans FHIR packages for what can be
selected and exported. **With the defaults, the browser of every user downloads
the core package of each active FHIR version on first use** (R4 4.5 MB, R4B
14.4 MB, R5 17.1 MB) and keeps the compact index (about 0.6 MB) in IndexedDB. The
requests go to `packages2.fhir.org`, which redirects to `packages-cdn.fhir.org`.
These third-party servers see the name of the package and the user's IP address;
nothing from the diagram is sent. A content security policy has to allow both
hosts.

To avoid every request to a third party, scan the packages when you build the
application:

```js
// vite.config.js
import { fhirMappingVitePlugin } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite';
export default { plugins: [fhirMappingVitePlugin({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] })] };

// application
import indexes from 'virtual:fdh-fhir-packages';
createDefaultFhirMappingModule({}, { indexes, autoLoad: false, showPackages: false });
```

`autoLoad: false` forbids requests the user does not ask for;
`showPackages: false` removes the form that loads a further package. Or point
`registry` in the configuration to a server of your own. Without Vite, `npx fdh-fhir-index --out-dir src/fhir-packages --fetch hl7.fhir.r4.core@4.0.1`
writes the same as files. See
[FHIR packages](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/#without-a-registry-in-the-browser).

### Read and edit mappings

Edits are undoable:

```js
import { addMapping, getMappings, updateMapping } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const ctx = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
const mapping = addMapping(element, { resourceType: 'Observation', role: 'output' }, ctx);
addMapping(element, [{ resourceType: 'Task' }, { resourceType: 'Patient' }], ctx); // one undo step
updateMapping(element, mapping.id, { label: 'Synthetic finding' }, ctx);
getMappings(element); // plain objects, new on every call: compare them by id
```

`role` is `'input'` or `'output'`. Set it only at activities and events. Mappings are
elements of the FHIR namespace: do not register a moddle descriptor for it. An
application without the properties panel and the diagram module adds
`FhirMappingCopyModule` to `additionalModules`, so that mappings survive copy, paste
and a change of the element type.

Export FHIR XML (one-way; reports what it cannot represent):

```js
import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';

const { xml, warnings } = await exportFhirXml(modeler.getDefinitions(), {
  catalog: modeler.get('fhirMappingServices').catalog
});
```

## Exports of the main entry point

| Group | Names |
|---|---|
| `fm:` namespace | `FhirMappingModdleDescriptor`, `version`, `FM_TYPES` |
| Reading | `getMappings`, `getMapping`, `hasMappings`, `getConceptMaps`, `getUsedMappingIds`, `hasMappingRole` |
| Editing | `addMapping`, `updateMapping`, `removeMapping`, `createMappingId`, `isValidMappingId`, `FhirMappingCopyModule` |
| Configuration | `createMappingConfig`, `isMappingTarget`, `DEFAULT_MAPPING_CONFIG`, `FHIR_CORE_PACKAGES` |
| FHIR catalog | `createFhirCatalog`, `loadFhirPackage`, `isFhirPackageError`, `SUPPORTED_FHIR_VERSIONS` |
| FHIR export | `exportFhir`, `exportFhirXml`, `exportFhirXmlFromBpmnXml`, `exportConceptMap`, `toFhirXml` |

## Entry points

| Import | Content |
|---|---|
| `.` | Moddle descriptor, mapping helpers, configuration, and the most used names of `./fhir` and `./export`. Loads in plain Node.js |
| `./modeler` | Composition root: `createDefaultFhirMappingModule(config?, options?)`, `FhirMappingModdleDescriptor`. Needs a bundler |
| `./moddle` | Raw JSON moddle descriptor |
| `./properties-panel` | bpmn-js UI: `createFhirMappingModule({ catalog, config })` and the properties-panel module. Needs a bundler |
| `./diagram` | Diagram module: `FM` badges and generated BPMN comments |
| `./export` | FHIR export: `PlanDefinition` bundle as objects or FHIR XML, all mappings as one `ConceptMap` (experimental). Loads in plain Node.js |
| `./fhir` | FHIR catalog, package loading, FHIR versions, extensions — see [FHIR catalog](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-catalog/) and [FHIR packages](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/fhir-packages/) |
| `./fhir/node` | Node-only build-time helpers that scan FHIR packages, installed or fetched by name |
| `./i18n` | Translations of the user interface: the German texts `de`, and `createTranslateModule(...dictionaries)` for the bpmn-js `translate` service. Loads in plain Node.js |
| `./vite` | Vite plugin exposing the scanned FHIR packages as `virtual:fdh-fhir-packages` |
| `./vite/client` | Types only: declares `virtual:fdh-fhir-packages` for TypeScript (`/// <reference types="…/vite/client" />`) |
| `./properties-panel.css` | Stylesheet for the properties panel |
| `./types` | TypeScript declarations, including the `FhirCatalog` contract |

The package is ESM-only, ships its sources without a build step, and has no
runtime dependencies. `bpmn-js`, `bpmn-js-properties-panel` and
`@bpmn-io/properties-panel` are peer dependencies.

## Supported environments

- **Node.js.** The package is tested with Node.js 22 and 24.
- **Browsers.** Current Chrome, Edge, Firefox and Safari. The platform features
  the code uses exist from Chrome and Edge 103, Firefox 113 and Safari 16.4;
  the automated tests run in the current Google Chrome only.
- **Without a bundler** the browser has to import JSON modules with import
  attributes: Chrome and Edge 123, Firefox 138, Safari 17.2.
- **Without `DecompressionStream`** a FHIR package cannot be unpacked in the
  browser. Scan the packages at build time (`./vite` or `fdh-fhir-index`); the
  browser then neither downloads nor unpacks anything.
- **Without `crypto.subtle`** (a page served over plain http, except from
  `localhost`) a downloaded FHIR package is not compared with the checksum of
  the registry.

The page
[Supported environments](https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/supported-environments/)
of the documentation lists each feature with its browser versions and says what
happens where one is missing.

## Funding

This package is developed in **[MiHUB – Medical Informatics Hub](https://mihubx.de/mihub/)**,
a joint project of the German Medical Informatics Initiative (MII). It is funded by the
German Federal Ministry of Research, Technology and Space (BMFTR) under grant number
**01ZZ2506A**. See the
[funding notice](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping#funding)
in the repository README.

## License

MIT — see [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
