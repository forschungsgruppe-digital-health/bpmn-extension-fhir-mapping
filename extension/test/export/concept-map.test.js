import { describe, expect, it } from 'vitest';
import { BPMN_ELEMENT_TYPE_SYSTEM, exportConceptMap, toFhirXml } from '../../src/export/index.js';
import { bpmn, codes, mappings, parse, processXml } from './helpers.js';

const body = processXml(`
  <bpmn:userTask id="U2">${mappings('<fm:mapping id="m1" resourceType="ServiceRequest" profile="https://example.invalid/fhir/StructureDefinition/sr" />')}</bpmn:userTask>
  <bpmn:userTask id="U1">${mappings('<fm:mapping id="m1" resourceType="ServiceRequest" /><fm:mapping id="m2" resourceType="Observation" />')}</bpmn:userTask>
  <bpmn:dataObjectReference id="D1" dataObjectRef="DO">${mappings('<fm:mapping id="m1" resourceType="DocumentReference" />')}</bpmn:dataObjectReference>
  <bpmn:dataObject id="DO" />
  <bpmn:task id="NoType">${mappings('<fm:mapping id="m1" profile="https://example.invalid/fhir/StructureDefinition/unknown" />')}</bpmn:task>`);

describe('exportConceptMap (experimental)', () => {
  it('documents BPMN element type → FHIR resource type correspondences in the R4 shape', async () => {
    const { conceptMap, warnings, fhirVersion } = await exportConceptMap(await parse(bpmn(body)));
    expect(fhirVersion).toBe('4.0.1');
    expect(codes(warnings)).toEqual(['mapping-without-type']);
    expect(conceptMap).toMatchObject({
      resourceType: 'ConceptMap',
      id: 'Definitions-test-fhir-mapping',
      url: 'https://example.invalid/bpmn/test/ConceptMap/Definitions-test-fhir-mapping',
      identifier: { system: 'https://example.invalid/bpmn/test', value: 'Definitions_test' },
      status: 'draft',
      experimental: true
    });
    expect(conceptMap.group).toEqual([{
      source: BPMN_ELEMENT_TYPE_SYSTEM,
      target: 'http://hl7.org/fhir/resource-types',
      element: [
        {
          code: 'bpmn:DataObjectReference',
          target: [{ code: 'DocumentReference', equivalence: 'relatedto', comment: 'BPMN elements: D1' }]
        },
        {
          code: 'bpmn:UserTask',
          target: [
            { code: 'Observation', equivalence: 'relatedto', comment: 'BPMN elements: U1' },
            {
              code: 'ServiceRequest',
              equivalence: 'relatedto',
              comment: 'BPMN elements: U2, U1; profiles: https://example.invalid/fhir/StructureDefinition/sr'
            }
          ]
        }
      ]
    }]);
  });

  it('uses the R5 shape for R5', async () => {
    const { conceptMap, warnings } = await exportConceptMap(await parse(bpmn(body)), { fhirVersion: '5.0.0' });
    expect(codes(warnings)).toContain('experimental-fhir-release');
    expect(conceptMap.identifier).toEqual([{ system: 'https://example.invalid/bpmn/test', value: 'Definitions_test' }]);
    expect(conceptMap.group[0].target).toBe('http://hl7.org/fhir/fhir-types');
    expect(conceptMap.group[0].element[0].target[0]).toEqual({
      code: 'DocumentReference',
      relationship: 'related-to',
      comment: 'BPMN elements: D1'
    });
  });

  it('serialises in both shapes and yields no group for a diagram without mappings', async () => {
    const definitions = await parse(bpmn(body));
    const r4 = await exportConceptMap(definitions);
    expect(toFhirXml(r4.conceptMap)).toContain('<equivalence value="relatedto"/>');
    const r5 = await exportConceptMap(definitions, { fhirVersion: 'R5' });
    expect(toFhirXml(r5.conceptMap, { fhirVersion: 'R5' })).toContain('<relationship value="related-to"/>');

    const empty = await exportConceptMap(await parse(bpmn(processXml('<bpmn:task id="A" />'))));
    expect(empty.conceptMap.group).toBeUndefined();
    expect(empty.warnings).toEqual([]);
  });
});
