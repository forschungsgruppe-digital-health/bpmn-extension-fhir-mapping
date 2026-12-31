import { BpmnModdle } from '../helpers/bpmn-moddle.js';
import { describe, expect, it, vi } from 'vitest';
import {
  EXPORT_EXTENSION_URLS,
  exportFhir,
  exportFhirXml,
  exportFhirXmlFromBpmnXml
} from '../../src/export/index.js';
import { getElementTypes } from '../../src/fhir/element-types.js';
import { createFhirCatalog } from '../../src/fhir/index.js';
import { createFixtureCatalog, noNetwork, readCoreIndex, readReleaseFacts } from '../helpers/fhir-fixtures.js';
import { createModdle, readExample } from '../helpers/moddle.js';
import { bpmn, catalog, codes, findAction, mappings, parse, processXml } from './helpers.js';

const LINK_ID = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.linkId';

/** R4/R4B form of an Expression whose language is not in the schema's enumeration. */
function plain(expression, language = 'text/plain') {
  return {
    _language: { extension: [{ url: EXPORT_EXTENSION_URLS.expressionLanguage, valueCode: language }] },
    expression
  };
}

async function run(body, options, parseOptions) {
  const definitions = await parse(bpmn(body), parseOptions);
  const result = await exportFhir(definitions, { catalog, ...options });
  return { ...result, plan: result.resources.find(resource => resource.resourceType === 'PlanDefinition') };
}

const linear = processXml(`
  <bpmn:startEvent id="Start_1" />
  <bpmn:task id="Task_A" name="A"><bpmn:documentation>Does A.</bpmn:documentation></bpmn:task>
  <bpmn:task id="Task_B" name="B" />
  <bpmn:endEvent id="End_1" />
  <bpmn:sequenceFlow id="F1" sourceRef="Start_1" targetRef="Task_A" />
  <bpmn:sequenceFlow id="F2" sourceRef="Task_A" targetRef="Task_B" />
  <bpmn:sequenceFlow id="F3" sourceRef="Task_B" targetRef="End_1" />
`, 'id="Process_1" name="Linear"');

describe('exportFhir – resources and identity', () => {
  it('creates a collection Bundle with one workflow-definition PlanDefinition per process', async () => {
    const { bundle, resources, warnings, fhirVersion } = await run(
      linear + processXml('<bpmn:task id="Task_C" name="C" />', 'id="Process_2"')
    );
    expect(fhirVersion).toBe('4.0.1');
    expect(warnings).toEqual([]);
    expect(bundle.resourceType).toBe('Bundle');
    expect(bundle.type).toBe('collection');
    expect(bundle.id).toBe('Definitions-test');
    expect(bundle.identifier).toEqual({ system: 'https://example.invalid/bpmn/test', value: 'Definitions_test' });
    expect(resources.map(resource => resource.id)).toEqual(['Process-1', 'Process-2']);
    expect(bundle.entry.map(entry => entry.fullUrl)).toEqual([
      'https://example.invalid/bpmn/test/PlanDefinition/Process-1',
      'https://example.invalid/bpmn/test/PlanDefinition/Process-2'
    ]);
    const plan = resources[0];
    expect(plan.url).toBe(bundle.entry[0].fullUrl);
    expect(plan.title).toBe('Linear');
    expect(plan.status).toBe('draft');
    expect(plan.date).toBeUndefined();
    expect(plan.type.coding[0]).toEqual({
      system: 'http://terminology.hl7.org/CodeSystem/plan-definition-type',
      code: 'workflow-definition',
      display: 'Workflow Definition'
    });
    expect(plan.identifier).toEqual([{ system: 'https://example.invalid/bpmn/test', value: 'Process_1' }]);
  });

  it('rewrites BPMN ids to FHIR ids and keeps the original id and BPMN type', async () => {
    const { plan } = await run(linear);
    const action = plan.action[0];
    expect(action.id).toBe('Task-A');
    expect(action.extension).toEqual([
      { url: LINK_ID, valueString: 'Task_A' },
      { url: EXPORT_EXTENSION_URLS.elementType, valueCode: 'bpmn:Task' }
    ]);
    expect(action.title).toBe('A');
    expect(action.description).toBe('Does A.');
  });

  it('keeps colliding ids apart', async () => {
    const { plan } = await run(processXml('<bpmn:task id="T_1" /><bpmn:task id="T-1" />'));
    expect(plan.action.map(action => action.id)).toEqual(['T-1', 'T-1-2']);
  });

  it('honours canonicalBase, identifierSystem, status and date', async () => {
    const { plan, bundle } = await run(linear, {
      canonicalBase: 'https://example.invalid/fhir/',
      identifierSystem: 'https://example.invalid/ids',
      status: 'active',
      date: '2026-01-31'
    });
    expect(plan.url).toBe('https://example.invalid/fhir/PlanDefinition/Process-1');
    expect(plan.identifier[0].system).toBe('https://example.invalid/ids');
    expect(plan.status).toBe('active');
    expect(plan.date).toBe('2026-01-31');
    expect(bundle.entry[0].fullUrl).toBe(plan.url);
  });

  it('warns when no canonical base can be derived', async () => {
    const definitions = await parse(bpmn(linear, { targetNamespace: 'http://bpmn.io/schema/bpmn' }));
    const { resources, warnings } = await exportFhir(definitions, { catalog });
    expect(codes(warnings)).toEqual(['canonical-base-defaulted']);
    expect(resources[0].url).toBe('http://example.org/fhir/PlanDefinition/Process-1');
  });

  it('uses the participant name as title of an unnamed process and reports message flows and collapsed pools', async () => {
    const { plan, warnings } = await run(`
      <bpmn:collaboration id="Collab">
        <bpmn:participant id="P1" name="Clinic" processRef="Process_1" />
        <bpmn:participant id="P2" name="Lab" />
        <bpmn:messageFlow id="MF1" sourceRef="Task_A" targetRef="P2" />
      </bpmn:collaboration>
      ${processXml('<bpmn:task id="Task_A" />')}`);
    expect(plan.title).toBe('Clinic');
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['participant-without-process', 'P2'],
      ['message-flow-not-exported', 'MF1']
    ]);
  });

  it('rejects invalid input and options', async () => {
    await expect(exportFhir(undefined)).rejects.toThrow(TypeError);
    await expect(exportFhir({ $type: 'bpmn:Process' })).rejects.toThrow(/bpmn:Definitions/);
    const definitions = await parse(bpmn(linear));
    await expect(exportFhir(definitions, { catalog, fhirVersion: 'R6' })).rejects.toThrow(RangeError);
    await expect(exportFhir(definitions, { catalog, fhirVersion: '3.0.2' })).rejects.toMatchObject({ kind: 'missing-package' });
    await expect(exportFhir(definitions, { catalog, status: 'final' })).rejects.toThrow(/Invalid status/);
    await expect(exportFhir(definitions, { catalog, date: 'yesterday' })).rejects.toThrow(/Invalid date/);
  });

  it('says so when the model was not created by bpmn-moddle, once for the whole model', async () => {
    // The shape of a model without its methods, as structuredClone() or JSON leaves it.
    const plain = {
      $type: 'bpmn:Definitions',
      id: 'Definitions_plain',
      targetNamespace: 'https://example.invalid/bpmn/test',
      rootElements: [{
        $type: 'bpmn:Process',
        id: 'Process_1',
        flowElements: [{ $type: 'bpmn:UserTask', id: 'Task_A' }, { $type: 'bpmn:UserTask', id: 'Task_B' }]
      }]
    };
    const { resources, warnings } = await exportFhir(plain, { catalog });
    expect(resources[0].action).toBeUndefined(); // both tasks are missing
    expect(warnings).toEqual([{
      code: 'not-a-moddle-element',
      elementId: 'Definitions_plain',
      message: expect.stringMatching(/^4 element\(s\) .*modeler\.getDefinitions\(\)/)
    }]);

    // One such element in a model of bpmn-moddle is named.
    const definitions = await parse(bpmn(linear));
    definitions.rootElements[0].flowElements.push({ $type: 'bpmn:UserTask', id: 'Task_plain' });
    const mixed = await exportFhir(definitions, { catalog });
    expect(mixed.warnings).toMatchObject([{ code: 'not-a-moddle-element', elementId: 'Task_plain' }]);
    expect(mixed.resources[0].action.map(action => action.id)).toEqual(['Task-A', 'Task-B']);
  });

  it('says nothing about a copy when no element is missing in the output', async () => {
    const definitions = await parse(bpmn(linear));
    const expected = await exportFhir(definitions, { catalog });
    expect(expected.warnings).toEqual([]);

    // Only the outer object is a copy.
    expect(await exportFhir({ ...definitions }, { catalog })).toEqual(expected);

    // The process and the sequence flows are recognised by their own type.
    const [ process ] = definitions.rootElements;
    const copy = (element, properties) => ({ $type: element.$type, id: element.id, name: element.name, ...properties });
    const flowElements = process.flowElements.map(element => element.$type === 'bpmn:SequenceFlow'
      ? copy(element, { sourceRef: element.sourceRef, targetRef: element.targetRef })
      : element);
    const partly = copy(definitions, {
      targetNamespace: definitions.targetNamespace, rootElements: [ copy(process, { flowElements }) ]
    });
    expect(await exportFhir(partly, { catalog })).toEqual(expected);
  });

  it('warns about a copied element of every BPMN type it passes over, and of no other', async () => {
    const moddle = new BpmnModdle();
    const types = Object.keys(moddle.registry.typeMap).filter(type => type.startsWith('bpmn:')
      && !moddle.registry.typeMap[type].isAbstract);
    const isWarned = async (add) => {
      const definitions = await parse(bpmn(linear));
      add(definitions.rootElements);
      const { warnings } = await exportFhir(definitions, { catalog });
      return warnings.some(warning => warning.code === 'not-a-moddle-element');
    };
    const inherits = (type, ...bases) => bases.some(base => type !== base && moddle.create(type).$instanceOf(base));

    const flowElements = types.filter(type => inherits(type, 'bpmn:FlowElement'));
    const rootElements = types.filter(type => inherits(type, 'bpmn:RootElement'));
    expect([ flowElements.length > 25, rootElements.length > 15 ]).toEqual([ true, true ]);
    for (const type of flowElements) {
      expect([ type, await isWarned(([ process ]) => process.flowElements.push({ $type: type, id: 'Copy' })) ])
        .toEqual([ type, inherits(type, 'bpmn:FlowNode') ]);
    }
    const known = [ 'bpmn:Process', 'bpmn:Collaboration', 'bpmn:Choreography', 'bpmn:GlobalTask' ];
    for (const type of rootElements) {
      expect([ type, await isWarned(roots => roots.push({ $type: type, id: 'Copy' })) ])
        .toEqual([ type, !known.includes(type) && inherits(type, ...known) ]);
    }

    // Nobody can tell what a type of another extension inherits from.
    expect(await isWarned(roots => roots.push({ $type: 'acme:Pathway', id: 'Copy' }))).toBe(true);
    expect(await isWarned(([ process ]) => process.flowElements.push({ $type: 'acme:Step', id: 'Copy' }))).toBe(true);
    // Also in a sub-process.
    expect(await isWarned(([ process ]) => process.flowElements.push(
      moddle.create('bpmn:SubProcess', { id: 'Sub', flowElements: [ { $type: 'bpmn:Task', id: 'Copy' } ] })
    ))).toBe(true);
  });

  it('does not change the model and is deterministic', async () => {
    const moddle = createModdle();
    const { rootElement } = await moddle.fromXML(readExample('lab-order.bpmn'));
    const before = (await moddle.toXML(rootElement, { format: true })).xml;
    const first = await exportFhirXml(rootElement, { catalog });
    const second = await exportFhirXml(rootElement, { catalog });
    expect(second.xml).toBe(first.xml);
    expect((await moddle.toXML(rootElement, { format: true })).xml).toBe(before);
  });
});

