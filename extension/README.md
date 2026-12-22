# @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping

A [bpmn.io](https://bpmn.io) extension that annotates BPMN 2.0 elements with
[HL7 FHIR](https://hl7.org/fhir/) resource types and profiles as mapping
targets. Mappings are stored as standard BPMN `extensionElements` in the `fm:`
namespace.

> **Not for production use — AI-generated working basis.** This extension was
> created by *vibe coding* with an AI coding agent, not by *augmented coding*:
> the code, tests and documentation were generated largely autonomously and
> have not been reviewed line by line by a human developer. It is a working
> basis and an internal test of the research group. Do not use it in
> production or in any clinical setting.

> **Status: early development.** The package is not published yet, and its API and
> FHIR export may still change. See the
> [repository README](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping#readme)
> for the current status.

## Use

One call wires the FHIR catalog (FHIR R4, loaded from the FHIR package registry
and cached in the browser; see [offline use](#offline-use)), the **FHIR
mapping** group of the properties panel, the `FM` badge and the generated
comments:

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  createDefaultFhirMappingModule,
  fhirMappingModdle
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
  moddleExtensions: { fm: fhirMappingModdle }
});

// Other FHIR versions at runtime, the default first; the open panel follows.
await modeler.get('fhirMappingServices').setFhirVersions(['R5', 'R4']);
```

`createDefaultFhirMappingModule(config?, options?)`: `config` takes the
overrides of `createMappingConfig()` (`fhirVersions` or `fhirVersion`, `packages`, `registry`,
`kinds`, `targetTypes`, `includeTypes`, `excludeTypes`); `options` takes
`showBadges`, `showComments`, `showMappings`, `showPackages`,
`searchDebounceMs`, `searchLimit`, and for the catalog `catalog`, `fetch`,
`cache`, `autoLoad`, `indexes`, `onError`, `loadTimeout`. The service `fhirMappingServices` has
`config`, `catalog`, `ready()`, `setFhirVersions(versions)`, `setFhirVersion(version)` and
`setConfig(config, { catalog }?)`. `ready()` waits until nothing is loading any more, for
example before an export.

### Offline use

The package contains no FHIR content. By default the browser downloads the core
package of every configured FHIR version (R4 5 MB, R4B 14 MB, R5 17 MB) from
`packages2.fhir.org` once, scans it and keeps the compact index (about 0.6 MB) in
IndexedDB. An application
that must not depend on the registry scans the packages when it is built:

```js
// vite.config.js
import { fhirMappingVitePlugin } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite';
export default { plugins: [fhirMappingVitePlugin({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] })] };

// application
import indexes from 'virtual:fdh-fhir-packages';
createDefaultFhirMappingModule({}, { indexes, autoLoad: false });
```

Without Vite, `npx fdh-fhir-index --out-dir src/fhir-packages --fetch hl7.fhir.r4.core@4.0.1`
writes the same as files. See the
[reference](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/blob/dev/extension/src/fhir/README.md).

### Read and edit mappings

Edits are undoable:

```js
import { addMapping, getMappings, toMappingData } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const ctx = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
addMapping(element, { resourceType: 'Observation', role: 'output' }, ctx);
addMapping(element, [{ resourceType: 'Task' }, { resourceType: 'Patient' }], ctx); // one undo step
getMappings(element).map(toMappingData);
```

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
| XML schema | `fhirMappingModdle`, `version` |
| Reading | `getMappings`, `getMapping`, `hasMappings`, `getMappingsContainer`, `getMappingsContainers`, `getUsedMappingIds`, `toMappingData`, `FM_TYPES` |
| Editing | `addMapping`, `updateMapping`, `removeMapping`, `createMappingId`, `isValidMappingId` |
| Configuration | `createMappingConfig`, `isMappingTarget`, `DEFAULT_MAPPING_CONFIG`, `FHIR_CORE_PACKAGES` |
| FHIR catalog | `createFhirCatalog`, `loadFhirPackage`, `isFhirPackageError`, `SUPPORTED_FHIR_VERSIONS` |
| FHIR export | `exportFhir`, `exportFhirXml`, `exportFhirXmlFromBpmnXml`, `exportConceptMap`, `toFhirXml` |

## Entry points

| Import | Content |
|---|---|
| `.` | Moddle descriptor, mapping helpers, configuration, and the most used names of `./fhir` and `./export`. Loads in plain Node.js |
| `./modeler` | Composition root: `createDefaultFhirMappingModule(config?, options?)`, `fhirMappingModdle`. Needs a bundler |
| `./moddle` | Raw JSON moddle descriptor |
| `./properties-panel` | bpmn-js UI: `createFhirMappingModule({ catalog, config })` and the properties-panel module. Needs a bundler |
| `./diagram` | Diagram module: `FM` badges and generated BPMN comments |
| `./export` | FHIR export: `PlanDefinition` bundle as objects or FHIR XML, ConceptMap (experimental). Loads in plain Node.js |
| `./fhir` | FHIR catalog, package loading, FHIR versions, extensions — see [`src/fhir/README.md`](src/fhir/README.md) |
| `./fhir/node` | Node-only build-time helpers for installed FHIR packages |
| `./vite` | Vite plugin exposing installed FHIR packages as `virtual:fdh-fhir-packages` |
| `./vite/client` | Types only: declares `virtual:fdh-fhir-packages` for TypeScript (`/// <reference types="…/vite/client" />`) |
| `./properties-panel.css` | Stylesheet for the properties panel |
| `./types` | TypeScript declarations, including the `FhirCatalog` contract |

The package is ESM-only, ships its sources without a build step, and has no
runtime dependencies. `bpmn-js`, `bpmn-js-properties-panel` and
`@bpmn-io/properties-panel` are peer dependencies.

## License

MIT — see [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
