import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG,
  resolveFhirMappingPropertiesConfig
} from '../../src/properties-panel/config.js';
import {
  buildCatalogQuery,
  getResultSummary,
  getWorkflowPatternKey,
  groupCatalogEntries
} from '../../src/properties-panel/catalog-utils.js';
import { toFhirExtensionData } from '../../src/fhir/extensions.js';
import { toFhirMappingData } from '../../src/fhir/mapping-data.js';
import { getTerminologyAnnotations } from '../../src/properties-panel/terminology-annotations.js';
import { readTerminologyAnnotations } from '../../src/export/bpmn-reader.js';
import { createModdle, FM_NS, MT_NS } from '../helpers/moddle.js';
import { STUB_ENTRIES } from '../helpers/stub-catalog.js';

const byName = (name) => STUB_ENTRIES.find(entry => entry.name === name);

describe('FHIR mapping properties configuration', () => {
  it('has the documented defaults', () => {
    expect(DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG).toEqual({
      showMappings: true,
      showPackages: true,
      showBadges: true,
      showComments: false,
      searchDebounceMs: 200,
      searchLimit: 50
    });
    expect(Object.isFrozen(DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG)).toBe(true);
    expect(resolveFhirMappingPropertiesConfig()).toEqual(DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG);
  });

  it('applies overrides and ignores undefined values', () => {
    expect(resolveFhirMappingPropertiesConfig({
      showBadges: false, showComments: true, searchDebounceMs: 0, searchLimit: 5, showMappings: undefined
    })).toEqual({
      ...DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG,
      showBadges: false,
      showComments: true,
      searchDebounceMs: 0,
      searchLimit: 5
    });
  });

  it('rejects malformed values and unknown keys', () => {
    expect(() => resolveFhirMappingPropertiesConfig({ showBadges: 'yes' })).toThrow('showBadges must be a boolean');
    expect(() => resolveFhirMappingPropertiesConfig({ searchDebounceMs: -1 })).toThrow('at least 0');
    expect(() => resolveFhirMappingPropertiesConfig({ searchLimit: 0 })).toThrow('at least 1');
    expect(() => resolveFhirMappingPropertiesConfig({ showBadge: true })).toThrow('Unknown');
    expect(() => resolveFhirMappingPropertiesConfig(null)).toThrow(TypeError);
  });
});

describe('catalog query and grouping', () => {
  it('leaves empty criteria out and falls back to the available kinds', () => {
    expect(buildCatalogQuery({ text: '  ', availableKinds: [ 'resource' ] }))
      .toEqual({ kinds: [ 'resource' ] });
    expect(buildCatalogQuery({
      text: ' obs ',
      kinds: [ 'profile', 'extension' ],
      availableKinds: [ 'resource', 'profile' ],
      levels: [ 5, 4 ],
      workflowPatterns: [ 'event', 'other' ],
      fhirVersion: '4.0.1',
      limit: 20
    })).toEqual({
      text: 'obs',
      kinds: [ 'profile' ],
      levels: [ 4, 5 ],
      workflowPatterns: [ 'event', null ],
      fhirVersions: [ '4.0.1' ],
      limit: 20
    });
    expect(buildCatalogQuery().kinds).toEqual([ 'resource', 'profile', 'extension' ]);
  });

  it('groups by level, workflow pattern and kind in vocabulary order', () => {
    const entries = [ byName('PlanDefinition'), byName('Observation'), byName('Patient'), byName('SyntheticBackport') ];

    expect(groupCatalogEntries(entries, 'level').map(group => [ group.key, group.entries.map(entry => entry.name) ]))
      .toEqual([
        [ 'level-3', [ 'Patient' ] ],
        [ 'level-4', [ 'Observation' ] ],
        [ 'level-5', [ 'PlanDefinition' ] ],
        [ 'level-none', [ 'SyntheticBackport' ] ]
      ]);
    expect(groupCatalogEntries(entries, 'level')[0]).toMatchObject({
      label: 'Level {level}: Administration', replacements: { level: 3 }
    });
    expect(groupCatalogEntries(entries, 'workflowPattern').map(group => [ group.label, group.entries.length ]))
      .toEqual([ [ 'Definition', 1 ], [ 'Event', 1 ], [ 'Other', 2 ] ]);
    expect(groupCatalogEntries(entries, 'kind').map(group => [ group.label, group.entries.length ]))
      .toEqual([ [ 'Resource', 3 ], [ 'Extension', 1 ] ]);
    expect(groupCatalogEntries(entries, 'none')).toHaveLength(1);
    expect(groupCatalogEntries([], 'level')).toEqual([]);
    expect(getWorkflowPatternKey({ workflowPattern: null })).toBe('other');
    expect(getWorkflowPatternKey({ workflowPattern: 'request' })).toBe('request');
  });

  it('records the origin of a chosen entry', () => {
    expect(toFhirMappingData(byName('Observation'))).toEqual({
      resourceType: 'Observation',
      kind: 'resource',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'Observation'
    });
    expect(toFhirMappingData(byName('SyntheticVitalSign'))).toEqual({
      resourceType: 'Observation',
      profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign',
      kind: 'profile',
      fhirVersion: '4.0.1',
      packageName: 'synthetic.example.ig',
      packageVersion: '0.1.0',
      label: 'Synthetic vital sign profile'
    });
    expect(toFhirExtensionData(byName('SyntheticBackport'))).toEqual({
      url: 'https://example.invalid/fhir/5.0/StructureDefinition/extension-Synthetic.backport',
      label: 'Synthetic R5 backport extension',
      packageName: 'synthetic.example.ig',
      packageVersion: '0.1.0'
    });
  });

  it('summarises the number of results', () => {
    expect(getResultSummary(0, 10)).toBeUndefined();
    expect(getResultSummary(5, 5)).toEqual({ template: '{count} result(s)', replacements: { count: 5 } });
    expect(getResultSummary(5, undefined).template).toBe('{count} result(s)');
    expect(getResultSummary(5, 12)).toEqual({
      template: 'Showing {count} of {total} results', replacements: { count: 5, total: 12 }
    });
  });
});