describe('exportFhir – control flow', () => {
  it('maps sequence flows to relatedAction before-start on the source; none start and end events are implicit', async () => {
    const { plan, warnings } = await run(linear);
    expect(warnings).toEqual([]);
    expect(plan.action.map(action => action.id)).toEqual(['Task-A', 'Task-B']);
    expect(plan.action[0].relatedAction).toEqual([{ actionId: 'Task-B', relationship: 'before-start' }]);
    expect(plan.action[1].relatedAction).toBeUndefined();
  });

  it('orders actions topologically', async () => {
    const { plan } = await run(processXml(`
      <bpmn:task id="Task_B" /><bpmn:task id="Task_A" />
      <bpmn:sequenceFlow id="F1" sourceRef="Task_A" targetRef="Task_B" />`));
    expect(plan.action.map(action => action.id)).toEqual(['Task-A', 'Task-B']);
  });

  const diamond = (gateway, extra = '') => processXml(`
    <bpmn:task id="Task_Before" />
    <bpmn:${gateway} id="Split" name="Which?" />
    <bpmn:task id="Task_X" /><bpmn:task id="Task_X2" /><bpmn:task id="Task_Y" />
    <bpmn:${gateway} id="Join" />
    <bpmn:task id="Task_After" />
    <bpmn:sequenceFlow id="F0" sourceRef="Task_Before" targetRef="Split" />
    <bpmn:sequenceFlow id="FX" name="x" sourceRef="Split" targetRef="Task_X">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" language="text/cql">IsX</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="FX2" sourceRef="Task_X" targetRef="Task_X2" />
    <bpmn:sequenceFlow id="FY" name="y" sourceRef="Split" targetRef="Task_Y" />
    <bpmn:sequenceFlow id="FXJ" sourceRef="Task_X2" targetRef="Join" />
    <bpmn:sequenceFlow id="FYJ" sourceRef="Task_Y" targetRef="Join" />
    <bpmn:sequenceFlow id="FJ" sourceRef="Join" targetRef="Task_After" />
    ${extra}`);

  it('maps an exclusive split to a group with selectionBehavior exactly-one and nests its branches', async () => {
    const { plan, warnings } = await run(diamond('exclusiveGateway'));
    expect(warnings).toEqual([]);
    expect(plan.action.map(action => action.id)).toEqual(['Task-Before', 'Split', 'Task-After']);
    const split = plan.action[1];
    expect(split.groupingBehavior).toBe('logical-group');
    expect(split.selectionBehavior).toBe('exactly-one');
    expect(split.title).toBe('Which?');
    // the converging gateway is implicit: the group precedes what follows the join
    expect(split.relatedAction).toEqual([{ actionId: 'Task-After', relationship: 'before-start' }]);
    expect(findAction(plan, 'Join')).toBeUndefined();

    const [branchX, branchY] = split.action;
    // a branch with several nodes is wrapped in an action that stands for the sequence flow
    expect(branchX.id).toBe('FX');
    expect(branchX.extension[1]).toEqual({ url: EXPORT_EXTENSION_URLS.elementType, valueCode: 'bpmn:SequenceFlow' });
    expect(branchX.condition).toEqual([{
      kind: 'applicability',
      expression: { description: 'x', language: 'text/cql', expression: 'IsX' }
    }]);
    expect(branchX.action.map(action => action.id)).toEqual(['Task-X', 'Task-X2']);
    expect(branchX.action[0].relatedAction).toEqual([{ actionId: 'Task-X2', relationship: 'before-start' }]);
    expect(branchX.action[1].relatedAction).toBeUndefined();
    // a branch with one node is that node; a flow label is a natural-language condition
    expect(branchY.id).toBe('Task-Y');
    expect(branchY.condition).toEqual([{
      kind: 'applicability',
      expression: plain('y')
    }]);
  });

  it('maps a parallel split to selectionBehavior all without conditions', async () => {
    const { plan, warnings } = await run(diamond('parallelGateway'));
    expect(warnings).toEqual([]);
    const split = plan.action[1];
    expect(split.selectionBehavior).toBe('all');
    expect(split.action[1].condition).toBeUndefined();
  });

  it('keeps an empty branch as an action for its sequence flow', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:exclusiveGateway id="Split" />
      <bpmn:task id="Task_X" />
      <bpmn:exclusiveGateway id="Join" />
      <bpmn:task id="Task_After" />
      <bpmn:sequenceFlow id="FX" name="do it" sourceRef="Split" targetRef="Task_X" />
      <bpmn:sequenceFlow id="FSkip" name="skip" sourceRef="Split" targetRef="Join" />
      <bpmn:sequenceFlow id="FXJ" sourceRef="Task_X" targetRef="Join" />
      <bpmn:sequenceFlow id="FJ" sourceRef="Join" targetRef="Task_After" />`));
    expect(warnings).toEqual([]);
    const split = plan.action[0];
    expect(split.action.map(action => action.id)).toEqual(['Task-X', 'FSkip']);
    expect(split.action[1].action).toBeUndefined();
    expect(split.action[1].condition[0].expression).toEqual(plain('skip'));
    expect(split.relatedAction).toEqual([{ actionId: 'Task-After', relationship: 'before-start' }]);
    // the branch condition is not copied to what follows the join
    expect(findAction(plan, 'Task-After').condition).toBeUndefined();
  });

  it('nests gateways inside branches', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:exclusiveGateway id="G1" />
      <bpmn:parallelGateway id="G2" />
      <bpmn:task id="A" /><bpmn:task id="B" /><bpmn:task id="C" />
      <bpmn:parallelGateway id="J2" />
      <bpmn:exclusiveGateway id="J1" />
      <bpmn:task id="D" />
      <bpmn:sequenceFlow id="f1" sourceRef="G1" targetRef="G2" />
      <bpmn:sequenceFlow id="f2" sourceRef="G1" targetRef="C" />
      <bpmn:sequenceFlow id="f3" sourceRef="G2" targetRef="A" />
      <bpmn:sequenceFlow id="f4" sourceRef="G2" targetRef="B" />
      <bpmn:sequenceFlow id="f5" sourceRef="A" targetRef="J2" />
      <bpmn:sequenceFlow id="f6" sourceRef="B" targetRef="J2" />
      <bpmn:sequenceFlow id="f7" sourceRef="J2" targetRef="J1" />
      <bpmn:sequenceFlow id="f8" sourceRef="C" targetRef="J1" />
      <bpmn:sequenceFlow id="f9" sourceRef="J1" targetRef="D" />`));
    expect(warnings).toEqual([]);
    expect(plan.action.map(action => action.id)).toEqual(['G1', 'D']);
    const [inner, c] = plan.action[0].action;
    expect(inner.id).toBe('G2');
    expect(inner.selectionBehavior).toBe('all');
    expect(inner.action.map(action => action.id)).toEqual(['A', 'B']);
    expect(c.id).toBe('C');
    expect(plan.action[0].relatedAction).toEqual([{ actionId: 'D', relationship: 'before-start' }]);
    expect(inner.relatedAction).toBeUndefined();
  });

  it('reports gateways whose branches do not rejoin in one place', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:parallelGateway id="G" />
      <bpmn:task id="A" /><bpmn:task id="B" /><bpmn:task id="C" />
      <bpmn:task id="M" /><bpmn:task id="N" />
      <bpmn:sequenceFlow id="f1" sourceRef="G" targetRef="A" />
      <bpmn:sequenceFlow id="f2" sourceRef="G" targetRef="B" />
      <bpmn:sequenceFlow id="f3" sourceRef="G" targetRef="C" />
      <bpmn:sequenceFlow id="f4" sourceRef="A" targetRef="M" />
      <bpmn:sequenceFlow id="f5" sourceRef="B" targetRef="M" />
      <bpmn:sequenceFlow id="f6" sourceRef="M" targetRef="N" />
      <bpmn:sequenceFlow id="f7" sourceRef="C" targetRef="N" />`));
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['unstructured-gateway', 'G']]);
    expect(plan.action.map(action => action.id)).toEqual(['G', 'M', 'N']);
    expect(findAction(plan, 'M').relatedAction).toEqual([{ actionId: 'N', relationship: 'before-start' }]);
  });

  it('exports inclusive, complex and event-based gateways as plain actions with a warning', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:inclusiveGateway id="G" />
      <bpmn:task id="A" /><bpmn:task id="B" />
      <bpmn:inclusiveGateway id="J" />
      <bpmn:task id="C" />
      <bpmn:sequenceFlow id="f1" name="a" sourceRef="G" targetRef="A" />
      <bpmn:sequenceFlow id="f2" name="b" sourceRef="G" targetRef="B" />
      <bpmn:sequenceFlow id="f3" sourceRef="A" targetRef="J" />
      <bpmn:sequenceFlow id="f4" sourceRef="B" targetRef="J" />
      <bpmn:sequenceFlow id="f5" sourceRef="J" targetRef="C" />`));
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['unsupported-gateway', 'J'],
      ['unsupported-gateway', 'G']
    ]);
    const gateway = plan.action[0];
    expect(gateway.selectionBehavior).toBeUndefined();
    expect(gateway.action).toBeUndefined();
    expect(gateway.relatedAction.map(entry => entry.actionId)).toEqual(['A', 'B']);
    expect(findAction(plan, 'A').condition[0].expression.expression).toBe('a');
    expect(findAction(plan, 'A').relatedAction).toEqual([{ actionId: 'C', relationship: 'before-start' }]);
  });

  it('reports a gateway of a type it does not know and exports it as a plain action', async () => {
    const acme = {
      name: 'Acme',
      prefix: 'acme',
      uri: 'https://example.invalid/acme',
      xml: { tagAlias: 'lowerCase' },
      types: [ { name: 'VotingGateway', superClass: [ 'bpmn:Gateway' ] } ]
    };
    const { rootElement } = await new BpmnModdle({ acme }).fromXML(bpmn(processXml(`
      <acme:votingGateway xmlns:acme="${acme.uri}" id="G" />
      <bpmn:task id="A" /><bpmn:task id="B" />
      <acme:votingGateway xmlns:acme="${acme.uri}" id="J" />
      <bpmn:sequenceFlow id="f1" name="a" sourceRef="G" targetRef="A" />
      <bpmn:sequenceFlow id="f2" name="b" sourceRef="G" targetRef="B" />
      <bpmn:sequenceFlow id="f3" sourceRef="A" targetRef="J" />
      <bpmn:sequenceFlow id="f4" sourceRef="B" targetRef="J" />`)));
    const { warnings, resources: [ plan ] } = await exportFhir(rootElement, { catalog });
    expect(warnings).toEqual([
      {
        code: 'unsupported-gateway',
        elementId: 'J',
        message: 'The converging acme:VotingGateway is not exported; its synchronisation semantics are lost.'
      },
      {
        code: 'unsupported-gateway',
        elementId: 'G',
        message: 'The export does not know the gateway type acme:VotingGateway; it is exported as a plain action without selection behaviour.'
      }
    ]);
    expect(plan.action.map(action => action.id)).toEqual([ 'G', 'A', 'B' ]);
    expect(plan.action[0].selectionBehavior).toBeUndefined();
    expect(plan.action[0].relatedAction.map(entry => entry.actionId)).toEqual([ 'A', 'B' ]);
  });

  it('puts the condition of a conditional flow without gateway on the target and passes it through', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:task id="A" /><bpmn:task id="B" /><bpmn:task id="C" />
      <bpmn:sequenceFlow id="f1" sourceRef="A" targetRef="B">
        <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" language="feel">= x &gt; 1 &amp;&amp; "q"</bpmn:conditionExpression>
      </bpmn:sequenceFlow>
      <bpmn:sequenceFlow id="f2" sourceRef="A" targetRef="C">
        <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">\${y}</bpmn:conditionExpression>
      </bpmn:sequenceFlow>`), { expressionLanguage: 'text/x-unknown' });
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['expression-language-not-exported', 'f1']]);
    expect(findAction(plan, 'B').condition).toEqual([{
      kind: 'applicability',
      expression: plain('= x > 1 && "q"', 'text/x-unknown')
    }]);
    expect(findAction(plan, 'C').condition[0].expression).toEqual(plain('${y}', 'text/x-unknown'));
  });

  it('warns when several conditional flows lead to one element', async () => {
    const { warnings } = await run(processXml(`
      <bpmn:task id="A" /><bpmn:task id="B" /><bpmn:task id="C" />
      <bpmn:sequenceFlow id="f1" sourceRef="A" targetRef="C"><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">p</bpmn:conditionExpression></bpmn:sequenceFlow>
      <bpmn:sequenceFlow id="f2" sourceRef="B" targetRef="C"><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">q</bpmn:conditionExpression></bpmn:sequenceFlow>`));
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['multiple-conditions', 'C']]);
  });

  it('reports loops and leaves the closing flow out', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:task id="A" /><bpmn:exclusiveGateway id="G" /><bpmn:task id="B" />
      <bpmn:sequenceFlow id="f1" sourceRef="A" targetRef="G" />
      <bpmn:sequenceFlow id="f2" name="again" sourceRef="G" targetRef="A" />
      <bpmn:sequenceFlow id="f3" name="done" sourceRef="G" targetRef="B" />`));
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['loop-not-exported', 'f2']]);
    expect(findAction(plan, 'A').relatedAction).toEqual([{ actionId: 'G', relationship: 'before-start' }]);
    const gateway = findAction(plan, 'G');
    expect(gateway.action.map(action => action.id)).toEqual(['f2', 'B']);
    expect(JSON.stringify(plan)).not.toContain('"actionId":"A"');
  });

  it('exports sub-processes as nested actions and reports special sub-process kinds', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:subProcess id="Sub" name="Sub">
        <bpmn:startEvent id="S" />
        <bpmn:task id="In1" /><bpmn:task id="In2" />
        <bpmn:sequenceFlow id="s1" sourceRef="S" targetRef="In1" />
        <bpmn:sequenceFlow id="s2" sourceRef="In1" targetRef="In2" />
      </bpmn:subProcess>
      <bpmn:subProcess id="EventSub" triggeredByEvent="true"><bpmn:task id="In3" /></bpmn:subProcess>
      <bpmn:adHocSubProcess id="AdHoc"><bpmn:task id="In4" /></bpmn:adHocSubProcess>
      <bpmn:transaction id="Tx"><bpmn:task id="In5" /></bpmn:transaction>`));
    const sub = plan.action[0];
    expect(sub.action.map(action => action.id)).toEqual(['In1', 'In2']);
    expect(sub.action[0].relatedAction).toEqual([{ actionId: 'In2', relationship: 'before-start' }]);
    expect(findAction(plan, 'In3')).toBeDefined();
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['unsupported-subprocess', 'EventSub'],
      ['unsupported-subprocess', 'AdHoc'],
      ['unsupported-subprocess', 'Tx']
    ]);
  });

  it('references the PlanDefinition of a called process from a call activity', async () => {
    const { resources, warnings } = await run(
      processXml('<bpmn:callActivity id="Call" calledElement="Process_2" /><bpmn:callActivity id="Call2" calledElement="Elsewhere" /><bpmn:callActivity id="Call3" />')
      + processXml('<bpmn:task id="T" />', 'id="Process_2"')
    );
    expect(resources[0].action[0].definitionCanonical).toBe('https://example.invalid/bpmn/test/PlanDefinition/Process-2');
    expect(resources[0].action[1].definitionCanonical).toBeUndefined();
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['called-element-not-resolved', 'Call2'],
      ['called-element-not-resolved', 'Call3']
    ]);
  });

  it('maps start-event triggers to the first action and catch events to actions with a trigger', async () => {
    const { plan, warnings } = await run(`
      <bpmn:message id="Msg" name="Result arrived" />
      ${processXml(`
      <bpmn:startEvent id="S" name="Every morning"><bpmn:timerEventDefinition><bpmn:timeCycle xsi:type="bpmn:tFormalExpression">R/P1D</bpmn:timeCycle></bpmn:timerEventDefinition></bpmn:startEvent>
      <bpmn:task id="A" />
      <bpmn:intermediateCatchEvent id="Wait"><bpmn:messageEventDefinition messageRef="Msg" /></bpmn:intermediateCatchEvent>
      <bpmn:intermediateCatchEvent id="At"><bpmn:timerEventDefinition><bpmn:timeDate xsi:type="bpmn:tFormalExpression">2030-01-01T08:00:00+01:00</bpmn:timeDate></bpmn:timerEventDefinition></bpmn:intermediateCatchEvent>
      <bpmn:intermediateCatchEvent id="Cond" name="Value high"><bpmn:conditionalEventDefinition><bpmn:condition xsi:type="bpmn:tFormalExpression">v</bpmn:condition></bpmn:conditionalEventDefinition></bpmn:intermediateCatchEvent>
      <bpmn:intermediateCatchEvent id="Sig"><bpmn:signalEventDefinition /></bpmn:intermediateCatchEvent>
      <bpmn:intermediateCatchEvent id="NoTimer"><bpmn:timerEventDefinition /></bpmn:intermediateCatchEvent>
      <bpmn:intermediateThrowEvent id="Throw"><bpmn:escalationEventDefinition /></bpmn:intermediateThrowEvent>
      <bpmn:intermediateCatchEvent id="Link"><bpmn:linkEventDefinition name="l" /></bpmn:intermediateCatchEvent>
      <bpmn:endEvent id="E"><bpmn:terminateEventDefinition /></bpmn:endEvent>
      <bpmn:sequenceFlow id="f1" sourceRef="S" targetRef="A" />
      <bpmn:sequenceFlow id="f2" sourceRef="A" targetRef="Wait" />
      <bpmn:sequenceFlow id="f3" sourceRef="Wait" targetRef="E" />`)}`);
    expect(findAction(plan, 'A').trigger).toEqual([{ type: 'periodic', timingTiming: { code: { text: 'R/P1D' } } }]);
    expect(findAction(plan, 'Wait').trigger).toEqual([{ type: 'named-event', name: 'Result arrived' }]);
    expect(findAction(plan, 'At').trigger).toEqual([{ type: 'periodic', timingDateTime: '2030-01-01T08:00:00+01:00' }]);
    expect(findAction(plan, 'Cond').trigger).toEqual([{ type: 'named-event', name: 'Value high' }]);
    expect(findAction(plan, 'Sig').trigger).toEqual([{ type: 'named-event', name: 'Sig' }]);
    expect(findAction(plan, 'NoTimer').trigger).toBeUndefined();
    expect(findAction(plan, 'S')).toBeUndefined();
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['timer-without-expression', 'NoTimer'],
      ['unsupported-event-definition', 'Throw'],
      ['unsupported-event-definition', 'Link'],
      ['unsupported-event-definition', 'E']
    ]);
  });

  it('reports boundary events, loop markers, compensation and dangling flows', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:task id="A"><bpmn:standardLoopCharacteristics /></bpmn:task>
      <bpmn:task id="B"><bpmn:multiInstanceLoopCharacteristics /></bpmn:task>
      <bpmn:task id="C" isForCompensation="true" />
      <bpmn:boundaryEvent id="Bd" attachedToRef="A"><bpmn:timerEventDefinition /></bpmn:boundaryEvent>
      <bpmn:task id="Esc" />
      <bpmn:sequenceFlow id="f1" sourceRef="Bd" targetRef="Esc" />
      <bpmn:sequenceFlow id="f2" sourceRef="A" />`));
    expect(plan.action.map(action => action.id)).toEqual(['A', 'B', 'C', 'Esc']);
    expect(findAction(plan, 'Bd')).toBeUndefined();
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['dangling-sequence-flow', 'f2'],
      ['boundary-event-not-exported', 'Bd'],
      ['loop-not-exported', 'A'],
      ['multi-instance-not-exported', 'B'],
      ['compensation-not-exported', 'C'],
      ['timer-without-expression', 'Bd'],
      ['boundary-path-unconditional', 'Esc']
    ]);
  });
});

describe('exportFhir – mappings', () => {
  const task = (data, extra = '') => processXml(`<bpmn:task id="T" name="Do">${mappings(data, extra)}</bpmn:task>`);

  it('exports an Event-pattern target as output or input DataRequirement, depending on the role', async () => {
    const { plan, warnings } = await run(task([
      {
        id: 'm1', resourceType: 'Observation', profile: 'https://example.invalid/fhir/StructureDefinition/p', label: 'Obs', role: 'output',
        elements: [
          { path: 'Observation.status', value: 'final' },
          { path: 'Observation.category', system: 'https://example.invalid/cs', value: 'lab' },
          { path: 'Observation.effective', value: '2024-02-29', valueType: 'dateTime' },
          { path: 'Observation.basedOn' },
          { path: 'Observation.value', value: 'text', valueType: 'string' },
          { path: 'Observation.method', value: 'm' }
        ]
      },
      { id: 'm2', resourceType: 'Procedure', role: 'input' },
      { id: 'm3', resourceType: 'Encounter', role: 'output' },
      { id: 'm4', resourceType: 'Patient', role: 'context' }
    ]));
    const action = plan.action[0];
    expect(action.definitionCanonical).toBeUndefined();
    expect(action.input).toEqual([{ type: 'Procedure' }]);
    expect(action.output).toHaveLength(3);
    expect(action.output[0]).toEqual({
      extension: [{
        url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.output.title',
        valueString: 'Obs'
      }],
      type: 'Observation',
      profile: ['https://example.invalid/fhir/StructureDefinition/p'],
      mustSupport: ['basedOn', 'value'],
      codeFilter: [
        { path: 'status', code: [{ code: 'final' }] },
        { path: 'category', code: [{ system: 'https://example.invalid/cs', code: 'lab' }] },
        { path: 'method', code: [{ code: 'm' }] }
      ],
      dateFilter: [{ path: 'effective', valueDateTime: '2024-02-29' }]
    });
    expect(action.output.map(output => output.type)).toEqual(['Observation', 'Encounter', 'Patient']);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['element-value-not-exported', 'T'],
      ['unknown-role', 'T']
    ]);
  });

  it('exports a Request-pattern target as ActivityDefinition referenced by definitionCanonical', async () => {
    const { plan, resources, bundle, warnings } = await run(task({
      id: 'm1', resourceType: 'MedicationRequest', profile: 'https://example.invalid/fhir/StructureDefinition/mr',
      label: 'Synthetic prescription', role: 'output',
      extensions: [{ url: 'https://example.invalid/fhir/StructureDefinition/ext-a' }],
      elements: [
        { path: 'MedicationRequest.intent', value: 'order' },
        { path: 'MedicationRequest.doNotPerform', value: 'true' },
        { path: 'MedicationRequest.note.text', value: "it's \\ fine" },
        { path: 'MedicationRequest.authoredOn', value: '2024-01-01' },
        { path: 'MedicationRequest.dispenseRequest.numberOfRepeatsAllowed', value: '2' },
        { path: 'MedicationRequest.dispenseRequest.numberOfRepeatsAllowed', value: 'two' },
        { path: 'MedicationRequest.subject', value: 'Patient/x' },
        { path: 'MedicationRequest.priority' }
      ]
    }));
    const definition = resources[1];
    expect(plan.action[0].definitionCanonical).toBe(definition.url);
    expect(plan.action[0].output).toBeUndefined();
    expect(bundle.entry[1]).toEqual({ fullUrl: definition.url, resource: definition });
    expect(definition).toEqual({
      resourceType: 'ActivityDefinition',
      id: 'Process-1-T-m1',
      extension: [{ url: EXPORT_EXTENSION_URLS.targetExtension, valueCanonical: 'https://example.invalid/fhir/StructureDefinition/ext-a' }],
      url: 'https://example.invalid/bpmn/test/ActivityDefinition/Process-1-T-m1',
      identifier: [{ system: 'https://example.invalid/bpmn/test', value: 'Process_1/T/m1' }],
      title: 'Synthetic prescription',
      status: 'draft',
      kind: 'MedicationRequest',
      profile: 'https://example.invalid/fhir/StructureDefinition/mr',
      dynamicValue: [
        { path: 'intent', expression: { language: 'text/fhirpath', expression: "'order'" } },
        { path: 'doNotPerform', expression: { language: 'text/fhirpath', expression: 'true' } },
        { path: 'note.text', expression: { language: 'text/fhirpath', expression: "'it\\'s \\\\ fine'" } },
        { path: 'authoredOn', expression: { language: 'text/fhirpath', expression: '@2024-01-01' } },
        { path: 'dispenseRequest.numberOfRepeatsAllowed', expression: { language: 'text/fhirpath', expression: '2' } }
      ]
    });
    expect(codes(warnings)).toEqual([
      'element-value-not-exported',
      'element-value-not-exported',
      'element-mapping-not-exported'
    ]);
  });

  it('treats a Request-pattern target with role input as a consumed resource', async () => {
    const { plan, resources } = await run(task({ id: 'm1', resourceType: 'ServiceRequest', role: 'input' }));
    expect(resources).toHaveLength(1);
    expect(plan.action[0].input).toEqual([{ type: 'ServiceRequest' }]);
  });

  it('omits ActivityDefinition.kind when the value set of the release lacks the type', async () => {
    const body = task([
      { id: 'm1', resourceType: 'CoverageEligibilityRequest', role: 'output' },
      { id: 'm2', resourceType: 'Contract', role: 'output' }
    ]);
    const r4 = await run(body);
    expect(r4.resources[1].kind).toBeUndefined();
    expect(r4.warnings.map(warning => warning.code)).toEqual(['activity-kind-not-allowed', 'multiple-definitions']);
    expect(r4.plan.action[0].output).toEqual([{ type: 'Contract' }]);
    const r5 = await run(body, { fhirVersion: 'R5' });
    expect(r5.resources[1].kind).toBe('CoverageEligibilityRequest');
    // a Request in R4, an Event in R5
    expect(r5.plan.action[0].output).toEqual([{ requirement: { type: 'Contract' } }]);
    expect(codes(r5.warnings)).toEqual(['experimental-fhir-release']);
  });

  it('references a Definition-pattern target when its canonical URL is given, else falls back to a requirement', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:task id="A">${mappings([
        {
          id: 'm1', resourceType: 'Questionnaire', role: 'output',
          elements: [{ path: 'Questionnaire.url', value: 'https://example.invalid/fhir/Questionnaire/q' }]
        },
        { id: 'm2', resourceType: 'ServiceRequest', role: 'output' }
      ])}</bpmn:task>
      <bpmn:task id="B">${mappings({ id: 'm1', resourceType: 'PlanDefinition', role: 'output' })}</bpmn:task>
      <bpmn:task id="C">${mappings({
        id: 'm1', resourceType: 'Measure', role: 'output',
        elements: [{ path: 'Measure.url', value: 'https://example.invalid/fhir/Measure/m' }]
      })}</bpmn:task>`));
    expect(findAction(plan, 'A').definitionCanonical).toBe('https://example.invalid/fhir/Questionnaire/q');
    expect(findAction(plan, 'A').output).toEqual([{ type: 'ServiceRequest' }]);
    expect(findAction(plan, 'B').output).toEqual([{ type: 'PlanDefinition' }]);
    expect(findAction(plan, 'C').definitionCanonical).toBeUndefined();
    expect(findAction(plan, 'C').output[0].type).toBe('Measure');
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['multiple-definitions', 'A'],
      ['definition-without-canonical', 'B'],
      ['definition-not-referenceable', 'C'],
      ['element-value-not-exported', 'C'] // the URL has no place in a DataRequirement
    ]);
  });

  it('writes the FHIR extensions of a mapping as extensions with a value', async () => {
    const { plan } = await run(task({
      id: 'm1', resourceType: 'DocumentReference',
      extensions: [{ url: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version', label: 'x' }]
    }));
    expect(plan.action[0].output[0].extension).toEqual([{
      url: EXPORT_EXTENSION_URLS.targetExtension,
      valueCanonical: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version'
    }]);
  });

  describe('a canonical URL with white space', () => {
    const BASE = 'https://example.invalid/fhir/';

    it('is not the definition of an action', async () => {
      const { plan, warnings } = await run(task({
        id: 'm1', resourceType: 'PlanDefinition', role: 'output', label: 'The plan',
        elements: [{ path: 'PlanDefinition.url', value: `${BASE}Plan Definition/x` }]
      }));
      expect(plan.action[0].definitionCanonical).toBeUndefined();
      expect(plan.action[0].output).toEqual([expect.objectContaining({ type: 'PlanDefinition', mustSupport: ['url'] })]);
      expect(codes(warnings)).toEqual(['definition-without-canonical', 'element-value-not-exported']);
      expect(warnings[0]).toMatchObject({
        elementId: 'T',
        message: expect.stringContaining(`the canonical URL "${BASE}Plan Definition/x" of the PlanDefinition contains white space`)
      });
    });

    it('does not take the place of a valid one', async () => {
      const { plan, warnings } = await run(task({
        id: 'm1', resourceType: 'Questionnaire', role: 'output',
        elements: [{ path: 'Questionnaire.url', value: `${BASE}a b` }, { path: 'Questionnaire.url', value: `${BASE}ab` }]
      }));
      expect(plan.action[0].definitionCanonical).toBe(`${BASE}ab`);
      expect(codes(warnings)).toEqual(['mapping-partly-exported']);
      expect(warnings[0].message).toContain(`Not exported: Questionnaire.url (value "${BASE}a b").`);
    });

    it.each([
      ['a DataRequirement', 'Observation', ({ plan }) => {
        const [{ profile, extension }] = plan.action[0].output;
        return { profile, extension };
      }],
      ['an ActivityDefinition', 'ServiceRequest', ({ resources }) => {
        const { profile, extension } = resources.find(resource => resource.resourceType === 'ActivityDefinition');
        return { profile, extension };
      }]
    ])('is left out of the profile and the extensions of %s', async (_, resourceType, contentOf) => {
      const result = await run(task({
        id: 'm1', resourceType, role: 'output', profile: `${BASE}a profile`,
        extensions: [{ url: `${BASE}an extension` }, { url: `${BASE}extension` }]
      }));
      expect(contentOf(result)).toEqual({
        profile: undefined,
        extension: [{ url: EXPORT_EXTENSION_URLS.targetExtension, valueCanonical: `${BASE}extension` }]
      });
      expect(result.warnings).toEqual([
        { code: 'invalid-canonical', elementId: 'T', message: expect.stringContaining(`the FHIR extension "${BASE}an extension" contains white space`) },
        { code: 'invalid-canonical', elementId: 'T', message: expect.stringContaining(`the profile "${BASE}a profile" contains white space`) }
      ]);
    });

    it('is not a profile of the PlanDefinition', async () => {
      const { plan, warnings } = await run(processXml(`
        ${mappings([
          { id: 'm1', resourceType: 'PlanDefinition', profile: `${BASE}a profile`, label: 'The plan' },
          { id: 'm2', resourceType: 'PlanDefinition', profile: `${BASE}profile` }
        ])}<bpmn:task id="A" />`));
      expect(plan.meta).toEqual({ profile: [`${BASE}profile`] });
      expect(warnings.map(({ code, message }) => [code, message.slice(0, message.indexOf(' "'))])).toEqual([
        ['invalid-canonical', 'Mapping m1: the profile'],
        ['mapping-partly-exported', 'Process mapping m1: only the profile can be exported (meta.profile). Not exported: label']
      ]);
    });
  });

  const terminology = `<mt:annotations>
      <mt:annotation id="ann-1" text="Synthetic sign">
        <mt:coding system="https://example.invalid/cs" version="1" code="S-1" display="Synthetic sign" />
        <mt:coding system="https://example.invalid/cs2" code="S-2" />
      </mt:annotation>
      <mt:annotation id="ann-empty" text="No coding" />
    </mt:annotations>`;
  const expectedCodings = [
    { system: 'https://example.invalid/cs', version: '1', code: 'S-1', display: 'Synthetic sign' },
    { system: 'https://example.invalid/cs2', code: 'S-2' }
  ];

  it.each([
    ['without the mt moddle (generic elements)', { withTerminology: false }],
    ['with the mt moddle registered', { withTerminology: true }]
  ])('resolves annotationRef to the codings of the mt:Annotation %s', async (_, parseOptions) => {
    const { plan, warnings } = await run(task({
      id: 'm1', resourceType: 'Observation', role: 'output',
      elements: [
        { path: 'Observation.code', annotationRef: 'ann-1' },
        { path: 'Observation.category', annotationRef: 'missing' },
        { path: 'Observation.method', annotationRef: 'ann-empty' },
        { path: 'Observation.interpretation', annotationRef: 'ann-1', value: 'ignored' }
      ]
    }, terminology), {}, parseOptions);
    const output = plan.action[0].output[0];
    expect(output.codeFilter).toEqual([
      { path: 'code', code: expectedCodings },
      { path: 'interpretation', code: expectedCodings }
    ]);
    expect(output.mustSupport).toEqual(['category', 'method']);
    expect(codes(warnings)).toEqual(['annotation-not-found', 'annotation-without-coding', 'element-value-not-exported']);
    expect(plan.action[0].code).toBeUndefined();
  });

  it.each([
    ['without the mt moddle', { withTerminology: false }],
    ['with the mt moddle', { withTerminology: true }]
  ])('binds a coding to ActivityDefinition.code and, on request, to action.code %s', async (_, parseOptions) => {
    const { plan, resources, warnings } = await run(task({
      id: 'm1', resourceType: 'ServiceRequest', role: 'output',
      elements: [
        { path: 'ServiceRequest.code', annotationRef: 'ann-1' },
        { path: 'ServiceRequest.category', annotationRef: 'ann-1' }
      ]
    }, terminology), { includeTerminology: true }, parseOptions);
    expect(resources[1].code).toEqual({ coding: expectedCodings, text: 'Synthetic sign' });
    expect(plan.action[0].code).toEqual([{ coding: expectedCodings, text: 'Synthetic sign' }]);
    expect(codes(warnings)).toEqual(['element-mapping-not-exported']);
  });

  describe('an annotation and a value in one statement', () => {
    const both = 'ServiceRequest.code has both annotationRef and value; the value "stated" is not exported';
    const noCoding = 'mt:Annotation "ann-empty" has no coding with a code (path ServiceRequest.code)';
    const notFound = 'no mt:Annotation with id "missing" on the same BPMN element (path ServiceRequest.code)';

    async function runStatement(role, statement) {
      const { plan, resources, warnings } = await run(task({
        id: 'm1', resourceType: 'ServiceRequest', role, elements: [{ path: 'ServiceRequest.code', ...statement }]
      }, terminology));
      return { plan, definition: resources[1], warnings };
    }

    it.each([
      ['a value next to an annotation with codings', { annotationRef: 'ann-1', value: 'stated' },
        [['element-value-not-exported', both]]],
      ['an annotation without coding', { annotationRef: 'ann-empty' },
        [['annotation-without-coding', noCoding]]],
      ['a value next to an annotation without coding', { annotationRef: 'ann-empty', value: 'stated' },
        [['annotation-without-coding', noCoding], ['element-value-not-exported', both]]],
      ['a value next to an annotation that does not exist', { annotationRef: 'missing', value: 'stated' },
        [['annotation-not-found', notFound], ['element-value-not-exported', both]]]
    ])('an ActivityDefinition reports %s, as a DataRequirement does', async (_, statement, expected) => {
      const { definition, warnings } = await runStatement('output', statement);
      expect(definition.resourceType).toBe('ActivityDefinition');
      expect(definition.code).toEqual(
        statement.annotationRef === 'ann-1' ? { coding: expectedCodings, text: 'Synthetic sign' } : undefined
      );
      expect(definition.dynamicValue).toBeUndefined();
      expect(warnings).toEqual(expected.map(([code, message]) => (
        { code, elementId: 'T', message: expect.stringContaining(message) }
      )));

      const asInput = await runStatement('input', statement);
      expect(asInput.plan.action[0].input[0].type).toBe('ServiceRequest');
      expect(asInput.warnings).toEqual(warnings);
    });

    it('reports the value and the annotation when an ActivityDefinition has a place for neither', async () => {
      const { definition, warnings } = await runStatement('output', {
        path: 'ServiceRequest.category', annotationRef: 'ann-1', value: 'stated'
      });
      expect(definition.code).toBeUndefined();
      expect(definition.dynamicValue).toBeUndefined();
      expect(codes(warnings)).toEqual(['element-value-not-exported', 'element-mapping-not-exported']);
    });

    it('names the missing coding, not the place, as the reason for every path', async () => {
      const { warnings } = await runStatement('output', {
        path: 'ServiceRequest.category', annotationRef: 'ann-empty', value: 'stated'
      });
      expect(codes(warnings)).toEqual(['annotation-without-coding', 'element-value-not-exported']);
    });
  });

  it('exports mapped data objects and stores through data associations', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:task id="A">
        <bpmn:property id="Prop" />
        <bpmn:dataInputAssociation id="in1"><bpmn:sourceRef>Store</bpmn:sourceRef><bpmn:targetRef>Prop</bpmn:targetRef></bpmn:dataInputAssociation>
        <bpmn:dataOutputAssociation id="out1"><bpmn:targetRef>Doc</bpmn:targetRef></bpmn:dataOutputAssociation>
        <bpmn:dataOutputAssociation id="out2"><bpmn:targetRef>Plain</bpmn:targetRef></bpmn:dataOutputAssociation>
      </bpmn:task>
      <bpmn:dataStoreReference id="Store" name="Record">${mappings({ id: 'm1', resourceType: 'Condition', role: 'output' })}</bpmn:dataStoreReference>
      <bpmn:dataObjectReference id="Doc" name="Report" dataObjectRef="DO1">${mappings({ id: 'm1', resourceType: 'DocumentReference', label: 'The report' })}</bpmn:dataObjectReference>
      <bpmn:dataObjectReference id="Plain" dataObjectRef="DO1" />
      <bpmn:dataObjectReference id="Lonely" dataObjectRef="DO1">${mappings({ id: 'm1', resourceType: 'Media' })}</bpmn:dataObjectReference>
      <bpmn:dataObject id="DO1" />`));
    const action = plan.action[0];
    const title = direction => `http://hl7.org/fhir/5.0/StructureDefinition/extension-PlanDefinition.action.${direction}.title`;
    expect(action.input).toEqual([{
      extension: [
        { url: EXPORT_EXTENSION_URLS.elementId, valueString: 'Store' },
        { url: title('input'), valueString: 'Record' }
      ],
      type: 'Condition'
    }]);
    expect(action.output).toEqual([{
      extension: [
        { url: EXPORT_EXTENSION_URLS.elementId, valueString: 'Doc' },
        { url: title('output'), valueString: 'The report' }
      ],
      type: 'DocumentReference'
    }]);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['data-mapping-not-connected', 'Lonely']]);
  });

  it('exports mapped lanes as participants in R4 and reports the others', async () => {
    const lanes = processXml(`
      <bpmn:laneSet id="LS">
        <bpmn:lane id="L1" name="Nurse">${mappings([{ id: 'm1', resourceType: 'Practitioner' }, { id: 'm2', resourceType: 'Organization' }])}<bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane>
        <bpmn:lane id="L2" name="Office"><bpmn:flowNodeRef>B</bpmn:flowNodeRef></bpmn:lane>
      </bpmn:laneSet>
      <bpmn:task id="A" /><bpmn:task id="B" />`);
    const r4 = await run(lanes);
    expect(findAction(r4.plan, 'A').participant).toEqual([{ type: 'practitioner', role: { text: 'Nurse' } }]);
    expect(findAction(r4.plan, 'B').participant).toBeUndefined();
    expect(r4.plan.actor).toBeUndefined();
    expect(r4.warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['mapping-not-exported', 'L1'],
      ['lane-not-exported', 'L2']
    ]);

    const r5 = await run(lanes, { fhirVersion: '5.0.0' });
    expect(r5.plan.actor).toEqual([
      { id: 'L1', title: 'Nurse', option: [{ type: 'practitioner', role: { text: 'Nurse' } }, { type: 'organization', role: { text: 'Nurse' } }] },
      { id: 'L2', title: 'Office', option: [{ role: { text: 'Office' } }] }
    ]);
    expect(findAction(r5.plan, 'A').participant).toEqual([{ actorId: 'L1' }]);
    expect(findAction(r5.plan, 'B').participant).toEqual([{ actorId: 'L2' }]);
    expect(codes(r5.warnings)).toEqual(['experimental-fhir-release']);
  });

  it('names a lane without name and id by its derived id in R5', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:laneSet>
        <bpmn:lane><bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane>
        <bpmn:lane id="L2" /><bpmn:lane name="Office" />
      </bpmn:laneSet>
      <bpmn:task id="A" />`), { fhirVersion: 'R5' });
    expect(plan.actor).toEqual([
      { id: 'Lane-1', option: [{ role: { text: 'Lane-1' } }] },
      { id: 'L2', option: [{ role: { text: 'L2' } }] },
      { id: 'Lane-2', title: 'Office', option: [{ role: { text: 'Office' } }] }
    ]);
    expect(plan.action[0].participant).toEqual([{ actorId: 'Lane-1' }]);
    expect(codes(warnings)).toEqual(['experimental-fhir-release', 'element-without-id', 'element-without-id']);
  });

  it('applies a PlanDefinition profile on the process and reports mappings it has no rule for', async () => {
    const { plan, warnings } = await run(processXml(`
      ${mappings([{ id: 'm1', resourceType: 'PlanDefinition', profile: 'https://example.invalid/fhir/StructureDefinition/pd' }, { id: 'm2', resourceType: 'Encounter' }])}
      <bpmn:task id="A" /><bpmn:task id="B" />
      <bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B">${mappings({ id: 'm1', resourceType: 'Task' })}</bpmn:sequenceFlow>
      <bpmn:boundaryEvent id="Bd" attachedToRef="A">${mappings({ id: 'm1', resourceType: 'AdverseEvent' })}</bpmn:boundaryEvent>
      <bpmn:task id="NoType">${mappings({ id: 'm1', profile: 'https://example.invalid/fhir/StructureDefinition/unknown' })}</bpmn:task>`));
    expect(plan.meta).toEqual({ profile: ['https://example.invalid/fhir/StructureDefinition/pd'] });
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['boundary-event-not-exported', 'Bd'],
      ['mapping-without-type', 'NoType'],
      ['mapping-not-exported', 'Process_1'],
      ['mapping-not-exported', 'F'],
      ['mapping-not-exported', 'Bd']
    ]);
  });

  it('keeps mapped start and end events as actions', async () => {
    const { plan } = await run(processXml(`
      <bpmn:startEvent id="S">${mappings({ id: 'm1', resourceType: 'Encounter' })}</bpmn:startEvent>
      <bpmn:task id="A" />
      <bpmn:sequenceFlow id="f" sourceRef="S" targetRef="A" />`));
    expect(plan.action.map(action => action.id)).toEqual(['S', 'A']);
    expect(plan.action[0].relatedAction).toEqual([{ actionId: 'A', relationship: 'before-start' }]);
    expect(plan.action[0].output).toEqual([{ type: 'Encounter' }]);
  });

  it('excludes generated comments', async () => {
    const { plan, warnings, bundle } = await run(processXml(`
      <bpmn:task id="A" name="A" />
      <bpmn:textAnnotation id="Note"><bpmn:extensionElements><fm:generatedComment /></bpmn:extensionElements><bpmn:text>FHIR: Observation</bpmn:text></bpmn:textAnnotation>
      <bpmn:association id="Assoc" sourceRef="A" targetRef="Note" />`));
    expect(warnings).toEqual([]);
    expect(plan.action).toHaveLength(1);
    expect(JSON.stringify(bundle)).not.toContain('FHIR: Observation');
  });

  it('keeps the first of two definitions, and writes and reports the second', async () => {
    const questionnaire = name => ({
      id: name, resourceType: 'Questionnaire', role: 'output',
      elements: [{ path: 'Questionnaire.url', value: `https://example.invalid/fhir/Questionnaire/${name}` }]
    });
    const { plan, warnings } = await run(task([questionnaire('a'), questionnaire('b')]));
    expect(plan.action[0].definitionCanonical).toBe('https://example.invalid/fhir/Questionnaire/a');
    expect(plan.action[0].output).toMatchObject([{ type: 'Questionnaire' }]);
    expect(codes(warnings)).toContain('multiple-definitions');
  });

  it('writes a decimal and a time as FHIRPath literals', async () => {
    const { resources, warnings } = await run(task({
      id: 'm1', resourceType: 'ServiceRequest', role: 'output',
      elements: [
        { path: 'ServiceRequest.quantityQuantity.value', value: '1.5', valueType: 'decimal' },
        { path: 'ServiceRequest.occurrenceTiming.repeat.timeOfDay', value: '08:30:00', valueType: 'time' }
      ]
    }));
    expect(resources[1].dynamicValue).toEqual([
      { path: 'quantityQuantity.value', expression: { language: 'text/fhirpath', expression: '1.5' } },
      { path: 'occurrenceTiming.repeat.timeOfDay', expression: { language: 'text/fhirpath', expression: '@T08:30:00' } }
    ]);
    expect(warnings).toEqual([]);
  });

  it('names the trigger of a conditional start event without a name after its condition', async () => {
    const { plan } = await run(processXml(`
      <bpmn:startEvent id="S"><bpmn:conditionalEventDefinition><bpmn:condition xsi:type="bpmn:tFormalExpression">Potassium above 5.5</bpmn:condition></bpmn:conditionalEventDefinition></bpmn:startEvent>
      <bpmn:task id="A" />
      <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="A" />`));
    expect(plan.action[0].trigger).toEqual([{ type: 'named-event', name: 'Potassium above 5.5' }]);
  });
});

