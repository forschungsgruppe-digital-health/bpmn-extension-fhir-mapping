import { describe, expect, it } from 'vitest';
import table from '../../src/fhir/data/fhir-modules.json';
import {
  FHIR_LEVELS,
  FHIR_RELEASES,
  SUPPORTED_FHIR_VERSIONS,
  WORKFLOW_PATTERN_OVERRIDES,
  classifyResourceType,
  getFhirRelease,
  getFhirReleaseLabel,
  getFhirVersionOfCorePackage,
  getModulesOfResourceType,
  isSupportedFhirVersion,
  listFhirModules,
  normalizeFhirVersion,
  resolveWorkflowPatterns
} from '../../src/fhir/index.js';
import { FHIR_CORE_PACKAGES } from '../../src/config/mapping-config.js';

describe('FHIR versions', () => {
  it('lists the releases with a bundled index, consistent with FHIR_CORE_PACKAGES', () => {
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

describe('module levels', () => {
  it('describes the five front-page levels', () => {
    expect(FHIR_LEVELS.map(level => level.level)).toEqual([1, 2, 3, 4, 5]);
    expect(FHIR_LEVELS.every(level => level.description.length > 10)).toBe(true);
  });

  it('lists the modules in front-page order with their level', () => {
    const modules = listFhirModules('4.0.1');
    expect(modules.map(module => [module.id, module.level])).toEqual([
      ['foundation', 1],
      ['implsupport', 2], ['secpriv', 2], ['conformance', 2], ['terminology', 2], ['exchange', 2],
      ['administration', 3],
      ['clinicalsummary', 4], ['diagnostics', 4], ['medications', 4], ['workflow', 4], ['financial', 4],
      ['clinicalreasoning', 5]
    ]);
    expect(modules[10]).toEqual({
      id: 'workflow', title: 'Workflow', level: 4, url: 'https://hl7.org/fhir/R4/workflow-module.html'
    });
    // Medication Definition exists from R4B on
    expect(listFhirModules('4.3.0').at(-1)).toMatchObject({ id: 'medication-definition', level: 5 });
    expect(listFhirModules('R5').at(-1).url).toBe('https://hl7.org/fhir/R5/medication-definition-module.html');
    expect(listFhirModules()).toEqual(modules);
  });

  it.each([
    ['Bundle', 1, 'Foundation'],
    ['StructureDefinition', 2, 'Conformance'],
    ['ValueSet', 2, 'Terminology'],
    ['Provenance', 2, 'Security & Privacy'],
    ['Patient', 3, 'Administration'],
    ['Organization', 3, 'Administration'],
    ['Condition', 4, 'Clinical'],
    ['Observation', 4, 'Diagnostics'],
    ['MedicationRequest', 4, 'Medications'],
    ['Task', 4, 'Workflow'],
    ['ServiceRequest', 4, 'Workflow'],
    ['Claim', 4, 'Financial'],
    ['Library', 5, 'Clinical Reasoning']
  ])('gives %s the level of its module (%i, %s)', (type, level, module) => {
    expect(classifyResourceType(type, '4.0.1')).toMatchObject({ level, module, levelSource: 'module' });
  });

  it('resolves resource types that several modules list', () => {
    expect(getModulesOfResourceType('PlanDefinition', '4.0.1')).toEqual(['workflow', 'clinicalreasoning']);
    expect(classifyResourceType('PlanDefinition', '4.0.1')).toEqual({
      level: 4, module: 'Workflow', moduleId: 'workflow', levelSource: 'module'
    });
    expect(classifyResourceType('Account')).toMatchObject({ level: 4, moduleId: 'financial' });
    expect(classifyResourceType('Appointment')).toMatchObject({ moduleId: 'workflow' });
    expect(classifyResourceType('Slot')).toMatchObject({ moduleId: 'workflow' });
  });

  it('reflects the differences between the releases', () => {
    expect(classifyResourceType('MedicinalProductDefinition', '4.0.1')).toEqual({});
    expect(classifyResourceType('MedicinalProductDefinition', '4.3.0')).toMatchObject({ level: 5, module: 'Medication Definition' });
    expect(classifyResourceType('Transport', '5.0.0')).toMatchObject({ level: 4, module: 'Workflow' });
    expect(classifyResourceType('Transport', '4.0.1')).toEqual({});
    expect(classifyResourceType('DeviceUseStatement', 'R4')).toMatchObject({ module: 'Workflow' });
    expect(classifyResourceType('DeviceUsage', 'R5')).toMatchObject({ module: 'Workflow' });
    // a patch version of a known release uses that release's table
    expect(classifyResourceType('Observation', '4.0.0')).toMatchObject({ level: 4 });
  });

  it('falls back to the resource-list category for types no module lists, and flags it', () => {
    expect(getModulesOfResourceType('Communication', '4.0.1')).toEqual([]);
    expect(classifyResourceType('Communication', '4.0.1', { category: 'Clinical.Request &amp; Response' }))
      .toEqual({ level: 4, levelSource: 'category-fallback' });
    expect(classifyResourceType('ResearchStudy', '4.0.1', { category: 'Specialized.Public Health & Research' }))
      .toEqual({ level: 5, levelSource: 'category-fallback' });
    expect(classifyResourceType('GraphDefinition', '4.0.1', { category: 'Foundation.Conformance' }).level).toBe(2);
    expect(classifyResourceType('Linkage', '4.0.1', { category: 'Foundation.Other' }).level).toBe(1);
    expect(classifyResourceType('VerificationResult', '4.0.1', { category: 'Base.Workflow' }).level).toBe(4);
    expect(classifyResourceType('OrganizationAffiliation', '4.0.1', { category: 'Base.Entities' }).level).toBe(3);
    expect(classifyResourceType('InsurancePlan', '4.0.1', { category: 'Financial.General' }).level).toBe(4);
    // the two R4B definitions that ship without a category
    expect(classifyResourceType('ResearchDefinition', '4.3.0')).toEqual({ level: 5, levelSource: 'category-fallback' });
    // nothing known: no level rather than a guess
    expect(classifyResourceType('Communication', '4.0.1')).toEqual({});
    expect(classifyResourceType('SyntheticType', '4.0.1', { category: 'Unknown.Row' })).toEqual({});
    expect(classifyResourceType('Observation', '3.0.2')).toEqual({});
    expect(classifyResourceType('Observation', '3.0.2', { category: 'Clinical.Diagnostics' })).toMatchObject({ level: 4 });
  });

  it('keeps the curated table consistent', () => {
    const moduleIds = Object.keys(table.modules);
    for (const module of Object.values(table.modules)) {
      expect([1, 2, 3, 4, 5]).toContain(module.level);
    }
    expect(Object.values(table.categoryFallback).every(level => level >= 1 && level <= 5)).toBe(true);
    expect(Object.keys(table.releases)).toEqual(['R4', 'R4B', 'R5']);

    for (const [label, release] of Object.entries(table.releases)) {
      expect(release.frontPageUrl, label).toBe(`${release.baseUrl}index.html`);
      const membership = new Map();
      for (const source of [release.modules, release.frontPage]) {
        for (const [moduleId, types] of Object.entries(source)) {
          expect(moduleIds, `${label} ${moduleId}`).toContain(moduleId);
          expect(types, `${label} ${moduleId} is sorted`).toEqual([...types].sort());
          for (const type of types) membership.set(type, (membership.get(type) || new Set()).add(moduleId));
        }
      }
      // every type listed by several modules has a primary module among them — and nothing else has one
      const ambiguous = [...membership].filter(([, modules]) => modules.size > 1).map(([type]) => type).sort();
      expect(Object.keys(release.primary).sort(), label).toEqual(ambiguous);
      for (const [type, moduleId] of Object.entries(release.primary)) {
        expect([...membership.get(type)], `${label} ${type}`).toContain(moduleId);
      }
    }
    // a type keeps its primary module across releases
    for (const type of Object.keys(table.releases.R4.primary)) {
      for (const release of Object.values(table.releases)) {
        if (release.primary[type]) expect(release.primary[type], type).toBe(table.releases.R4.primary[type]);
      }
    }
  });
});

describe('workflow patterns', () => {
  it('orders patterns and ignores unknown values', () => {
    expect(resolveWorkflowPatterns('Task', ['Event', ' Request'])).toEqual(['request', 'event']);
    expect(resolveWorkflowPatterns('ActivityDefinition', ['Definition'])).toEqual(['definition']);
    expect(resolveWorkflowPatterns('Patient', ['Nonsense'])).toEqual([]);
    expect(resolveWorkflowPatterns('Patient')).toEqual([]);
  });

  it('adds the workflow.html overrides only when the package names no pattern', () => {
    expect(Object.keys(WORKFLOW_PATTERN_OVERRIDES)).toEqual(['MeasureReport', 'Condition']);
    expect(resolveWorkflowPatterns('MeasureReport', [])).toEqual(['event']);
    expect(resolveWorkflowPatterns('Condition')).toEqual(['event']);
    expect(resolveWorkflowPatterns('MeasureReport', ['Definition'])).toEqual(['definition']);
  });
});
