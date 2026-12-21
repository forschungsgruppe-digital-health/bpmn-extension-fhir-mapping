import { describe, expect, it } from 'vitest';
import {
  getMapping,
  getMappings,
  getMappingsContainer,
  toMappingData
} from '../../src/services/MappingHelper.js';
import { addMapping, removeMapping, updateMapping } from '../../src/services/MappingModeling.js';
import { FM_NS, MT_NS, setup } from '../helpers/moddle.js';

const observation = {
  resourceType: 'Observation',
  profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-observation',
  kind: 'profile',
  fhirVersion: '4.0.1',
  packageName: 'example.synthetic',
  packageVersion: '0.0.1',
  label: 'Synthetic observation',
  role: 'output',
  extensions: [{ url: 'https://example.invalid/fhir/StructureDefinition/synthetic-extension', label: 'Synthetic' }],
  elements: [
    { path: 'Observation.status', value: 'final', valueType: 'code' },
    { path: 'Observation.code', annotationRef: 'mt-ann-1' }
  ]
};

const xmlOf = async (moddle, bo) => (await moddle.toXML(bo)).xml;

describe('addMapping', () => {
  it.each(['none', 'foreign', 'empty container'])(
    'adds the first mapping and undoes it atomically with %s extension elements',
    async (kind) => {
      const { moddle, bo, element, ctx, commandStack } = setup();
      if (kind !== 'none') {
        const child = kind === 'foreign'
          ? moddle.createAny('test:metadata', 'https://example.invalid/test', { value: 'keep' })
          : moddle.create('fm:Mappings', { values: [] });
        bo.extensionElements = moddle.create('bpmn:ExtensionElements', { values: [child] });
        bo.extensionElements.$parent = bo;
        child.$parent = bo.extensionElements;
      }
      const before = await xmlOf(moddle, bo);
      const previousExtensions = bo.extensionElements;

      const mapping = addMapping(element, observation, ctx);
      const after = await xmlOf(moddle, bo);

      expect(getMappings(bo)).toEqual([mapping]);
      expect(mapping.id).toBe('fm-map-1');
      expect(mapping.$parent).toBe(getMappingsContainer(bo));
      expect(mapping.$parent.$parent).toBe(bo.extensionElements);
      expect(bo.extensionElements.$parent).toBe(bo);
      expect(mapping.extensions[0].$parent).toBe(mapping);
      expect(mapping.elements[1].$parent).toBe(mapping);
      expect(toMappingData(mapping)).toEqual({ id: 'fm-map-1', ...observation });
      if (kind === 'foreign') expect(after).toContain('test:metadata');

      commandStack.undo();
      expect(await xmlOf(moddle, bo)).toBe(before);
      expect(bo.extensionElements).toBe(previousExtensions);
      expect(commandStack.canUndo()).toBe(false);
      commandStack.redo();
      expect(await xmlOf(moddle, bo)).toBe(after);
    }
  );

  it('serialises attribute-only XML in the fm: namespace', async () => {
    const { moddle, bo, element, ctx } = setup();
    addMapping(element, observation, ctx);
    const xml = await xmlOf(moddle, bo);

    expect(xml).toContain(`xmlns:fm="${FM_NS}"`);
    expect(xml).toContain('<fm:mappings>');
    expect(xml).toContain('<fm:mapping id="fm-map-1" resourceType="Observation"');
    expect(xml).toContain('<fm:fhirExtension url="https://example.invalid/fhir/StructureDefinition/synthetic-extension" label="Synthetic" />');
    expect(xml).toContain('<fm:elementMapping path="Observation.code" annotationRef="mt-ann-1" />');
    expect(xml.indexOf('<fm:fhirExtension')).toBeLessThan(xml.indexOf('<fm:elementMapping'));
  });

  it('accepts a profile without a resource type and drops empty values', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, {
      profile: ' https://example.invalid/fhir/StructureDefinition/only-profile ',
      label: '',
      role: null,
      fhirVersion: undefined
    }, ctx);
    expect(toMappingData(mapping)).toEqual({
      id: 'fm-map-1',
      profile: 'https://example.invalid/fhir/StructureDefinition/only-profile',
      extensions: [],
      elements: []
    });
  });

  it('mints ids that are unused, and keeps a valid explicit id', () => {
    const { bo, element, ctx } = setup();
    addMapping(element, { resourceType: 'Observation' }, ctx);
    addMapping(element, { id: 'custom.id_1', resourceType: 'Encounter' }, ctx);
    addMapping(element, { resourceType: 'Patient' }, ctx);
    expect(getMappings(bo).map(mapping => mapping.id)).toEqual(['fm-map-1', 'custom.id_1', 'fm-map-2']);
  });

  it('mints ids that are unique across the model', () => {
    const { moddle, ctx } = setup();
    const process = moddle.create('bpmn:Process', { id: 'Process_1' });
    const elements = ['Task_A', 'Task_B'].map(id => {
      const bo = moddle.create('bpmn:Task', { id });
      bo.$parent = process;
      return { id, businessObject: bo };
    });
    process.flowElements = elements.map(element => element.businessObject);

    expect(addMapping(elements[0], { resourceType: 'Observation' }, ctx).id).toBe('fm-map-1');
    expect(addMapping(elements[1], { resourceType: 'Observation' }, ctx).id).toBe('fm-map-2');
  });

  it('does not mutate the previous values array', () => {
    const { bo, element, ctx } = setup();
    const first = addMapping(element, { resourceType: 'Observation' }, ctx);
    const valuesBefore = getMappingsContainer(bo).values;
    addMapping(element, { resourceType: 'Encounter' }, ctx);
    expect(valuesBefore).toEqual([first]);
    expect(getMappingsContainer(bo).values).not.toBe(valuesBefore);
  });

  it.each([
    ['a missing target', { label: 'No target' }, /resourceType or a profile/],
    ['an unknown kind', { resourceType: 'Observation', kind: 'extension' }, /kind must be one of/],
    ['kind profile without a profile', { resourceType: 'Observation', kind: 'profile' }, /needs a profile URL/],
    ['a malformed id', { id: 'not valid', resourceType: 'Observation' }, /Invalid mapping id/],
    ['an extension without url', { resourceType: 'Observation', extensions: [{ label: 'x' }] }, /needs a "url"/],
    ['an element mapping without path', { resourceType: 'Observation', elements: [{ value: 'x' }] }, /needs a "path"/],
    ['children that are not arrays', { resourceType: 'Observation', elements: 'x' }, /must be an array/]
  ])('rejects %s without touching the model', async (_name, data, message) => {
    const { moddle, bo, element, ctx, commandStack } = setup();
    const before = await xmlOf(moddle, bo);
    expect(() => addMapping(element, data, ctx)).toThrow(message);
    expect(await xmlOf(moddle, bo)).toBe(before);
    expect(commandStack.canUndo()).toBe(false);
  });

  it('rejects a duplicate id on the same element', () => {
    const { element, ctx } = setup();
    addMapping(element, { id: 'same', resourceType: 'Observation' }, ctx);
    expect(() => addMapping(element, { id: 'same', resourceType: 'Encounter' }, ctx)).toThrow(/already used/);
  });

  it('requires a diagram element and the bpmn-js services', () => {
    const { bo, element, ctx } = setup();
    expect(() => addMapping(bo, { resourceType: 'Observation' }, ctx)).toThrow(/diagram element/);
    expect(() => addMapping(element, { resourceType: 'Observation' }, {})).toThrow(/ctx\.modeling/);
    expect(() => addMapping(element, { resourceType: 'Observation' }, { modeling: ctx.modeling })).toThrow(/ctx\.moddle/);
    expect(() => addMapping(element, null, ctx)).toThrow(/Mapping data is required/);
  });
});

