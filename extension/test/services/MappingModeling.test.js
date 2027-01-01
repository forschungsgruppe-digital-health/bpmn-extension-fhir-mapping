import { describe, expect, it } from 'vitest';
import { BPMN_ELEMENT_TYPE_SYSTEM } from '../../src/concept-map/vocabulary.js';
import { getConceptMaps, getMapping, getMappings, getUsedMappingIds } from '../../src/services/MappingHelper.js';
import { addMapping, removeMapping, updateMapping } from '../../src/services/MappingModeling.js';
import { MT_NS, setup } from '../helpers/moddle.js';

const observation = {
  resourceType: 'Observation',
  profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-observation',
  fhirVersion: '4.0.1',
  packageName: 'example.synthetic',
  packageVersion: '0.0.1',
  label: 'Synthetic observation',
  role: 'output',
  extensions: [{ url: 'https://example.invalid/fhir/StructureDefinition/synthetic-extension', label: 'Synthetic' }],
  elements: [
    { path: 'Observation.status', value: 'final' },
    { path: 'Observation.code', annotationRef: 'mt-ann-1' }
  ]
};

/** Every generic element knows its parent, as in a model that was loaded. */
function expectParents(node) {
  for (const child of node.$children || []) {
    expect(child.$parent).toBe(node);
    expectParents(child);
  }
}

const xmlOf = async (moddle, bo) => (await moddle.toXML(bo)).xml;

