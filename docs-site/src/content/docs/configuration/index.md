---
title: Configuration options
description: Select the FHIR versions and packages, the kinds of mapping targets, and the BPMN element types that can be annotated.
---

The configuration answers three questions: **which FHIR versions and packages** mapping
targets come from, **which kinds of targets** are offered, and **which BPMN element types**
can carry a mapping. The values in effect without any configuration are listed on the
generated [Default configuration](/configuration/defaults/) page.

## createMappingConfig

[`createMappingConfig`](/api/functions/createmappingconfig/) merges your settings into the
defaults, validates them and returns a frozen
[`FhirMappingConfig`](/api/interfaces/fhirmappingconfig/):

```js
import { createMappingConfig } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const config = createMappingConfig({
  fhirVersions: ['R4', 'R5'],           // loads hl7.fhir.r4.core and hl7.fhir.r5.core
  kinds: ['resource'],                  // offer resource types only
  includeTypes: ['bpmn:MessageFlow'],
  excludeTypes: ['bpmn:SequenceFlow']
});
```

A malformed value or an unknown key throws a `TypeError`, so a typing mistake in a
configuration object is reported instead of being ignored.

| Option | Type | Effect |
| --- | --- | --- |
| `fhirVersions` | array of versions, for example `['R4', '5.0.0']` | The active FHIR versions. The first one is the default for new mappings and for the export |
| `fhirVersion` | version, for example `4.0.1` | Short form of `fhirVersions` for a single version |
| `packages` | array of `{ name, version }` or `"name@version"` | FHIR packages to load besides the core packages of the active versions |
| `registry` | http(s) URL without query string, fragment or credentials | Base URL of the npm-compatible FHIR package registry |
| `kinds` | array of `resource`, `profile`, `extension` | Catalog entry kinds to load from the packages |
| `targetTypes` | array of moddle type names | **Replaces** the annotatable BPMN element types |
| `includeTypes` | array of moddle type names | **Adds** types to the defaults or to `targetTypes` |
| `excludeTypes` | array of moddle type names | **Removes** types after `targetTypes` and `includeTypes` |

## FHIR versions and packages

FHIR R4 (`4.0.1`) is the default. Several FHIR versions can be active at the same time. Each
of them loads its core package from [`FHIR_CORE_PACKAGES`](/api/variables/fhir_core_packages/):

```js
createMappingConfig({ fhirVersion: 'R4B' });            // hl7.fhir.r4b.core@4.3.0
createMappingConfig({ fhirVersions: ['R4', 'R5'] });    // both core packages; R4 is the default
```

Wherever a FHIR version is accepted, the release label (`R4`), the short number (`4.0`) and
the full version (`4.0.1`) mean the same. The resolved configuration has the full versions in
`fhirVersions`, and the first of them in `fhirVersion`.

`packages` adds implementation guides. The core packages do not have to be listed:

```js
createMappingConfig({
  fhirVersions: ['R4'],
  kinds: ['resource', 'profile', 'extension'],
  packages: [
    'hl7.fhir.uv.extensions.r4@5.4.1',
    { name: 'example.synthetic.lab', version: '0.0.1' }
  ]
});
```

`catalog.loadPackage()` reads a package in the same way, and `loadFhirPackage()` a registry
URL. The version can be an exact one (`5.4.1`), a wildcard (`5.4.x`) or `latest`; a package
with any other text as its version is found only among the indexes your application supplies.

For a version without a known core package, list the packages yourself.

When you give no FHIR version, the core packages in `packages` decide which versions are
active. That works for every core package of HL7, also for a release that is not in
`FHIR_CORE_PACKAGES`: the version of a core package is the FHIR version it defines.

```js
createMappingConfig({ packages: ['hl7.fhir.r6.core@6.0.0-ballot3'] }).fhirVersions;   // ['6.0.0-ballot3']
```

The version of such a package has to be the full one. With `latest` or a wildcard the
FHIR version is not known, and you get a `TypeError` instead of a configuration for R4; name
the version in `fhirVersions` then.

The configuration lists the packages a catalog loads and scans when it is created: from the
indexes your application supplies, from the cache, or from the `registry`. Further packages
can be added later, in the properties panel or with `catalog.loadPackage()`; see
[FHIR packages](/fhir-packages/). With the default `registry`, the browser requests every
package that is not supplied or cached from a public server; see
[Network and privacy](/privacy/) for sizes, hosts and how to avoid that.

Every mapping records the FHIR version and the package it was selected from
(`fhirVersion`, `packageName`, `packageVersion`). A diagram therefore stays interpretable
when the configured default changes later.

## Kinds of mapping targets

| Kind | What it is | Default |
| --- | --- | --- |
| `resource` | A concrete FHIR resource type, such as `Observation` | on |
| `profile` | A `StructureDefinition` that constrains a resource type, often from an implementation guide | on |
| `extension` | An extension definition, including cross-version extensions (R5 elements in R4) | off |

