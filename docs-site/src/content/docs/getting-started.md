---
title: Getting started
description: Install the package, set up a bpmn-js modeler with one call, and read, edit and export FHIR mappings.
---

## Install

There are release candidates only. npm installs them by their tag:

```bash
npm install @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping@rc
```

Keep the `@rc` until a stable version is out: without it, npm installs an empty placeholder
version.

No programming? [Map a diagram](/map-a-diagram/) leads through a first mapping in the demo.

`bpmn-js`, `bpmn-js-properties-panel` and `@bpmn-io/properties-panel` are peer dependencies.
The [version matrix](/version-matrix/) lists the declared ranges and the versions the
repository's demo is built with.

## One-call setup in a modeler

`createDefaultFhirMappingModule()` returns one bpmn-js module with everything wired: the
FHIR catalog (FHIR R4 by default), the **FHIR mapping**
group of the properties panel, the "FM" badge and the generated comments. Register the
moddle descriptor of the `fm:` namespace next to it: the generated comments need it.

The page needs an element for the diagram and one for the properties panel, and the canvas
needs a height:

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
```

Without the four stylesheets above the extension's own, the editor has no tool palette and an
unstyled panel.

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

The mappings themselves are elements of the FHIR namespace and need no descriptor. Do not
register one for that namespace; [XML format](/schema/#bpmn-moddle-without-bpmn-js) says why.

## Compose the parts yourself

The default module is a convenience. Each part is available on its own:

```js
import { createMappingConfig } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
import { createFhirMappingModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';
import { createFhirCatalog } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

const config = createMappingConfig({ kinds: ['resource', 'profile'] });
const catalog = createFhirCatalog({ config });   // or any object with the FhirCatalog contract

createFhirMappingModule({ catalog, config });    // panel group + badge + comments
```

`…/diagram` exports the badge and comment module alone, for a viewer or a modeler without a
properties panel.

An application that uses neither of them and only [edits mappings in code](#read-and-edit-mappings-in-code)
needs one more module. Without it, bpmn-js drops the mappings when a user copies an element
or changes its type:

```js
import { FhirMappingCopyModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const modeler = new BpmnModeler({ additionalModules: [FhirMappingCopyModule], /* … */ });
```

The panel module and the diagram module include it. It also takes the mappings along when
[bpmn-js-native-copy-paste](/schema/#copying-between-browser-windows) copies elements to
another browser window.

## Read and edit mappings in code

Edits go through the bpmn-js command stack, one step per call, so they can be undone and
redone:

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
    { path: 'Observation.value', valueType: 'Quantity' },
    { path: 'Observation.code', system: 'https://example.invalid/fhir/CodeSystem/synthetic-codes', value: 'SYN-001' }
  ]
}, ctx);

const changed = updateMapping(element, mapping.id, { label: 'Blood pressure' }, ctx);
getMappings(element);
removeMapping(element, mapping.id, ctx);
```

- **Mappings are plain objects.** `getMappings` and `getMapping` return new ones on every
  call, and the edit functions return the mapping as it is stored. Changing such an object
  changes nothing in the diagram. Compare mappings by `id`.
- **A target is a `resourceType`, a `profile`, or both.** A mapping with a `profile` is a
  mapping to that profile.
- **`role`** is `'input'` or `'output'`. Only mappings of activities and events have one;
  `hasMappingRole(element)` tells you whether an element is one. The edit functions reject a
  role anywhere else.
- **`valueType`** is only needed for an element with a choice of data types, which FHIR writes
  as `Observation.value[x]`. The path has no `[x]`.
- **`system`** is the code system of a coded `value`.

[`FhirMappingData`](/api/interfaces/fhirmappingdata/) lists all fields.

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
[`removeMapping`](/api/functions/removemapping/). Changing the `ConceptMap` in the model
directly bypasses the command stack and breaks undo.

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
| `…/bpmn-extension-fhir-mapping` | `FhirMappingModdleDescriptor`, the mapping helpers, `FhirMappingCopyModule`, `createMappingConfig`, `isMappingTarget`, and the most used names of the catalog and the export — see the [API reference](/api/) | yes |
| `…/modeler` | The one-call setup: `createDefaultFhirMappingModule(config?, options?)`, `FhirMappingModdleDescriptor`; service `fhirMappingServices` with `config`, `catalog`, `ready()`, `setFhirVersions()`, `setFhirVersion()`, `setConfig()` | no (bundler) |
| `…/properties-panel` | `createFhirMappingModule({ catalog, config })`, `createFhirMappingServices`; the properties-panel module alone (default export) or with display options (`createFhirMappingPropertiesPanelModule`); entry ids such as `FHIR_MAPPING_GROUP_ID`; the event names `FHIR_MAPPING_ERROR_EVENT`, `FHIR_MAPPING_PACKAGES_CHANGED_EVENT` and `FHIR_MAPPING_PACKAGE_LOADED_EVENT`; `getTerminologyAnnotations(element)`, the `mt:` annotations of an element as `{ id, text }` — see [Properties panel](/properties-panel/) | no (bundler) |
| `…/diagram` | Badge and generated-comment module: without options (default export) or `createFhirMappingDiagramModule({ showBadges, showComments })`, both with the services `fhirMappingBadgeRenderer` and `fhirMappingCommentVisibility`; the event names `BADGES_CHANGED_EVENT` and `COMMENTS_CHANGED_EVENT`, fired on the event bus when badges or comments are switched; `isGeneratedComment(businessObject)`; `getGeneratedCommentLines(mappings)`, the text lines of a comment — see [Diagram](/diagram/) | yes, as a bpmn-js module |
| `…/fhir` | FHIR catalog, package loading, classification, extensions: `createFhirCatalog`, `loadFhirPackage`, `toFhirMappingData`, `toFhirExtensionData`, `getFhirExtensionPackages`, `SUPPORTED_FHIR_VERSIONS` and more — see [FHIR packages](/fhir-packages/) | yes |
| `…/fhir/node` | Build-time helpers that scan FHIR packages: installed with npm, or fetched by name | yes (Node.js only) |
| `…/vite` | Vite plugin that exposes the scanned FHIR packages as `virtual:fdh-fhir-packages` | yes (build time) |
| `…/vite/client` | Types only: declares `virtual:fdh-fhir-packages` for TypeScript; add `/// <reference types="…/vite/client" />` | — |
| `…/export` | `exportFhirXml`, `exportFhir`, `exportFhirXmlFromBpmnXml`, `exportConceptMap` (experimental), `toFhirXml` — see [FHIR export](/export/) | yes |
| `…/i18n` | German texts of the user interface and `createTranslateModule` — see [Translations](/translations/) | yes |
| `…/moddle` | Raw JSON moddle descriptor | yes |
| `…/properties-panel.css` | Stylesheet of the properties-panel group | — |
| `…/types` | TypeScript declarations | — |

A bundler takes over only what your code uses, from the main entry point as well: the package
declares in `sideEffects` that no module but the stylesheet does anything when it is loaded.

The [API reference](/api/) is generated from the main entry point, in the version this site was
built from. The [reference of the other entry points](/api-entry-points/) describes the functions,
constants and types of `…/modeler`, `…/properties-panel`, `…/diagram`, `…/fhir`, `…/fhir/node`,
`…/vite`, `…/export` and `…/i18n`: every name their type declarations export has a page there.

## Check a diagram

The rules are in a bpmnlint plugin that is not on npm yet: it is a private workspace of the
repository (`extension/lint/bpmnlint-plugin-fhir-mapping/`), and the npm package does not
contain it. To check your own diagram, use a clone of the repository (Node.js 22.12 or later,
or 24) and run the command in its root folder:

```bash
git clone https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping.git
cd bpmn-extension-fhir-mapping
npm ci
node tools/lint-bpmn.mjs path/to/diagram.bpmn
```

Exit code 0 means that no rule found an error. Otherwise each line names the BPMN element, the
problem and the rule. The command also applies the recommended BPMN rules of bpmnlint.

The rules of the plugin look only at the `ConceptMap` of this extension, not at those of other
tools:

| Rule | Checks |
| --- | --- |
| `mapping-structure` | the `ConceptMap` has the form of FHIR R4 — elements, order, number, URIs — states role, label and package once at most, and names the type of the BPMN element it is stored in |
| `mapping-requires-target` | every mapping has a resource type or a profile, no more than one profile, and the code system of its group fits the FHIR version |
| `mapping-requires-id` | every mapping has a valid `id`, unique among the mappings of its BPMN element |
| `mapping-role-known` | a role is `in` or `out`, and only activities and events have one |
| `element-mapping-requires-path` | every statement about an element has a path, without `[x]`, spaces, square brackets or `%`, with a colon only before the name of a slice, and with no dot at the end |
| `fhir-extension-requires-url` | every FHIR extension of a mapping has a URL without spaces and is listed once, and a package is stated for one of them |
| `annotation-reference-resolves` | every statement about an element that takes its value from a terminology annotation (`annotationRef`) names an `mt:annotation` of the same BPMN element, see [Compatibility](/compatibility/) |