describe('exportFhir – values of element mappings', () => {
  const CS = 'https://example.invalid/cs';
  /** The first output requirement of a task mapped to a type, with what else the tests look at. */
  async function runElements(resourceType, elements, fhirVersion = 'R4') {
    const { plan, resources, warnings } = await run(processXml(
      `<bpmn:task id="T">${mappings({ id: 'm1', resourceType, role: 'output', elements })}</bpmn:task>`
    ), { fhirVersion });
    const [output] = plan.action[0].output || [];
    return {
      requirement: output?.requirement || output,
      definition: resources.find(resource => resource.resourceType === 'ActivityDefinition'),
      warnings: warnings.filter(({ code }) => code !== 'experimental-fhir-release')
    };
  }

  it('takes the data type of a value from the core package when the mapping states none', async () => {
    const { requirement, warnings } = await runElements('Observation', [
      { path: 'Observation.status', value: 'final' },
      { path: 'Observation.issued', value: '2024-01-01T08:00:00Z' },
      { path: 'Observation.component.code.coding.code', value: 'x' },
      { path: 'Observation.code.text', value: 'free text' }
    ]);
    expect(requirement).toEqual({
      type: 'Observation',
      mustSupport: ['code.text'],
      codeFilter: [
        { path: 'status', code: [{ code: 'final' }] },
        { path: 'component.code.coding.code', code: [{ code: 'x' }] }
      ],
      dateFilter: [{ path: 'issued', valueDateTime: '2024-01-01T08:00:00Z' }]
    });
    expect(warnings).toEqual([expect.objectContaining({
      code: 'element-value-not-exported', message: expect.stringContaining('Observation.code.text (type string)')
    })]);
  });

  it('reports a value whose element has a choice of types when the mapping does not choose', async () => {
    const elements = [{ path: 'Observation.effective', value: '2024' }];
    const { requirement, warnings } = await runElements('Observation', elements);
    expect(requirement.codeFilter).toEqual([{ path: 'effective', code: [{ code: '2024' }] }]);
    expect(warnings).toEqual([expect.objectContaining({
      code: 'value-type-ambiguous', elementId: 'T', message: expect.stringContaining('dateTime, Period, Timing, instant')
    })]);

    for (const statement of [
      { path: 'Observation.effective', value: '2024', valueType: 'dateTime' },
      { path: 'Observation.effective.ofType(dateTime)', value: '2024' }
    ]) {
      const chosen = await runElements('Observation', [statement]);
      expect(chosen.requirement).toEqual({ type: 'Observation', dateFilter: [{ path: 'effective', valueDateTime: '2024' }] });
      expect(chosen.warnings).toEqual([]);
    }
    // it does not matter without a value, or when the code system says that the value is a code
    const { requirement: coded, warnings: none } = await runElements('Observation', [
      { path: 'Observation.effective' },
      { path: 'Observation.value', system: CS, value: 'pos' }
    ]);
    expect(coded).toMatchObject({ mustSupport: ['effective'], codeFilter: [{ path: 'value', code: [{ system: CS, code: 'pos' }] }] });
    expect(none).toEqual([]);
  });

  it('writes code system, version and code of a coded value', async () => {
    const { requirement, warnings } = await runElements('Observation', [
      { path: 'Observation.code', system: CS, value: 'a' },
      { path: 'Observation.method', system: `${CS}|2.1`, value: 'b' },
      { path: 'Observation.status', system: 'http://hl7.org/fhir/observation-status', value: 'final' },
      // the FHIR token syntax in the value itself
      { path: 'Observation.category', value: `${CS}|c` },
      { path: 'Observation.bodySite', value: `${CS}|2.1|d` },
      { path: 'Observation.interpretation', value: `${CS}|` },
      { path: 'Observation.meta.tag', value: 'plain' }
    ]);
    expect(requirement.codeFilter).toEqual([
      { path: 'code', code: [{ system: CS, code: 'a' }] },
      { path: 'method', code: [{ system: CS, version: '2.1', code: 'b' }] },
      { path: 'status', code: [{ system: 'http://hl7.org/fhir/observation-status', code: 'final' }] },
      { path: 'category', code: [{ system: CS, code: 'c' }] },
      { path: 'bodySite', code: [{ system: CS, version: '2.1', code: 'd' }] },
      { path: 'interpretation', code: [{ code: `${CS}|` }] },
      { path: 'meta.tag', code: [{ code: 'plain' }] }
    ]);
    expect(warnings).toEqual([]);
  });

  it('exports a value as a code when no package knows the element', async () => {
    const { requirement, warnings } = await runElements('Observation', [{ path: 'Observation.nope', value: 'x' }]);
    expect(requirement.codeFilter).toEqual([{ path: 'nope', code: [{ code: 'x' }] }]);
    expect(warnings).toEqual([]);
  });

  it('gives an ActivityDefinition the code of its type and reports a code system it cannot keep', async () => {
    const { definition, warnings } = await runElements('ServiceRequest', [
      { path: 'ServiceRequest.code', system: `${CS}|1`, value: 'lab' },
      { path: 'ServiceRequest.priority', system: 'http://hl7.org/fhir/request-priority', value: 'urgent' },
      { path: 'ServiceRequest.occurrence', value: '2024-01-01', valueType: 'dateTime' },
      { path: 'ServiceRequest.asNeeded', system: CS, value: 'pain' },
      { path: 'ServiceRequest.category', system: CS, value: 'x' }
    ]);
    expect(definition.code).toEqual({ coding: [{ system: CS, version: '1', code: 'lab' }] });
    expect(definition.dynamicValue).toEqual([
      { path: 'priority', expression: { language: 'text/fhirpath', expression: "'urgent'" } },
      { path: 'occurrence', expression: { language: 'text/fhirpath', expression: '@2024-01-01' } }
    ]);
    expect(warnings.map(({ code, message }) => [code, /of (\S+) \((.+?)\)/.exec(message).slice(1)])).toEqual([
      ['element-value-not-exported', ['ServiceRequest.asNeeded', `code system ${CS}`]],
      ['element-value-not-exported', ['ServiceRequest.category', `type CodeableConcept, code system ${CS}`]]
    ]);
    const token = await runElements('ServiceRequest', [{ path: 'ServiceRequest.code', value: `${CS}|lab` }]);
    expect(token.definition.code).toEqual({ coding: [{ system: CS, code: 'lab' }] });
  });

  it('finds the code of a CodeableReference, which R5 uses in place of a CodeableConcept', async () => {
    const order = await runElements('ServiceRequest', [{ path: 'ServiceRequest.code', value: `${CS}|lab` }], 'R5');
    expect(order.definition.code).toEqual({ coding: [{ system: CS, code: 'lab' }] });
    expect(order.warnings).toEqual([]);

    const given = await runElements('MedicationAdministration', [
      { path: 'MedicationAdministration.medication', system: CS, value: 'drug' }
    ], 'R5');
    expect(given.requirement.codeFilter).toEqual([{ path: 'medication.concept', code: [{ system: CS, code: 'drug' }] }]);
    expect(given.warnings).toEqual([]);
  });

  it.each(['R4', 'R4B', 'R5'])('writes only paths FHIR %s allows', async fhirVersion => {
    // DataRequirement: "SHALL consist only of identifiers, constant indexers, and .resolve()"; a code
    // filter "must resolve to an element of type code, Coding, or CodeableConcept".
    // ActivityDefinition.dynamicValue.path allows some functions as well; the export needs none.
    const { getType } = readReleaseFacts(fhirVersion);
    const elements = type => [
      { path: `${type}.status`, value: 'x' },
      { path: `${type}.code`, system: CS, value: 'x' },
      { path: `${type}.reasonCode`, system: CS, value: 'x' },
      { path: `${type}.reason`, system: CS, value: 'x' },
      { path: `${type}.identifier.type.coding.code`, value: 'x' },
      { path: `${type}.value`, system: CS, value: 'x', valueType: 'CodeableConcept' },
      { path: `${type}.value.ofType(CodeableConcept).coding`, system: CS, value: 'x' },
      { path: `${type}.value[x].ofType(Quantity).code`, value: 'mg' },
      { path: `${type}.occurrence`, value: '2024', valueType: 'dateTime' },
      { path: `${type}.occurrence[x]` }
    ].filter(({ path }) => getElementTypes(getType, path).length);

    const filters = [];
    for (const type of ['Observation', 'Condition', 'Procedure']) {
      const { requirement } = await runElements(type, elements(type), fhirVersion);
      const { codeFilter = [], dateFilter = [], mustSupport = [] } = requirement;
      for (const path of [...codeFilter, ...dateFilter].map(({ path }) => path).concat(mustSupport)) {
        expect(path).toMatch(/^[a-zA-Z]+(\.[a-zA-Z]+)*$/);
      }
      filters.push(...codeFilter.map(({ path }) => [path, getElementTypes(getType, `${type}.${path}`)]));
    }
    expect(filters.length).toBeGreaterThan(5);
    for (const [path, types] of filters.filter(([path]) => !path.startsWith('value'))) {
      expect(['code', 'Coding', 'CodeableConcept'], path).toContain(types[0]);
    }
    expect(filters.map(([path]) => path)).toEqual(expect.arrayContaining(['value', 'value.coding', 'value.code']));

    const { definition } = await runElements('ServiceRequest', [
      { path: 'ServiceRequest.occurrence[x]', value: '2024', valueType: 'dateTime' },
      { path: 'ServiceRequest.quantity.ofType(Quantity).unit', value: 'mg' }
    ], fhirVersion);
    expect(definition.dynamicValue.map(({ path }) => path)).toEqual(['occurrence', 'quantity.unit']);
  });
});

