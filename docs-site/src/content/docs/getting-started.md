---
title: Getting started
description: Install the package, register the fm moddle descriptor in bpmn-js, and read and edit FHIR mappings.
---

## Install

The package will be published to GitHub Packages. **No release exists yet**; once one does:

```ini title=".npmrc"
@forschungsgruppe-digital-health:registry=https://npm.pkg.github.com
```

```bash
npm install @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping
```

`bpmn-js`, `bpmn-js-properties-panel` and `@bpmn-io/properties-panel` are peer dependencies.
The [version matrix](/version-matrix/) lists the declared ranges and the versions the
repository's demo is built with.

## Register the descriptor

Register the moddle descriptor so that bpmn-js reads and writes `fm:` data as typed objects.
This part works today:

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { fhirMappingModdle } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const modeler = new BpmnModeler({
  container: '#canvas',
  moddleExtensions: { fm: fhirMappingModdle }
});
```

Without the descriptor, bpmn-js still loads and saves a diagram that contains `fm:` elements;
it just treats them as unknown extension content.

## Read and edit mappings

Edits go through the bpmn-js command stack, one step per call, so they can be undone and
redone:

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

Always edit through [`addMapping`](/api/functions/addmapping/),
[`updateMapping`](/api/functions/updatemapping/) and
[`removeMapping`](/api/functions/removemapping/). Mutating `fm:` moddle objects or their
arrays directly bypasses the command stack and breaks undo.

## The planned one-call setup

The editing experience in the modeler — properties panel, badge, generated comments,
FHIR catalog — is **planned**. The intended wiring, with the reserved public names, is:

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  fhirMappingModdle,
  createDefaultFhirMappingModule, // planned
  exportFhirXml                   // planned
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

The [API reference](/api/) is generated from the source and lists exactly what is exported
by the version this site was built from.

## Entry points

| Import | Content | State |
| --- | --- | --- |
| `…/bpmn-extension-fhir-mapping` | Moddle descriptor, mapping helpers, configuration | available |
| `…/moddle` | Raw JSON moddle descriptor | available |
| `…/types` | TypeScript declarations | available |
| `…/properties-panel`, `…/properties-panel.css` | Properties-panel module and stylesheet | placeholder; see [Properties panel](/properties-panel/) |
| `…/diagram` | Badge and generated comments | placeholder; see [Diagram](/diagram/) |
| `…/fhir` | FHIR package loading and catalog | placeholder; see [FHIR packages](/fhir-packages/) |
| `…/export` | FHIR XML export | placeholder; see [FHIR export](/export/) |

## Check a diagram

The repository ships a bpmnlint plugin with four rules for what the XML Schema cannot express:

| Rule | Checks |
| --- | --- |
| `mapping-requires-target` | every `fm:mapping` has a `resourceType` or a `profile`, and kind `profile` has a `profile` |
| `mapping-requires-id` | every mapping has a valid `id`, unique among the mappings of its BPMN element |
| `element-mapping-requires-path` | every `fm:elementMapping` has a `path` |
| `fhir-extension-requires-url` | every `fm:fhirExtension` has a `url` |

The plugin is a private workspace of the repository
(`extension/lint/bpmnlint-plugin-fhir-mapping/`) and is not published separately yet.
