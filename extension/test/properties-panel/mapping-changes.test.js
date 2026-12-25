import { describe, expect, it } from 'vitest';
import { addStatement } from '../../src/properties-panel/element-statement.js';
import { addCatalogExtension, addExtension } from '../../src/properties-panel/mapping-extension.js';
import { translate } from '../helpers/properties-panel-mocks.js';
import { STUB_ENTRIES } from '../helpers/stub-catalog.js';

const mapping = (data = {}) => ({ resourceType: 'Observation', fhirVersion: '4.0.1', extensions: [], elements: [], ...data });

describe('adding an extension to a mapping', () => {
  const existing = { url: 'https://example.invalid/fhir/StructureDefinition/one' };
  const priority = STUB_ENTRIES.find(entry => entry.name === 'SyntheticPriority');

  it('makes the patch with the extensions the mapping has and the new one', () => {
    const target = mapping({ extensions: [ existing ] });
    const added = { url: 'https://example.invalid/fhir/StructureDefinition/two' };
    expect(addExtension(target, added, translate)).toEqual({ patch: { extensions: [ existing, added ] } });
    expect(target.extensions).toEqual([ existing ]);
  });

  it('says what is wrong instead: no URL, or one the mapping already has', () => {
    expect(addExtension(mapping(), { url: '' }, translate))
      .toEqual({ problem: 'Enter the canonical URL of the extension.' });
    expect(addExtension(mapping({ extensions: [ existing ] }), { ...existing, label: 'Other' }, translate))
      .toEqual({ problem: 'This extension is already part of the mapping.' });
  });

  it('takes the definition for the FHIR version of the mapping from a search result', () => {
    const releases = [ '4.0.1', '5.0.0' ].map(fhirVersion => ({
      ...priority, fhirVersion, package: { name: 'synthetic.example.ig', version: fhirVersion }
    }));
    const match = { ...releases[0], releases };
    const versionFor = fhirVersion => addCatalogExtension(mapping({ fhirVersion }), match, translate)
      .patch.extensions[0].packageVersion;
    expect(versionFor('R5')).toBe('5.0.0');
    expect(versionFor('4.0.1')).toBe('4.0.1');
    // No definition for that version: the first one.
    expect(versionFor('3.0.2')).toBe('4.0.1');
    expect(addCatalogExtension(mapping({ extensions: [ { url: priority.url } ] }), match, translate))
      .toEqual({ problem: 'This extension is already part of the mapping.' });
  });

  it('refuses a search result that is no extension', () => {
    expect(() => addCatalogExtension(mapping(), STUB_ENTRIES[0], translate)).toThrow(TypeError);
  });
});

describe('adding an element statement to a mapping', () => {
  const options = { getType: () => undefined, examplePath: 'Observation.code', translate };
  const form = (fields) => ({ mode: 'value', path: 'Observation.status', value: 'final', valueType: '', annotationRef: '', ...fields });
  const existing = { path: 'Observation.code', value: 'SYN-001' };

  it('makes the patch with the statements the mapping has and the new one', () => {
    expect(addStatement(mapping({ elements: [ existing ] }), form(), options))
      .toEqual({ patch: { elements: [ existing, { path: 'Observation.status', value: 'final' } ] } });
    expect(addStatement(mapping(), form({ mode: 'annotation', annotationRef: 'mt-ann-1' }), options))
      .toEqual({ patch: { elements: [ { path: 'Observation.status', annotationRef: 'mt-ann-1' } ] } });
  });

  it.each([
    [ 'no path', { path: ' ' }, 'Enter a FHIR element path, for example Observation.code.' ],
    [ 'no value', { value: '' }, 'Enter a value.' ],
    [ 'no annotation', { mode: 'annotation' }, 'Select a terminology annotation.' ],
    [ 'a path that cannot be stored', { path: 'Observation. code' }, /must not contain spaces/ ]
  ])('says what is wrong instead: %s', (_, fields, problem) => {
    expect(addStatement(mapping(), form(fields), options)).toEqual({
      problem: problem instanceof RegExp ? expect.stringMatching(problem) : problem
    });
  });
});
