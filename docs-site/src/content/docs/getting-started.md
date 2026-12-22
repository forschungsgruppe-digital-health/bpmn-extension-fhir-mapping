---
title: Getting started
description: Install the package, set up a bpmn-js modeler with one call, and read, edit and export FHIR mappings.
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

## One-call setup in a modeler

`createDefaultFhirMappingModule()` returns one bpmn-js module with everything wired: the
FHIR catalog (FHIR R4 by default), the **FHIR mapping**
group of the properties panel, the "FM" badge and the generated comments. Register the
moddle descriptor next to it so that bpmn-js reads and writes `fm:` data as typed objects.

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
```

:::caution[The first use downloads FHIR packages from a public server]
The extension contains no FHIR content. With the defaults, the browser of every user loads the
FHIR R4 core package (4.5 MB) from `packages2.fhir.org` once, which redirects to
`packages-cdn.fhir.org`. It is scanned for resource types and profiles, and a compact index is
kept in the browser for the next visit. These servers see the IP address of your users. How to
avoid the request: [Network and privacy](/privacy/#avoid-requests-to-a-third-party).
:::

The first argument takes the same
overrides as [`createMappingConfig`](/api/functions/createmappingconfig/); the second takes
display and catalog options:

```js
createDefaultFhirMappingModule(
  {
    fhirVersions: ['R4', 'R5'],                    // the first one is the default
    kinds: ['resource', 'profile', 'extension'],   // also offer extensions
    registry: 'https://packages2.fhir.org/packages',
    excludeTypes: ['bpmn:SequenceFlow']
  },
  { showComments: true, searchLimit: 25 }
);
```

See [Configuration](/configuration/) for every option, including how to
[switch the FHIR version at runtime](/configuration/#switch-the-fhir-version-at-runtime).

:::note[Bundler required for the modeler entry points]
`…/modeler` and `…/properties-panel` import the bpmn-js properties-panel libraries, which
are written for bundlers (Vite, webpack, Rollup, esbuild). The main entry point, `…/fhir`
and `…/export` have no such imports and also load in plain Node.js. That is why
`createDefaultFhirMappingModule` is **not** exported from the main entry point.
:::

Without the descriptor, bpmn-js still loads and saves a diagram that contains `fm:`
elements; it just treats them as unknown extension content.

## Compose the parts yourself

The default module is a convenience. Each part is available on its own:

```js
import { createFhirMappingModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';
import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const config = { kinds: ['resource', 'profile'] };
const catalog = createFhirCatalog({ config });   // or any object with the FhirCatalog contract

createFhirMappingModule({ catalog, config });    // panel group + badge + comments
```

`…/diagram` exports the badge and comment module alone, for a viewer or a modeler without a
properties panel.

## Read and edit mappings in code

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

`addMapping` also takes an array. All its mappings are added in one undo step, for example one
for each FHIR version:

```js
addMapping(element, [
  { resourceType: 'Task', fhirVersion: '4.0.1' },
  { resourceType: 'Transport', fhirVersion: '5.0.0' }
], ctx);
```

Always edit through [`addMapping`](/api/functions/addmapping/),
[`updateMapping`](/api/functions/updatemapping/) and
[`removeMapping`](/api/functions/removemapping/). Mutating `fm:` moddle objects or their
arrays directly bypasses the command stack and breaks undo.

## Export FHIR XML

```js
import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';

const { xml, warnings } = await exportFhirXml(modeler.getDefinitions(), {
  catalog: modeler.get('fhirMappingServices').catalog
});
```

See [FHIR export](/export/) for what is written and what is reported as a warning.

## Entry points

| Import | Content | Loads in plain Node.js |
| --- | --- | --- |
| `…/bpmn-extension-fhir-mapping` | Moddle descriptor, mapping helpers, configuration, and the most used names of the catalog and the export | yes |
| `…/modeler` | `createDefaultFhirMappingModule`, `fhirMappingModdle` — the one-call setup | no (bundler) |
| `…/properties-panel` | `createFhirMappingModule({ catalog, config })`, the properties-panel module, entry ids and event names — see [Properties panel](/properties-panel/) | no (bundler) |
| `…/diagram` | Badge and generated-comment module — see [Diagram](/diagram/) | yes, as a bpmn-js module |
| `…/fhir` | FHIR catalog, package loading, classification, extensions — see [FHIR packages](/fhir-packages/) | yes |
| `…/fhir/node` | Build-time helpers that scan FHIR packages: installed with npm, or fetched by name | yes (Node.js only) |
| `…/vite` | Vite plugin that exposes the scanned FHIR packages as `virtual:fdh-fhir-packages` | yes (build time) |
| `…/vite/client` | Types only: declares `virtual:fdh-fhir-packages` for TypeScript; add `/// <reference types="…/vite/client" />` | — |
| `…/export` | FHIR export — see [FHIR export](/export/) | yes |
| `…/moddle` | Raw JSON moddle descriptor | yes |
| `…/properties-panel.css` | Stylesheet of the properties-panel group | — |
| `…/types` | TypeScript declarations | — |

The [API reference](/api/) is generated from the main entry point and lists exactly what it
exports in the version this site was built from. The names of the other entry points are
described on the pages linked above.

## Check a diagram

The repository ships a bpmnlint plugin with six rules for what the XML Schema cannot express:

| Rule | Checks |
| --- | --- |
| `mapping-requires-target` | every `fm:mapping` has a `resourceType` or a `profile`, and kind `profile` has a `profile` |
| `mapping-requires-id` | every mapping has a valid `id`, unique among the mappings of its BPMN element |
| `mapping-role-known` | a `role` is one of `input`, `output`, `performs`, `creates`, `updates`, `reads` and `subject`; the XML format takes any text |
| `element-mapping-requires-path` | every `fm:elementMapping` has a `path` |
| `fhir-extension-requires-url` | every `fm:fhirExtension` has a `url` |
| `mapping-in-container` | `fm:mapping` is nested in `fm:mappings`, and `fm:fhirExtension` and `fm:elementMapping` in an `fm:mapping`; placed directly in `bpmn:extensionElements` they would be ignored |

The plugin is a private workspace of the repository
(`extension/lint/bpmnlint-plugin-fhir-mapping/`) and is not published separately yet.
