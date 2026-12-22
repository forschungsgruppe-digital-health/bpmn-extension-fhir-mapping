// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { FM_NS, MT_NS, PROCESS_DIAGRAM } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import BpmnViewer from 'bpmn-js/lib/Viewer.js';
import FhirMappingDiagramModule, {
  BADGES_CHANGED_EVENT,
  COMMENTS_CHANGED_EVENT,
  getFhirReleaseLabel,
  getGeneratedCommentLines,
  isGeneratedComment
} from '../../src/diagram/index.js';
import { getCanonicalShortName } from '../../src/diagram/generated-comment.js';
import { addMapping, removeMapping, updateMapping } from '../../src/services/MappingModeling.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import fhirMappingModdle from '../../src/moddle/fhir-mapping.json' with { type: 'json' };
import medicalTerminologyModdle from '../fixtures/medical-terminology.moddle.json' with { type: 'json' };

const BADGE_RADIUS = 12;

let modeler;

async function createModeler({ modules = [ FhirMappingDiagramModule ], xml = PROCESS_DIAGRAM, Diagram = BpmnModeler } = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  modeler = new Diagram({
    container,
    additionalModules: modules,
    moddleExtensions: { fm: fhirMappingModdle, mt: medicalTerminologyModdle }
  });
  await modeler.importXML(xml);
  return modeler;
}

const get = (id) => modeler.get('elementRegistry').get(id);
const gfx = (id) => modeler.get('elementRegistry').getGraphics(id);
const ctx = () => ({ moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });
const saveXML = async () => (await modeler.saveXML({ format: true })).xml;
const comments = () => modeler.get('elementRegistry').getAll()
  .filter(element => isGeneratedComment(element.businessObject));
const visibility = () => modeler.get('fhirMappingCommentVisibility');

function map(id, data = { resourceType: 'Observation', fhirVersion: '4.0.1' }) {
  return addMapping(get(id), data, ctx());
}

function badge(id) {
  return gfx(id).querySelector('.fm-badge');
}

function badgeCount(id) {
  return badge(id)?.getAttribute('aria-label')?.split(' ')[0];
}

function badgeCentre(node) {
  const [ , x, y ] = /translate\(([-\d.]+), ([-\d.]+)\)/.exec(node.getAttribute('transform'));
  return { x: Number(x), y: Number(y) };
}

function commentOf(id) {
  const target = get(id);
  const association = [ ...target.incoming, ...target.outgoing ]
    .find(connection => connection.businessObject.$type === 'bpmn:Association');
  if (!association) return undefined;
  return association.source === target ? association.target : association.source;
}

function overlaps(first, second) {
  return first.x < second.x + second.width
    && first.x + first.width > second.x
    && first.y < second.y + second.height
    && first.y + first.height > second.y;
}

afterEach(() => {
  modeler?.destroy();
  modeler = undefined;
  document.body.innerHTML = '';
});