describe('exportFhir – workflow pattern lookup', () => {
  const PROFILE = 'https://example.invalid/fhir/StructureDefinition/sr';
  const body = processXml(`<bpmn:task id="T">${mappings([
    { id: 'm1', resourceType: 'Observation', role: 'output' }, { id: 'm2', profile: PROFILE, role: 'output' }
  ])}</bpmn:task>`);
  /** The real release facts with a `get` of the test. */
  const withGet = get => ({ get, getReleaseFacts: catalog.getReleaseFacts });

  it('takes the pattern from the core package, and type and pattern of a profile from the catalog', async () => {
    const asked = [];
    const { plan, resources, warnings } = await run(body, {
      catalog: withGet(async (url, options) => {
        asked.push([url, options]);
        return url === PROFILE ? { type: 'ServiceRequest', workflowPattern: 'request' } : undefined;
      })
    });
    expect(asked).toEqual([[PROFILE, { fhirVersions: ['4.0.1'] }]]);
    expect(plan.action[0].output).toEqual([{ type: 'Observation' }]);
    expect(resources[1]).toMatchObject({ kind: 'ServiceRequest', profile: PROFILE });
    expect(warnings).toEqual([]);
  });

  it('prefers the pattern a profile states to that of its type, but not that of a profile of another type', async () => {
    const mapped = type => processXml(`<bpmn:task id="T">${mappings(
      { id: 'm1', resourceType: type, profile: PROFILE, role: 'output' }
    )}</bpmn:task>`);
    const options = { catalog: withGet(async () => ({ type: 'Basic', workflowPattern: 'request' })) };
    expect((await run(mapped('Basic'), options)).resources[1]?.resourceType).toBe('ActivityDefinition');
    expect((await run(mapped('Patient'), options)).resources).toHaveLength(1);
  });

  it('treats a pattern the export has no rule for as none', async () => {
    const { plan, resources } = await run(body, {
      catalog: withGet(async () => ({ type: 'ServiceRequest', workflowPattern: 'synthetic-pattern' }))
    });
    expect(resources).toHaveLength(1);
    expect(plan.action[0].output.map(output => output.type)).toEqual(['Observation', 'ServiceRequest']);
  });

  it('prefers getWorkflowPattern and falls through on undefined', async () => {
    const { plan, resources, warnings } = await run(body, {
      getWorkflowPattern: async type => (type === 'Observation' ? 'request' : undefined),
      catalog: withGet(async () => ({ type: 'ServiceRequest', workflowPattern: null }))
    });
    expect(resources[1].title).toBeUndefined();
    expect(resources[1].kind).toBeUndefined();
    expect(plan.action[0].output.map(output => output.type)).toEqual(['ServiceRequest']);
    expect(codes(warnings)).toEqual(['activity-kind-not-allowed']);
  });

  it('asks getWorkflowPattern for every mapping, also when type and profile are the same', async () => {
    const asked = [];
    const { plan, resources } = await run(processXml(`
      <bpmn:task id="A" name="A">${mappings(
        [{ id: 'm1', resourceType: 'Task' }, { id: 'm2', resourceType: 'Task', role: 'output' }]
      )}</bpmn:task>`), {
      getWorkflowPattern: (type, mapping) => {
        asked.push(mapping.id);
        return mapping.id === 'm1' ? 'request' : 'event';
      }
    });
    expect(asked).toEqual(['m1', 'm2']);
    expect(resources.filter(resource => resource.resourceType === 'ActivityDefinition')).toHaveLength(1);
    expect(plan.action[0].output).toEqual([{ type: 'Task' }]);
  });

  it('goes on with what the mapping states when the catalog cannot look up a profile', async () => {
    const { plan, warnings } = await run(body, { catalog: withGet(async () => { throw new Error('offline'); }) });
    expect(plan.action[0].output).toEqual([{ type: 'Observation' }]);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['catalog-lookup-failed', 'T'],
      ['mapping-without-type', 'T']
    ]);
    expect(warnings[0].message).toContain('offline');
  });
});

