// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { MT_NS, PROCESS_DIAGRAM, conceptMapXml } from '../helpers/bpmn-js-dom.js';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import BpmnViewer from 'bpmn-js/lib/Viewer.js';
import FhirMappingDiagramModule, {
  BADGES_CHANGED_EVENT,
  COMMENTS_CHANGED_EVENT,
  createFhirMappingDiagramModule,
  getGeneratedCommentLines,
  isGeneratedComment
} from '../../src/diagram/index.js';
import { getCanonicalShortName, getFhirVersionName, getMappedVersionNames } from '../../src/diagram/generated-comment.js';
import { addMapping, removeMapping, updateMapping } from '../../src/services/MappingModeling.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import FhirMappingModdleDescriptor from '../../src/moddle/fhir-mapping.json' with { type: 'json' };
import medicalTerminologyModdle from '../fixtures/medical-terminology.moddle.json' with { type: 'json' };

const BADGE_RADIUS = 12;

let modeler;

async function createModeler({ modules = [ FhirMappingDiagramModule ], xml = PROCESS_DIAGRAM, Diagram = BpmnModeler } = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  modeler = new Diagram({
    container,
    additionalModules: modules,
    moddleExtensions: { fm: FhirMappingModdleDescriptor, mt: medicalTerminologyModdle }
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
    // The centre sits outside the corner, clear of the task-type marker.
    expect(badgeCentre(badge('A'))).toEqual({ x: -13, y: -13 });
    expect(badge('B')).toBeNull();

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

  it('names the FHIR versions when an element is mapped for more than one', async () => {
    await createModeler();
    map('A', [ '4.0.1', '5.0.0' ].map(fhirVersion => ({ resourceType: 'Observation', fhirVersion })));
    expect(badgeCount('A')).toBe('2');
    expect(badge('A').getAttribute('aria-label')).toBe('2 FHIR mapping(s) for R4, R5');
    expect(badge('A').querySelector('title').textContent).toBe('2 FHIR mapping(s) for R4, R5');

    // One undo step for both mappings.
    modeler.get('commandStack').undo();
    expect(badge('A')).toBeNull();
    expect(modeler.get('commandStack').canUndo()).toBe(false);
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
    // The only difference to the unannotated diagram is the mapping itself.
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

  it('keeps the badge of a sequence flow in place when badges are switched off and on', async () => {
    await createModeler();
    map('F2');
    const before = badge('F2').getAttribute('transform');
    const badges = modeler.get('fhirMappingBadgeRenderer');

    badges.setVisible(false);
    expect(badge('F2')).toBeNull();
    badges.setVisible(true);
    expect(badge('F2').getAttribute('transform')).toBe(before);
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

  it('leaves room for the icon of bpmn-js-bpmnlint', async () => {
    await createModeler({ xml: PROCESS_DIAGRAM.replace('<bpmn:task id="B"', '<bpmn:exclusiveGateway id="B"') });
    // An overlay of 20 px, 7 px up and left of the corner (its position in bpmn-js-bpmnlint 0.25.0).
    const icon = { x: -7 + 10, y: -7 + 10, radius: 10 };
    for (const id of [ 'S', 'A', 'B' ]) {
      map(id);
      const centre = badgeCentre(badge(id));
      expect(Math.hypot(centre.x - icon.x, centre.y - icon.y), id).toBeGreaterThanOrEqual(BADGE_RADIUS + icon.radius);
    }
    // The badge of a generated comment stays on the corner.
    visibility().setVisible(true);
    expect(badgeCentre(badge(commentOf('A').id))).toEqual({ x: 0, y: 0 });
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
  it('names FHIR versions and shortens canonical URLs', () => {
    expect(getFhirVersionName('4.0.1')).toBe('R4');
    expect(getFhirVersionName('R4B')).toBe('R4B');
    expect(getFhirVersionName('5.0')).toBe('R5');
    // A version no release is known for is shown as stored in the diagram.
    expect(getFhirVersionName('9.9.9')).toBe('9.9.9');
    expect(getFhirVersionName('constructor')).toBe('constructor');
    expect(getFhirVersionName(undefined)).toBe('');
    expect(getMappedVersionNames([
      { fhirVersion: '5.0.0' }, { fhirVersion: '4.0.1' }, {}, { fhirVersion: '4.0' }
    ])).toEqual([ 'R5', 'R4' ]);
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
          { path: 'Observation.status', value: 'final' },
          { path: 'Observation.category', system: 'https://example.invalid/cs', value: 'SYN-001' },
          { path: 'Observation.value', system: 'https://example.invalid/cs', value: 'SYN-002', valueType: 'CodeableConcept' },
          { path: 'Observation.value', valueType: 'Quantity' },
          { path: 'Observation.code', annotationRef: 'mt-ann-1' }
        ]
      },
      { profile: 'https://example.invalid/fhir/StructureDefinition/only-profile' },
      { resourceType: 'Task', label: 'Task' }
    ])).toEqual([
      'FHIR: Observation "Synthetic vital sign" (R4) · role output · profile synthetic-vitals · ext Ext A, ext-b',
      '- Observation.status = final',
      '- Observation.category = https://example.invalid/cs|SYN-001',
      '- Observation.value = https://example.invalid/cs|SYN-002 (CodeableConcept)',
      '- Observation.value (Quantity)',
      '- Observation.code ← mt-ann-1',
      'FHIR: profile only-profile',
      'FHIR: Task'
    ]);
    expect(getGeneratedCommentLines([])).toEqual([]);
  });
});

// NFR-02: labels, URLs and versions come from FHIR packages and from the
// diagram file. Both are untrusted, so the diagram shows them as text.
describe('untrusted content in badge and comment', () => {
  const IMG = '<img src="x" onerror="__fmUntrusted = true">';
  const SCRIPT = '<script>__fmUntrusted = true</script>';
  const LINK = '<a href="javascript:__fmUntrusted = true">link</a>';
  const HOSTILE = {
    resourceType: 'Observation',
    fhirVersion: `9.9.9${IMG}`,
    label: `Label ${IMG}`,
    profile: 'javascript:__fmUntrusted=true<b>',
    extensions: [ { url: 'javascript:__fmUntrusted=true//extension', label: `Extension ${LINK}` } ],
    elements: [ { path: 'Observation.status', value: SCRIPT, valueType: 'code' } ]
  };

  const markupIn = (node) =>
    [ ...node.querySelectorAll('img, script, a, b, iframe, object, embed, foreignObject, image, [href], [src]') ]
      .map(found => found.outerHTML);

  /**
   * No element, attribute or link that markup or a URL in the data could have
   * created: none at all, or only what was there before the data.
   */
  function expectTextOnly(node, before = []) {
    expect(globalThis.__fmUntrusted).toBeUndefined();
    expect(markupIn(node)).toEqual(before);
    for (const child of node.querySelectorAll('*')) {
      expect(child.getAttributeNames().filter(name => name.startsWith('on') || name === 'xlink:href')).toEqual([]);
    }
  }

  afterEach(() => { delete globalThis.__fmUntrusted; });

  it('draws markup in mapping data as text, in the diagram and in the SVG export', async () => {
    await createModeler();
    // Some releases of bpmn-js name the process in a link of their own.
    const ownLinks = markupIn(modeler.get('canvas').getContainer());
    map('A', [ HOSTILE, { resourceType: 'Observation', fhirVersion: '4.0.1' } ]);
    visibility().setVisible(true);

    // The badge names the FHIR versions of the mappings in its title.
    expect(badge('A').querySelector('title').textContent).toBe(`2 FHIR mapping(s) for 9.9.9${IMG}, R4`);
    expect(badge('A').getAttribute('aria-label')).toBe(`2 FHIR mapping(s) for 9.9.9${IMG}, R4`);
    expectTextOnly(gfx('A'));

    const comment = commentOf('A');
    // Long lines are wrapped, so compare without white space.
    const tight = (text) => text.replace(/\s+/g, '');
    const drawn = tight(gfx(comment.id).querySelector('text').textContent);
    expect(tight(comment.businessObject.text)).toContain(tight(`"Label ${IMG}"`));
    for (const text of [ `Label ${IMG}`, 'profile javascript:__fmUntrusted=true<b>', `ext Extension ${LINK}`, `Observation.status = ${SCRIPT}` ]) {
      expect(drawn).toContain(tight(text));
    }
    expectTextOnly(gfx(comment.id));
    expectTextOnly(modeler.get('canvas').getContainer(), ownLinks);

    // The export escapes the text; parsed again it holds no such element either.
    const { svg } = await modeler.saveSVG();
    const exported = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(exported.querySelector('parsererror')).toBeNull();
    expect(exported.documentElement.textContent).toContain(`9.9.9${IMG}`);
    expectTextOnly(exported.documentElement);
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
      .replace('xmlns:di=', `xmlns:mt="${MT_NS}" xmlns:di=`)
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

  it('follows mappings that the application changes with modeling.updateProperties', async () => {
    await createModeler();
    map('B');
    visibility().setVisible(true);

    modeler.get('modeling').updateProperties(get('B'), { extensionElements: undefined });
    expect(comments()).toHaveLength(0);
    modeler.get('commandStack').undo();
    expect(comments()).toHaveLength(1);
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

describe('generated comments – review regressions', () => {
  const HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
  id="Defs" targetNamespace="https://example.invalid/bpmn">`;
  const mapped = `<bpmn:extensionElements>${conceptMapXml(`
    <target id="fm-map-1"><code value="Observation" /><equivalence value="relatedto" /></target>`)}
  </bpmn:extensionElements>`;

  it('creates the comment on the plane of its target, not on the displayed plane', async () => {
    const xml = `${HEAD}
  <bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P" /></bpmn:collaboration>
  <bpmn:process id="P" isExecutable="false">
    <bpmn:task id="A">${mapped}</bpmn:task>
    <bpmn:subProcess id="Sub"><bpmn:task id="Inner" /></bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="C">
    <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true"><dc:Bounds x="0" y="0" width="600" height="200"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="450" y="60" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Sub_di" bpmnElement="Sub" isExpanded="false"><dc:Bounds x="100" y="60" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="D2"><bpmndi:BPMNPlane id="PL2" bpmnElement="Sub">
    <bpmndi:BPMNShape id="Inner_di" bpmnElement="Inner"><dc:Bounds x="700" y="60" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
    await createModeler({ xml });
    const canvas = modeler.get('canvas');
    const mainRoot = canvas.findRoot(get('A'));
    canvas.setRootElement(canvas.findRoot('Sub_plane'));
    expect(canvas.getRootElement()).not.toBe(mainRoot);

    visibility().setVisible(true);
    const comment = commentOf('A');
    expect(comment).toBeDefined();
    expect(canvas.findRoot(comment)).toBe(mainRoot);
    // The task of the other plane is no obstacle on this one.
    // (it lies where the comment goes: right next to the target)
    expect(comment.x).toBe(get('A').x + get('A').width + 30);
    expect(overlaps(comment, get('Inner'))).toBe(true);
    const saved = await saveXML();
    expect(/<bpmn:subProcess id="Sub">[\s\S]*<\/bpmn:subProcess>/.exec(saved)[0]).not.toContain('textAnnotation');
    expect(/<bpmndi:BPMNPlane id="PL2"[\s\S]*?<\/bpmndi:BPMNPlane>/.exec(saved)[0]).not.toContain('TextAnnotation');
  });

  it('leaves the external label of a target where it is', async () => {
    const xml = `${HEAD}
  <bpmn:process id="P" isExecutable="false">
    <bpmn:exclusiveGateway id="G" name="G?">${mapped}</bpmn:exclusiveGateway>
    <bpmn:task id="T" />
    <bpmn:sequenceFlow id="F" sourceRef="G" targetRef="T" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="P">
    <bpmndi:BPMNShape id="G_di" bpmnElement="G" isMarkerVisible="true"><dc:Bounds x="345" y="75" width="50" height="50"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="T_di" bpmnElement="T"><dc:Bounds x="320" y="200" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="F_di" bpmnElement="F"><di:waypoint x="370" y="125"/><di:waypoint x="370" y="200"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
    await createModeler({ xml });
    const label = get('G').label;
    expect(label).toBeDefined();
    const position = { x: label.x, y: label.y };
    const before = await saveXML();

    visibility().setVisible(true);
    expect(commentOf('G')).toBeDefined();
    expect(get('G').label).toBe(label);
    expect(label.labelTarget).toBe(get('G'));
    expect({ x: label.x, y: label.y }).toEqual(position);

    // also when the comment is updated in place
    updateMapping(get('G'), getMappings(get('G'))[0], { label: 'A considerably longer label than before' }, ctx());
    expect({ x: label.x, y: label.y }).toEqual(position);

    modeler.get('commandStack').undo();
    visibility().setVisible(false);
    expect({ x: label.x, y: label.y }).toEqual(position);
    expect(await saveXML()).toBe(before);
  });

  it('gives a pasted element with mappings its comment, in the same undo step', async () => {
    await createModeler();
    map('A');
    visibility().setVisible(true);
    expect(comments()).toHaveLength(1);

    const copyPaste = modeler.get('copyPaste');
    copyPaste.copy([ get('A') ]);
    const [ pasted ] = copyPaste.paste({ element: modeler.get('canvas').getRootElement(), point: { x: 300, y: 400 } })
      .filter(element => element.type === 'bpmn:Task');
    expect(getMappings(pasted)).toHaveLength(1);
    expect(comments()).toHaveLength(2);
    expect(commentOf(pasted.id).businessObject.text).toContain('FHIR: Observation');

    modeler.get('commandStack').undo();
    expect(get(pasted.id)).toBeUndefined();
    expect(comments()).toHaveLength(1);

    // an element created with a prepared business object
    const businessObject = modeler.get('bpmnFactory').create('bpmn:Task');
    const shape = modeler.get('elementFactory').createShape({ type: 'bpmn:Task', businessObject });
    const created = modeler.get('modeling').createShape(shape, { x: 300, y: 600 }, modeler.get('canvas').getRootElement());
    expect(commentOf(created.id)).toBeUndefined();
    map(created.id);
    expect(commentOf(created.id)).toBeDefined();
  });

  it('completes the comments of a diagram that was saved with comments for some mappings only', async () => {
    await createModeler();
    map('A');
    visibility().setVisible(true);
    const partial = (await saveXML()).replace('<bpmn:task id="B" name="Synthetic task B" />', `<bpmn:task id="B" name="Synthetic task B">${mapped}</bpmn:task>`);
    modeler.destroy();

    await createModeler({ xml: partial });
    expect(visibility().isVisible()).toBe(true);
    expect(comments()).toHaveLength(2);
    expect(commentOf('B').businessObject.text).toContain('FHIR: Observation');
    expect(modeler.get('commandStack').canUndo()).toBe(false);
  });

  it('updates a comment in place: position, ids and association stay', async () => {
    await createModeler();
    const mapping = map('A');
    visibility().setVisible(true);
    const comment = commentOf('A');
    expect(Number.isInteger(comment.x) && Number.isInteger(comment.y)).toBe(true);
    const association = comment.incoming[0] || comment.outgoing[0];

    modeler.get('modeling').moveShape(comment, { x: 0, y: 200 });
    const moved = { x: comment.x, y: comment.y };
    updateMapping(get('A'), mapping, { role: 'output', label: 'A label that makes the comment wider' }, ctx());

    expect(comments()).toEqual([ comment ]);
    expect(commentOf('A')).toBe(comment);
    expect(comment.incoming[0] || comment.outgoing[0]).toBe(association);
    expect({ x: comment.x, y: comment.y }).toEqual(moved);
    expect(comment.businessObject.text).toContain('role output');
    expect(gfx(comment.id).textContent).toContain('role output');

    modeler.get('commandStack').undo();
    expect(comment.businessObject.text).not.toContain('role output');
    expect({ x: comment.x, y: comment.y }).toEqual(moved);
    modeler.get('commandStack').redo();
    expect(comment.businessObject.text).toContain('role output');
  });

  it('places comments on whole pixels', async () => {
    await createModeler();
    for (const label of [ 'a', 'ab', 'abc', 'abcd' ]) {
      map('A', { resourceType: 'Observation', label });
    }
    map('F2', { resourceType: 'Task' });
    visibility().setVisible(true);
    for (const comment of comments()) {
      expect([ comment.x, comment.y ].every(Number.isInteger), `${comment.x},${comment.y}`).toBe(true);
    }
  });

  it('removes a generated comment together with its association', async () => {
    await createModeler();
    const mapping = map('A');
    visibility().setVisible(true);
    const comment = commentOf('A');
    const association = comment.incoming[0] || comment.outgoing[0];

    modeler.get('modeling').removeConnection(association);
    expect(comments()).toHaveLength(0);

    // the next edit brings one comment back, not two
    updateMapping(get('A'), mapping, { role: 'output' }, ctx());
    expect(comments()).toHaveLength(1);
    modeler.get('modeling').removeShape(get('A'));
    expect(comments()).toHaveLength(0);

    // one undo step each
    const commandStack = modeler.get('commandStack');
    commandStack.undo();
    expect(comments()).toHaveLength(1);
    commandStack.undo();
    expect(comments()).toHaveLength(0);
    commandStack.undo();
    expect(comments()).toEqual([ comment ]);
    expect(commentOf('A')).toBe(comment);

    // deleting the comment itself still works
    modeler.get('modeling').removeElements([ comment ]);
    expect(comments()).toHaveLength(0);
    expect(get('A')).toBeDefined();
  });
});

// Both services have the type FhirMappingVisibilityService; the documentation says how they differ.
// The root of a plane has a size in bpmn-js but no position: there is no place
// for a comment on it. A collapsed sub-process is drawn twice, as a shape in
// its parent plane and as the root of its own plane.
describe('generated comments of an element that is the root of a plane', () => {
  const HEAD = PROCESS_DIAGRAM.slice(0, PROCESS_DIAGRAM.indexOf('<bpmn:process'));
  const COLLABORATION = `${HEAD}
  <bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P" /></bpmn:collaboration>
  <bpmn:process id="P" isExecutable="false"><bpmn:task id="A" /></bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="C">
    <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true"><dc:Bounds x="0" y="0" width="600" height="200"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="100" y="60" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
  const COLLAPSED = `${HEAD}
  <bpmn:process id="P" isExecutable="false">
    <bpmn:task id="A" />
    <bpmn:subProcess id="Sub"><bpmn:task id="Inner" /></bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="P">
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="100" y="60" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Sub_di" bpmnElement="Sub" isExpanded="false"><dc:Bounds x="100" y="240" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="D2"><bpmndi:BPMNPlane id="PL2" bpmnElement="Sub">
    <bpmndi:BPMNShape id="Inner_di" bpmnElement="Inner"><dc:Bounds x="180" y="160" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

  // `mapped`: the elements that get a mapping, in this order. `commented`: the elements
  // that have a comment then, each with an element of the plane the comment must be on.
  const CASES = [
    [ 'the process', { xml: PROCESS_DIAGRAM, mapped: [ 'P', 'A' ], commented: { A: 'P' } } ],
    [ 'the collaboration', { xml: COLLABORATION, mapped: [ 'C', 'A' ], commented: { A: 'Pool' } } ],
    [ 'a collapsed sub-process, by its shape', {
      xml: COLLAPSED, mapped: [ 'Sub', 'A', 'Inner' ], commented: { Sub: 'P', A: 'P', Inner: 'Sub_plane' }
    } ],
    [ 'a collapsed sub-process, by its plane', {
      xml: COLLAPSED, mapped: [ 'Sub_plane', 'A', 'Inner' ], commented: { Sub: 'P', A: 'P', Inner: 'Sub_plane' }
    } ]
  ];

  function expectComments(commented) {
    const canvas = modeler.get('canvas');
    expect(comments()).toHaveLength(Object.keys(commented).length);
    for (const id of Object.keys(commented)) {
      const comment = commentOf(id);
      expect(comment, id).toBeDefined();
      expect([ comment.x, comment.y, comment.width, comment.height ].every(Number.isFinite), id).toBe(true);
      expect(canvas.findRoot(comment), id).toBe(canvas.findRoot(get(commented[id])));
    }
  }

  /** What the file says about comments: annotations, associations and shapes without values. */
  function countIn(xml) {
    const count = (pattern) => (xml.match(pattern) || []).length;
    return {
      annotations: count(/<bpmn:textAnnotation /g),
      associations: count(/<bpmn:association /g),
      drawn: count(/<bpmndi:BPMNShape [^>]*bpmnElement="TextAnnotation_/g),
      emptyBounds: count(/<dc:Bounds \/>/g)
    };
  }

  /** bpmn-js may write the shapes and edges of an opened file in another order. */
  const inAnyOrder = (xml) => xml.split('\n').sort();

  async function reopen(xml) {
    modeler.destroy();
    const container = document.createElement('div');
    document.body.appendChild(container);
    modeler = new BpmnModeler({
      container,
      additionalModules: [ FhirMappingDiagramModule ],
      moddleExtensions: { fm: FhirMappingModdleDescriptor, mt: medicalTerminologyModdle }
    });
    return modeler.importXML(xml);
  }

  it.each(CASES)('%s: the comments leave it out, also after saving and reopening', async (_, { xml, mapped, commented }) => {
    const number = Object.keys(commented).length;
    const expected = { annotations: number, associations: number, drawn: number, emptyBounds: 0 };
    await createModeler({ xml });
    mapped.forEach(id => map(id));
    const before = await saveXML();
    const commandStack = modeler.get('commandStack');

    visibility().setVisible(true);
    expectComments(commented);
    const shown = await saveXML();
    expect(countIn(shown)).toEqual(expected);

    // one step, which leaves nothing behind
    commandStack.undo();
    expect(visibility().isVisible()).toBe(false);
    expect(await saveXML()).toBe(before);
    commandStack.redo();
    expectComments(commented);
    expect(await saveXML()).toBe(shown);
    visibility().setVisible(false);
    expect(comments()).toHaveLength(0);
    expect(await saveXML()).toBe(before);

    // the saved file opens as it was saved, and nothing is missing in it
    const { warnings } = await reopen(shown);
    expect(warnings).toEqual([]);
    expect(visibility().isVisible()).toBe(true);
    expectComments(commented);
    expect(modeler.get('commandStack').canUndo()).toBe(false);
    expect(inAnyOrder(await saveXML())).toEqual(inAnyOrder(shown));
    visibility().setVisible(false);
    expect(await saveXML()).toBe(before);
  });

  it.each(CASES)('%s: mapped while the comments are shown', async (_, { xml, mapped, commented }) => {
    const number = Object.keys(commented).length;
    const expected = { annotations: number, associations: number, drawn: number, emptyBounds: 0 };
    await createModeler({ xml });
    const commandStack = modeler.get('commandStack');
    visibility().setVisible(true);
    const empty = await saveXML();

    mapped.forEach(id => map(id));
    expectComments(commented);
    const shown = await saveXML();
    expect(countIn(shown)).toEqual(expected);

    // every mapping is one step, with its comment
    mapped.forEach(() => commandStack.undo());
    expect(await saveXML()).toBe(empty);
    mapped.forEach(() => commandStack.redo());
    expectComments(commented);
    expect(await saveXML()).toBe(shown);

    const { warnings } = await reopen(shown);
    expect(warnings).toEqual([]);
    expectComments(commented);
    expect(inAnyOrder(await saveXML())).toEqual(inAnyOrder(shown));

    // without the comments, the file has the mappings and nothing else
    visibility().setVisible(false);
    const hidden = await saveXML();
    expect(hidden.replace(/\s*<bpmn:extensionElements>[\s\S]*?<\/bpmn:extensionElements>/g, '')).not.toMatch(/fm:|TextAnnotation|Association/);
    expect(hidden.match(/<ConceptMap /g)).toHaveLength(mapped.length);
  });

  it('keeps the comment of a collapsed sub-process in step with edits on its plane', async () => {
    await createModeler({ xml: COLLAPSED });
    const mapping = map('Sub');
    visibility().setVisible(true);
    const comment = commentOf('Sub');

    updateMapping(get('Sub_plane'), mapping, { role: 'output' }, ctx());
    expect(comments()).toEqual([ comment ]);
    expect(comment.businessObject.text).toContain('role output');
    modeler.get('commandStack').undo();
    expect(comment.businessObject.text).not.toContain('role output');

    removeMapping(get('Sub_plane'), mapping, ctx());
    expect(comments()).toHaveLength(0);
    modeler.get('commandStack').undo();
    expect(comments()).toEqual([ comment ]);
  });

  it('opens a file that an earlier version saved with a comment without bounds, and saves it without', async () => {
    await createModeler({ xml: COLLAPSED });
    map('Sub');
    const before = await saveXML();
    visibility().setVisible(true);
    // what stayed of a comment on the root: a shape without values and without an annotation
    const damaged = (await saveXML()).replace('</bpmndi:BPMNPlane>', `
      <bpmndi:BPMNShape id="TextAnnotation_x_di" bpmnElement="TextAnnotation_x"><dc:Bounds /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>`);

    const { warnings } = await reopen(damaged);
    expect(warnings.map(({ message }) => message)).toContain('unresolved reference <TextAnnotation_x>');
    expectComments({ Sub: 'P' });
    expect(countIn(await saveXML())).toEqual({ annotations: 1, associations: 1, drawn: 1, emptyBounds: 0 });
    visibility().setVisible(false);
    expect(await saveXML()).toBe(before);
  });

  it('shows the badge of a mapped collapsed sub-process on its shape only', async () => {
    await createModeler({ xml: COLLAPSED });
    map('Sub_plane');
    expect(badgeCount('Sub')).toBe('1');
    expect(badge('Sub_plane')).toBeNull();
  });
});

describe('the switches of the badges and of the comments', () => {
  /** Switch a service on or off as the host does; returns what that did. */
  async function toggle(service, event) {
    const before = await saveXML();
    const events = [];
    modeler.get('eventBus').on(event, ({ visible }) => events.push(visible));
    modeler.get('commandStack').clear();
    service.setVisible(!service.isVisible());
    const result = { edits: (await saveXML()) !== before, undoable: modeler.get('commandStack').canUndo() };
    if (result.undoable) modeler.get('commandStack').undo();
    return { ...result, events: events.length };
  }

  it('change the view, and the diagram', async () => {
    await createModeler();
    map('A');
    expect(await toggle(modeler.get('fhirMappingBadgeRenderer'), BADGES_CHANGED_EVENT))
      .toEqual({ edits: false, undoable: false, events: 1 });
    expect(await toggle(visibility(), COMMENTS_CHANGED_EVENT))
      .toEqual({ edits: true, undoable: true, events: 2 });
  });

  it('work in a viewer, and throw there', async () => {
    await createModeler({ Diagram: BpmnViewer });
    const badges = modeler.get('fhirMappingBadgeRenderer');
    badges.setVisible(false);
    expect(badges.isVisible()).toBe(false);
    expect(() => visibility().setVisible(true)).toThrow('requires a bpmn-js modeler');
    // Nothing to do is no error.
    expect(() => visibility().setVisible(false)).not.toThrow();
  });
});

describe('options of the diagram module', () => {
  /** What the two services do after the import of a diagram with a mapping. */
  async function show(...modules) {
    await createModeler();
    map('A');
    const xml = await saveXML();
    modeler.destroy();
    await createModeler({ xml, modules });
    return { badges: badge('A') !== null, comments: comments().length > 0 };
  }

  const panelConfig = config => ({ fhirMappingPropertiesConfig: [ 'value', config ] });

  it('shows the badges and no comments by default', async () => {
    expect(await show(FhirMappingDiagramModule)).toEqual({ badges: true, comments: false });
    expect(await show(createFhirMappingDiagramModule())).toEqual({ badges: true, comments: false });
  });

  it('are given to the factory of the module, or as fhirMappingDiagramConfig', async () => {
    const options = { showBadges: false, showComments: true };
    expect(await show(createFhirMappingDiagramModule(options))).toEqual({ badges: false, comments: true });
    expect(await show(FhirMappingDiagramModule, { fhirMappingDiagramConfig: [ 'value', options ] }))
      .toEqual({ badges: false, comments: true });
  });

  it('win over those of the properties panel, which stay as a fallback for what is not given', async () => {
    const old = panelConfig({ showBadges: false, showComments: true });
    expect(await show(createFhirMappingDiagramModule({ showBadges: true, showComments: false }), old))
      .toEqual({ badges: true, comments: false });
    expect(await show(createFhirMappingDiagramModule({ showBadges: true }), old)).toEqual({ badges: true, comments: true });
    expect(await show(createFhirMappingDiagramModule({ showBadges: undefined }), old)).toEqual({ badges: false, comments: true });
  });

  it('are checked', () => {
    expect(() => createFhirMappingDiagramModule({ showBadges: 'no' })).toThrow(new TypeError('showBadges must be a boolean.'));
    expect(() => createFhirMappingDiagramModule({ showBadge: false })).toThrow('showBadge');
    for (const options of [ null, [], 'showBadges' ]) {
      expect(() => createFhirMappingDiagramModule(options)).toThrow(TypeError);
    }
  });
});
