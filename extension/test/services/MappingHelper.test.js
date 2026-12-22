import { describe, expect, it } from 'vitest';
import {
  FM_TYPES,
  collectModelMappingIds,
  createMappingId,
  getMapping,
  getMappings,
  getMappingsContainer,
  getUsedMappingIds,
  hasMappings,
  isValidMappingId,
  toMappingData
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
    expect(getMappingsContainer(bo)).toBeUndefined();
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

    expect(mappings.map(mapping => mapping.$type)).toEqual([FM_TYPES.MAPPING, FM_TYPES.MAPPING]);
    expect(getMappings({ id: bo.id, businessObject: bo })).toEqual(mappings);
    expect(getUsedMappingIds(bo)).toEqual(['fm-map-2', 'fm-map-3']);
    expect(getMapping(bo, 'fm-map-3')).toBe(mappings[1]);
    expect(getMapping(bo, 'missing')).toBeUndefined();
    expect(hasMappings(bo)).toBe(true);
  });

  it('returns a copy so that callers cannot mutate the model array', async () => {
    const { definitions } = await load('minimal-valid.bpmn');
    const bo = findById(definitions, 'Task_1');
    getMappings(bo).pop();
    expect(getMappings(bo)).toHaveLength(1);
  });

  it('converts a mapping with extensions and elements to plain data', async () => {
    const { definitions } = await load('lab-order.bpmn');
    const report = findById(definitions, 'DataObjectReference_Report');

    expect(toMappingData(getMapping(report, 'fm-map-4'))).toEqual({
      id: 'fm-map-4',
      resourceType: 'DocumentReference',
      kind: 'resource',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'DocumentReference',
      extensions: [{
        url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version',
        label: 'DocumentReference.version (R5 element used in R4)'
      }],
      elements: [{ path: 'DocumentReference.status', value: 'current', valueType: 'code' }]
    });
  });

  it('omits unset attributes and always returns arrays', async () => {
    const { definitions } = await load('minimal-valid.bpmn');
    const data = toMappingData(getMappings(findById(definitions, 'Task_1'))[0]);
    expect(data).toEqual({ id: 'fm-map-1', resourceType: 'Observation', extensions: [], elements: [] });
  });

  it('rejects anything that is not an fm:Mapping', () => {
    expect(() => toMappingData(undefined)).toThrow(TypeError);
    expect(() => toMappingData({ $type: 'fm:Mappings' })).toThrow(TypeError);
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
