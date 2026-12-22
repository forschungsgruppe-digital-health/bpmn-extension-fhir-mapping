import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKFLOW_PATTERNS,
  EXPORT_EXTENSION_URLS,
  FHIR_RELEASES,
  exportFhir,
  exportFhirXml,
  exportFhirXmlFromBpmnXml,
  resolveFhirRelease
} from '../../src/export/index.js';
import { createModdle, readExample } from '../helpers/moddle.js';
import { bpmn, codes, findAction, mappings, parse, processXml } from './helpers.js';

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
  const result = await exportFhir(definitions, options);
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
    const { resources, warnings } = await exportFhir(definitions);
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
    await expect(exportFhir(definitions, { fhirVersion: '3.0.2' })).rejects.toThrow(RangeError);
    await expect(exportFhir(definitions, { status: 'final' })).rejects.toThrow(/Invalid status/);
    await expect(exportFhir(definitions, { date: 'yesterday' })).rejects.toThrow(/Invalid date/);
  });

  it('does not change the model and is deterministic', async () => {
    const moddle = createModdle();
    const { rootElement } = await moddle.fromXML(readExample('lab-order.bpmn'));
    const before = (await moddle.toXML(rootElement, { format: true })).xml;
    const first = await exportFhirXml(rootElement);
    const second = await exportFhirXml(rootElement);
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
  const task = (content, extra = '') => processXml(`<bpmn:task id="T" name="Do">${mappings(content, extra)}</bpmn:task>`);

  it('exports an Event-pattern target as output DataRequirement by default and as input for role input', async () => {
    const { plan, warnings } = await run(task(`
      <fm:mapping id="m1" resourceType="Observation" profile="https://example.invalid/fhir/StructureDefinition/p" label="Obs">
        <fm:elementMapping path="Observation.status" value="final" valueType="code" />
        <fm:elementMapping path="Observation.category" value="https://example.invalid/cs|lab" valueType="CodeableConcept" />
        <fm:elementMapping path="Observation.effectiveDateTime" value="2024-02-29" valueType="dateTime" />
        <fm:elementMapping path="Observation.basedOn" valueType="Reference" />
        <fm:elementMapping path="Observation.valueString" value="text" valueType="string" />
        <fm:elementMapping path="Observation.method" value="m" />
      </fm:mapping>
      <fm:mapping id="m2" resourceType="Procedure" role="input" />
      <fm:mapping id="m3" resourceType="Encounter" role="performs" />
      <fm:mapping id="m4" resourceType="Patient" role="context" />`));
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
      mustSupport: ['basedOn', 'valueString'],
      codeFilter: [
        { path: 'status', code: [{ code: 'final' }] },
        { path: 'category', code: [{ system: 'https://example.invalid/cs', code: 'lab' }] },
        { path: 'method', code: [{ code: 'm' }] }
      ],
      dateFilter: [{ path: 'effectiveDateTime', valueDateTime: '2024-02-29' }]
    });
    expect(action.output.map(output => output.type)).toEqual(['Observation', 'Encounter', 'Patient']);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['element-value-not-exported', 'T'],
      ['unknown-role', 'T']
    ]);
  });

  it('exports a Request-pattern target as ActivityDefinition referenced by definitionCanonical', async () => {
    const { plan, resources, bundle, warnings } = await run(task(`
      <fm:mapping id="m1" resourceType="MedicationRequest" profile="https://example.invalid/fhir/StructureDefinition/mr" label="Synthetic prescription">
        <fm:fhirExtension url="https://example.invalid/fhir/StructureDefinition/ext-a" />
        <fm:elementMapping path="MedicationRequest.intent" value="order" valueType="code" />
        <fm:elementMapping path="MedicationRequest.doNotPerform" value="true" valueType="boolean" />
        <fm:elementMapping path="MedicationRequest.note.text" value="it's \\ fine" valueType="string" />
        <fm:elementMapping path="MedicationRequest.authoredOn" value="2024-01-01" valueType="dateTime" />
        <fm:elementMapping path="MedicationRequest.dispenseRequest.numberOfRepeatsAllowed" value="2" valueType="unsignedInt" />
        <fm:elementMapping path="MedicationRequest.dispenseRequest.numberOfRepeatsAllowed" value="two" valueType="unsignedInt" />
        <fm:elementMapping path="MedicationRequest.subject" value="Patient/x" valueType="Reference" />
        <fm:elementMapping path="MedicationRequest.priority" />
      </fm:mapping>`));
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
    const { plan, resources } = await run(task('<fm:mapping id="m1" resourceType="ServiceRequest" role="input" />'));
    expect(resources).toHaveLength(1);
    expect(plan.action[0].input).toEqual([{ type: 'ServiceRequest' }]);
  });

  it('omits ActivityDefinition.kind when the value set of the release lacks the type', async () => {
    const body = task('<fm:mapping id="m1" resourceType="CoverageEligibilityRequest" /><fm:mapping id="m2" resourceType="Contract" />');
    const r4 = await run(body);
    expect(r4.resources[1].kind).toBeUndefined();
    expect(r4.warnings.map(warning => warning.code)).toEqual(['activity-kind-not-allowed', 'multiple-definitions']);
    expect(r4.plan.action[0].output).toEqual([{ type: 'Contract' }]);
    const r5 = await run(body, { fhirVersion: 'R5', getWorkflowPattern: type => (type === 'Contract' ? 'event' : undefined) });
    expect(r5.resources[1].kind).toBe('CoverageEligibilityRequest');
    expect(codes(r5.warnings)).toEqual(['experimental-fhir-release']);
  });

  it('references a Definition-pattern target when its canonical URL is given, else falls back to a requirement', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:task id="A">${mappings(`
        <fm:mapping id="m1" resourceType="Questionnaire">
          <fm:elementMapping path="Questionnaire.url" value="https://example.invalid/fhir/Questionnaire/q" valueType="uri" />
        </fm:mapping>
        <fm:mapping id="m2" resourceType="ServiceRequest" />`)}</bpmn:task>
      <bpmn:task id="B">${mappings('<fm:mapping id="m1" resourceType="PlanDefinition" />')}</bpmn:task>
      <bpmn:task id="C">${mappings(`<fm:mapping id="m1" resourceType="Measure">
          <fm:elementMapping path="Measure.url" value="https://example.invalid/fhir/Measure/m" />
        </fm:mapping>`)}</bpmn:task>`));
    expect(findAction(plan, 'A').definitionCanonical).toBe('https://example.invalid/fhir/Questionnaire/q');
    expect(findAction(plan, 'A').output).toEqual([{ type: 'ServiceRequest' }]);
    expect(findAction(plan, 'B').output).toEqual([{ type: 'PlanDefinition' }]);
    expect(findAction(plan, 'C').definitionCanonical).toBeUndefined();
    expect(findAction(plan, 'C').output[0].type).toBe('Measure');
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['multiple-definitions', 'A'],
      ['definition-without-canonical', 'B'],
      ['definition-not-referenceable', 'C']
    ]);
  });

  it('wraps fm:FhirExtension entries as extensions with a value', async () => {
    const { plan } = await run(task(`
      <fm:mapping id="m1" resourceType="DocumentReference">
        <fm:fhirExtension url="http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version" label="x" />
      </fm:mapping>`));
    expect(plan.action[0].output[0].extension).toEqual([{
      url: EXPORT_EXTENSION_URLS.targetExtension,
      valueCanonical: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-DocumentReference.version'
    }]);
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
    const { plan, warnings } = await run(task(`
      <fm:mapping id="m1" resourceType="Observation">
        <fm:elementMapping path="Observation.code" valueType="CodeableConcept" annotationRef="ann-1" />
        <fm:elementMapping path="Observation.category" annotationRef="missing" />
        <fm:elementMapping path="Observation.method" annotationRef="ann-empty" />
        <fm:elementMapping path="Observation.interpretation" annotationRef="ann-1" value="ignored" />
      </fm:mapping>`, terminology), {}, parseOptions);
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
    const { plan, resources, warnings } = await run(task(`
      <fm:mapping id="m1" resourceType="ServiceRequest">
        <fm:elementMapping path="ServiceRequest.code" annotationRef="ann-1" />
        <fm:elementMapping path="ServiceRequest.category" annotationRef="ann-1" />
      </fm:mapping>`, terminology), { includeTerminology: true }, parseOptions);
    expect(resources[1].code).toEqual({ coding: expectedCodings, text: 'Synthetic sign' });
    expect(plan.action[0].code).toEqual([{ coding: expectedCodings, text: 'Synthetic sign' }]);
    expect(codes(warnings)).toEqual(['element-mapping-not-exported']);
  });

  it('exports mapped data objects and stores through data associations', async () => {
    const { plan, warnings } = await run(processXml(`
      <bpmn:task id="A">
        <bpmn:property id="Prop" />
        <bpmn:dataInputAssociation id="in1"><bpmn:sourceRef>Store</bpmn:sourceRef><bpmn:targetRef>Prop</bpmn:targetRef></bpmn:dataInputAssociation>
        <bpmn:dataOutputAssociation id="out1"><bpmn:targetRef>Doc</bpmn:targetRef></bpmn:dataOutputAssociation>
        <bpmn:dataOutputAssociation id="out2"><bpmn:targetRef>Plain</bpmn:targetRef></bpmn:dataOutputAssociation>
      </bpmn:task>
      <bpmn:dataStoreReference id="Store" name="Record">${mappings('<fm:mapping id="m1" resourceType="Condition" role="output" />')}</bpmn:dataStoreReference>
      <bpmn:dataObjectReference id="Doc" name="Report" dataObjectRef="DO1">${mappings('<fm:mapping id="m1" resourceType="DocumentReference" label="The report" />')}</bpmn:dataObjectReference>
      <bpmn:dataObjectReference id="Plain" dataObjectRef="DO1" />
      <bpmn:dataObjectReference id="Lonely" dataObjectRef="DO1">${mappings('<fm:mapping id="m1" resourceType="Media" />')}</bpmn:dataObjectReference>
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
        <bpmn:lane id="L1" name="Nurse">${mappings('<fm:mapping id="m1" resourceType="Practitioner" /><fm:mapping id="m2" resourceType="Organization" />')}<bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane>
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

  it('applies a PlanDefinition profile on the process and reports mappings it has no rule for', async () => {
    const { plan, warnings } = await run(processXml(`
      ${mappings('<fm:mapping id="m1" resourceType="PlanDefinition" profile="https://example.invalid/fhir/StructureDefinition/pd" /><fm:mapping id="m2" resourceType="Encounter" />')}
      <bpmn:task id="A" /><bpmn:task id="B" />
      <bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B">${mappings('<fm:mapping id="m1" resourceType="Task" />')}</bpmn:sequenceFlow>
      <bpmn:boundaryEvent id="Bd" attachedToRef="A">${mappings('<fm:mapping id="m1" resourceType="AdverseEvent" />')}</bpmn:boundaryEvent>
      <bpmn:task id="NoType">${mappings('<fm:mapping id="m1" profile="https://example.invalid/fhir/StructureDefinition/unknown" />')}</bpmn:task>`));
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
      <bpmn:startEvent id="S">${mappings('<fm:mapping id="m1" resourceType="Encounter" />')}</bpmn:startEvent>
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
});

describe('exportFhir – workflow pattern lookup', () => {
  const body = processXml(`<bpmn:task id="T">${mappings(
    '<fm:mapping id="m1" resourceType="Observation" /><fm:mapping id="m2" profile="https://example.invalid/fhir/StructureDefinition/sr" />'
  )}</bpmn:task>`);

  it('has a built-in table for core types', () => {
    expect(DEFAULT_WORKFLOW_PATTERNS.ServiceRequest).toBe('request');
    expect(DEFAULT_WORKFLOW_PATTERNS.Observation).toBe('event');
    expect(DEFAULT_WORKFLOW_PATTERNS.Questionnaire).toBe('definition');
    expect(DEFAULT_WORKFLOW_PATTERNS.Patient).toBeUndefined();
  });

  it('asks the catalog for pattern and type, by profile and by core type URL', async () => {
    const asked = [];
    const catalog = {
      async get(url) {
        asked.push(url);
        if (url.endsWith('/sr')) return { type: 'ServiceRequest', workflowPattern: 'request' };
        if (url.endsWith('/Observation')) return { type: 'Observation', workflowPattern: 'request' };
        return undefined;
      }
    };
    const { plan, resources, warnings } = await run(body, { catalog });
    expect(asked).toEqual([
      'http://hl7.org/fhir/StructureDefinition/Observation',
      'https://example.invalid/fhir/StructureDefinition/sr'
    ]);
    // the catalog says Observation follows the request pattern: it wins over the built-in table
    expect(resources[1].resourceType).toBe('ActivityDefinition');
    expect(plan.action[0].output).toEqual([{ type: 'ServiceRequest', profile: ['https://example.invalid/fhir/StructureDefinition/sr'] }]);
    expect(codes(warnings)).toEqual(['activity-kind-not-allowed', 'multiple-definitions']);
  });

  it('prefers getWorkflowPattern and falls through on undefined', async () => {
    const { plan } = await run(body, {
      getWorkflowPattern: async type => (type === 'Observation' ? null : undefined),
      catalog: { get: async url => (url.endsWith('/sr') ? { type: 'ServiceRequest', workflowPattern: null } : undefined) }
    });
    expect(plan.action[0].output.map(output => output.type)).toEqual(['Observation', 'ServiceRequest']);
  });

  it('asks getWorkflowPattern for every mapping, also when type and profile are the same', async () => {
    const asked = [];
    const { plan, resources } = await run(processXml(`
      <bpmn:task id="A" name="A">${mappings(
        '<fm:mapping id="m1" resourceType="Task" /><fm:mapping id="m2" resourceType="Task" role="output" />'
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

  it('falls back to the built-in table when the catalog fails', async () => {
    const { plan, warnings } = await run(body, { catalog: { get: async () => { throw new Error('offline'); } } });
    expect(plan.action[0].output).toEqual([{ type: 'Observation' }]);
    expect(codes(warnings)).toEqual(['catalog-lookup-failed', 'catalog-lookup-failed', 'mapping-without-type']);
  });
});

describe('exportFhir – FHIR versions', () => {
  it('resolves releases', () => {
    expect(resolveFhirRelease('4.0.1')).toBe('R4');
    expect(resolveFhirRelease('r4b')).toBe('R4B');
    expect(resolveFhirRelease('4.3.0')).toBe('R4B');
    expect(resolveFhirRelease('5.0.0')).toBe('R5');
    expect(resolveFhirRelease('3.0.2')).toBeUndefined();
    expect(resolveFhirRelease(undefined)).toBeUndefined();
    expect(FHIR_RELEASES.R5.experimental).toBe(true);
    expect(FHIR_RELEASES.R4.activityKinds).toContain('Contract');
    expect(FHIR_RELEASES.R5.activityKinds).not.toContain('Contract');
  });

  const body = processXml(`
    <bpmn:task id="A" name="A">${mappings('<fm:mapping id="m1" resourceType="Observation" fhirVersion="5.0.0" label="Obs" />')}</bpmn:task>
    <bpmn:task id="B" />
    <bpmn:sequenceFlow id="f" sourceRef="A" targetRef="B" />`);

  it('takes the version from the mappings when no option is given', async () => {
    const { fhirVersion, warnings } = await run(body);
    expect(fhirVersion).toBe('5.0.0');
    expect(codes(warnings)).toEqual(['experimental-fhir-release']);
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
    const { xml, warnings, fhirVersion } = await exportFhirXml(definitions);
    expect(fhirVersion).toBe('4.0.1');
    expect(warnings).toEqual([]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<Bundle xmlns="http://hl7.org/fhir">\n')).toBe(true);
    expect(xml).toContain('<action id="Task-A">');
    expect(xml).toContain('<actionId value="Task-B"/>');
  });

  it('parses BPMN XML with an injected moddle and passes parse warnings on', async () => {
    const moddle = createModdle();
    const direct = await exportFhirXml(await parse(bpmn(linear)));
    const fromXml = await exportFhirXmlFromBpmnXml(bpmn(linear), { moddle });
    expect(fromXml.xml).toBe(direct.xml);

    const withUnknown = await exportFhirXmlFromBpmnXml(
      bpmn(processXml('<bpmn:task id="A" /><bpmn:sequenceFlow id="f" sourceRef="A" targetRef="Nowhere" />')),
      { moddle }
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
      <bpmn:task id="H">${mappings('<fm:mapping id="m1" resourceType="ServiceRequest" />')}</bpmn:task>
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
        <bpmn:task name="one" /><bpmn:task name="two">${mappings('<fm:mapping id="m1" resourceType="ServiceRequest" />')}</bpmn:task>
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
        <bpmn:lane id="L1" name="Nurse">${mappings('<fm:mapping id="m1" resourceType="Practitioner" />')}${flowNodeRefs}
          <bpmn:childLaneSet id="CLS">
            <bpmn:lane id="L1a" name="Sub"><bpmn:flowNodeRef>T1</bpmn:flowNodeRef></bpmn:lane>
            <bpmn:lane id="L1b" name="Device">${mappings('<fm:mapping id="m2" resourceType="Device" />')}<bpmn:flowNodeRef>T2</bpmn:flowNodeRef></bpmn:lane>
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

  it('reads the role tokens the properties panel suggests in their direction', async () => {
    const task = role => processXml(`<bpmn:task id="T">${mappings(`<fm:mapping id="m1" resourceType="Observation" role="${role}" />`)}</bpmn:task>`);
    for (const role of ['reads', 'subject', 'input']) {
      const { plan, warnings } = await run(task(role));
      expect(findAction(plan, 'T').input, role).toHaveLength(1);
      expect(findAction(plan, 'T').output, role).toBeUndefined();
      expect(warnings, role).toEqual([]);
    }
    for (const role of ['creates', 'updates', 'performs', 'output']) {
      const { plan, warnings } = await run(task(role));
      expect(findAction(plan, 'T').output, role).toHaveLength(1);
      expect(warnings, role).toEqual([]);
    }
    const unknown = await run(task('weird'));
    expect(findAction(unknown.plan, 'T').output).toHaveLength(1);
    expect(codes(unknown.warnings)).toEqual(['unknown-role']);

    const request = await run(processXml(`<bpmn:task id="T">${mappings('<fm:mapping id="m1" resourceType="ServiceRequest" role="reads" />')}</bpmn:task>`));
    expect(request.resources.some(resource => resource.resourceType === 'ActivityDefinition')).toBe(false);
    expect(findAction(request.plan, 'T').input).toHaveLength(1);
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