describe('updateMapping', () => {
  it('patches only the given attributes, by element or by id', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, observation, ctx);

    expect(updateMapping(element, mapping, { label: 'Renamed', role: '' }, ctx)).toBe(mapping);
    expect(toMappingData(mapping)).toEqual({
      id: 'fm-map-1', ...observation, label: 'Renamed', role: undefined
    });
    expect('role' in toMappingData(mapping)).toBe(false);

    updateMapping(element, 'fm-map-1', { id: 'renamed-id' }, ctx);
    expect(mapping.id).toBe('renamed-id');
  });

  it('replaces child lists and reuses unchanged children', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, observation, ctx);
    const [status, code] = mapping.elements;

    updateMapping(element, mapping, {
      elements: [
        { path: 'Observation.code', annotationRef: 'mt-ann-1' },
        { path: 'Observation.status', value: 'amended', valueType: 'code' }
      ],
      extensions: []
    }, ctx);

    expect(mapping.elements[0]).toBe(code);
    expect(mapping.elements[1]).not.toBe(status);
    expect(mapping.elements[1].$parent).toBe(mapping);
    expect(mapping.elements[1].value).toBe('amended');
    expect(mapping.extensions).toEqual([]);
  });

  it('is one undo step and restores the exact previous XML', async () => {
    const { moddle, bo, element, ctx, commandStack } = setup();
    const mapping = addMapping(element, observation, ctx);
    const before = await xmlOf(moddle, bo);

    updateMapping(element, mapping, { resourceType: 'DiagnosticReport', elements: [], label: 'Report' }, ctx);
    const after = await xmlOf(moddle, bo);
    expect(after).not.toBe(before);

    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(before);
    commandStack.redo();
    expect(await xmlOf(moddle, bo)).toBe(after);
  });

  it('rejects updates that would leave the mapping invalid', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, { resourceType: 'Observation' }, ctx);
    addMapping(element, { id: 'other', resourceType: 'Encounter' }, ctx);

    expect(() => updateMapping(element, mapping, { resourceType: '' }, ctx)).toThrow(/resourceType or a profile/);
    expect(() => updateMapping(element, mapping, { kind: 'profile' }, ctx)).toThrow(/needs a profile URL/);
    expect(() => updateMapping(element, mapping, { id: 'other' }, ctx)).toThrow(/already used/);
    expect(() => updateMapping(element, mapping, { id: '' }, ctx)).toThrow(/Invalid mapping id/);
    expect(() => updateMapping(element, 'missing', { label: 'x' }, ctx)).toThrow(/not attached/);
    expect(toMappingData(mapping)).toEqual({ id: 'fm-map-1', resourceType: 'Observation', extensions: [], elements: [] });
  });

  it('allows keeping the same id', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, { resourceType: 'Observation' }, ctx);
    expect(() => updateMapping(element, mapping, { id: 'fm-map-1', label: 'Same id' }, ctx)).not.toThrow();
  });
});