describe('addMapping', () => {
  it.each(['no', 'foreign', 'empty'])(
    'adds the first mapping and undoes it atomically with %s extension elements',
    async (kind) => {
      const { moddle, bo, element, ctx, commandStack } = setup();
      if (kind !== 'no') {
        const values = kind === 'foreign'
          ? [moddle.createAny('test:metadata', 'https://example.invalid/test', { value: 'keep' })]
          : [];
        bo.extensionElements = moddle.create('bpmn:ExtensionElements', { values });
        bo.extensionElements.$parent = bo;
        for (const child of values) child.$parent = bo.extensionElements;
      }
      const before = await xmlOf(moddle, bo);
      const previousExtensions = bo.extensionElements;

      const mapping = addMapping(element, observation, ctx);
      const after = await xmlOf(moddle, bo);

      expect(mapping).toEqual({ id: 'fm-map-1', ...observation });
      expect(getMappings(bo)).toEqual([mapping]);
      const [conceptMap] = getConceptMaps(bo);
      expect(conceptMap.$parent).toBe(bo.extensionElements);
      expect(bo.extensionElements.$parent).toBe(bo);
      expectParents(conceptMap);
      if (kind === 'foreign') expect(after).toContain('test:metadata');

      commandStack.undo();
      expect(await xmlOf(moddle, bo)).toBe(before);
      expect(bo.extensionElements).toBe(previousExtensions);
      expect(commandStack.canUndo()).toBe(false);
      commandStack.redo();
      expect(await xmlOf(moddle, bo)).toBe(after);
    }
  );

  it('writes a FHIR ConceptMap', async () => {
    const { moddle, bo, element, ctx } = setup();
    addMapping(element, { resourceType: 'Observation', elements: [{ path: 'Observation.status', value: 'final' }] }, ctx);

    expect((await moddle.toXML(bo, { format: true })).xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Task_Synthetic">
  <bpmn:extensionElements>
    <ConceptMap xmlns="http://hl7.org/fhir">
      <status value="draft" />
      <group>
        <source value="${BPMN_ELEMENT_TYPE_SYSTEM}" />
        <target value="http://hl7.org/fhir/resource-types" />
        <element>
          <code value="bpmn:Task" />
          <target id="fm-map-1">
            <code value="Observation" />
            <equivalence value="relatedto" />
            <product>
              <property value="Observation.status" />
              <value value="final" />
            </product>
          </target>
        </element>
      </group>
    </ConceptMap>
  </bpmn:extensionElements>
</bpmn:task>
`);
  });

  it('accepts a profile without a resource type and drops empty values', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, {
      profile: ' https://example.invalid/fhir/StructureDefinition/only-profile ',
      label: '',
      role: null,
      fhirVersion: undefined
    }, ctx);
    expect(mapping).toEqual({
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

  it('does not change the ConceptMap that was in the model', async () => {
    const { moddle, bo, element, ctx } = setup();
    addMapping(element, { resourceType: 'Observation' }, ctx);
    const [before] = getConceptMaps(bo);
    const snapshot = structuredClone(JSON.parse(JSON.stringify(before)));
    addMapping(element, { resourceType: 'Encounter' }, ctx);
    updateMapping(element, 'fm-map-1', { label: 'Changed', fhirVersion: '5.0.0' }, ctx);
    expect(JSON.parse(JSON.stringify(before))).toEqual(snapshot);
    expect(getConceptMaps(bo)).toHaveLength(1);
    expect(getConceptMaps(bo)[0]).not.toBe(before);
    expect(await xmlOf(moddle, bo)).toContain('Encounter');
  });

  it.each([
    ['a missing target', { label: 'No target' }, /resourceType or a profile/],
    ['an unknown role', { resourceType: 'Observation', role: 'performs' }, /role of a mapping must be one of input, output/],
    ['a malformed id', { id: 'not valid', resourceType: 'Observation' }, /Invalid mapping id/],
    ['an extension without url', { resourceType: 'Observation', extensions: [{ label: 'x' }] }, /needs a "url"/],
    ['an element mapping without path', { resourceType: 'Observation', elements: [{ value: 'x' }] }, /needs a "path"/],
    ['a profile with a space', { resourceType: 'Observation', profile: 'not a url' }, /profile URL "not a url" must not contain spaces/],
    ['a path with a space', { resourceType: 'Observation', elements: [{ path: 'Observation. code' }] }, /must not contain spaces/],
    ['a data type that is no name', { resourceType: 'Observation', elements: [{ path: 'Observation.value', valueType: 'a b' }] }, /not the name of a FHIR data type/],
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
    expect(() => removeMapping(element, 'fm-map-1', { modeling: ctx.modeling })).toThrow(/ctx\.moddle/);
    expect(() => updateMapping(element, 'fm-map-1', undefined, ctx)).toThrow(/Mapping data is required/);
    expect(() => addMapping(element, null, ctx)).toThrow(/Mapping data is required/);
  });
});

describe('the mappings of the process of a pool (ctx.target)', () => {
  function pool() {
    const { moddle, ctx, commandStack } = setup();
    const process = moddle.create('bpmn:Process', { id: 'Process_Synthetic' });
    const participant = moddle.create('bpmn:Participant', { id: 'Participant_Synthetic', processRef: process });
    const collaboration = moddle.create('bpmn:Collaboration', { id: 'Collaboration_Synthetic', participants: [ participant ] });
    const definitions = moddle.create('bpmn:Definitions', { rootElements: [ collaboration, process ] });
    participant.$parent = collaboration;
    collaboration.$parent = definitions;
    process.$parent = definitions;
    const element = { id: participant.id, businessObject: participant };
    return { moddle, commandStack, process, participant, element, ctx: { ...ctx, target: process } };
  }

  it('adds, changes and removes them in the process, with the pool as the changed element', async () => {
    const { moddle, commandStack, process, participant, element, ctx } = pool();
    const changed = [];
    const { modeling } = ctx;
    ctx.modeling = {
      updateModdleProperties(diagramElement, ...rest) {
        changed.push(diagramElement);
        modeling.updateModdleProperties(diagramElement, ...rest);
      }
    };
    const empty = await xmlOf(moddle, process);

    const added = addMapping(element, { resourceType: 'PlanDefinition', fhirVersion: '4.0.1' }, ctx);
    expect(getMappings(process)).toEqual([ added ]);
    expect(await xmlOf(moddle, process)).toContain('<code value="bpmn:Process" />');
    expect(participant.extensionElements).toBeUndefined();
    expect(getMappings(participant)).toEqual([]);

    const profile = 'https://example.invalid/fhir/StructureDefinition/synthetic-plan';
    expect(updateMapping(element, added.id, { profile }, ctx).profile).toBe(profile);
    expect(getMapping(process, added.id).profile).toBe(profile);
    const withProfile = await xmlOf(moddle, process);

    expect(removeMapping(element, added.id, ctx)).toBe(true);
    expect(process.extensionElements).toBeUndefined();
    expect(participant.extensionElements).toBeUndefined();
    expect(changed).toEqual([ element, element, element ]);

    commandStack.undo();
    expect(await xmlOf(moddle, process)).toBe(withProfile);
    commandStack.undo();
    commandStack.undo();
    expect(await xmlOf(moddle, process)).toBe(empty);
  });

  it('keeps the mappings of the participant apart', () => {
    const { process, participant, element, ctx } = pool();
    const { target, ...own } = ctx;
    const ofPool = addMapping(element, { resourceType: 'Organization' }, own);
    const ofProcess = addMapping(element, { resourceType: 'PlanDefinition' }, ctx);

    expect(target).toBe(process);
    expect(ofProcess.id).not.toBe(ofPool.id);
    expect(getMappings(participant)).toEqual([ ofPool ]);
    expect(getMappings(process)).toEqual([ ofProcess ]);
    // A mapping is looked up where the call says, not on the diagram element.
    expect(removeMapping(element, ofPool.id, ctx)).toBe(false);
    expect(() => updateMapping(element, ofProcess.id, { label: 'Synthetic' }, own)).toThrow(/not attached/);
  });

  it('rejects a target that is not a moddle element', () => {
    const { element, ctx } = pool();
    expect(() => addMapping(element, { resourceType: 'PlanDefinition' }, { ...ctx, target: 'Process_Synthetic' }))
      .toThrow(/ctx\.target/);
    expect(() => removeMapping(element, 'fm-map-1', { ...ctx, target: {} })).toThrow(/ctx\.target/);
  });
});

describe('the role of a mapping', () => {
  it('is only for activities and events', () => {
    const { moddle, ctx } = setup();
    const on = type => {
      const businessObject = moddle.create(type, { id: 'Element_1' });
      return { id: 'Element_1', businessObject };
    };
    for (const type of ['bpmn:UserTask', 'bpmn:SubProcess', 'bpmn:StartEvent', 'bpmn:BoundaryEvent']) {
      expect(addMapping(on(type), { resourceType: 'Observation', role: 'input' }, ctx).role, type).toBe('input');
    }
    for (const type of ['bpmn:DataObjectReference', 'bpmn:ExclusiveGateway', 'bpmn:Lane', 'bpmn:Process']) {
      const element = on(type);
      expect(() => addMapping(element, { resourceType: 'Observation', role: 'input' }, ctx), type).toThrow(/has no role/);
      expect(element.businessObject.extensionElements).toBeUndefined();
      addMapping(element, { resourceType: 'Observation' }, ctx);
      expect(() => updateMapping(element, 'fm-map-1', { role: 'output' }, ctx), type).toThrow(/has no role/);
    }
  });
});

describe('addMapping with a list', () => {
  const versions = [
    { ...observation, extensions: [], elements: [] },
    { resourceType: 'Observation', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0' }
  ];

  it('adds one mapping per item in one undo step, grouped by FHIR version', async () => {
    const { moddle, bo, element, ctx, commandStack } = setup();
    const existing = addMapping(element, { resourceType: 'Task' }, ctx);
    const before = await xmlOf(moddle, bo);

    const added = addMapping(element, versions, ctx);
    expect(added.map(({ id, fhirVersion, packageName }) => [id, fhirVersion, packageName])).toEqual([
      ['fm-map-2', '4.0.1', 'example.synthetic'],
      ['fm-map-3', '5.0.0', 'hl7.fhir.r5.core']
    ]);
    expect(getMappings(bo)).toEqual([existing, ...added]);
    expect(getConceptMaps(bo)).toHaveLength(1);
    const after = await xmlOf(moddle, bo);
    expect([...after.matchAll(/<targetVersion value="([^"]*)"/g)].map(([, version]) => version)).toEqual(['4.0.1', '5.0.0']);
    expect(after).toContain('<target value="http://hl7.org/fhir/fhir-types" />');

    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(before);
    commandStack.redo();
    expect(await xmlOf(moddle, bo)).toBe(after);
  });

  it('creates the ConceptMap for the first mappings and does not share the returned list', () => {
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
  it('patches only the given values, by mapping or by id', () => {
    const { bo, element, ctx } = setup();
    const mapping = addMapping(element, observation, ctx);

    const { role, ...withoutRole } = observation;
    expect(role).toBe('output');
    const updated = updateMapping(element, mapping, { label: 'Renamed', role: '' }, ctx);
    expect(updated).toEqual({ id: 'fm-map-1', ...withoutRole, label: 'Renamed' });
    expect('role' in updated).toBe(false);
    expect(getMappings(bo)).toEqual([updated]);

    expect(updateMapping(element, 'fm-map-1', { id: 'renamed-id' }, ctx).id).toBe('renamed-id');
    expect(getUsedMappingIds(bo)).toEqual(['renamed-id']);
  });

  it('accepts a mapping that was read before an earlier edit', () => {
    const { bo, element, ctx } = setup();
    const old = addMapping(element, observation, ctx);
    updateMapping(element, old, { label: 'First edit' }, ctx);
    updateMapping(element, old, { role: 'input' }, ctx);
    expect(getMappings(bo)).toEqual([{ ...old, label: 'First edit', role: 'input' }]);
  });

  it('replaces the lists', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, observation, ctx);
    const elements = [
      { path: 'Observation.code', annotationRef: 'mt-ann-1' },
      { path: 'Observation.status', value: 'amended' },
      { path: 'Observation.value', value: '5', valueType: 'integer' }
    ];
    expect(updateMapping(element, mapping, { elements, extensions: [] }, ctx)).toEqual({
      ...mapping, elements, extensions: []
    });
  });

  it('stores the version of the target at its group', async () => {
    const { moddle, bo, element, ctx } = setup();
    addMapping(element, [
      { resourceType: 'Observation', fhirVersion: '4.0.1' },
      { resourceType: 'Encounter', fhirVersion: '4.0.1' }
    ], ctx);
    const versions = async () => [...(await xmlOf(moddle, bo)).matchAll(/<target(Version)? value="([^"]*)"/g)].map(match => match[2]);

    // one of two in a group: it moves to a group of its own
    expect(updateMapping(element, 'fm-map-1', { fhirVersion: 'R5' }, ctx)).toEqual({
      id: 'fm-map-1', resourceType: 'Observation', fhirVersion: '5.0.0', extensions: [], elements: []
    });
    expect(getUsedMappingIds(bo)).toEqual(['fm-map-2', 'fm-map-1']);
    expect(await versions()).toEqual([
      'http://hl7.org/fhir/resource-types', '4.0.1', 'http://hl7.org/fhir/fhir-types', '5.0.0'
    ]);

    // alone in its group: the group changes, the order stays
    updateMapping(element, 'fm-map-2', { fhirVersion: '4.3.0' }, ctx);
    expect(getUsedMappingIds(bo)).toEqual(['fm-map-2', 'fm-map-1']);
    updateMapping(element, 'fm-map-2', { fhirVersion: undefined }, ctx);
    expect(await versions()).toEqual([
      'http://hl7.org/fhir/resource-types', 'http://hl7.org/fhir/fhir-types', '5.0.0'
    ]);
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
    expect(() => updateMapping(element, mapping, { role: 'performs' }, ctx)).toThrow(/role of a mapping must be one of/);
    expect(() => updateMapping(element, { ...mapping }, { label: 'x' }, ctx)).toThrow(/not attached/);
    expect(() => updateMapping(element, mapping, { id: 'other' }, ctx)).toThrow(/already used/);
    expect(() => updateMapping(element, mapping, { id: '' }, ctx)).toThrow(/Invalid mapping id/);
    expect(() => updateMapping(element, 'missing', { label: 'x' }, ctx)).toThrow(/not attached/);
    expect(getMapping(element, 'fm-map-1')).toEqual({ id: 'fm-map-1', resourceType: 'Observation', extensions: [], elements: [] });
  });

  it('allows keeping the same id', () => {
    const { element, ctx } = setup();
    const mapping = addMapping(element, { resourceType: 'Observation' }, ctx);
    expect(() => updateMapping(element, mapping, { id: 'fm-map-1', label: 'Same id' }, ctx)).not.toThrow();
  });
});

describe('removeMapping', () => {
  it('removes one of several mappings and keeps the others', () => {
    const { bo, element, ctx } = setup();
    const first = addMapping(element, { resourceType: 'Observation' }, ctx);
    const second = addMapping(element, { resourceType: 'Encounter' }, ctx);

    expect(removeMapping(element, first, ctx)).toBe(true);
    expect(getMappings(bo)).toEqual([second]);
    expect(getConceptMaps(bo)).toHaveLength(1);
  });

  it('removes the ConceptMap and the empty extensionElements with the last mapping', async () => {
    const { moddle, bo, element, ctx, commandStack } = setup();
    const pristine = await xmlOf(moddle, bo);
    addMapping(element, { resourceType: 'Observation' }, ctx);
    const withMapping = await xmlOf(moddle, bo);

    expect(removeMapping(element, 'fm-map-1', ctx)).toBe(true);
    expect(bo.extensionElements).toBeUndefined();
    expect(await xmlOf(moddle, bo)).toBe(pristine);

    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(withMapping);
    expect(getConceptMaps(bo)[0].$parent).toBe(bo.extensionElements);
    commandStack.redo();
    expect(bo.extensionElements).toBeUndefined();
  });

  it('leaves foreign extension elements such as mt:Annotations untouched', async () => {
    const { moddle, commandStack, modeling } = setup({ withTerminology: true });
    const { rootElement: bo } = await moddle.fromXML(`
      <bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
        xmlns:mt="${MT_NS}" xmlns:test="https://example.invalid/test" id="Task_Imported">
        <bpmn:extensionElements>
          <mt:annotations>
            <mt:annotation id="mt-ann-1" text="Synthetic">
              <mt:coding system="https://example.invalid/cs" code="TEST" display="Synthetic code" />
            </mt:annotation>
          </mt:annotations>
          <test:metadata value="keep" />
        </bpmn:extensionElements>
      </bpmn:task>`, 'bpmn:Task');
    const element = { id: bo.id, businessObject: bo };
    const ctx = { moddle, modeling };
    const original = await xmlOf(moddle, bo);
    const [annotations, metadata] = bo.extensionElements.values;

    addMapping(element, observation, ctx);
    updateMapping(element, 'fm-map-1', { label: 'Edited' }, ctx);
    const edited = await xmlOf(moddle, bo);
    expect(bo.extensionElements.values.slice(0, 2)).toEqual([annotations, metadata]);

    expect(removeMapping(element, 'fm-map-1', ctx)).toBe(true);
    expect(getConceptMaps(bo)).toEqual([]);
    expect(bo.extensionElements.values[0]).toBe(annotations);
    expect(bo.extensionElements.values[1]).toBe(metadata);
    expect(await xmlOf(moddle, bo)).toBe(original);

    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(edited);
    commandStack.undo();
    commandStack.undo();
    expect(await xmlOf(moddle, bo)).toBe(original);
  });

  it('returns false for a mapping that is not attached', () => {
    const { element, ctx, commandStack } = setup();
    expect(removeMapping(element, 'missing', ctx)).toBe(false);
    addMapping(element, { resourceType: 'Observation' }, ctx);
    expect(removeMapping(element, { id: 'fm-map-1', resourceType: 'Observation' }, ctx)).toBe(false);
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

describe('a ConceptMap written by hand or by another tool', () => {
  const foreign = `<f:ConceptMap xmlns:f="http://hl7.org/fhir">
          <f:url value="https://example.invalid/fhir/ConceptMap/foreign" />
          <f:status value="active" />
          <f:group>
            <f:source value="https://example.invalid/fhir/CodeSystem/local" />
            <f:element><f:code value="a" /><f:target id="fm-map-9"><f:code value="b" /><f:equivalence value="equal" /></f:target></f:element>
          </f:group>
        </f:ConceptMap>`;
  const own = `<f:ConceptMap xmlns:f="http://hl7.org/fhir">
          <f:id value="by-hand" />
          <f:extension url="https://example.invalid/fhir/StructureDefinition/on-map"><f:valueString value="keep 1" /></f:extension>
          <f:title value="keep 2" />
          <f:status value="active" />
          <f:group>
            <f:source value="${BPMN_ELEMENT_TYPE_SYSTEM}" />
            <f:sourceVersion value="1" />
            <f:target value="http://hl7.org/fhir/resource-types" />
            <f:targetVersion value="4.0.1" />
            <f:element>
              <f:code value="bpmn:Task" />
              <f:display value="keep 3" />
              <f:target id="a">
                <f:extension url="https://example.invalid/fhir/StructureDefinition/on-target"><f:valueString value="keep 4" /></f:extension>
                <f:code value="Observation"><f:extension url="https://example.invalid/fhir/StructureDefinition/on-code"><f:valueString value="keep 5" /></f:extension></f:code>
                <f:display value="keep 6" />
                <f:equivalence value="wider" />
                <f:comment value="keep 7" />
                <f:dependsOn><f:property value="keep" /><f:value value="8" /></f:dependsOn>
                <f:product id="keep-9"><f:property value="Observation.status" /><f:value value="final" /><f:display value="keep 10" /></f:product>
                <f:product><f:property value="Observation.subject" /><f:value value="gone" /></f:product>
              </f:target>
            </f:element>
            <f:unmapped><f:mode value="fixed" /><f:code value="keep-11" /></f:unmapped>
          </f:group>
        </f:ConceptMap>`;

  async function load(content) {
    const context = setup();
    const { rootElement: bo, warnings } = await context.moddle.fromXML(`
      <bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Task_Imported">
        <bpmn:extensionElements>
        ${content}
        </bpmn:extensionElements>
      </bpmn:task>`, 'bpmn:Task');
    expect(warnings).toEqual([]);
    return { ...context, bo, element: { id: bo.id, businessObject: bo } };
  }

  it('is not touched when it does not map BPMN element types', async () => {
    const { moddle, bo, element, ctx } = await load(foreign);
    const original = await xmlOf(moddle, bo);
    const [foreignMap] = bo.extensionElements.values;
    expect(getMappings(bo)).toEqual([]);

    addMapping(element, observation, ctx);
    expect(bo.extensionElements.values[0]).toBe(foreignMap);
    expect(getConceptMaps(bo)).toEqual([bo.extensionElements.values[1]]);
    removeMapping(element, 'fm-map-1', ctx);
    expect(await xmlOf(moddle, bo)).toBe(original);
  });

  it('is read whatever prefix it uses, and keeps everything the edit is not about', async () => {
    const { moddle, bo, element, ctx } = await load(own);
    expect(getMappings(bo)).toEqual([{
      id: 'a', resourceType: 'Observation', fhirVersion: '4.0.1', extensions: [],
      elements: [{ path: 'Observation.status', value: 'final' }, { path: 'Observation.subject', value: 'gone' }]
    }]);
    const original = await xmlOf(moddle, bo);

    updateMapping(element, 'a', {}, ctx);
    expect(await xmlOf(moddle, bo)).toBe(original);

    updateMapping(element, 'a', {
      label: 'New', fhirVersion: '5.0.0',
      elements: [{ path: 'Observation.value', value: '1' }, { path: 'Observation.status', value: 'final' }]
    }, ctx);
    addMapping(element, { resourceType: 'Encounter' }, ctx);
    const edited = await xmlOf(moddle, bo);
    for (const text of ['keep 1', 'keep 2', 'keep 3', 'keep 4', 'keep 5', 'keep 6', 'keep 7', 'keep-9', 'keep 10', 'keep-11']) {
      expect(edited).toContain(`"${text}"`);
    }
    expect(edited).toMatch(/dependsOn><f:property value="keep" \/><f:value value="8" \/>/);
    expect(edited).not.toContain('gone');
    expect(getMappings(bo).map(({ id, fhirVersion }) => [id, fhirVersion])).toEqual([['a', '5.0.0'], ['fm-map-1', undefined]]);
  });

  it('can be there several times: all are read, each mapping is edited where it is', async () => {
    const second = own.replace('id="a"', 'id="b"').replace('value="by-hand"', 'value="second"').replace('Observation"', 'Encounter"');
    const { moddle, bo, element, ctx } = await load(own + second);
    const [first] = getConceptMaps(bo);
    expect(getUsedMappingIds(bo)).toEqual(['a', 'b']);

    updateMapping(element, 'b', { label: 'Changed' }, ctx);
    expect(getConceptMaps(bo)[0]).toBe(first);
    expect(() => updateMapping(element, 'b', { id: 'a' }, ctx)).toThrow(/already used/);
    expect(() => addMapping(element, { id: 'a', resourceType: 'Patient' }, ctx)).toThrow(/already used/);

    expect(removeMapping(element, 'b', ctx)).toBe(true);
    expect(getUsedMappingIds(bo)).toEqual(['a']);
    expect(await xmlOf(moddle, bo)).not.toContain('Encounter');
  });

  const target = (id, code, rest = '') =>
    `<target${id && ` id="${id}"`}>${`<code value="${code}"/><equivalence value="relatedto"/>`}${rest}</target>`;
  const map = (targets, version = '4.0.1') => `<ConceptMap xmlns="http://hl7.org/fhir"><status value="draft"/><group>
      <source value="${BPMN_ELEMENT_TYPE_SYSTEM}"/><target value="http://hl7.org/fhir/resource-types"/><targetVersion value="${version}"/>
      <element><code value="bpmn:Task"/>${targets}</element></group></ConceptMap>`;

  it.each([['no id', ''], ['the same id', 'x']])('finds a mapping read before an edit, when the mappings have %s', async (_, id) => {
    const content = map(target(id, 'Observation') + target(id, 'Patient') + target(id, 'Patient'));
    const labels = bo => getMappings(bo).map(({ resourceType, label }) => `${resourceType} ${label ?? '-'}`);

    const first = await load(content);
    for (const mapping of getMappings(first.bo).slice(0, 2)) {
      updateMapping(first.element, mapping, { label: `for ${mapping.resourceType}` }, first.ctx);
    }
    expect(labels(first.bo)).toEqual(['Observation for Observation', 'Patient for Patient', 'Patient -']);

    const second = await load(content);
    const [observed, patient] = getMappings(second.bo);
    updateMapping(second.element, observed, { label: 'Changed' }, second.ctx);
    // The mapping is no longer what was read, and nothing else says which one is meant.
    expect(() => updateMapping(second.element, observed, { label: 'Again' }, second.ctx)).toThrow(/not attached/);
    expect(removeMapping(second.element, patient, second.ctx)).toBe(true);
    expect(labels(second.bo)).toEqual(['Observation Changed', 'Patient -']);

    const third = await load(content);
    expect(getMappings(third.bo).map(mapping => removeMapping(third.element, mapping, third.ctx))).toEqual([true, true, true]);
    expect(getConceptMaps(third.bo)).toEqual([]);
  });

  it.each(['4.0', 'R4', '4.0.1'])('keeps the place of a mapping and the version %s when the edit is about something else', async version => {
    const { moddle, bo, element, ctx } = await load(map(target('a', 'Observation') + target('b', 'Patient'), version));
    const original = await xmlOf(moddle, bo);
    updateMapping(element, 'a', {}, ctx);
    expect(await xmlOf(moddle, bo)).toBe(original);
    updateMapping(element, 'a', { label: 'L', fhirVersion: '4.0.1' }, ctx);
    expect(getMappings(bo).map(({ id, fhirVersion }) => [id, fhirVersion])).toEqual([['a', version], ['b', version]]);
    updateMapping(element, 'a', { fhirVersion: '5.0.0' }, ctx);
    expect(getMappings(bo).map(({ id, fhirVersion }) => [id, fhirVersion])).toEqual([['b', version], ['a', '5.0.0']]);
  });

  it('does not take another mapping for one that had the same id', async () => {
    const twins = map(target('x', 'Observation') + target('x', 'Patient'));
    const first = await load(twins);
    const [observed] = getMappings(first.bo);
    updateMapping(first.element, observed, { id: 'y' }, first.ctx);
    expect(() => updateMapping(first.element, observed, { label: 'L' }, first.ctx)).toThrow(/not attached/);

    const second = await load(twins);
    const [removed] = getMappings(second.bo);
    expect([1, 2].map(() => removeMapping(second.element, removed, second.ctx))).toEqual([true, false]);
    expect(getMappings(second.bo).map(({ resourceType }) => resourceType)).toEqual(['Patient']);
  });

  it('keeps an id as it is written until it is changed', async () => {
    const { bo, element, ctx } = await load(map(target('a', 'Observation') + target(' a', 'Patient')));
    const [, second] = getMappings(bo);
    expect(updateMapping(element, second, { label: 'L' }, ctx).id).toBe(' a');
    expect(() => updateMapping(element, getMappings(bo)[1], { id: ' a' }, ctx)).toThrow(/already used/);
    expect(getUsedMappingIds(bo)).toEqual(['a', ' a']);
  });

  it('keeps the declaration of a property that only a group of another tool uses', async () => {
    const url = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-ConceptMap';
    const xml = map(target('a', 'Observation') + target('b', 'Patient')).replace('<status', `<extension url="${url}.property">
        <extension url="code"><valueCode value="label"/></extension><extension url="type"><valueCode value="string"/></extension></extension><status`)
      .replace('</ConceptMap>', `<group><source value="https://example.invalid/other"/><element><code value="x"/><target>
        <extension url="${url}.group.element.target.property"><extension url="code"><valueCode value="label"/></extension>
          <extension url="value"><valueString value="foreign"/></extension></extension><equivalence value="equal"/></target></element></group></ConceptMap>`);
    const { moddle, bo, element, ctx } = await load(xml);
    const declarations = async () => (await xmlOf(moddle, bo)).split(`${url}.property"`).length - 1;
    updateMapping(element, 'a', { profile: 'https://example.invalid/p' }, ctx);
    expect(await declarations()).toBe(1);
    addMapping(element, { resourceType: 'Encounter', label: 'L' }, ctx);
    expect(await declarations()).toBe(1);
    for (const id of ['a', 'fm-map-1']) removeMapping(element, id, ctx);
    expect(await declarations()).toBe(1);
  });

  it('stays editable with content that cannot be added', async () => {
    const row = (property, value) => `<product><property value="${property}"/><value value="${value}"/></product>`;
    const url = 'https://example.invalid/x';
    const { bo, element, ctx } = await load(map(target('a', 'Observation',
      row('Observation.extension.url', url) + row('Observation.extension.url', url) + row('Observation.component[0].code', '1'))));
    const { extensions, elements } = getMappings(bo)[0];
    expect(updateMapping(element, 'a', { label: 'L' }, ctx)).toMatchObject({ label: 'L', extensions, elements });
    expect(updateMapping(element, 'a', { extensions, elements }, ctx)).toMatchObject({ extensions, elements });
    expect(updateMapping(element, 'a', { elements: [...elements, { path: 'Observation.status', value: 'final' }] }, ctx).elements).toHaveLength(2);
    expect(() => updateMapping(element, 'a', { elements: [...elements, { path: 'Observation.component[1].code' }] }, ctx)).toThrow(/square brackets/);
    expect(() => updateMapping(element, 'a', { extensions: [...extensions, { url }] }, ctx)).toThrow(/more than once/);
    expect(() => addMapping(element, { resourceType: 'Observation', elements }, ctx)).toThrow(/square brackets/);
    expect(updateMapping(element, 'a', { extensions: extensions.slice(1), elements: [] }, ctx)).toMatchObject({ extensions: [{ url }], elements: [] });
  });

  it('stays editable with a role nobody knows', async () => {
    const { bo, element, ctx } = await load('');
    addMapping(element, { resourceType: 'Observation', role: 'output' }, ctx);
    const find = node => (node.value === 'out' ? node : (node.$children || []).map(find).find(Boolean));
    find(getConceptMaps(bo)[0]).value = 'performer';

    expect(getMappings(bo)[0].role).toBe('performer');
    expect(updateMapping(element, 'fm-map-1', { label: 'L' }, ctx)).toMatchObject({ label: 'L', role: 'performer' });
    expect(updateMapping(element, 'fm-map-1', { ...getMappings(bo)[0], label: 'M' }, ctx).label).toBe('M');
    expect(() => updateMapping(element, 'fm-map-1', { role: 'reviewer' }, ctx)).toThrow(/must be one of/);
    expect(updateMapping(element, 'fm-map-1', { role: 'input' }, ctx).role).toBe('input');
  });
});
