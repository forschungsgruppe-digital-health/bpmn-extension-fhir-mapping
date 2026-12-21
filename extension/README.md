# @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping

A [bpmn.io](https://bpmn.io) extension that annotates BPMN 2.0 elements with
[HL7 FHIR](https://hl7.org/fhir/) resource types and profiles as mapping
targets. Mappings are stored as standard BPMN `extensionElements` in the `fm:`
namespace.

> **Status: early development.** The package is not published yet and the XML
> format is still a proposal. See the
> [repository README](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping#readme)
> for the current status.

## Use

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { fhirMappingModdle } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const modeler = new BpmnModeler({
  container: '#canvas',
  moddleExtensions: { fm: fhirMappingModdle }
});
```

Read and edit mappings; edits are undoable:

```js
import { addMapping, getMappings, toMappingData } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const ctx = { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') };
addMapping(element, { resourceType: 'Observation', role: 'output' }, ctx);
getMappings(element).map(toMappingData);
```

## Exports of the main entry point

| Group | Names |
|---|---|
| XML schema | `fhirMappingModdle`, `version` |
| Reading | `getMappings`, `getMapping`, `hasMappings`, `getMappingsContainer`, `getMappingsContainers`, `getUsedMappingIds`, `toMappingData`, `FM_TYPES` |
| Editing | `addMapping`, `updateMapping`, `removeMapping`, `createMappingId`, `isValidMappingId` |
| Configuration | `createMappingConfig`, `isMappingTarget`, `DEFAULT_MAPPING_CONFIG`, `FHIR_CORE_PACKAGES` |
| FHIR catalog | `createFhirCatalog`, `loadFhirPackage`, `isFhirPackageError`, `SUPPORTED_FHIR_VERSIONS` |

## Entry points

| Import | Content |
|---|---|
| `.` | Moddle descriptor, mapping helpers, configuration |
| `./moddle` | Raw JSON moddle descriptor |
| `./properties-panel` | bpmn-js UI: `createFhirMappingModule({ catalog, config })` and the properties-panel module |
| `./diagram` | Diagram module: `FM` badges and generated BPMN comments |
| `./export` | FHIR XML export (placeholder) |
| `./fhir` | FHIR catalog, package loading, module levels, extensions — see [`src/fhir/README.md`](src/fhir/README.md) |
| `./fhir/node` | Node-only build-time helpers for installed FHIR packages |
| `./vite` | Vite plugin exposing installed FHIR packages as `virtual:fdh-fhir-packages` |
| `./properties-panel.css` | Stylesheet for the properties panel |
| `./types` | TypeScript declarations, including the `FhirCatalog` contract |

The package is ESM-only, ships its sources without a build step, and has no
runtime dependencies. `bpmn-js`, `bpmn-js-properties-panel` and
`@bpmn-io/properties-panel` are peer dependencies.

## License

MIT — see [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
