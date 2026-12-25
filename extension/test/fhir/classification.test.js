import { describe, expect, it } from 'vitest';
import {
  FHIR_RELEASES,
  SUPPORTED_FHIR_VERSIONS,
  getFhirRelease,
  getFhirReleaseLabel,
  getFhirVersionOfCorePackage,
  isSameFhirRelease,
  isSupportedFhirVersion,
  normalizeFhirVersion
} from '../../src/fhir/index.js';
import {
  compareWorkflowPatterns,
  normalizeCategory,
  readWorkflowPatterns,
  splitCategory
} from '../../src/fhir/classification.js';
import {
  getFhirReleaseKey,
  isPossibleCoreVersion,
  normalizeFhirVersions,
  readCorePackageVersion
} from '../../src/fhir/versions.js';
import { FHIR_CORE_PACKAGES } from '../../src/config/mapping-config.js';

describe('FHIR versions', () => {
  it('lists the supported releases, and the core packages follow from them', () => {
    expect(SUPPORTED_FHIR_VERSIONS).toEqual(['4.0.1', '4.3.0', '5.0.0']);
    expect(FHIR_RELEASES.map(release => release.release)).toEqual(['R4', 'R4B', 'R5']);
    expect(FHIR_CORE_PACKAGES).toEqual({
      '4.0.1': 'hl7.fhir.r4.core', '4.3.0': 'hl7.fhir.r4b.core', '5.0.0': 'hl7.fhir.r5.core'
    });
    for (const release of FHIR_RELEASES) {
      expect(getFhirVersionOfCorePackage(release.corePackage)).toBe(release.fhirVersion);
      expect(Object.keys(release).sort()).toEqual(['corePackage', 'fhirVersion', 'release', 'specUrl']);
    }
    expect(Object.isFrozen(FHIR_RELEASES) && Object.isFrozen(FHIR_RELEASES[0])).toBe(true);
    // STU3 has no known core package
    expect(getFhirVersionOfCorePackage('hl7.fhir.r3.core')).toBeUndefined();
  });

  it.each([
    ['4.0.1', '4.0.1'], ['4.0', '4.0.1'], ['R4', '4.0.1'], ['4.0.0', '4.0.1'], ['4.0.0-cibuild', '4.0.1'],
    ['r4b', '4.3.0'], ['4.3', '4.3.0'], ['4.3.0-snapshot1', '4.3.0'], ['4.1.0', '4.3.0'],
    [' R5 ', '5.0.0'], ['5.0', '5.0.0'], ['5.0.0-ballot', '5.0.0'],
    // other releases: only a full version says enough
    ['3.0.2', '3.0.2'], ['6.0.0-ballot2', '6.0.0-ballot2'], ['3.0', undefined], ['R6', undefined],
    ['4', undefined], ['4.0.x', undefined], ['latest', undefined], ['R9', undefined], ['', undefined], [4, undefined], [null, undefined]
  ])('normalises %j to %j', (value, expected) => {
    expect(normalizeFhirVersion(value)).toBe(expected);
  });

  it('normalises a list and drops repeated releases', () => {
    expect(normalizeFhirVersions(['5.0', 'R4', 'R5', '4.0.1', '3.0.2'])).toEqual(['5.0.0', '4.0.1', '3.0.2']);
    for (const value of [[], 'R4', undefined, ['R4', 'x']]) {
      expect(() => normalizeFhirVersions(value)).toThrow(/fhirVersions must be a non-empty array/);
    }
    expect(() => normalizeFhirVersions(['R6'])).toThrow(/other than R4, R4B, R5 needs its full version/);
  });

  it('compares versions by release', () => {
    expect(isSameFhirRelease('R4', '4.0.0')).toBe(true);
    expect(isSameFhirRelease('6.0.0-ballot1', '6.0.0-ballot2')).toBe(true);
    expect(isSameFhirRelease('4.0.1', '4.3.0')).toBe(false);
    expect(isSameFhirRelease('x', 'x')).toBe(false);
    expect(isSameFhirRelease(undefined, undefined)).toBe(false);
    expect(getFhirReleaseKey('R4B')).toBe('4.3');
    expect(getFhirReleaseKey('x')).toBe('x');
    expect(getFhirReleaseKey(undefined)).toBe('');
  });

  it('reads the FHIR version of a core package from its name and version', () => {
    expect(readCorePackageVersion('hl7.fhir.r4.core', 'latest')).toBe('4.0.1');
    expect(readCorePackageVersion('hl7.fhir.r3.core', '3.0.2')).toBe('3.0.2');
    for (const [name, version] of [
      ['hl7.fhir.r3.core', 'latest'], ['hl7.fhir.r3.core', '3.0.x'], ['hl7.fhir.r3.core', undefined],
      ['hl7.fhir.r3.core', '4.0.1'], ['example.synthetic.ig', '3.0.2'], [undefined, undefined]
    ]) {
      expect(readCorePackageVersion(name, version), `${name}@${version}`).toBeUndefined();
    }
  });

  it('tells which FHIR versions a core package cannot have', () => {
    const possible = [
      ['hl7.fhir.r4.core', '4.0.1'], ['hl7.fhir.r6.core', '6.0.0-ballot3'], ['hl7.fhir.r3.core', '3.0.1'],
      ['hl7.fhir.r2.core', '1.0.2'], ['hl7.fhir.r2b.core', '1.4.0'], ['hl7.fhir.r10.core', '10.0.0']
    ];
    const contradictory = [
      ['hl7.fhir.r3.core', '4.0.1'], ['hl7.fhir.r4.core', '4.3.0'], ['hl7.fhir.r3.core', '6.0.0-ballot3'], ['hl7.fhir.r1.core', '10.0.0']
    ];
    for (const [name, version] of possible) expect(isPossibleCoreVersion(name, version), `${name} ${version}`).toBe(true);
    for (const [name, version] of contradictory) expect(isPossibleCoreVersion(name, version), `${name} ${version}`).toBe(false);
  });

  it('names releases and recognises supported versions', () => {
    expect(['4.0.1', '4.0.0', '4.0', '4.3.0', 'R5', '3.0.2', '6.0.0-ballot2', 'nonsense', undefined].map(getFhirReleaseLabel))
      .toEqual(['R4', 'R4', 'R4', 'R4B', 'R5', undefined, undefined, undefined, undefined]);
    // A label is never shown that is not accepted where a version is asked for.
    for (const { release, fhirVersion } of FHIR_RELEASES) {
      expect([getFhirReleaseLabel(fhirVersion), normalizeFhirVersion(release)]).toEqual([release, fhirVersion]);
    }
    // The version comes from a diagram and may be the name of an object member.
    expect(getFhirReleaseLabel('constructor')).toBeUndefined();
    expect(getFhirRelease('R4B')).toMatchObject({ fhirVersion: '4.3.0', corePackage: 'hl7.fhir.r4b.core' });
    expect(getFhirRelease('nonsense')).toBeUndefined();
    expect(isSupportedFhirVersion('5.0.0')).toBe(true);
    expect(isSupportedFhirVersion('3.0.2')).toBe(false);
    expect(getFhirVersionOfCorePackage('example.synthetic.ig')).toBeUndefined();
  });
});

