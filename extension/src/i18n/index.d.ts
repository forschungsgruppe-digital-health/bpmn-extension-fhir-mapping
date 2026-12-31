/** Translations by English text; `{name}` marks a value that is filled in. */
export type TranslationDictionary = Readonly<Record<string, string>>;

/** The `translate` service of bpmn-js. */
export type Translate = (template: string, replacements?: Record<string, unknown>) => string;

/** German texts of the user interface. */
export declare const de: TranslationDictionary;

/** The translations this package ships, by language code. */
export declare const FHIR_MAPPING_TRANSLATIONS: Readonly<{ de: TranslationDictionary }>;

/**
 * Create a `translate` function as bpmn-js expects it. The first dictionary that knows a text
 * wins; a text none of them knows stays as it is.
 *
 * @throws {TypeError} When a dictionary is not an object.
 */
export declare function createTranslate(...dictionaries: Array<TranslationDictionary | null | undefined>): Translate;

/** Create a bpmn-js module that replaces the `translate` service; add it to `additionalModules`. */
export declare function createTranslateModule(
  ...dictionaries: Array<TranslationDictionary | null | undefined>
): { translate: ['value', Translate] };