describe('exportFhir – core package of the release', () => {
  const missing = { name: 'FhirPackageError', kind: 'missing-package', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0' };

  it('names the package that is missing when there is no catalog or it cannot serve the export', async () => {
    const definitions = await parse(bpmn(linear));
    for (const unusable of [undefined, { get: async () => undefined }]) {
      for (const run of [exportFhir, exportFhirXml]) {
        await expect(run(definitions, { catalog: unusable, fhirVersion: 'R5' })).rejects.toMatchObject(missing);
      }
    }
    await expect(exportFhir(definitions)).rejects.toMatchObject({
      kind: 'missing-package', packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1'
    });
    await expect(exportFhir(definitions)).rejects.toThrow(/options\.catalog/);
  });

  it('names the package that is missing when the catalog does not hold it', async () => {
    const empty = createFhirCatalog({ config: { fhirVersion: 'R5' }, fetch: noNetwork, autoLoad: false });
    await expect(exportFhir(await parse(bpmn(linear)), { catalog: empty })).rejects.toMatchObject(missing);
  });

  it('waits for a core package that is loading', async () => {
    let deliver;
    const loading = createFhirCatalog({
      fetch: noNetwork,
      indexes: [{
        name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1',
        load: () => new Promise(resolve => { deliver = () => resolve(readCoreIndex('R4')); })
      }]
    });
    const pending = exportFhir(await parse(bpmn(linear)), { catalog: loading });
    await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    deliver();
    expect((await pending).resources).toHaveLength(1);
  });

  it('refuses to guess what a core package does not state', async () => {
    const facts = readReleaseFacts('R4');
    const incomplete = {
      get: async () => undefined,
      getReleaseFacts: async () => ({
        ...facts, getElement: path => (path === 'ActivityDefinition.kind' ? undefined : facts.getElement(path))
      })
    };
    const failure = exportFhir(await parse(bpmn(linear)), { catalog: incomplete });
    await expect(failure).rejects.toMatchObject({ kind: 'format', packageName: 'hl7.fhir.r4.core' });
    await expect(failure).rejects.toThrow(/ActivityDefinition\.kind/);
  });
});

describe('exportFhir – mappings for several FHIR versions', () => {
  const task = data => processXml(`<bpmn:task id="T">${mappings(data)}</bpmn:task>`);
  const map = (id, resourceType, fhirVersion, role = 'output') => ({ id, resourceType, fhirVersion, role });
  /** Codes and mapping ids of the warnings, without the note about R5. */
  const notes = warnings => warnings.filter(({ code }) => code !== 'experimental-fhir-release')
    .map(({ code, message }) => `${code} ${/Mapping (\S+)/.exec(message)[1]}`);
  const types = (plan, slot = 'output') => (plan.action[0][slot] || []).map(entry => (entry.requirement || entry).type);

  it('writes the mapping of the release and says nothing about its counterparts', async () => {
    const body = task([map('r4', 'Observation', '4.0.1'), map('r4b', 'Observation', '4.3.0'), map('r5', 'Observation', '5.0.0')]);
    for (const fhirVersion of ['R4', 'R4B', 'R5']) {
      const { plan, warnings } = await run(body, { fhirVersion });
      expect(types(plan), fhirVersion).toEqual(['Observation']);
      expect(notes(warnings), fhirVersion).toEqual([]);
    }
  });

  it('takes the profile of the release written', async () => {
    const profile = version => `https://example.invalid/fhir/StructureDefinition/obs-${version}`;
    const body = task(['4.0.1', '5.0.0'].map(version =>
      ({ ...map(`m-${version}`, 'Observation', version), profile: profile(version) })));
    expect((await run(body, { fhirVersion: 'R4' })).plan.action[0].output[0].profile).toEqual([profile('4.0.1')]);
    expect((await run(body, { fhirVersion: 'R5' })).plan.action[0].output[0].requirement.profile).toEqual([profile('5.0.0')]);
  });

  it('reports a mapping of another release without counterpart when the element has one for the release', async () => {
    const { plan, warnings } = await run(task([
      map('r4', 'Observation', '4.0.1'), map('r5', 'Observation', '5.0.0', 'input'), map('r5b', 'Procedure', 'R5')
    ]));
    expect(types(plan)).toEqual(['Observation']);
    expect(types(plan, 'input')).toEqual([]);
    expect(notes(warnings)).toEqual(['other-version-not-exported r5', 'other-version-not-exported r5b']);
    expect(warnings[1]).toMatchObject({ elementId: 'T', message: expect.stringContaining('(Procedure, FHIR R5)') });
  });

  it('counts a mapping without fhirVersion as one for the release, and one without role as output', async () => {
    const { plan, warnings } = await run(task([map('any', 'Observation', '', ''), map('r5', 'Observation', '5.0.0')]));
    expect(types(plan)).toEqual(['Observation']);
    expect(notes(warnings)).toEqual(['role-defaulted any']);
  });

  it('exports mappings of other releases when there are no others, each target once', async () => {
    const { plan, warnings } = await run(task([
      map('r4b', 'Observation', '4.3.0'), map('r5', 'Observation', '5.0.0'), map('r5b', 'Procedure', '5.0.0')
    ]));
    expect(types(plan)).toEqual(['Observation', 'Procedure']);
    expect(notes(warnings)).toEqual(['fhir-version-mismatch r4b', 'fhir-version-mismatch r5b']);
  });

  it('keeps two mappings of one release with the same type and role', async () => {
    const two = version => task([map('a', 'Observation', version), map('b', 'Observation', version)]);
    expect(types((await run(two('4.0.1'))).plan)).toEqual(['Observation', 'Observation']);
    expect(types((await run(two('5.0.0'))).plan)).toEqual(['Observation', 'Observation']);
  });

  it('leaves out a type of another release that the release does not define', async () => {
    const { plan, resources, warnings } = await run(task(map('r5', 'Transport', '5.0.0')));
    expect(resources).toHaveLength(1);
    expect(plan.action[0].output).toBeUndefined();
    expect(notes(warnings)).toEqual(['type-not-in-release r5']);
    expect(warnings[0].message).toContain('the core package of FHIR R4 does not define the type Transport');
    expect((await run(task(map('r5', 'Transport', '5.0.0')), { fhirVersion: 'R5' })).resources[1].kind).toBe('Transport');
  });

  it('keeps a mapping for the release whose type it does not define, and says so', async () => {
    for (const version of ['4.0.1', '']) {
      const { plan, warnings } = await run(task([map('own', 'Transport', version), map('r5', 'Transport', '5.0.0')]));
      expect(types(plan)).toEqual(['Transport']); // a plain requirement: nobody states a pattern
      expect(codes(warnings)).toEqual(['type-not-in-core-package']);
      expect(warnings[0]).toMatchObject({ elementId: 'T', message: expect.stringContaining('no other loaded package does either') });
    }
  });

  it('reports a second mapping of other releases that says something else', async () => {
    const observation = (id, version, data) => ({ ...map(id, 'Observation', version), profile: 'https://example.invalid/a', ...data });
    const reported = async second => {
      const { plan, warnings } = await run(task([observation('a', '4.0.1'), second]), { fhirVersion: 'R4B' });
      expect(plan.action[0].output).toEqual([{ type: 'Observation', profile: ['https://example.invalid/a'] }]);
      return notes(warnings);
    };
    expect(await reported(observation('b', '5.0.0'))).toEqual(['fhir-version-mismatch a']);
    for (const difference of [
      { profile: 'https://example.invalid/b' },
      { elements: [{ path: 'Observation.status', value: 'final' }] },
      { extensions: [{ url: 'https://example.invalid/x' }] }
    ]) {
      expect(await reported(observation('b', '5.0.0', difference))).toEqual(['other-version-not-exported b', 'fhir-version-mismatch a']);
    }
  });

  it('compares the roles of activities and events only', async () => {
    const both = [map('r4', 'Observation', '4.0.1', 'input'), map('r5', 'Observation', '5.0.0', '')];
    const gateway = `<bpmn:exclusiveGateway id="G">${mappings(both)}</bpmn:exclusiveGateway><bpmn:task id="A" /><bpmn:sequenceFlow id="f" sourceRef="G" targetRef="A" />`;
    expect(notes((await run(processXml(gateway))).warnings)).toEqual([]);
    expect(notes((await run(task(both))).warnings)).toEqual(['other-version-not-exported r5']);
  });

  it('does not keep a start event as an action for a mapping it leaves out', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:startEvent id="S">${mappings(map('r5', 'Transport', '5.0.0'))}</bpmn:startEvent><bpmn:task id="A" />
      <bpmn:sequenceFlow id="f" sourceRef="S" targetRef="A" />`));
    expect(plan.action.map(action => action.id)).toEqual(['A']);
    expect(notes(warnings)).toEqual(['type-not-in-release r5']);
  });

  it('finds the type of a profile of another release in that release', async () => {
    const url = 'http://hl7.org/fhir/StructureDefinition/synthetic';
    const asked = [];
    const { plan, warnings } = await run(
      task({ id: 'p', profile: url, fhirVersion: 'R5', role: 'output' }),
      {
        catalog: {
          getReleaseFacts: catalog.getReleaseFacts,
          get: async (_, { fhirVersions }) => {
            asked.push(...fhirVersions);
            return fhirVersions[0] === '5.0.0' ? { type: 'Observation', workflowPattern: 'event' } : undefined;
          }
        }
      }
    );
    expect(asked).toEqual(['4.0.1', '5.0.0']);
    expect(plan.action[0].output).toEqual([{ type: 'Observation', profile: [url] }]);
    expect(notes(warnings)).toEqual(['fhir-version-mismatch p']);
  });

  it('applies the same choice to lanes, data objects and the process', async () => {
    const body = versions => processXml(`
      ${mappings(versions.map((version, i) =>
        ({ ...map(`p${i}`, 'PlanDefinition', version, ''), profile: `https://example.invalid/pd-${version}` })))}
      <bpmn:laneSet id="LS"><bpmn:lane id="L" name="Nurse">${mappings(versions.map((version, i) =>
        map(`l${i}`, 'Practitioner', version, '')))}<bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
      <bpmn:task id="A"><bpmn:property id="In" />
        <bpmn:dataInputAssociation id="DI"><bpmn:sourceRef>D</bpmn:sourceRef><bpmn:targetRef>In</bpmn:targetRef></bpmn:dataInputAssociation>
      </bpmn:task>
      <bpmn:dataObject id="DO" />
      <bpmn:dataObjectReference id="D" dataObjectRef="DO">${mappings(versions.map((version, i) => map(`d${i}`, 'Observation', version, '')))}</bpmn:dataObjectReference>`);

    const both = await run(body(['4.0.1', '5.0.0']));
    expect(both.plan.meta.profile).toEqual(['https://example.invalid/pd-4.0.1']);
    expect(both.plan.action[0].participant).toEqual([{ type: 'practitioner', role: { text: 'Nurse' } }]);
    expect(types(both.plan, 'input')).toEqual(['Observation']);
    expect(both.warnings).toEqual([]);

    const other = await run(body(['5.0.0']));
    expect(other.plan.action[0].participant).toEqual([{ type: 'practitioner', role: { text: 'Nurse' } }]);
    expect(notes(other.warnings).sort()).toEqual(['fhir-version-mismatch d0', 'fhir-version-mismatch l0', 'fhir-version-mismatch p0']);
  });
});

describe('exportFhir – FHIR versions', () => {
  const body = processXml(`
    <bpmn:task id="A" name="A">${mappings({ id: 'm1', resourceType: 'Observation', fhirVersion: '5.0.0', label: 'Obs', role: 'output' })}</bpmn:task>
    <bpmn:task id="B" />
    <bpmn:sequenceFlow id="f" sourceRef="A" targetRef="B" />`);

  it('writes the default version of the catalog, whatever the mappings say, when no version is given', async () => {
    const r4 = await run(body);
    expect(r4.fhirVersion).toBe('4.0.1');
    expect(codes(r4.warnings)).toEqual(['fhir-version-mismatch']);

    const r5 = await run(body, { catalog: createFixtureCatalog({ config: { fhirVersions: ['R5', 'R4'] } }) });
    expect(r5.fhirVersion).toBe('5.0.0');
    expect(codes(r5.warnings)).toEqual(['experimental-fhir-release']);
  });

  it('accepts every spelling of a release', async () => {
    for (const [spelling, version] of [['R4', '4.0.1'], ['4.0', '4.0.1'], ['r4b', '4.3.0'], ['4.3', '4.3.0'], ['5.0.0-ballot', '5.0.0']]) {
      expect((await run(body, { fhirVersion: spelling })).fhirVersion, spelling).toBe(version);
    }
  });

  it('writes the R5 shapes: targetId, linkId and wrapped requirements', async () => {
    const { plan } = await run(body, { fhirVersion: 'R5' });
    const action = plan.action[0];
    expect(action.linkId).toBe('A');
    expect(action.extension).toEqual([{ url: EXPORT_EXTENSION_URLS.elementType, valueCode: 'bpmn:Task' }]);
    expect(action.relatedAction).toEqual([{ targetId: 'B', relationship: 'before-start' }]);
    expect(action.output).toEqual([{ title: 'Obs', requirement: { type: 'Observation' } }]);
  });

  it('writes the R4 shapes for R4 and R4B and reports mappings of another version', async () => {
    for (const version of ['4.0.1', '4.3.0']) {
      const { plan, warnings, fhirVersion } = await run(body, { fhirVersion: version });
      expect(fhirVersion).toBe(version);
      expect(plan.action[0].relatedAction).toEqual([{ actionId: 'B', relationship: 'before-start' }]);
      expect(plan.action[0].linkId).toBeUndefined();
      expect(plan.action[0].output[0].type).toBe('Observation');
      expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['fhir-version-mismatch', 'A']]);
    }
  });

  it('writes any expression language as code in R5', async () => {
    const { plan } = await run(processXml(`
      <bpmn:exclusiveGateway id="G" /><bpmn:task id="A" /><bpmn:task id="B" />
      <bpmn:sequenceFlow id="f1" name="a" sourceRef="G" targetRef="A" />
      <bpmn:sequenceFlow id="f2" sourceRef="G" targetRef="B">
        <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" language="text/fhirpath">true</bpmn:conditionExpression>
      </bpmn:sequenceFlow>`), { fhirVersion: 'R5' });
    expect(plan.action[0].action[0].condition[0].expression).toEqual({ language: 'text/plain', expression: 'a' });
    expect(plan.action[0].action[1].condition[0].expression).toEqual({ language: 'text/fhirpath', expression: 'true' });
  });

  it('writes a media type the release lists as code, any other as extension', async () => {
    const flow = language => processXml(`<bpmn:task id="A" /><bpmn:task id="B" />
      <bpmn:sequenceFlow id="f" sourceRef="A" targetRef="B">
        <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" language="${language}">x</bpmn:conditionExpression>
      </bpmn:sequenceFlow>`);
    const expressionIn = async (language, fhirVersion) =>
      findAction((await run(flow(language), { fhirVersion })).plan, 'B').condition[0].expression;
    for (const release of ['R4', 'R4B', 'R5']) {
      expect(await expressionIn('text/cql', release), release).toEqual({ language: 'text/cql', expression: 'x' });
    }
    // R4B added two codes to the list of R4
    expect(await expressionIn('text/cql-identifier', 'R4')).toEqual(plain('x', 'text/cql-identifier'));
    expect(await expressionIn('text/cql-identifier', 'R4B')).toEqual({ language: 'text/cql-identifier', expression: 'x' });
    expect(await expressionIn('text/plain', 'R4B')).toEqual(plain('x'));
  });

  it('writes one action.code in R5', async () => {
    const { plan, warnings } = await run(processXml(`<bpmn:task id="A"><bpmn:extensionElements><mt:annotations>
      <mt:annotation id="a1" text="one"><mt:coding system="https://example.invalid/cs" code="1" /></mt:annotation>
      <mt:annotation id="a2" text="two"><mt:coding system="https://example.invalid/cs" code="2" /></mt:annotation>
    </mt:annotations></bpmn:extensionElements></bpmn:task>`), { fhirVersion: 'R5', includeTerminology: true });
    expect(plan.action[0].code).toEqual({ coding: [{ system: 'https://example.invalid/cs', code: '1' }], text: 'one' });
    expect(codes(warnings)).toEqual(['experimental-fhir-release', 'terminology-annotation-not-exported']);
  });
});

describe('exportFhirXml and exportFhirXmlFromBpmnXml', () => {
  it('serialises the bundle', async () => {
    const definitions = await parse(bpmn(linear));
    const { xml, warnings, fhirVersion } = await exportFhirXml(definitions, { catalog });
    expect(fhirVersion).toBe('4.0.1');
    expect(warnings).toEqual([]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<Bundle xmlns="http://hl7.org/fhir">\n')).toBe(true);
    expect(xml).toContain('<action id="Task-A">');
    expect(xml).toContain('<actionId value="Task-B"/>');
  });

  it('parses BPMN XML with an injected moddle and passes parse warnings on', async () => {
    const moddle = createModdle();
    const direct = await exportFhirXml(await parse(bpmn(linear)), { catalog });
    const fromXml = await exportFhirXmlFromBpmnXml(bpmn(linear), { moddle, catalog });
    expect(fromXml.xml).toBe(direct.xml);

    const withUnknown = await exportFhirXmlFromBpmnXml(
      bpmn(processXml('<bpmn:task id="A" /><bpmn:sequenceFlow id="f" sourceRef="A" targetRef="Nowhere" />')),
      { moddle, catalog }
    );
    expect(codes(withUnknown.warnings)).toEqual(['bpmn-parse-warning', 'dangling-sequence-flow']);
  });

  it('requires a moddle', async () => {
    await expect(exportFhirXmlFromBpmnXml(bpmn(linear))).rejects.toThrow(/options\.moddle/);
    await expect(exportFhirXmlFromBpmnXml(bpmn(linear), {})).rejects.toThrow(TypeError);
  });
});

describe('exportFhir – review regressions', () => {
  const order = plan => plan.action.map(action => action.id);
  const shape = action => [action.id, (action.action || []).map(child => child.id)];

  it.each([
    ['flow order', ['Start', 'Do', 'G', 'Done', 'Rework', 'End']],
    ['rework task first', ['Rework', 'G', 'Done', 'End', 'Do', 'Start']],
    ['reversed', ['End', 'Rework', 'Done', 'G', 'Do', 'Start']]
  ])('finds the flow that closes a loop from the start event, not from the element order (%s)', async (_, sequence) => {
    const elements = {
      Start: '<bpmn:startEvent id="Start" />',
      Do: '<bpmn:task id="Do" />',
      G: '<bpmn:exclusiveGateway id="G" />',
      Done: '<bpmn:task id="Done" />',
      Rework: '<bpmn:task id="Rework" />',
      End: '<bpmn:endEvent id="End" />'
    };
    const { plan, warnings } = await run(processXml(`
      ${sequence.map(id => elements[id]).join('')}
      <bpmn:sequenceFlow id="f1" sourceRef="Start" targetRef="Do" />
      <bpmn:sequenceFlow id="f2" sourceRef="Do" targetRef="G" />
      <bpmn:sequenceFlow id="f3" name="yes" sourceRef="G" targetRef="Done" />
      <bpmn:sequenceFlow id="f4" name="no" sourceRef="G" targetRef="Rework" />
      <bpmn:sequenceFlow id="f5" sourceRef="Rework" targetRef="Do" />
      <bpmn:sequenceFlow id="f6" sourceRef="Done" targetRef="End" />`));
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['loop-not-exported', 'f5']]);
    expect(plan.action.map(shape)).toEqual([['Do', []], ['G', ['Done', 'Rework']]]);
    expect(findAction(plan, 'Do').relatedAction).toEqual([{ actionId: 'G', relationship: 'before-start' }]);
    expect(findAction(plan, 'Rework').relatedAction).toBeUndefined();
  });

  it('keeps the first activity before the gateway of a loop when the gateway is declared first', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:exclusiveGateway id="G" /><bpmn:task id="B" /><bpmn:task id="A" /><bpmn:startEvent id="S" />
      <bpmn:sequenceFlow id="f1" sourceRef="S" targetRef="A" />
      <bpmn:sequenceFlow id="f2" sourceRef="A" targetRef="G" />
      <bpmn:sequenceFlow id="f3" name="ok" sourceRef="G" targetRef="B" />
      <bpmn:sequenceFlow id="f4" name="again" sourceRef="G" targetRef="A" />`));
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['loop-not-exported', 'f4']]);
    expect(order(plan)).toEqual(['A', 'G']);
    expect(findAction(plan, 'A').relatedAction).toEqual([{ actionId: 'G', relationship: 'before-start' }]);
  });

  it('carries the trigger of a boundary event to its handler and reports the handler path', async () => {
    const { plan, resources, warnings } = await run(processXml(`
      <bpmn:startEvent id="S" /><bpmn:task id="A" /><bpmn:task id="B" /><bpmn:endEvent id="E" />
      <bpmn:boundaryEvent id="BE" attachedToRef="A">
        <bpmn:timerEventDefinition><bpmn:timeDuration>PT1H</bpmn:timeDuration></bpmn:timerEventDefinition>
      </bpmn:boundaryEvent>
      <bpmn:task id="H">${mappings({ id: 'm1', resourceType: 'ServiceRequest', role: 'output' })}</bpmn:task>
      <bpmn:task id="H2" />
      <bpmn:sequenceFlow id="f1" sourceRef="S" targetRef="A" />
      <bpmn:sequenceFlow id="f2" sourceRef="A" targetRef="B" />
      <bpmn:sequenceFlow id="f3" sourceRef="B" targetRef="E" />
      <bpmn:sequenceFlow id="f4" sourceRef="BE" targetRef="H" />
      <bpmn:sequenceFlow id="f5" sourceRef="H" targetRef="H2" />
      <bpmn:sequenceFlow id="f6" sourceRef="H2" targetRef="B" />`));
    expect(findAction(plan, 'H').trigger).toEqual([{ type: 'periodic', timingTiming: { code: { text: 'PT1H' } } }]);
    expect(findAction(plan, 'H2').trigger).toBeUndefined();
    expect(findAction(plan, 'B').trigger).toBeUndefined();
    expect(resources.filter(resource => resource.resourceType === 'ActivityDefinition')).toHaveLength(1);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['boundary-event-not-exported', 'BE'],
      ['boundary-path-unconditional', 'H'],
      ['boundary-path-unconditional', 'H2']
    ]);
  });

  it.each(['4.0.1', '5.0.0'])('keeps elements without an id apart and writes no empty trace values (FHIR %s)', async fhirVersion => {
    const { resources, bundle, warnings } = await run(`
      <bpmn:process>
        <bpmn:laneSet><bpmn:lane name="x" /><bpmn:lane name="y" /></bpmn:laneSet>
        <bpmn:task name="one" /><bpmn:task name="two">${mappings({ id: 'm1', resourceType: 'ServiceRequest' })}</bpmn:task>
      </bpmn:process>
      <bpmn:process><bpmn:task name="three" /></bpmn:process>`, { fhirVersion });
    const plans = resources.filter(resource => resource.resourceType === 'PlanDefinition');
    expect(plans.map(plan => plan.id)).toEqual(['Process-1', 'Process-2']);
    expect(new Set(bundle.entry.map(entry => entry.fullUrl)).size).toBe(bundle.entry.length);
    expect(plans[0].action.map(action => action.id)).toEqual(['Task-1', 'Task-2']);
    expect(plans[1].action.map(action => action.id)).toEqual(['Task-3']);
    if (fhirVersion === '5.0.0') expect(plans[0].actor.map(actor => actor.id)).toEqual(['Lane-1', 'Lane-2']);
    expect(plans[0].identifier).toBeUndefined();
    const text = JSON.stringify(resources);
    expect(text).not.toContain('linkId"}');
    expect(text).not.toContain('undefined');
    for (const action of plans.flatMap(plan => plan.action)) {
      expect(action.linkId).toBeUndefined();
      for (const extension of action.extension) expect(Object.keys(extension)).toHaveLength(2);
    }
    const activityDefinition = resources.find(resource => resource.resourceType === 'ActivityDefinition');
    expect(activityDefinition.id).toBe('Process-1-Task-2-m1');
    expect(activityDefinition.identifier).toBeUndefined();
    expect(codes(warnings).filter(code => code === 'element-without-id')).toHaveLength(fhirVersion === '5.0.0' ? 7 : 5);
  });

  it('does not let a derived id take the place of a real one', async () => {
    const { plan } = await run(processXml('<bpmn:task name="anonymous" /><bpmn:task id="Task-1" />'));
    expect(order(plan).sort()).toEqual(['Task-1', 'Task-1-2']);
    expect(plan.action.find(action => action.title === 'anonymous').id).toBe('Task-1');
  });

  it('gives the nodes of a nested lane the participant of the enclosing lane in R4', async () => {
    const nested = flowNodeRefs => processXml(`
      <bpmn:laneSet id="LS">
        <bpmn:lane id="L1" name="Nurse">${mappings({ id: 'm1', resourceType: 'Practitioner' })}${flowNodeRefs}
          <bpmn:childLaneSet id="CLS">
            <bpmn:lane id="L1a" name="Sub"><bpmn:flowNodeRef>T1</bpmn:flowNodeRef></bpmn:lane>
            <bpmn:lane id="L1b" name="Device">${mappings({ id: 'm2', resourceType: 'Device' })}<bpmn:flowNodeRef>T2</bpmn:flowNodeRef></bpmn:lane>
          </bpmn:childLaneSet>
        </bpmn:lane>
      </bpmn:laneSet>
      <bpmn:task id="T1" /><bpmn:task id="T2" />`);
    for (const refs of ['<bpmn:flowNodeRef>T1</bpmn:flowNodeRef><bpmn:flowNodeRef>T2</bpmn:flowNodeRef>', '']) {
      const { plan, warnings } = await run(nested(refs));
      expect(findAction(plan, 'T1').participant).toEqual([{ type: 'practitioner', role: { text: 'Nurse' } }]);
      expect(findAction(plan, 'T2').participant).toEqual([{ type: 'device', role: { text: 'Device' } }]);
      expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['lane-not-exported', 'L1a']]);
      expect(warnings[0].message).toContain('enclosing lane');
    }
  });

  it('takes the direction from the role and treats an unknown one like output', async () => {
    const mapped = (role, resourceType = 'Observation') =>
      processXml(`<bpmn:task id="T">${mappings({ id: 'm1', resourceType, role })}</bpmn:task>`);
    for (const [role, slot, other] of [['input', 'input', 'output'], ['output', 'output', 'input']]) {
      const { plan, warnings } = await run(mapped(role));
      expect(findAction(plan, 'T')[slot], role).toEqual([{ type: 'Observation' }]);
      expect(findAction(plan, 'T')[other], role).toBeUndefined();
      expect(warnings, role).toEqual([]);
    }

    const unknown = await run(mapped('weird'));
    expect(findAction(unknown.plan, 'T').output).toHaveLength(1);
    expect(unknown.warnings).toEqual([expect.objectContaining({
      code: 'unknown-role', elementId: 'T', message: expect.stringContaining('"weird"')
    })]);

    const request = await run(mapped('input', 'ServiceRequest'));
    expect(request.resources.some(resource => resource.resourceType === 'ActivityDefinition')).toBe(false);
    expect(findAction(request.plan, 'T').input).toHaveLength(1);
  });

  it('exports a mapping without role as output and says so', async () => {
    const { plan, warnings } = await run(processXml(`<bpmn:task id="T">${mappings({ id: 'm1', resourceType: 'Observation' })}</bpmn:task>`));
    expect(findAction(plan, 'T').output).toEqual([{ type: 'Observation' }]);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['role-defaulted', 'T']]);
  });

  it('exports the mapping of a gateway as input: a gateway only reads what it decides on', async () => {
    const { plan, resources, warnings } = await run(processXml(`
      <bpmn:exclusiveGateway id="G">${mappings([
        { id: 'm1', resourceType: 'Observation' },
        { id: 'm2', resourceType: 'ServiceRequest', role: 'output' },
        { id: 'm3', resourceType: 'Questionnaire' }
      ])}</bpmn:exclusiveGateway>
      <bpmn:task id="A" /><bpmn:task id="B" />
      <bpmn:sequenceFlow id="f1" sourceRef="G" targetRef="A" />
      <bpmn:sequenceFlow id="f2" sourceRef="G" targetRef="B" />`));
    const gateway = findAction(plan, 'G');
    expect(gateway.input).toEqual([{ type: 'Observation' }, { type: 'ServiceRequest' }, { type: 'Questionnaire' }]);
    expect(gateway.output).toBeUndefined();
    expect(gateway.definitionCanonical).toBeUndefined();
    expect(resources).toHaveLength(1);
    expect(warnings).toEqual([]);
  });

  it('reports a mapped bpmn:Property that no data association uses', async () => {
    const { warnings } = await run(processXml(`<bpmn:task id="T"><bpmn:property id="P">${mappings({ id: 'm1', resourceType: 'Observation' })}</bpmn:property></bpmn:task>`));
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['data-mapping-not-connected', 'P']]);
  });

  it('reports a condition language that is not a media type', async () => {
    const flows = language => processXml(`
      <bpmn:task id="A" /><bpmn:task id="B" />
      <bpmn:sequenceFlow id="f1" sourceRef="A" targetRef="B">
        <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression"${language ? ` language="${language}"` : ''}>x &gt; 1</bpmn:conditionExpression>
      </bpmn:sequenceFlow>`);
    const xpath = await run(flows('http://www.w3.org/1999/XPath'));
    expect(findAction(xpath.plan, 'B').condition).toEqual([{ kind: 'applicability', expression: plain('x > 1') }]);
    expect(xpath.warnings.map(warning => [warning.code, warning.elementId])).toEqual([['expression-language-not-exported', 'f1']]);
    expect(xpath.warnings[0].message).toContain('http://www.w3.org/1999/XPath');

    expect((await run(flows('text/cql'))).warnings).toEqual([]);
    expect((await run(flows(''))).warnings).toEqual([]);
  });
});
