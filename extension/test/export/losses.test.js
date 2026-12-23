import { describe, expect, it } from 'vitest';
import { exportFhir } from '../../src/export/index.js';
import { bpmn, catalog, mappings, parse, processXml } from './helpers.js';

const BASE = 'https://example.invalid/';
const ANNOTATION = `<mt:annotations>
    <mt:annotation id="a1" text="t"><mt:coding system="${BASE}cs" code="coded" /></mt:annotation>
  </mt:annotations>`;

/** A mapping of element `E` in which every part can be recognised in the output or in a warning. */
function mapped(resourceType, role, first = []) {
  const elements = [
    ...first,
    { path: `${resourceType}.language`, value: 'stated' },
    { path: `${resourceType}.implicitRules` },
    { path: `${resourceType}.meta.tag`, annotationRef: 'a1' },
    { path: `${resourceType}.meta.security`, annotationRef: 'missing' }
  ];
  return mappings({
    id: 'm1', resourceType, role, label: 'The label', profile: `${BASE}profile`, extensions: [{ url: `${BASE}extension` }], elements
  }, ANNOTATION);
}
const PARTS = [ 'The label', `${BASE}profile`, `${BASE}extension`, 'stated', 'implicitRules', 'meta.tag', 'meta.security' ];

const urls = type => [{ path: `${type}.url`, value: `${BASE}canonical` }, { path: `${type}.url`, value: `${BASE}second` }];
const element = (tag, content, attributes = '') => `<bpmn:${tag} id="E" ${attributes}>${content}</bpmn:${tag}>`;
const flow = (id, from, to) => `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}" />`;
const nodes = '<bpmn:task id="A" /><bpmn:task id="B" />';
const dataObject = element('dataObjectReference', mapped('Observation'), 'dataObjectRef="DO"') + '<bpmn:dataObject id="DO" />';
const lane = (type, content) => `<bpmn:laneSet id="LS">${element('lane', mapped(type) + content, 'name="The lane"')}</bpmn:laneSet>`;
const inLane = '<bpmn:flowNodeRef>A</bpmn:flowNodeRef>';

async function run(xml, options) {
  const { resources, warnings } = await exportFhir(await parse(bpmn(xml)), { catalog, ...options });
  return { plan: resources.find(({ resourceType }) => resourceType === 'PlanDefinition'), resources, warnings };
}

describe('exportFhir – writes or reports every part of a mapping', () => {
  const places = {
    'a definition the action refers to': processXml(element('task', mapped('Questionnaire', 'output', urls('Questionnaire')))),
    'a definition without canonical URL': processXml(element('task', mapped('Questionnaire', 'output'))),
    'a definition no action can refer to': processXml(element('task', mapped('EventDefinition', 'output', urls('EventDefinition')))),
    'a definition the activity reads': processXml(element('task', mapped('Questionnaire', 'input', urls('Questionnaire')))),
    'a request': processXml(element('task', mapped('ServiceRequest', 'output'))),
    'an event': processXml(element('task', mapped('Observation', 'output'))),
    'a start event': processXml(element('startEvent', mapped('Observation', 'output'))),
    'a gateway': processXml(element('exclusiveGateway', mapped('Observation')) + nodes + flow('f1', 'E', 'A') + flow('f2', 'E', 'B')),
    'a connected data object': processXml(`<bpmn:task id="A"><bpmn:dataOutputAssociation id="o">
      <bpmn:targetRef>E</bpmn:targetRef></bpmn:dataOutputAssociation></bpmn:task>${dataObject}`),
    'a data object nothing uses': processXml(nodes + dataObject),
    'a sequence flow': processXml(nodes + `<bpmn:sequenceFlow id="E" sourceRef="A" targetRef="B">${mapped('Observation')}</bpmn:sequenceFlow>`),
    'a boundary event': processXml(nodes + element('boundaryEvent', mapped('Observation', 'output'), 'attachedToRef="A"')),
    'a lane that is a participant': processXml(lane('Practitioner', inLane) + nodes),
    'a lane that is a participant in R5 only': processXml(lane('Organization', inLane) + nodes),
    'a process with a profile': processXml(mapped('PlanDefinition') + nodes, 'id="E"'),
    'a process mapped to another type': processXml(mapped('Observation') + nodes, 'id="E"')
  };

  it.each(Object.entries(places).flatMap(([place, xml]) => [ 'R4', 'R4B', 'R5' ].map(fhirVersion => [ place, fhirVersion, xml ])))(
    '%s (%s)', async (_, fhirVersion, xml) => {
      const { resources, warnings } = await run(xml, { fhirVersion });
      const isReportedAsAWhole = warnings.some(({ code, elementId }) => (
        elementId === 'E' && [ 'mapping-not-exported', 'data-mapping-not-connected' ].includes(code)
      ));
      const text = JSON.stringify(resources) + warnings.map(({ message }) => message).join('\n');
      const parts = xml.includes(`${BASE}second`) ? [ ...PARTS, `${BASE}canonical`, `${BASE}second` ] : PARTS;
      if (!isReportedAsAWhole) expect(parts.filter(part => !text.includes(part))).toEqual([]);
    }
  );
});

