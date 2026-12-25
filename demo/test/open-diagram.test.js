// @vitest-environment jsdom

// A file that cannot be shown must not cost the user the open diagram.

import '../../extension/test/helpers/bpmn-js-dom.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { importOrKeepDiagram } from '../src/open-diagram.js';
import labOrder from '../../examples/valid/lab-order.bpmn?raw';
import minimal from '../../examples/valid/minimal-valid.bpmn?raw';

const LAYOUT = /<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/;
const START_BOUNDS = /<dc:Bounds x="160"[^>]*\/>/;
const TASK_BOUNDS = /<dc:Bounds x="250"[^>]*\/>/;
const EMPTY_LABEL = '<bpmndi:BPMNLabel><dc:Bounds /></bpmndi:BPMNLabel>';

let modeler;
let imports;

beforeEach(async () => {
  modeler = new BpmnModeler({ container: document.createElement('div') });
  await importOrKeepDiagram(modeler, minimal);
  // an unsaved change
  modeler.get('modeling').updateProperties(modeler.get('elementRegistry').get('Task_1'), { name: 'Changed' });
  imports = [];
  modeler.get('eventBus').on('import.done', ({ error }) => { imports.push(error?.message); });
});

afterEach(() => modeler.destroy());

const save = async () => (await modeler.saveXML({ format: true })).xml;
const name = () => modeler.get('elementRegistry').get('Task_1')?.businessObject.name;

describe('opening a file', () => {
  it('takes the place of the open diagram', async () => {
    const { warnings } = await importOrKeepDiagram(modeler, labOrder);
    expect(warnings.map(({ message }) => message)).toEqual([]);
    expect(modeler.get('elementRegistry').get('Task_OrderTest')).toBeDefined();
    expect(modeler.get('elementRegistry').get('Task_1')).toBeUndefined();
  });

  it.each([
    [ 'without a layout', minimal.replace(LAYOUT, ''), /has no diagram layout \(bpmndi:BPMNDiagram\)/ ],
    [ 'with an empty layout', minimal.replace(LAYOUT, '<bpmndi:BPMNDiagram id="D" />'), /has no diagram layout/ ],
    [ 'with a layout, but without a process', minimal.replace(/<bpmn:process[\s\S]*<\/bpmn:process>/, ''), /has no process or collaboration/ ],
    [ 'with a shape without a size', minimal.replace(TASK_BOUNDS, '<dc:Bounds />'), /no size for the name of Task_1/ ],
    [ 'with a label without a size', minimal.replace(START_BOUNDS, `$&${EMPTY_LABEL}`), /no size for the name of Start_1/ ],
    [ 'with a label of a flow without a size',
      minimal.replace('id="Flow_1"', '$& name="Synthetic"').replace('<di:waypoint x="250" y="118" />', `$&${EMPTY_LABEL}`),
      /no size for the name of Flow_1/ ],
    [ 'with broken XML', minimal.replace('</bpmn:definitions>', ''), /unparsable content/ ],
    [ 'that is no BPMN', '<?xml version="1.0"?><note>Synthetic</note>', /failed to parse document as <bpmn:Definitions>/ ]
  ])('%s keeps the open diagram and its undo steps', async (_, xml, message) => {
    const before = await save();
    const task = modeler.get('elementRegistry').get('Task_1');
    modeler.get('selection').select(task);
    const selected = [];
    modeler.get('eventBus').on('selection.changed', ({ newSelection }) => { selected.push(newSelection.map(({ id }) => id)); });
    await expect(importOrKeepDiagram(modeler, xml)).rejects.toThrow(message);

    expect(imports).toEqual([ expect.stringMatching(message) ]);
    expect(await save()).toBe(before);
    // said again after the import, for the properties panel
    expect(selected.at(-1)).toEqual([ 'Task_1' ]);
    modeler.get('commandStack').undo();
    expect(name()).toBe('Record synthetic observation');
  });

  // bpmn-js draws what it can and says in the warnings what it corrected or left out.
  it.each([
    [ 'names no process', minimal.replace(' bpmnElement="Process_1"', ''), 'correcting missing bpmnElement', 'Task_1' ],
    [ 'names an unknown process', minimal.replace('bpmnElement="Process_1"', 'bpmnElement="Unknown"'), 'correcting missing bpmnElement', 'Task_1' ],
    [ 'has a shape without bounds', minimal.replace(TASK_BOUNDS, ''), 'element <bpmn:Task id="Task_1" /> referenced by', 'End_1' ],
    [ 'has an empty label that is not drawn', minimal.replace(TASK_BOUNDS, `$&${EMPTY_LABEL}`), undefined, 'Task_1' ]
  ])('opens a file whose layout %s', async (_, xml, message, drawn) => {
    const { warnings } = await importOrKeepDiagram(modeler, xml);
    if (message) expect(warnings.map(warning => warning.message)).toContainEqual(expect.stringContaining(message));
    else expect(warnings).toEqual([]);
    expect(modeler.get('elementRegistry').get(drawn)).toBeDefined();
    expect(modeler.get('commandStack').canUndo()).toBe(false);
    expect(await save()).not.toContain('Changed');
  });

  it('opens a file with a shape that belongs to nothing, as an earlier build could save it', async () => {
    const xml = minimal.replace('</bpmndi:BPMNPlane>', `
      <bpmndi:BPMNShape id="Gone_di" bpmnElement="Gone"><dc:Bounds /></bpmndi:BPMNShape></bpmndi:BPMNPlane>`);
    const { warnings } = await importOrKeepDiagram(modeler, xml);
    expect(warnings.map(({ message }) => message)).toContain('unresolved reference <Gone>');
    expect(name()).toBe('Record synthetic observation');
  });

  it('puts the open diagram back when a file fails while it is drawn', async () => {
    const before = await save();
    // jsdom has no layout: note what is read and set
    const view = { x: 10, y: 20, width: 300, height: 200 };
    const viewbox = vi.spyOn(modeler.get('canvas'), 'viewbox').mockReturnValue(view);
    // a plane can only be drawn for a process, a collaboration or a sub-process
    const xml = labOrder.replace(/(<bpmndi:BPMNPlane [^>]*bpmnElement=")[^"]+/, '$1Task_OrderTest');
    await expect(importOrKeepDiagram(modeler, xml)).rejects.toThrow(/unsupported bpmnElement/);

    expect(imports.at(-1)).toMatch(/unsupported bpmnElement/);
    expect(name()).toBe('Changed');
    expect(modeler.get('elementRegistry').get('Task_OrderTest')).toBeUndefined();
    expect(viewbox).toHaveBeenLastCalledWith(view);
    // and can be saved
    expect((await save()).split('\n').sort()).toEqual(before.split('\n').sort());
  });

  it('reports a first file that cannot be shown', async () => {
    const other = new BpmnModeler({ container: document.createElement('div') });
    const done = vi.fn(() => undefined);
    other.get('eventBus').on('import.done', done);
    await expect(importOrKeepDiagram(other, minimal.replace(LAYOUT, ''))).rejects.toThrow(/no diagram layout/);
    expect(done).toHaveBeenCalledOnce();
    other.destroy();
  });
});
