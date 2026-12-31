---
title: Translations
description: Show the properties panel group, the badge and the messages of the extension in German, or in a language of your own, through the bpmn-js translate service.
---

Every text the extension shows goes through the `translate` service of bpmn-js. The default
texts are English. The package ships a German translation, and an application can add any
other language.

## German

```js
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { createDefaultFhirMappingModule, FhirMappingModdleDescriptor } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';
import { createTranslateModule, de } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/i18n';

const modeler = new BpmnModeler({
  container: '#canvas',
  additionalModules: [
    // … the properties panel and your other modules
    createDefaultFhirMappingModule(),
    createTranslateModule(de)
  ],
  moddleExtensions: { fm: FhirMappingModdleDescriptor }
});
```

The [demo](/demo/) does the same when it is opened with `?lang=de` in the address.

## Together with other translations

A modeler has **one** `translate` service, for bpmn-js, the properties panel and every
extension. `createTranslateModule()` replaces it. Pass all dictionaries to the one call; the
first one that knows a text wins:

```js
import bpmnJsGerman from './i18n/bpmn-js-de.js';   // your texts of bpmn-js and the panel

createTranslateModule(bpmnJsGerman, de);
```

- A dictionary is an object whose keys are the English texts: `{ 'Append {type}': '{type} anhängen' }`.
- A text no dictionary knows stays English.
- `{name}` in a text is filled with a value; a translation keeps the placeholders of its key.
- This package translates its own texts only. Translations of bpmn-js are collected in
  [bpmn-js-i18n](https://github.com/bpmn-io/bpmn-js-i18n).

If your application already has a translate module, keep it and add the texts instead of the
module:

```js
import { de } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/i18n';

const translations = { ...de, ...myTranslations };
```

`createTranslate(...dictionaries)` returns the function alone, for a module you build yourself.

## Another language

Copy the keys of `de` and translate the values:

```js
import { createTranslateModule, de } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/i18n';

const fr = {
  'FHIR mapping': 'Mapping FHIR',
  '+ Add mapping': '+ Ajouter un mapping'
  // … one entry per key of `de`
};
const missing = Object.keys(de).filter(key => !(key in fr));   // what is still English

createTranslateModule(fr);
```

`Object.keys(de)` is the complete list of the texts of the extension: a test of the repository
fails when a text is added to the code without its German translation, or when the
translation keeps a text the code no longer uses. A translation into another language is
welcome as a pull request (`extension/src/i18n/`).

## What is not translated

- **Content of FHIR packages:** names, titles, descriptions, categories and standards statuses
  are shown as the package states them. The words *Request*, *Event* and *Definition* of the
  FHIR workflow patterns are handed to `translate` and can be translated by a dictionary; the
  German translation keeps them, as German-speaking implementers do.
- **Generated BPMN comments.** Their text is part of the diagram, not of the user interface:
  `FHIR: Observation (R4) · role output`. It is the same in every language, so that a diagram
  does not change when a colleague opens it.
- **The reason within an error message.** *{name}@{version} konnte nicht geladen werden:* is
  translated; the reason behind the colon comes from the package loader or the data layer
  and is English: these messages are what the API throws, see the errors under
  [FHIR packages](/fhir-packages/).
- **Warnings of the FHIR export** and the messages of the lint rules are English.
- **The stored data.** Role codes, resource types and URLs in the XML never depend on the
  language.