## Where the configuration goes

The same configuration drives the catalog, the properties panel and the diagram. With the
one-call setup you pass the overrides once:

```js
import { createDefaultFhirMappingModule } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';

createDefaultFhirMappingModule(
  { fhirVersion: '4.3.0', kinds: ['resource', 'extension'] },   // createMappingConfig() overrides
  { showBadges: true, showComments: false }                      // display and catalog options
);
```

| Option (second argument) | Default | Effect |
| --- | --- | --- |
| `showBadges` | `true` | Draw the "FM" badge initially |
| `showComments` | `false` | Generate BPMN comments after import when the diagram has none |
| `showMappings` | `true` | Show the mapping list in the properties panel |
| `showPackages` | `true` | Show the FHIR version buttons and the package list, with the form that loads a package |
| `searchDebounceMs` | `200` | Milliseconds the search waits after the last keystroke |
| `searchLimit` | `50` | Maximum number of search results requested |
| `catalog` | — | A catalog to use instead of the default one |
| `cache` | IndexedDB | Where loaded packages are kept; `false` for nowhere, or an object with `get` and `set`. With an own `fetch` nothing is kept unless you pass a cache |
| `indexes` | — | FHIR packages scanned [at build time](/fhir-packages/#without-a-registry-in-the-browser). They are not requested |
| `autoLoad` | `true` | `false` forbids every request the user does not ask for |
| `fetch`, `onError`, `loadTimeout` | — | Passed to [`createFhirCatalog`](/api/functions/createfhircatalog/) for the default catalog |

When you compose the parts yourself, pass the same configuration to both:
`createFhirCatalog({ config })` and `createFhirMappingModule({ catalog, config })`. Without the
properties panel, `showBadges` and `showComments` go to
[`createFhirMappingDiagramModule()`](/diagram/).

## Switch the FHIR version at runtime

The user can switch FHIR versions in the [properties panel](/properties-panel/#fhir-versions).
In code, the service `fhirMappingServices` does the same:

```js
const fhirMapping = modeler.get('fhirMappingServices');

fhirMapping.config.fhirVersions;                      // ['4.0.1']
const { status } = await fhirMapping.setFhirVersions(['R5', 'R4']);
status;                                               // 'ready', or 'failed'
fhirMapping.config.fhirVersion;                       // '5.0.0', the default for new mappings

await fhirMapping.setConfig({ fhirVersion: '4.0.1', kinds: ['resource', 'profile'] });
await fhirMapping.ready();                            // when nothing is loading any more
```

- `setFhirVersions(versions)` makes these versions the active ones, the first one the default.
  It takes effect at once and loads the core packages that are missing. Packages that are
  loaded stay; those of other versions are hidden. `setFhirVersion(version)` is the short form
  for a single version.
- `setConfig(config, { catalog })` replaces the whole configuration. The catalog is then the
  one you pass, else a new one when the module creates its catalog itself (as
  `createDefaultFhirMappingModule()` does), else the current one.
- Both resolve with the load state of the catalog, also when a package could not be loaded.
  They reject with a `TypeError`, and change nothing, for a configuration that is not valid.
- `config` always names the versions that are active, whoever switched them.
- An open properties panel follows: versions, package list and search results.
- **Mappings already in the diagram are not changed.** Each records the FHIR version and
  the package it was created with.

`SUPPORTED_FHIR_VERSIONS` (`4.0.1`, `4.3.0`, `5.0.0`) lists the versions with a known core package.
A package loaded for another version makes that version available as well.

With `createFhirMappingModule({ catalog, config })` the service switches the versions of your
catalog. A catalog without `setFhirVersions()` offers what it has; the versions then decide
about the export only.

The same holds for `setConfig()`: without a new `catalog` it changes the FHIR versions of your
catalog, but does not load new `packages`. Pass a new catalog, or load the packages with
`loadPackage()` of your catalog.

## Annotatable BPMN element types

[`isMappingTarget`](/api/functions/ismappingtarget/) decides whether an element can be
annotated under a configuration. An element matches when its type is listed in
`targetTypes`, or when it specialises a listed type and its own type is not listed in
`excludeTypes`:

```js
import { createMappingConfig, isMappingTarget } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';

const config = createMappingConfig({ excludeTypes: ['bpmn:SequenceFlow'] });
isMappingTarget(element, config);
```

The default list starts from the default annotation targets of
bpmn-extension-medical-terminology, so that an element that can carry `mt:` annotations can
also carry FHIR mappings, and adds `bpmn:Process`, `bpmn:Participant`, `bpmn:Lane`,
`bpmn:CallActivity`, `bpmn:BoundaryEvent`, `bpmn:DataInput` and `bpmn:DataOutput`.
`bpmn:Message` is deliberately not a default, because a message has no shape of its own in
bpmn-js; add it with `includeTypes` if your application edits messages elsewhere.

Custom moddle types are accepted as well (`custom:Element`), as long as the name is a
qualified moddle type name.
