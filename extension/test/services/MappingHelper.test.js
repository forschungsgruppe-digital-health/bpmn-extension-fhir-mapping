import { describe, expect, it } from 'vitest';
import {
  collectModelMappingIds,
  createMappingId,
  getConceptMaps,
  getMapping,
  getMappings,
  getUsedMappingIds,
  hasMappings,
  isValidMappingId
} from '../../src/services/MappingHelper.js';
import { createModdle, findById, readExample } from '../helpers/moddle.js';

async function load(name, options) {
  const moddle = createModdle(options);
  const { rootElement } = await moddle.fromXML(readExample(name));
  return { moddle, definitions: rootElement };
}

describe('MappingHelper', () => {
  it('returns nothing for elements without mappings', () => {
    const bo = createModdle().create('bpmn:Task', { id: 'Task_1' });
    expect(getConceptMaps(bo)).toEqual([]);
    expect(getMappings(bo)).toEqual([]);
    expect(getMappings({ businessObject: bo })).toEqual([]);
    expect(getMapping(bo, 'fm-map-1')).toBeUndefined();
    expect(hasMappings(bo)).toBe(false);
    expect(getUsedMappingIds(bo)).toEqual([]);
    expect(getMappings(undefined)).toEqual([]);
  });

  it('reads mappings from a business object and from a diagram element', async () => {
    const { definitions } = await load('lab-order.bpmn');
    const bo = findById(definitions, 'Task_Analyse');
    const mappings = getMappings(bo);

    expect(mappings.map(({ resourceType, role }) => [resourceType, role])).toEqual([
      ['ServiceRequest', 'input'], ['Observation', 'output']
    ]);
    expect(getMappings({ id: bo.id, businessObject: bo })).toEqual(mappings);
    expect(getUsedMappingIds(bo)).toEqual(['fm-map-2', 'fm-map-3']);
    expect(getMapping(bo, 'fm-map-3')).toEqual(mappings[1]);
    expect(getMapping(bo, 'missing')).toBeUndefined();
    expect(getMapping(bo, '')).toBeUndefined();
    expect(getMapping(bo, undefined)).toBeUndefined();
    expect(hasMappings(bo)).toBe(true);
    expect(getConceptMaps(bo).map(({ $type }) => $type)).toEqual(['ns0:ConceptMap']);
  });

  it('returns data that shares nothing with the model', async () => {
    const { moddle, definitions } = await load('lab-order.bpmn');
    const bo = findById(definitions, 'DataObjectReference_Report');
    const before = (await moddle.toXML(definitions)).xml;

    const mappings = getMappings(bo);
    mappings[0].label = 'changed';
    mappings[0].elements.pop();
    mappings.pop();

    expect(getMappings(bo)).toHaveLength(1);
    expect((await moddle.toXML(definitions)).xml).toBe(before);
  });

  it('reads a mapping with a FHIR extension and an element statement', async () => {
    const { definitions } = await load('lab-order.bpmn');
    expect(getMapping(findById(definitions, 'DataObjectReference_Report'), 'fm-map-4')).toEqual({
      id: 'fm-map-4',
      resourceType: 'DocumentReference',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'DocumentReference',
      extensions: [{
        url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version',
        label: 'DocumentReference.version (R5 element used in R4)'
      }],
      elements: [{ path: 'DocumentReference.status', value: 'current' }]
    });
  });

  it('leaves out what is not set and always returns the lists', async () => {
    const { definitions } = await load('minimal-valid.bpmn');
    const [ data ] = getMappings(findById(definitions, 'Task_1'));
    expect(Object.keys(data)).toEqual([ 'id', 'resourceType', 'extensions', 'elements' ]);
    expect(data).toEqual({ id: 'fm-map-1', resourceType: 'Observation', extensions: [], elements: [] });
  });

  it('validates and mints ids', () => {
    expect(isValidMappingId('fm-map-1')).toBe(true);
    expect(isValidMappingId('Custom_Id.2')).toBe(true);
    for (const invalid of ['', ' fm-map-1', 'with space', 'ümlaut', undefined, 3]) {
      expect(isValidMappingId(invalid)).toBe(false);
    }
    expect(createMappingId()).toBe('fm-map-1');
    expect(createMappingId(['fm-map-1', 'fm-map-2', 'fm-map-4'])).toBe('fm-map-3');
    expect(createMappingId(new Set(['other']))).toBe('fm-map-1');
  });

  it('collects the ids of the whole model from any element in it', async () => {
    const { definitions } = await load('lab-order.bpmn');
    const expected = ['fm-map-1', 'fm-map-2', 'fm-map-3', 'fm-map-4'];
    expect(collectModelMappingIds(findById(definitions, 'Task_Report')).sort()).toEqual(expected);
    expect(collectModelMappingIds(definitions).sort()).toEqual(expected);
  });
});