describe('terminology annotations of bpmn-extension-medical-terminology', () => {
  const XML = `
    <bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:mt="${MT_NS}" xmlns:fm="${FM_NS}" id="Task_Synthetic">
      <bpmn:extensionElements>
        <mt:annotations>
          <mt:annotation id="mt-ann-1" text="Synthetic vital sign">
            <mt:coding system="https://example.invalid/cs" code="SYN-001" display="Synthetic display" />
          </mt:annotation>
          <mt:annotation id="mt-ann-2">
            <mt:coding system="https://example.invalid/cs" code="SYN-002" display="Synthetic second" />
          </mt:annotation>
          <mt:annotation text="Synthetic annotation without id" />
        </mt:annotations>
        <fm:mappings><fm:mapping id="fm-map-1" resourceType="Observation" /></fm:mappings>
      </bpmn:extensionElements>
    </bpmn:task>`;
  const expected = [
    { id: 'mt-ann-1', text: 'Synthetic vital sign' },
    { id: 'mt-ann-2', text: 'Synthetic second' }
  ];

  it('reads typed mt: annotations', async () => {
    const { rootElement } = await createModdle({ withTerminology: true }).fromXML(XML, 'bpmn:Task');
    expect(getTerminologyAnnotations(rootElement)).toEqual(expected);
    expect(getTerminologyAnnotations({ businessObject: rootElement })).toEqual(expected);
  });

  it('reads mt: annotations kept as generic elements when the descriptor is not registered', async () => {
    const { rootElement } = await createModdle().fromXML(XML, 'bpmn:Task');
    expect(rootElement.extensionElements.values[0].$type).toBe('mt:annotations');
    expect(getTerminologyAnnotations(rootElement)).toEqual(expected);
  });

  it('reads the annotations under another prefix, like the FHIR export does', async () => {
    const renamed = XML.replace('xmlns:mt=', 'xmlns:term=').replace(/(<\/?)mt:/g, '$1term:');
    expect(renamed).toContain('<term:annotations>');
    for (const withTerminology of [ false, true ]) {
      const { rootElement } = await createModdle({ withTerminology }).fromXML(renamed, 'bpmn:Task');
      expect(getTerminologyAnnotations(rootElement), `mt descriptor: ${withTerminology}`).toEqual(expected);
      expect(readTerminologyAnnotations(rootElement).map(annotation => annotation.id))
        .toEqual([ 'mt-ann-1', 'mt-ann-2', undefined ]);
    }
    // a foreign namespace with the same local names is not terminology
    const foreign = XML.replace(/xmlns:mt="[^"]*"/, 'xmlns:mt="https://example.invalid/other"');
    const { rootElement } = await createModdle().fromXML(foreign, 'bpmn:Task');
    expect(getTerminologyAnnotations(rootElement)).toEqual([]);
    expect(readTerminologyAnnotations(rootElement)).toEqual([]);
  });

  it('yields nothing for elements without annotations', () => {
    expect(getTerminologyAnnotations(undefined)).toEqual([]);
    expect(getTerminologyAnnotations({ businessObject: { $type: 'bpmn:Task' } })).toEqual([]);
  });
});
