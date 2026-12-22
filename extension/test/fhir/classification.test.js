import { describe, expect, it } from 'vitest';
import {
  FHIR_LEVELS,
  FHIR_RELEASES,
  SUPPORTED_FHIR_VERSIONS,
  getFhirRelease,
  getFhirReleaseLabel,
  getFhirVersionOfCorePackage,
  getLevelOfCategory,
  isSupportedFhirVersion,
  normalizeFhirVersion
} from '../../src/fhir/index.js';
import { orderWorkflowPatterns } from '../../src/fhir/classification.js';
import { FHIR_CORE_PACKAGES } from '../../src/config/mapping-config.js';

describe('FHIR versions', () => {
  it('lists the supported releases, consistent with FHIR_CORE_PACKAGES', () => {
    expect(SUPPORTED_FHIR_VERSIONS).toEqual(['4.0.1', '4.3.0', '5.0.0']);
    expect(FHIR_RELEASES.map(release => release.release)).toEqual(['R4', 'R4B', 'R5']);
    for (const release of FHIR_RELEASES) {
      expect(release.corePackage).toBe(FHIR_CORE_PACKAGES[release.fhirVersion]);
      expect(getFhirVersionOfCorePackage(release.corePackage)).toBe(release.fhirVersion);
    }
    expect(Object.isFrozen(FHIR_RELEASES)).toBe(true);
  });

  it.each([
    ['4.0.1', '4.0.1'], ['4.0', '4.0.1'], ['R4', '4.0.1'], ['r4b', '4.3.0'], [' R5 ', '5.0.0'],
    ['3.0.2', '3.0.2'], ['4.0.0', '4.0.0'], ['R9', undefined], ['', undefined], [4, undefined]
  ])('normalises %j to %j', (value, expected) => {
    expect(normalizeFhirVersion(value)).toBe(expected);
  });

  it('names releases and recognises supported versions', () => {
    expect(getFhirReleaseLabel('4.0.1')).toBe('R4');
    expect(getFhirReleaseLabel('4.0.0')).toBe('R4');
    expect(getFhirReleaseLabel('4.3.0')).toBe('R4B');
    expect(getFhirReleaseLabel('R5')).toBe('R5');
    expect(getFhirReleaseLabel('3.0.2')).toBe('STU3');
    expect(getFhirReleaseLabel('nonsense')).toBeUndefined();
    expect(getFhirRelease('R4B')).toMatchObject({ fhirVersion: '4.3.0', corePackage: 'hl7.fhir.r4b.core' });
    expect(isSupportedFhirVersion('5.0.0')).toBe(true);
    expect(isSupportedFhirVersion('3.0.2')).toBe(false);
    expect(getFhirVersionOfCorePackage('example.synthetic.ig')).toBeUndefined();
  });
});

describe('level', () => {
  it('describes the five front-page levels', () => {
    expect(FHIR_LEVELS.map(level => level.level)).toEqual([1, 2, 3, 4, 5]);
    expect(FHIR_LEVELS.every(level => level.description.length > 10)).toBe(true);
  });

  it.each([
    ['Foundation.Other', 1],
    ['Foundation.Conformance', 2],
    ['Foundation.Terminology', 2],
    ['Foundation.Security', 2],
    ['Base.Individuals', 3],
    ['Base.Workflow', 4],
    ['Clinical.Diagnostics', 4],
    ['Clinical.Request &amp; Response', 4],
    ['Financial.General', 4],
    ['Specialized.Public Health & Research', 5],
    [' Base ', 3],
    ['Unknown.Row', undefined],
    ['constructor', undefined],
    ['', undefined],
    [undefined, undefined],
    [42, undefined]
  ])('derives the level of the category %j: %j', (category, level) => {
    expect(getLevelOfCategory(category)).toBe(level);
  });
});

describe('workflow patterns', () => {
  it('orders patterns and ignores unknown values', () => {
    expect(orderWorkflowPatterns(['Event', ' Request'])).toEqual(['request', 'event']);
    expect(orderWorkflowPatterns(['Definition'])).toEqual(['definition']);
    expect(orderWorkflowPatterns(['Nonsense', undefined])).toEqual([]);
    expect(orderWorkflowPatterns([])).toEqual([]);
  });
});
