/**
 * Translations of the user interface, and a `translate` service for bpmn-js
 * that uses them.
 *
 * Every text the extension shows goes through the `translate` service of the
 * modeler, with its English text as the key. This entry point ships the
 * German texts and the few lines that turn dictionaries into that service. It
 * imports nothing: no bpmn-js, no properties panel.
 *
 * ```js
 * import { createTranslateModule, de } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/i18n';
 *
 * new BpmnModeler({ additionalModules: [ …, createTranslateModule(de) ] });
 * ```
 *
 * @module i18n
 */

import de from './de.js';

/** @typedef {Readonly<Record<string, string>>} TranslationDictionary - Translations by English text; `{name}` marks a value that is filled in. */
/** @typedef {(template: string, replacements?: Record<string, unknown>) => string} Translate - The `translate` service of bpmn-js. */

export { de };

/**
 * The translations this package ships, by language code. The keys of a
 * dictionary are the English texts of the extension.
 *
 * @type {Readonly<{ de: TranslationDictionary }>}
 * @category Translations
 */
export const FHIR_MAPPING_TRANSLATIONS = Object.freeze({ de });

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * Create a `translate` function as bpmn-js expects it.
 *
 * A text is looked up in the dictionaries, the first one that knows it wins;
 * a text none of them knows stays as it is, so a missing translation shows in
 * English instead of failing. Afterwards `{name}` is replaced by
 * `replacements.name`; a placeholder without a value stays visible.
 *
 * Pass the dictionary of your application, or of bpmn-js itself, together
 * with the one of this package: a modeler has one `translate` service for all
 * of its texts.
 *
 * @param {...(TranslationDictionary | null | undefined)} dictionaries - Translations by English text.
 * @returns {Translate} The function.
 * @throws {TypeError} When a dictionary is not an object.
 * @category Translations
 */
export function createTranslate(...dictionaries) {
  const used = dictionaries.filter(dictionary => dictionary !== null && dictionary !== undefined);
  if (used.some(dictionary => typeof dictionary !== 'object' || Array.isArray(dictionary))) {
    throw new TypeError('A translation dictionary must be an object of texts by English text.');
  }
  return function translate(template, replacements) {
    const dictionary = used.find(candidate => has(candidate, template) && typeof candidate[template] === 'string');
    const text = String(dictionary ? dictionary[template] : template);
    const values = replacements && typeof replacements === 'object' ? replacements : {};
    return text.replace(/{([^}]+)}/g, (placeholder, key) => (
      has(values, key) && values[key] !== undefined && values[key] !== null ? String(values[key]) : placeholder
    ));
  };
}

/**
 * Create a bpmn-js module that replaces the `translate` service of the
 * modeler with {@link createTranslate}. Add it to `additionalModules`.
 *
 * A modeler has one such service. Do not add a second translate module; pass
 * all dictionaries here instead.
 *
 * @param {...(TranslationDictionary | null | undefined)} dictionaries - Translations by English text.
 * @returns {{ translate: ['value', Translate] }} The module.
 * @category Translations
 */
export function createTranslateModule(...dictionaries) {
  return { translate: [ 'value', createTranslate(...dictionaries) ] };
}