describe('FM badge', () => {
  it('draws no badge without mappings and still renders the shape', async () => {
    await createModeler();
    expect(badge('A')).toBeNull();
    expect(gfx('A').querySelector('rect')).not.toBeNull();
  });

  it('shows the mapping count on the top-left corner and follows edits, undo and redo', async () => {
    await createModeler();

    map('A');
    expect(badgeCount('A')).toBe('1');
    expect(badge('A').textContent).toContain('FM');
    expect(badge('A').getAttribute('role')).toBe('img');
    expect(badge('A').getAttribute('aria-label')).toBe('1 FHIR mapping(s)');
    // On an activity the centre sits 6 px outside the corner, clear of the task-type marker.
    expect(badgeCentre(badge('A'))).toEqual({ x: -6, y: -6 });
    expect(badge('B')).toBeNull();
    map('S');
    expect(badgeCentre(badge('S'))).toEqual({ x: 0, y: 0 });
    modeler.get('commandStack').undo();

    map('A', { resourceType: 'ServiceRequest' });
    expect(badgeCount('A')).toBe('2');
    expect(gfx('A').querySelectorAll('.fm-badge')).toHaveLength(1);

    modeler.get('commandStack').undo();
    expect(badgeCount('A')).toBe('1');
    modeler.get('commandStack').undo();
    expect(badge('A')).toBeNull();
    modeler.get('commandStack').redo();
    expect(badgeCount('A')).toBe('1');
  });

  it('is part of the SVG export and leaves the XML and BPMN-DI free of badge data', async () => {
    await createModeler();
    const before = await saveXML();
    map('A');
    const { svg } = await modeler.saveSVG();
    expect(svg).toContain('fm-badge');

    const xml = await saveXML();
    expect(xml).not.toContain('fm-badge');
    expect(xml).not.toContain('>FM<');
    // The only difference to the unannotated diagram is the fm: data itself.
    modeler.get('commandStack').undo();
    expect(await saveXML()).toBe(before);
  });

  it('shows the badge after importing an annotated diagram and in a viewer', async () => {
    await createModeler();
    map('A');
    map('F2');
    const xml = await saveXML();
    modeler.destroy();

    await createModeler({ xml, Diagram: BpmnViewer });
    expect(badgeCount('A')).toBe('1');
    expect(badgeCount('F2')).toBe('1');
    expect(modeler.get('fhirMappingCommentVisibility').isVisible()).toBe(false);
    expect(() => modeler.get('fhirMappingCommentVisibility').setVisible(true))
      .toThrow('requires a bpmn-js modeler');
  });

  it('toggles badges globally without altering the XML', async () => {
    await createModeler();
    map('A');
    const renderer = modeler.get('fhirMappingBadgeRenderer');
    const events = [];
    modeler.get('eventBus').on(BADGES_CHANGED_EVENT, (event) => events.push(event.visible));

    expect(renderer.isVisible()).toBe(true);
    renderer.setVisible(true);
    expect(events).toEqual([]);

    const before = await saveXML();
    renderer.setVisible(false);
    expect(events).toEqual([ false ]);
    expect(badge('A')).toBeNull();
    expect(gfx('A').querySelector('rect')).not.toBeNull();
    expect((await modeler.saveSVG()).svg).not.toContain('fm-badge');
    expect(await saveXML()).toBe(before);
    expect(modeler.get('commandStack').canUndo()).toBe(true); // only the mapping

    map('B');
    expect(badge('B')).toBeNull();

    renderer.setVisible(true);
    expect(events).toEqual([ false, true ]);
    expect(badgeCount('A')).toBe('1');
    expect(badgeCount('B')).toBe('1');
  });

  it('respects showBadges: false from the properties configuration', async () => {
    await createModeler({
      modules: [ FhirMappingDiagramModule, { fhirMappingPropertiesConfig: [ 'value', { showBadges: false } ] } ]
    });
    map('A');
    expect(badge('A')).toBeNull();
    modeler.get('fhirMappingBadgeRenderer').setVisible(true);
    expect(badgeCount('A')).toBe('1');
  });

  it('places the badge on a sequence flow before the middle of its longest segment', async () => {
    await createModeler();
    map('F2');
    // F2 runs from (200,140) to (400,140): middle 300, FM 14 px before it.
    expect(badgeCentre(badge('F2'))).toEqual({ x: 286, y: 140 });

    // A short flow keeps the badge clear of the source and the arrowhead.
    map('F1');
    const centre = badgeCentre(badge('F1'));
    expect(centre.y).toBe(140);
    expect(centre.x).toBeGreaterThanOrEqual(56);
    expect(centre.x).toBeLessThanOrEqual(100);

    // No badge on the flow's label or other flows.
    expect(gfx('F2').querySelectorAll('.fm-badge')).toHaveLength(1);
  });

  it('does not overlap the MT badge of bpmn-extension-medical-terminology', async () => {
    // Stand-in for TerminologyBadgeRenderer: same technique (re-fire at
    // priority 2000) and the same badge geometry as the MT extension —
    // top-right corner on shapes, 14 px after the middle on connections.
    function MtBadgeStandIn(eventBus) {
      let drawing = false;
      const draw = (type, position) => (event, { gfx: graphics, element, attrs }) => {
        const annotated = element.businessObject.extensionElements?.values
          ?.some(value => value.$type === 'mt:Annotations');
        if (drawing || !annotated || element.labelTarget) return undefined;
        drawing = true;
        let result;
        try {
          result = eventBus.fire(type, { gfx: graphics, element, attrs });
        } finally {
          drawing = false;
        }
        const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        group.setAttribute('class', 'mt-badge');
        const { x, y } = position(element);
        group.setAttribute('transform', `translate(${x}, ${y})`);
        graphics.appendChild(group);
        return result;
      };
      eventBus.on('render.shape', 2000, draw('render.shape', element => ({ x: element.width, y: 0 })));
      eventBus.on('render.connection', 2000, draw('render.connection', element => {
        const [ start, end ] = element.waypoints;
        return { x: (start.x + end.x) / 2 + 14, y: start.y };
      }));
    }
    MtBadgeStandIn.$inject = [ 'eventBus' ];

    for (const order of [ 'mt-first', 'fm-first' ]) {
      const mtModule = { __init__: [ 'mtBadgeStandIn' ], mtBadgeStandIn: [ 'type', MtBadgeStandIn ] };
      await createModeler({
        modules: order === 'mt-first'
          ? [ mtModule, FhirMappingDiagramModule ]
          : [ FhirMappingDiagramModule, mtModule ]
      });
      const moddle = modeler.get('moddle');
      for (const id of [ 'S', 'A', 'F2' ]) {
        map(id);
        const bo = get(id).businessObject;
        modeler.get('modeling').updateModdleProperties(get(id), bo.extensionElements, {
          values: [
            ...bo.extensionElements.values,
            moddle.create('mt:Annotations', {
              values: [ moddle.create('mt:Annotation', { id: `mt-${id}`, text: 'Synthetic' }) ]
            })
          ]
        });

        const fm = gfx(id).querySelectorAll('.fm-badge');
        const mt = gfx(id).querySelectorAll('.mt-badge');
        expect(fm, `${order} ${id}`).toHaveLength(1);
        expect(mt, `${order} ${id}`).toHaveLength(1);
        const a = badgeCentre(fm[0]);
        const b = badgeCentre(mt[0]);
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${order} ${id}`).toBeGreaterThanOrEqual(2 * BADGE_RADIUS);
        // The element itself is drawn exactly once.
        expect(gfx(id).querySelectorAll('.djs-visual > rect, .djs-visual > circle, .djs-visual > path').length)
          .toBeGreaterThan(0);
      }
      modeler.destroy();
    }
  });
});

describe('generated comment text', () => {
  it('names FHIR releases and shortens canonical URLs', () => {
    expect(getFhirReleaseLabel('4.0.1')).toBe('R4');
    expect(getFhirReleaseLabel('4.3.0')).toBe('R4B');
    expect(getFhirReleaseLabel('5.0.0')).toBe('R5');
    expect(getFhirReleaseLabel('3.0.2')).toBe('STU3');
    expect(getFhirReleaseLabel('9.9.9')).toBe('9.9.9');
    expect(getFhirReleaseLabel(undefined)).toBe('');
    expect(getCanonicalShortName('https://example.invalid/fhir/StructureDefinition/synthetic-vitals|1.0.0'))
      .toBe('synthetic-vitals|1.0.0');
    expect(getCanonicalShortName('')).toBe('');
  });

  it('summarises mappings, profiles, extensions and element statements', () => {
    expect(getGeneratedCommentLines([
      {
        resourceType: 'Observation',
        fhirVersion: '4.0.1',
        label: 'Synthetic vital sign',
        role: 'output',
        profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vitals',
        extensions: [
          { url: 'https://example.invalid/fhir/StructureDefinition/ext-a', label: 'Ext A' },
          { url: 'https://example.invalid/fhir/StructureDefinition/ext-b' }
        ],
        elements: [
          { path: 'Observation.status', value: 'final', valueType: 'code' },
          { path: 'Observation.code', annotationRef: 'mt-ann-1' }
        ]
      },
      { profile: 'https://example.invalid/fhir/StructureDefinition/only-profile' },
      { resourceType: 'Task', label: 'Task' }
    ])).toEqual([
      'FHIR: Observation "Synthetic vital sign" (R4) · role output · profile synthetic-vitals · ext Ext A, ext-b',
      '- Observation.status = final (code)',
      '- Observation.code ← mt-ann-1',
      'FHIR: profile only-profile',
      'FHIR: Task'
    ]);
    expect(getGeneratedCommentLines([])).toEqual([]);
  });
});

describe('generated comments', () => {
  it('creates linked text annotations with the marker and removes them without residue', async () => {
    await createModeler();
    map('A', { resourceType: 'Observation', fhirVersion: '4.0.1', role: 'output' });
    map('F2', { resourceType: 'Task', fhirVersion: '4.0.1' });
    const before = await saveXML();
    const events = [];
    modeler.get('eventBus').on(COMMENTS_CHANGED_EVENT, (event) => events.push(event.visible));

    visibility().setVisible(true);
    expect(visibility().isVisible()).toBe(true);
    expect(events).toEqual([ true ]);
    expect(comments()).toHaveLength(2);

    const comment = commentOf('A');
    expect(comment.businessObject.$type).toBe('bpmn:TextAnnotation');
    expect(comment.businessObject.text).toContain('FHIR: Observation (R4) · role output');
    expect(comment.businessObject.extensionElements.values.map(value => value.$type))
      .toEqual([ 'fm:GeneratedComment' ]);
    expect(comment.x).toBeGreaterThanOrEqual(get('A').x + get('A').width);
    expect(overlaps(comment, get('B'))).toBe(false);
    expect(commentOf('F2').businessObject.text).toContain('FHIR: Task (R4)');
    expect(overlaps(comment, commentOf('F2'))).toBe(false);
    // The comment carries the FM badge with the mapping count of its target.
    expect(badgeCount(comment.id)).toBe('1');

    const shown = await saveXML();
    expect(shown).toContain('<fm:generatedComment />');
    expect(shown).toContain('<bpmn:textAnnotation');
    expect(shown).toContain('<bpmn:association');
    expect((shown.match(/<bpmndi:BPMNShape/g) || []).length)
      .toBe((before.match(/<bpmndi:BPMNShape/g) || []).length + 2);

    visibility().setVisible(false);
    expect(events).toEqual([ true, false ]);
    expect(comments()).toHaveLength(0);
    const hidden = await saveXML();
    expect(hidden).toBe(before);
    expect(hidden).not.toContain('textAnnotation');
    expect(hidden).not.toContain('association');
    expect(hidden).not.toContain('generatedComment');
  });

  it('wraps long summaries within the maximum width and indents every line', async () => {
    await createModeler();
    map('A', {
      resourceType: 'Observation',
      fhirVersion: '4.0.1',
      label: 'Synthetic label that is long enough to need more than a single line in the comment',
      profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-profile-with-a-long-name',
      elements: [ { path: 'Observation.status', value: 'final', valueType: 'code' } ]
    });
    visibility().setVisible(true);

    const comment = commentOf('A');
    const lines = comment.businessObject.text.split('\n');
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.every(line => line.startsWith('\u00a0\u00a0'))).toBe(true);
    expect(comment.width).toBeLessThanOrEqual(350);
    expect(comment.width).toBeGreaterThanOrEqual(100);
    expect(lines.join(' ').replace(/\s+/g, ' ')).toContain('- Observation.status = final (code)');
    expect(gfx(comment.id).querySelectorAll('tspan').length).toBeGreaterThanOrEqual(lines.length);
  });

  it('undoes and redoes the toggle together with the switch state', async () => {
    await createModeler();
    map('A');
    const before = await saveXML();
    const commandStack = modeler.get('commandStack');

    visibility().setVisible(true);
    const shown = await saveXML();

    commandStack.undo();
    expect(visibility().isVisible()).toBe(false);
    expect(comments()).toHaveLength(0);
    expect(await saveXML()).toBe(before);

    commandStack.redo();
    expect(visibility().isVisible()).toBe(true);
    expect(comments()).toHaveLength(1);
    expect(await saveXML()).toBe(shown);

    visibility().setVisible(false);
    commandStack.undo();
    expect(visibility().isVisible()).toBe(true);
    expect(await saveXML()).toBe(shown);
  });

  it('regenerates the comment in the same undo step as the mapping edit', async () => {
    await createModeler();
    const mapping = map('A');
    visibility().setVisible(true);
    const commandStack = modeler.get('commandStack');
    const shown = await saveXML();

    updateMapping(get('A'), mapping, { role: 'input', label: 'Lab' }, ctx());
    expect(comments()).toHaveLength(1);
    expect(commentOf('A').businessObject.text).toContain('FHIR: Observation "Lab" (R4) · role input');

    // One undo reverts the edit and the regenerated comment.
    commandStack.undo();
    expect(comments()).toHaveLength(1);
    expect(await saveXML()).toBe(shown);
    expect(commandStack.canRedo()).toBe(true);
    commandStack.redo();
    expect(commentOf('A').businessObject.text).toContain('role input');

    // A newly mapped element gets a comment, an unmapped one loses it.
    map('B', { resourceType: 'Procedure' });
    expect(commentOf('B').businessObject.text).toContain('FHIR: Procedure');
    expect(comments()).toHaveLength(2);
    removeMapping(get('B'), getMappings(get('B'))[0], ctx());
    expect(commentOf('B')).toBeUndefined();
    expect(comments()).toHaveLength(1);
    commandStack.undo();
    expect(commentOf('B').businessObject.text).toContain('FHIR: Procedure');
  });

  it('removes the generated comment together with its deleted target', async () => {
    await createModeler();
    map('B');
    visibility().setVisible(true);
    const text = commentOf('B').businessObject.text;

    modeler.get('modeling').removeElements([ get('B') ]);
    expect(comments()).toHaveLength(0);
    const removed = await saveXML();
    expect(removed).not.toContain('textAnnotation');
    expect(removed).not.toContain('association');

    // One undo restores the task with its comment.
    modeler.get('commandStack').undo();
    expect(comments()).toHaveLength(1);
    expect(commentOf('B').businessObject.text).toBe(text);
  });

  it('never touches user annotations or comments generated by the MT extension, and avoids them', async () => {
    const xml = PROCESS_DIAGRAM
      .replace('xmlns:di=', `xmlns:mt="${MT_NS}" xmlns:fm="${FM_NS}" xmlns:di=`)
      .replace('<bpmn:sequenceFlow id="F1"', `
        <bpmn:textAnnotation id="User_Note"><bpmn:text>Synthetic user note</bpmn:text></bpmn:textAnnotation>
        <bpmn:textAnnotation id="Mt_Note">
          <bpmn:extensionElements><mt:generatedComment /></bpmn:extensionElements>
          <bpmn:text>Synthetic MT comment</bpmn:text>
        </bpmn:textAnnotation>
        <bpmn:association id="Mt_Assoc" sourceRef="A" targetRef="Mt_Note" />
        <bpmn:sequenceFlow id="F1"`)
      // Both sit where the FM comment of task A would go by preference.
      .replace('<bpmndi:BPMNEdge id="F1_di"', `
        <bpmndi:BPMNShape id="User_Note_di" bpmnElement="User_Note"><dc:Bounds x="230" y="60" width="140" height="30"/></bpmndi:BPMNShape>
        <bpmndi:BPMNShape id="Mt_Note_di" bpmnElement="Mt_Note"><dc:Bounds x="230" y="170" width="140" height="30"/></bpmndi:BPMNShape>
        <bpmndi:BPMNEdge id="Mt_Assoc_di" bpmnElement="Mt_Assoc"><di:waypoint x="200" y="160"/><di:waypoint x="230" y="185"/></bpmndi:BPMNEdge>
        <bpmndi:BPMNEdge id="F1_di"`);
    await createModeler({ xml });
    expect(visibility().isVisible()).toBe(false);
    map('A');
    const before = await saveXML();

    visibility().setVisible(true);
    expect(comments()).toHaveLength(1);
    const comment = comments()[0];
    for (const id of [ 'User_Note', 'Mt_Note', 'B' ]) {
      expect(overlaps(comment, get(id)), id).toBe(false);
    }
    expect(badge('Mt_Note')).toBeNull();

    visibility().setVisible(false);
    const hidden = await saveXML();
    expect(hidden).toBe(before);
    expect(hidden).toContain('Synthetic user note');
    expect(hidden).toContain('Synthetic MT comment');
    expect(hidden).toContain('<mt:generatedComment />');
    expect(get('User_Note')).toBeDefined();
    expect(get('Mt_Note')).toBeDefined();
    expect(get('Mt_Assoc')).toBeDefined();
  });

  it('keeps pools at their size and restores a crowded diagram exactly', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  id="Defs" targetNamespace="https://example.invalid/bpmn">
  <bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P" /></bpmn:collaboration>
  <bpmn:process id="P" isExecutable="false"><bpmn:task id="A" /><bpmn:task id="B" /></bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="C">
    <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true"><dc:Bounds x="50" y="50" width="330" height="120"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="100" y="70" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="240" y="70" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
    await createModeler({ xml });
    map('A');
    map('Pool', { resourceType: 'Organization' });
    const before = await saveXML();
    const poolBounds = ({ x, y, width, height }) => ({ x, y, width, height });
    const pool = poolBounds(get('Pool'));

    visibility().setVisible(true);
    expect(comments()).toHaveLength(2);
    expect(poolBounds(get('Pool'))).toEqual(pool);
    expect(get('B').x).toBe(240);
    for (const comment of comments()) {
      expect(overlaps(comment, get('B'))).toBe(false);
    }
    expect(overlaps(comments()[0], comments()[1])).toBe(false);

    visibility().setVisible(false);
    expect(await saveXML()).toBe(before);
  });

  it('treats lanes as background, not as obstacles', async () => {
    // Flow nodes are diagram children of the pool, not of their lane. A lane
    // that counted as an obstacle would cover every position and every
    // association path, and each comment would fall back to overlapping.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  id="Defs" targetNamespace="https://example.invalid/bpmn">
  <bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P" /></bpmn:collaboration>
  <bpmn:process id="P" isExecutable="false">
    <bpmn:laneSet id="LS">
      <bpmn:lane id="L1"><bpmn:flowNodeRef>A</bpmn:flowNodeRef><bpmn:flowNodeRef>B</bpmn:flowNodeRef></bpmn:lane>
      <bpmn:lane id="L2" />
    </bpmn:laneSet>
    <bpmn:task id="A" /><bpmn:task id="B" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="C">
    <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true"><dc:Bounds x="50" y="50" width="900" height="400"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="L1_di" bpmnElement="L1" isHorizontal="true"><dc:Bounds x="80" y="50" width="870" height="200"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="L2_di" bpmnElement="L2" isHorizontal="true"><dc:Bounds x="80" y="250" width="870" height="200"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="130" y="110" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="270" y="110" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
    await createModeler({ xml });
    map('A');
    const before = await saveXML();

    visibility().setVisible(true);
    expect(comments()).toHaveLength(1);
    const [ comment ] = comments();
    expect(overlaps(comment, get('B'))).toBe(false);
    expect(overlaps(comment, get('A'))).toBe(false);
    // Inside the pool, where there is room.
    expect(comment.x).toBeGreaterThanOrEqual(get('Pool').x);
    expect(comment.x + comment.width).toBeLessThanOrEqual(get('Pool').x + get('Pool').width);
    expect(comment.y).toBeGreaterThanOrEqual(get('Pool').y);
    expect(comment.y + comment.height).toBeLessThanOrEqual(get('Pool').y + get('Pool').height);

    visibility().setVisible(false);
    expect(await saveXML()).toBe(before);
  });

  it('restores the switch when importing a diagram with generated comments', async () => {
    await createModeler();
    map('A');
    visibility().setVisible(true);
    const xml = await saveXML();
    modeler.destroy();

    await createModeler({ xml });
    expect(visibility().isVisible()).toBe(true);
    expect(comments()).toHaveLength(1);
    expect(badgeCount(comments()[0].id)).toBe('1');
    expect(modeler.get('commandStack').canUndo()).toBe(false);

    visibility().setVisible(false);
    expect(await saveXML()).not.toContain('textAnnotation');
  });

  it('generates comments after import when showComments is configured, without an undo step', async () => {
    await createModeler();
    map('A');
    const xml = await saveXML();
    modeler.destroy();

    await createModeler({
      xml,
      modules: [ FhirMappingDiagramModule, { fhirMappingPropertiesConfig: [ 'value', { showComments: true } ] } ]
    });
    expect(visibility().isVisible()).toBe(true);
    expect(comments()).toHaveLength(1);
    expect(modeler.get('commandStack').canUndo()).toBe(false);

    visibility().setVisible(false);
    expect(await saveXML()).toBe(xml);
  });

  it('shows comments independently of the badge switch', async () => {
    await createModeler();
    map('A');
    modeler.get('fhirMappingBadgeRenderer').setVisible(false);
    visibility().setVisible(true);
    expect(comments()).toHaveLength(1);
    expect(badge(comments()[0].id)).toBeNull();
    expect(badge('A')).toBeNull();
  });
});
