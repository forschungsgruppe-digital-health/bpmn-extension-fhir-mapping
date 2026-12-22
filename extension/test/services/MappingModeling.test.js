import { describe, expect, it } from 'vitest';
import {
  getMapping,
  getMappings,
  getMappingsContainer,
  getMappingsContainers,
  getUsedMappingIds,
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

describe('addMapping with a list', () => {
  const versions = [
    { ...observation, extensions: [], elements: [] },
    { resourceType: 'Observation', kind: 'resource', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0' }
  ];

  it('adds one fm:mapping per item in one undo step', async () => {
    const { moddle, bo, element, ctx, commandStack } = setup();
    const existing = addMapping(element, { resourceType: 'Task' }, ctx);
    const before = await xmlOf(moddle, bo);

    const added = addMapping(element, versions, ctx);
    expect(added.map(({ id, fhirVersion, packageName }) => [id, fhirVersion, packageName])).toEqual([
      ['fm-map-2', '4.0.1', 'example.synthetic'],
      ['fm-map-3', '5.0.0', 'hl7.fhir.r5.core']
    ]);
    expect(getMappings(bo)).toEqual([existing, ...added]);
    expect(getMappingsContainers(bo)).toHaveLength(1);
    expect(added.every(mapping => mapping.$parent === getMappingsContainer(bo))).toBe(true);
    const after = await xmlOf(moddle, bo);

    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(before);
    commandStack.redo();
    expect(await xmlOf(moddle, bo)).toBe(after);
  });

  it('creates the container for the first mappings and does not share the returned list', () => {
    const { bo, element, ctx } = setup();
    const added = addMapping(element, versions, ctx);
    added.pop();
    expect(getMappings(bo)).toHaveLength(2);
    expect(addMapping(element, [{ resourceType: 'Task' }], ctx)).toHaveLength(1);
  });

  it('leaves the element unchanged when one item is invalid', () => {
    const { bo, element, ctx, commandStack } = setup();
    for (const list of [
      [],
      [versions[0], {}],
      [versions[0], undefined],
      [{ ...versions[0], id: 'same' }, { ...versions[1], id: 'same' }]
    ]) {
      expect(() => addMapping(element, list, ctx), JSON.stringify(list)).toThrow();
    }
    expect(bo.extensionElements).toBeUndefined();
    expect(commandStack.canUndo?.() ?? false).toBe(false);
  });

  it('keeps given ids and generates the others around them', () => {
    const { element, ctx } = setup();
    expect(addMapping(element, [{ resourceType: 'Task' }, { id: 'fm-map-1', resourceType: 'Task' }], ctx)
      .map(({ id }) => id)).toEqual(['fm-map-2', 'fm-map-1']);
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

describe('several fm:Mappings containers on one element (hand-authored or merged XML)', () => {
  const twoContainers = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:fm="${FM_NS}" xmlns:mt="${MT_NS}" id="Definitions_1" targetNamespace="https://example.invalid/bpmn">
  <bpmn:process id="Process_1">
    <bpmn:task id="Task_1">
      <bpmn:extensionElements>
        <fm:mappings><fm:mapping id="a" resourceType="Patient" /></fm:mappings>
        <mt:annotations><mt:annotation id="mt-ann-1" /></mt:annotations>
        <fm:mappings>
          <fm:mapping id="b" resourceType="Observation" />
          <fm:mapping id="fm-map-1" resourceType="Encounter" />
        </fm:mappings>
      </bpmn:extensionElements>
    </bpmn:task>
    <bpmn:task id="Task_2" />
  </bpmn:process>
</bpmn:definitions>`;

  async function load() {
    const { moddle, ctx, commandStack } = setup({ withTerminology: true });
    const { rootElement, warnings } = await moddle.fromXML(twoContainers);
    expect(warnings).toEqual([]);
    const [task, other] = rootElement.rootElements[0].flowElements;
    const wrap = bo => ({ id: bo.id, businessObject: bo });
    return { moddle, ctx, commandStack, rootElement, task, element: wrap(task), otherElement: wrap(other) };
  }

  it('reads the mappings of every container', async () => {
    const { task } = await load();
    expect(getMappings(task).map(mapping => mapping.id)).toEqual(['a', 'b', 'fm-map-1']);
    expect(getUsedMappingIds(task)).toEqual(['a', 'b', 'fm-map-1']);
    expect(getMappingsContainers(task)).toHaveLength(2);
    expect(getMappingsContainer(task)).toBe(getMappingsContainers(task)[0]);
    expect(getMapping(task, 'fm-map-1').resourceType).toBe('Encounter');
  });

  it('rejects an id used in a later container and mints ids unused in the whole model', async () => {
    const { element, otherElement, ctx } = await load();
    expect(() => addMapping(element, { id: 'b', resourceType: 'Condition' }, ctx)).toThrow(/already used/);
    expect(addMapping(otherElement, { resourceType: 'Condition' }, ctx).id).toBe('fm-map-2');
  });

  it('updates a mapping in a later container', async () => {
    const { task, element, ctx } = await load();
    updateMapping(element, 'b', { label: 'Synthetic' }, ctx);
    expect(getMapping(task, 'b').label).toBe('Synthetic');
    expect(() => updateMapping(element, 'b', { id: 'a' }, ctx)).toThrow(/already used/);
  });

  it('removes a mapping from the container that owns it, and only that container when it empties', async () => {
    const { moddle, rootElement, task, element, ctx, commandStack } = await load();
    const [first, second] = getMappingsContainers(task);

    expect(removeMapping(element, 'b', ctx)).toBe(true);
    expect(second.values.map(mapping => mapping.id)).toEqual(['fm-map-1']);
    expect(first.values.map(mapping => mapping.id)).toEqual(['a']);

    expect(removeMapping(element, getMapping(task, 'fm-map-1'), ctx)).toBe(true);
    expect(getMappingsContainers(task)).toEqual([first]);
    expect(task.extensionElements.values.map(value => value.$type)).toEqual(['fm:Mappings', 'mt:Annotations']);
    expect(removeMapping(element, 'b', ctx)).toBe(false);

    const { xml } = await moddle.toXML(rootElement);
    expect(xml).not.toContain('id="b"');
    expect(xml).not.toContain('Encounter');
    expect(xml).toContain('mt:annotation');

    commandStack.undo();
    commandStack.undo();
    expect(getMappings(task).map(mapping => mapping.id)).toEqual(['a', 'b', 'fm-map-1']);
  });
});

describe('updateMapping on a mapping with a stored kind that is not a known kind', () => {
  function withStoredKind(kind) {
    const context = setup();
    const mapping = addMapping(context.element, { id: 'a', resourceType: 'Patient' }, context.ctx);
    mapping.kind = kind; // as loaded from XML, for example kind="Resource"
    return { ...context, mapping };
  }

  it('lets unrelated patches through and keeps the stored kind', () => {
    const { element, ctx, mapping } = withStoredKind('Resource');
    updateMapping(element, 'a', { label: 'L', role: 'input' }, ctx);
    expect(mapping.label).toBe('L');
    expect(mapping.kind).toBe('Resource');
    // a read-modify-write round trip works as well
    updateMapping(element, 'a', { ...toMappingData(mapping), label: 'M' }, ctx);
    expect(mapping.label).toBe('M');
  });

  it('still validates a kind the patch sets, and the target rule', () => {
    const { element, ctx, mapping } = withStoredKind('Resource');
    expect(() => updateMapping(element, 'a', { kind: 'extension' }, ctx)).toThrow(/kind must be one of/);
    expect(() => updateMapping(element, 'a', { resourceType: '' }, ctx)).toThrow(/resourceType or a profile/);
    updateMapping(element, 'a', { kind: 'resource' }, ctx);
    expect(mapping.kind).toBe('resource');
  });
});

describe('profile-only mappings', () => {
  it('are created and read back without a resourceType', () => {
    const { element, ctx } = setup();
    const profile = 'https://example.invalid/fhir/StructureDefinition/synthetic';
    const mapping = addMapping(element, { profile, kind: 'profile' }, ctx);
    expect(toMappingData(mapping)).toEqual({ id: 'fm-map-1', profile, kind: 'profile', extensions: [], elements: [] });
  });
});
