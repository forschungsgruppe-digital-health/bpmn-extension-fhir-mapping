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

## Entry points

| Import | Content |
|---|---|
| `.` | Moddle descriptor and package version |
| `./moddle` | Raw JSON moddle descriptor |
| `./properties-panel` | Properties-panel module (placeholder) |
| `./diagram` | Generated-comment diagram module (placeholder) |
| `./export` | FHIR XML export (placeholder) |
| `./fhir` | FHIR package loading and catalog (placeholder) |
| `./properties-panel.css` | Stylesheet for the properties panel |
| `./types` | TypeScript declarations |

The package is ESM-only, ships its sources without a build step, and has no
runtime dependencies. `bpmn-js`, `bpmn-js-properties-panel` and
`@bpmn-io/properties-panel` are peer dependencies.

## License

MIT — see [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