describe('category', () => {
  it.each([
    ['Clinical.Request &amp; Response', 'Clinical.Request & Response'],
    ['Synthetic.A &lt;b&gt; &quot;c&quot; &apos;d&apos; &amp;lt;', 'Synthetic.A <b> "c" \'d\' &lt;'],
    [' Base ', 'Base'],
    ['', undefined], ['  ', undefined], [undefined, undefined], [42, undefined]
  ])('reads %j as %j', (value, expected) => {
    expect(normalizeCategory(value)).toBe(expected);
  });

  it('splits into group and subgroup at the first dot, whatever the names are', () => {
    expect(splitCategory('Clinical.Diagnostics')).toEqual({ group: 'Clinical', subgroup: 'Diagnostics' });
    expect(splitCategory('Synthetic.A.b')).toEqual({ group: 'Synthetic', subgroup: 'A.b' });
    expect(splitCategory('Synthetic')).toEqual({ group: 'Synthetic' });
    expect(splitCategory('Synthetic.')).toEqual({ group: 'Synthetic.' });
    expect(splitCategory('.x')).toEqual({ group: '.x' });
    expect(splitCategory(undefined)).toBeUndefined();
  });
});

describe('workflow patterns', () => {
  it('reads the patterns a definition names, in a fixed order', () => {
    expect(readWorkflowPatterns(['Event,Request'])).toEqual(['request', 'event']);
    expect(readWorkflowPatterns(['Request, Event', 'Request'])).toEqual(['request', 'event']);
    expect(readWorkflowPatterns(['Definition'])).toEqual(['definition']);
    expect(readWorkflowPatterns([])).toEqual([]);
  });

  it('keeps a pattern nobody has listed, after the known ones', () => {
    expect(readWorkflowPatterns(['Synthetic, Event', 'Another'])).toEqual(['event', 'another', 'synthetic']);
    expect(['synthetic', 'event', 'another', 'definition'].sort(compareWorkflowPatterns)).toEqual(['definition', 'event', 'another', 'synthetic']);
  });

  it('does not take a path for a pattern', () => {
    expect(readWorkflowPatterns(['Event.basedOn\nRequest.basedOn', 'n/a', ''])).toEqual([]);
  });
});
