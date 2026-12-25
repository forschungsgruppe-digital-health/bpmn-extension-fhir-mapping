import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAPPING_ROLES } from '../../src/core/roles.js';
import { CATALOG_KINDS } from '../../src/fhir/catalog-search.js';
import { FHIR_MAPPING_TRANSLATIONS, createTranslate, createTranslateModule, de } from '../../src/i18n/index.js';
import { CATALOG_CRITERIA, getResultSummary } from '../../src/properties-panel/catalog-utils.js';
import { findTranslateKeys, listSources } from './translate-keys.js';

const SRC = fileURLToPath(new URL('../../src', import.meta.url));
const capitalise = text => text.charAt(0).toUpperCase() + text.slice(1);
const placeholders = text => [ ...text.matchAll(/{([^}]+)}/g) ].map(match => match[1]).sort();

// Texts that reach `translate` through a variable: no literal in the call names them.
const COMPUTED = [
  ...CATALOG_CRITERIA.map(criterion => criterion.label),
  ...CATALOG_KINDS.map(capitalise),
  ...MAPPING_ROLES,
  getResultSummary(1).template,
  getResultSummary(1, 2).template
];

describe('the texts the extension hands to translate', () => {
  const literal = findTranslateKeys(SRC);

  it('are found in the sources', () => {
    // The search works: it finds a plain call, both sides of a condition, a fallback and a call over several lines.
    expect(literal.get('FHIR mapping')).toBe('properties-panel/FhirMappingPropertiesProvider.js');
    for (const key of [
      'Package not loaded', 'FHIR version not loaded', 'The mapping could not be changed.',
      'Annotation "{id}" was not found on this element.', '{count} FHIR mapping(s)', 'unknown error'
    ]) {
      expect(literal.has(key), key).toBe(true);
    }
    // … and takes neither a compared value nor the transform of an SVG element for a text.
    expect(literal.has('package')).toBe(false);
    expect([ ...literal.keys() ].filter(key => key.includes('${'))).toEqual([]);
    expect(literal.size).toBeGreaterThan(100);
  });

  it('are all translated into German', () => {
    const missing = [ ...literal.keys(), ...COMPUTED ].filter(key => !Object.hasOwn(de, key));
    expect(missing, 'add these texts to extension/src/i18n/de.js').toEqual([]);
  });

  it('are the only keys of the German translation', () => {
    const sources = listSources(SRC).filter(file => !file.includes('/i18n/')).map(file => readFileSync(file, 'utf8')).join('\n');
    const known = new Set([ ...literal.keys(), ...COMPUTED ]);
    const stale = Object.keys(de).filter(key => !known.has(key));
    expect(stale, 'remove these texts from extension/src/i18n/de.js: no call of translate uses them').toEqual([]);
    // a computed text still exists in the sources
    for (const key of [ ...CATALOG_CRITERIA.map(criterion => criterion.label), ...COMPUTED.slice(-2) ]) {
      expect(sources.includes(`'${key}'`), key).toBe(true);
    }
  });

  it('keep their placeholders, and nothing else in braces, in German', () => {
    for (const [ english, german ] of Object.entries(de)) {
      expect(placeholders(german), english).toEqual(placeholders(english));
      expect(german.trim(), english).toBe(german);
      expect(german, english).not.toBe('');
    }
  });

  it('are offered by language code', () => {
    expect(FHIR_MAPPING_TRANSLATIONS).toEqual({ de });
    expect(Object.isFrozen(FHIR_MAPPING_TRANSLATIONS) && Object.isFrozen(de)).toBe(true);
  });
});

describe('createTranslate', () => {
  it('translates a known text and fills in the values', () => {
    const translate = createTranslate(de);
    expect(translate('FHIR mapping')).toBe('FHIR-Mapping');
    expect(translate('Loaded {name}@{version}: {count} definition(s).', { name: 'example.ig', version: '1.0.0', count: 3 }))
      .toBe('example.ig@1.0.0 geladen: 3 Definition(en).');
    // zero is a value
    expect(translate('{count} definition(s)', { count: 0 })).toBe('0 Definition(en)');
  });

  it('leaves an unknown text in English and a placeholder without a value visible', () => {
    const translate = createTranslate(de);
    expect(translate('Create StartEvent')).toBe('Create StartEvent');
    expect(translate('Append {type}', { type: 'Task' })).toBe('Append Task');
    expect(translate('FHIR {version}')).toBe('FHIR {version}');
    expect(translate('FHIR {version}', { version: null })).toBe('FHIR {version}');
    expect(createTranslate()('Edit')).toBe('Edit');
  });

  it('takes several dictionaries, the first one that knows a text wins', () => {
    const host = { 'Edit': 'Ändern', 'Create StartEvent': 'Startereignis erzeugen' };
    const translate = createTranslate(host, undefined, de);
    expect(translate('Edit')).toBe('Ändern');
    expect(translate('Create StartEvent')).toBe('Startereignis erzeugen');
    expect(translate('Remove')).toBe('Entfernen');
  });

  it('is not misled by what every object has, by a text that is no text or by markup in a value', () => {
    const translate = createTranslate({ broken: 7 }, de);
    expect(translate('constructor')).toBe('constructor');
    expect(translate('toString')).toBe('toString');
    expect(translate('broken')).toBe('broken');
    // a value is inserted as it is; the panel renders the result as text
    expect(translate('licence: {license}', { license: '{name}<b>' })).toBe('Lizenz: {name}<b>');
    expect(() => createTranslate('de')).toThrow(TypeError);
    expect(() => createTranslate([ de ])).toThrow(TypeError);
  });

  it('comes as a bpmn-js module that replaces the translate service', () => {
    const module = createTranslateModule(de);
    expect(Object.keys(module)).toEqual([ 'translate' ]);
    expect(module.translate[0]).toBe('value');
    expect(module.translate[1]('Retry')).toBe('Erneut versuchen');
  });
});