describe('exportFhir – mapping-partly-exported', () => {
  const partly = warnings => warnings.filter(({ code }) => code === 'mapping-partly-exported');

  it('names in one warning what an action does not take over from a definition it refers to', async () => {
    const { plan, warnings } = await run(processXml(element('task', mapped('Questionnaire', 'output', urls('Questionnaire')))));
    expect(plan.action[0]).toMatchObject({ definitionCanonical: `${BASE}canonical` });
    expect(plan.action[0].output).toBeUndefined();
    expect(warnings).toEqual([ {
      code: 'mapping-partly-exported',
      elementId: 'E',
      message: 'Mapping m1: only the canonical URL is exported (action.definitionCanonical). Not exported: '
        + `label "The label"; profile ${BASE}profile; FHIR extension ${BASE}extension; `
        + `Questionnaire.url (value "${BASE}second"); Questionnaire.language (value "stated"); Questionnaire.implicitRules; `
        + 'Questionnaire.meta.tag (annotation "a1"); Questionnaire.meta.security (annotation "missing").'
    } ]);
  });

  it('reports what else the statement with the canonical URL says', async () => {
    const statement = { path: 'Questionnaire.url', value: `${BASE}canonical`, annotationRef: 'a1', system: `${BASE}cs` };
    const { plan, warnings } = await run(processXml(element('task', mappings({
      id: 'm1', resourceType: 'Questionnaire', role: 'output', elements: [ statement ]
    }, ANNOTATION))));
    expect(plan.action[0].definitionCanonical).toBe(`${BASE}canonical`);
    expect(partly(warnings).map(({ message }) => message)).toEqual([
      expect.stringContaining(`Not exported: Questionnaire.url (annotation "a1", code system ${BASE}cs).`)
    ]);
  });

  it('is silent when everything is exported', async () => {
    const questionnaire = mappings({
      id: 'm1', resourceType: 'Questionnaire', role: 'output', elements: [{ path: 'Questionnaire.url', value: `${BASE}canonical` }]
    });
    const { warnings } = await run(processXml(`
      ${mappings({ id: 'm2', resourceType: 'PlanDefinition', profile: `${BASE}profile` })}
      <bpmn:laneSet id="LS"><bpmn:lane id="L" name="Nurse">${mappings({ id: 'm3', resourceType: 'Practitioner' })}${inLane}</bpmn:lane></bpmn:laneSet>
      <bpmn:task id="A">${questionnaire}</bpmn:task>`));
    expect(warnings).toEqual([]);
  });

  it('does not report a label that only repeats the type', async () => {
    const { warnings } = await run(processXml(element('task', mappings({
      id: 'm1', resourceType: 'Questionnaire', role: 'output', label: 'Questionnaire', elements: [{ path: 'Questionnaire.url', value: `${BASE}canonical` }]
    }))));
    expect(warnings).toEqual([]);
  });

  it('takes the first canonical URL with a value, and does not report the same one twice', async () => {
    const [ canonical, second ] = urls('Questionnaire');
    const { plan, warnings } = await run(processXml(element('task', mappings({
      id: 'm1', resourceType: 'Questionnaire', role: 'output', elements: [ { path: canonical.path }, canonical, canonical, second ]
    }))));
    expect(plan.action[0].definitionCanonical).toBe(`${BASE}canonical`);
    expect(partly(warnings).map(({ message }) => message)).toEqual([
      expect.stringMatching(/Not exported: Questionnaire\.url; Questionnaire\.url \(value "[^"]*second"\)\.$/)
    ]);
  });

  it.each([
    [ { annotationRef: 'a1' }, '(annotation "a1")' ],
    [ { system: `${BASE}cs` }, `(code system ${BASE}cs)` ]
  ])('reports %j of the statement with the canonical URL', async (rest, expected) => {
    const { warnings } = await run(processXml(element('task', mappings({
      id: 'm1', resourceType: 'Questionnaire', role: 'output', elements: [{ path: 'Questionnaire.url', value: `${BASE}canonical`, ...rest }]
    }, ANNOTATION))));
    expect(partly(warnings)[0].message).toContain(`Not exported: Questionnaire.url ${expected}.`);
  });

  it('names the data type of a statement', async () => {
    const { warnings } = await run(processXml(mappings({
      id: 'm1', resourceType: 'PlanDefinition', profile: `${BASE}profile`, elements: [{ path: 'PlanDefinition.subject', valueType: 'Reference' }]
    }) + nodes));
    expect(partly(warnings)[0].message).toContain('Not exported: PlanDefinition.subject (type Reference).');
  });

  it('reports every mapping of a lane', async () => {
    const both = mappings([
      { id: 'm1', resourceType: 'Practitioner', label: 'First' }, { id: 'm2', resourceType: 'Device', label: 'Second' }
    ]);
    const { warnings } = await run(processXml(`<bpmn:laneSet id="LS">${element('lane', both + inLane)}</bpmn:laneSet>${nodes}`));
    expect(partly(warnings).map(({ message }) => message)).toEqual([ expect.stringContaining('"First"'), expect.stringContaining('"Second"') ]);
  });

  it('reports the parts of a lane and of a process mapping', async () => {
    const { plan, warnings } = await run(processXml(mapped('PlanDefinition') + lane('Practitioner', inLane)
      .replace('id="E"', 'id="L"') + nodes, 'id="E"'));
    expect(plan.meta.profile).toEqual([ `${BASE}profile` ]);
    expect(plan.action[0].participant).toEqual([{ type: 'practitioner', role: { text: 'The lane' } }]);
    expect(partly(warnings).map(({ elementId, message }) => [ elementId, message.slice(0, message.indexOf(';')) ])).toEqual([
      [ 'L', 'Lane mapping m1: only the participant type "practitioner" is exported. Not exported: label "The label"' ],
      [ 'E', 'Process mapping m1: only the profile is exported (meta.profile). Not exported: label "The label"' ]
    ]);
    expect(partly(warnings)[0].message).toContain(`profile ${BASE}profile`);
    expect(partly(warnings)[1].message).not.toContain(`${BASE}profile`);
  });
});

describe('exportFhir – lanes no action belongs to', () => {
  const inner = `<bpmn:childLaneSet id="CS"><bpmn:lane id="Inner" name="Inner">
    ${mappings({ id: 'm2', resourceType: 'Patient' })}${inLane}</bpmn:lane></bpmn:childLaneSet>`;
  const gateway = `<bpmn:exclusiveGateway id="G" />${nodes}${flow('f1', 'G', 'A')}${flow('f2', 'G', 'B')}`;

  it.each([
    [ 'is empty', lane('Practitioner', ''), nodes ],
    [ 'has only elements that belong to nested lanes', lane('Practitioner', inLane + inner), nodes ],
    [ 'has only a gateway', lane('Practitioner', '<bpmn:flowNodeRef>G</bpmn:flowNodeRef>'), gateway ],
    [ 'has only an implicit start event', lane('Practitioner', '<bpmn:flowNodeRef>S</bpmn:flowNodeRef>'), `<bpmn:startEvent id="S" />${nodes}${flow('f1', 'S', 'A')}` ]
  ])('reports a mapped lane that %s in R4; R5 writes it as an actor', async (_, lanes, content) => {
    const r4 = await run(processXml(lanes + content));
    expect(JSON.stringify(r4.plan)).not.toContain('The lane');
    expect(r4.warnings.filter(({ elementId }) => elementId === 'E')).toEqual([
      { code: 'lane-not-exported', elementId: 'E', message: expect.stringContaining('"The lane" and its mappings (m1) are not exported') }
    ]);
    const r5 = await run(processXml(lanes + content), { fhirVersion: 'R5' });
    expect(r5.plan.actor[0]).toMatchObject({ title: 'The lane', option: [{ type: 'practitioner' }] });
    expect(r5.warnings.filter(({ code }) => code === 'lane-not-exported')).toEqual([]);
  });

  it('does not call the mapping of such a lane exported, and names lanes without id by their mappings', async () => {
    const other = id => `<bpmn:lane>${mappings({ id, resourceType: 'Practitioner', fhirVersion: '5.0.0' })}</bpmn:lane>`;
    const { warnings } = await run(processXml(`<bpmn:laneSet id="LS">${other('m1')}${other('m2')}</bpmn:laneSet>${nodes}`));
    expect(warnings.map(({ code, message }) => [ code, message.slice(0, message.indexOf(':')) ])).toEqual([
      [ 'lane-not-exported', 'Lane "(no id)" and its mappings (m1) are not exported' ],
      [ 'lane-not-exported', 'Lane "(no id)" and its mappings (m2) are not exported' ]
    ]);
  });

  it('counts an action that a nested lane without a type of its own passes on', async () => {
    const passedOn = `<bpmn:childLaneSet id="CS"><bpmn:lane id="Inner" name="Inner">${inLane}</bpmn:lane></bpmn:childLaneSet>`;
    const { plan, warnings } = await run(processXml(lane('Practitioner', passedOn) + nodes));
    expect(plan.action[0].participant).toEqual([{ type: 'practitioner', role: { text: 'The lane' } }]);
    expect(warnings.filter(({ code }) => code === 'lane-not-exported').map(({ elementId }) => elementId)).toEqual([ 'Inner' ]);
  });
});

describe('exportFhir – the code system of a value', () => {
  const system = `${BASE}system`;

  it.each([
    [ 'a date', { path: 'Observation.issued', value: '2024-01-01', system } ],
    [ 'a text', { path: 'Observation.implicitRules', value: 'x', system } ],
    [ 'a value next to an annotation', { path: 'Observation.code', value: 'x', system, annotationRef: 'a1' } ],
    [ 'a date in an ActivityDefinition', { path: 'ServiceRequest.authoredOn', value: '2024-01-01', system } ],
    [ 'a second code', { path: 'ServiceRequest.code', value: 'x', system }, { path: 'ServiceRequest.code', value: 'first' , system: `${BASE}cs` } ]
  ])('is reported for %s', async (_, statement, ...before) => {
    const { resources, warnings } = await run(processXml(element('task', mappings({
      id: 'm1', resourceType: statement.path.split('.')[0], role: 'output', elements: [ ...before, statement ]
    }, ANNOTATION))));
    expect(JSON.stringify(resources)).not.toContain(system);
    expect(warnings).toEqual([ { code: expect.stringMatching(/^element-/), elementId: 'E', message: expect.stringContaining(`code system ${system}`) } ]);
  });
});

describe('exportFhir – mappings inside other elements', () => {
  it.each([
    [ 'an event definition', `<bpmn:startEvent id="S"><bpmn:messageEventDefinition id="E">CONTENT</bpmn:messageEventDefinition></bpmn:startEvent>` ],
    [ 'loop characteristics', `<bpmn:task id="A"><bpmn:standardLoopCharacteristics id="E">CONTENT</bpmn:standardLoopCharacteristics></bpmn:task>` ],
    [ 'a performer', `<bpmn:userTask id="A"><bpmn:performer id="E">CONTENT</bpmn:performer></bpmn:userTask>` ],
    [ 'a data state', `<bpmn:dataObject id="DO" /><bpmn:dataObjectReference id="D" dataObjectRef="DO"><bpmn:dataState id="E">CONTENT</bpmn:dataState></bpmn:dataObjectReference>` ]
  ])('are reported for %s', async (_, xml) => {
    const { warnings } = await run(processXml(xml.replace('CONTENT', mapped('Observation'))));
    expect(warnings.filter(({ elementId }) => elementId === 'E').map(({ code }) => code)).toEqual([ 'mapping-not-exported' ]);
  });
});

describe('exportFhir – a path that names no element', () => {
  // The edit functions refuse it, a file can contain it.
  const xml = role => processXml(element('task', mappings({
    id: 'm1', resourceType: 'ServiceRequest', role, elements: [{ path: 'ServiceRequest.PATH', value: 'stated' }]
  }).replace('ServiceRequest.PATH', 'ServiceRequest.')));

  it('gives no filter without a path', async () => {
    const { plan, warnings } = await run(processXml(element('task', mappings({
      id: 'm1', resourceType: 'Observation', role: 'input', elements: [{ path: 'Observation.PATH', annotationRef: 'a1' }]
    }, ANNOTATION).replace('Observation.PATH', 'Observation.'))));
    expect(plan.action[0].input).toEqual([ { type: 'Observation' } ]);
    expect(warnings.map(({ code }) => code)).toEqual([ 'element-mapping-not-exported' ]);
  });

  it.each([ 'output', 'input' ])('is reported (role %s)', async role => {
    const { resources, warnings } = await run(xml(role));
    expect(JSON.stringify(resources)).not.toContain('stated');
    expect(warnings).toEqual([ {
      code: 'element-mapping-not-exported',
      elementId: 'E',
      message: 'Mapping m1: the path "ServiceRequest." names no element of ServiceRequest; the statement (value "stated") is not exported.'
    } ]);
  });
});
