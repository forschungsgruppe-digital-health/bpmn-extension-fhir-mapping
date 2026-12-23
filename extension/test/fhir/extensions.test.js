import { describe, expect, it } from 'vitest';
import {
  FHIR_EXTENSION_PACKAGES,
  SUPPORTED_FHIR_VERSIONS,
  buildCrossVersionExtensionUrl,
  extensionAppliesTo,
  getFhirExtensionPackages,
  isCrossVersionExtensionUrl,
  parseCrossVersionExtensionUrl,
  toFhirExtensionData
} from '../../src/fhir/index.js';

const LINK_ID = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId';

describe('cross-version extension URLs', () => {
  it('parses an element extension URL', () => {
    expect(parseCrossVersionExtensionUrl(LINK_ID)).toEqual({
      kind: 'extension',
      sourceVersion: '5.0',
      sourceRelease: 'R5',
      path: 'PlanDefinition.action.linkId',
      resourceType: 'PlanDefinition'
    });
    expect(parseCrossVersionExtensionUrl(`${LINK_ID}|0.1.0`)?.path).toBe('PlanDefinition.action.linkId');
    expect(parseCrossVersionExtensionUrl('http://hl7.org/fhir/3.0/StructureDefinition/extension-Patient.animal'))
      .toEqual({ kind: 'extension', sourceVersion: '3.0', path: 'Patient.animal', resourceType: 'Patient' });
    expect(parseCrossVersionExtensionUrl('http://hl7.org/fhir/4.3/StructureDefinition/extension-Evidence.variableDefinition'))
      .toMatchObject({ sourceRelease: 'R4B' });
  });

  it('parses a cross-version profile URL', () => {
    expect(parseCrossVersionExtensionUrl('http://hl7.org/fhir/5.0/StructureDefinition/profile-Transport')).toEqual({
      kind: 'profile', sourceVersion: '5.0', sourceRelease: 'R5', path: 'Transport', resourceType: 'Transport'
    });
  });

  it.each([
    'http://hl7.org/fhir/StructureDefinition/patient-birthPlace',
    'http://hl7.org/fhir/5.0/StructureDefinition/Patient',
    'https://hl7.org/fhir/5.0/StructureDefinition/extension-Patient.name',
    'http://example.org/fhir/5.0/StructureDefinition/extension-Patient.name',
    'http://hl7.org/fhir/5.0/StructureDefinition/extension-',
    '',
    null
  ])('rejects %j', url => {
    expect(parseCrossVersionExtensionUrl(url)).toBeNull();
    expect(isCrossVersionExtensionUrl(url)).toBe(false);
  });

  it('distinguishes extensions from profiles', () => {
    expect(isCrossVersionExtensionUrl(LINK_ID)).toBe(true);
    expect(isCrossVersionExtensionUrl('http://hl7.org/fhir/5.0/StructureDefinition/profile-Transport')).toBe(false);
  });

  it('builds the URL from path and version in any spelling', () => {
    for (const sourceVersion of ['5.0', '5.0.0', 'R5']) {
      expect(buildCrossVersionExtensionUrl({ path: 'PlanDefinition.action.linkId', sourceVersion })).toBe(LINK_ID);
    }
    expect(buildCrossVersionExtensionUrl({ path: 'Observation.value[x]', sourceVersion: 'R4' }))
      .toBe('http://hl7.org/fhir/4.0/StructureDefinition/extension-Observation.value[x]');
    expect(() => buildCrossVersionExtensionUrl({ path: 'not a path', sourceVersion: 'R5' })).toThrow(TypeError);
    expect(() => buildCrossVersionExtensionUrl({ path: 'Patient.name', sourceVersion: 'R99' })).toThrow(TypeError);
    expect(() => buildCrossVersionExtensionUrl()).toThrow(TypeError);
  });
});

describe('extension packages', () => {
  it('knows packages for every supported FHIR version', () => {
    expect(Object.keys(FHIR_EXTENSION_PACKAGES)).toEqual([...SUPPORTED_FHIR_VERSIONS]);
    for (const packages of Object.values(FHIR_EXTENSION_PACKAGES)) {
      expect(packages.some(pkg => pkg.purpose === 'extensions-pack')).toBe(true);
      for (const pkg of packages) {
        expect(pkg.name).toMatch(/^hl7\.fhir\.uv\./);
        expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
        expect(Object.isFrozen(pkg)).toBe(true);
      }
    }
  });

  it('selects the R5 backport packages for R4', () => {
    expect(getFhirExtensionPackages('R4').map(pkg => pkg.name)).toEqual([
      'hl7.fhir.uv.extensions.r4',
      'hl7.fhir.uv.xver-r5.r4',
      'hl7.fhir.uv.subscriptions-backport.r4'
    ]);
    expect(getFhirExtensionPackages('4.0.1', { purpose: 'cross-version' })).toEqual([
      expect.objectContaining({ name: 'hl7.fhir.uv.xver-r5.r4', version: '0.1.0', sourceRelease: 'R5' })
    ]);
    expect(getFhirExtensionPackages('4.3.0', { purpose: 'cross-version' })[0].name).toBe('hl7.fhir.uv.xver-r5.r4b');
    expect(getFhirExtensionPackages('3.0.2')).toEqual([]);
  });
});

describe('extension entries', () => {
  const entry = {
    kind: 'extension',
    name: 'SyntheticPriority',
    title: 'Synthetic Priority',
    type: 'Extension',
    url: 'http://example.org/fhir/StructureDefinition/synthetic-priority',
    contexts: ['ServiceRequest', 'Task.input'],
    fhirVersion: '4.0.1',
    package: { name: 'example.synthetic.ig', version: '1.2.3' }
  };

  it('tests applicability by declared context', () => {
    expect(extensionAppliesTo(entry, 'ServiceRequest')).toBe(true);
    expect(extensionAppliesTo(entry, 'Task')).toBe(true);
    expect(extensionAppliesTo(entry, 'Observation')).toBe(false);
    expect(extensionAppliesTo({ ...entry, contexts: ['Element'] }, 'Observation')).toBe(true);
    expect(extensionAppliesTo({ ...entry, contexts: ['DomainResource'] }, 'Observation')).toBe(true);
    expect(extensionAppliesTo({ ...entry, contexts: undefined }, 'Observation')).toBe(true);
    expect(extensionAppliesTo({ ...entry, kind: 'profile' }, 'ServiceRequest')).toBe(false);
  });

  it('converts to the extension data of a mapping', () => {
    expect(toFhirExtensionData(entry)).toEqual({
      url: entry.url,
      label: 'Synthetic Priority',
      packageName: 'example.synthetic.ig',
      packageVersion: '1.2.3'
    });
    expect(toFhirExtensionData({ ...entry, title: undefined }).label).toBe('SyntheticPriority');
    expect(() => toFhirExtensionData({ ...entry, kind: 'resource' })).toThrow(TypeError);
  });
});