describe('removeMapping', () => {
  it('removes one of several mappings and keeps the container', () => {
    const { bo, element, ctx } = setup();
    const first = addMapping(element, { resourceType: 'Observation' }, ctx);
    const second = addMapping(element, { resourceType: 'Encounter' }, ctx);

    expect(removeMapping(element, first, ctx)).toBe(true);
    expect(getMappings(bo)).toEqual([second]);
    expect(getMappingsContainer(bo)).toBeDefined();
  });

  it('removes the empty container and the empty extensionElements with the last mapping', async () => {
    const { moddle, bo, element, ctx, commandStack } = setup();
    const pristine = await xmlOf(moddle, bo);
    addMapping(element, { resourceType: 'Observation' }, ctx);
    const withMapping = await xmlOf(moddle, bo);

    expect(removeMapping(element, 'fm-map-1', { modeling: ctx.modeling })).toBe(true);
    expect(bo.extensionElements).toBeUndefined();
    expect(await xmlOf(moddle, bo)).toBe(pristine);

    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(withMapping);
    expect(getMapping(bo, 'fm-map-1').$parent.$parent).toBe(bo.extensionElements);
    commandStack.redo();
    expect(bo.extensionElements).toBeUndefined();
  });

  it('leaves foreign extension elements such as mt:Annotations untouched', async () => {
    const { moddle, commandStack, modeling } = setup({ withTerminology: true });
    const { rootElement: bo } = await moddle.fromXML(`
      <bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
        xmlns:mt="${MT_NS}" xmlns:fm="${FM_NS}" xmlns:test="https://example.invalid/test" id="Task_Imported">
        <bpmn:extensionElements>
          <mt:annotations>
            <mt:annotation id="mt-ann-1" text="Synthetic">
              <mt:coding system="https://example.invalid/cs" code="TEST" display="Synthetic code" />
            </mt:annotation>
          </mt:annotations>
          <test:metadata value="keep" />
          <fm:mappings>
            <fm:mapping id="fm-map-1" resourceType="Observation" test:flag="keep">
              <fm:elementMapping path="Observation.code" annotationRef="mt-ann-1" />
            </fm:mapping>
          </fm:mappings>
        </bpmn:extensionElements>
      </bpmn:task>`, 'bpmn:Task');
    const element = { id: bo.id, businessObject: bo };
    const ctx = { moddle, modeling };
    const original = await xmlOf(moddle, bo);
    const [annotations, metadata] = bo.extensionElements.values;

    updateMapping(element, 'fm-map-1', { label: 'Edited' }, ctx);
    const edited = await xmlOf(moddle, bo);
    expect(edited).toContain('test:flag="keep"');
    expect(edited).toContain('label="Edited"');

    expect(removeMapping(element, 'fm-map-1', ctx)).toBe(true);
    expect(getMappingsContainer(bo)).toBeUndefined();
    expect(bo.extensionElements.values).toEqual([annotations, metadata]);
    expect(bo.extensionElements.values[0]).toBe(annotations);
    const removed = await xmlOf(moddle, bo);
    expect(removed).not.toContain('fm:mapping');
    expect(removed).toContain('<mt:annotation id="mt-ann-1" text="Synthetic">');
    expect(removed).toContain('<test:metadata value="keep" />');

    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(edited);
    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(original);
  });

  it('returns false for a mapping that is not attached', () => {
    const { element, ctx, commandStack } = setup();
    expect(removeMapping(element, 'missing', ctx)).toBe(false);
    addMapping(element, { resourceType: 'Observation' }, ctx);
    expect(removeMapping(element, { $type: 'fm:Mapping', id: 'fm-map-1' }, ctx)).toBe(false);
    commandStack.undo();
    expect(commandStack.canUndo()).toBe(false);
  });
});

describe('a full editing session', () => {
  it('preserves each state across add, edit, delete, undo and redo', async () => {
    const { moddle, bo, element, ctx, commandStack } = setup();
    const states = [await xmlOf(moddle, bo)];
    const record = async () => states.push(await xmlOf(moddle, bo));

    const first = addMapping(element, observation, ctx); await record();
    addMapping(element, { resourceType: 'ServiceRequest', role: 'input' }, ctx); await record();
    updateMapping(element, first, { label: 'Edited', elements: [] }, ctx); await record();
    removeMapping(element, first, ctx); await record();
    removeMapping(element, 'fm-map-2', ctx); await record();
    expect(states.at(-1)).toBe(states[0]);

    for (let index = states.length - 2; index >= 0; index--) {
      commandStack.undo();
      expect(await xmlOf(moddle, bo)).toBe(states[index]);
    }
    for (let index = 1; index < states.length; index++) {
      commandStack.redo();
      expect(await xmlOf(moddle, bo)).toBe(states[index]);
    }
  });
});
