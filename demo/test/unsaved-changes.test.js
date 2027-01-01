// @vitest-environment jsdom

// Another diagram must not take the place of unsaved changes without a question.

import '../../extension/test/helpers/bpmn-js-dom.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { importOrKeepDiagram } from '../src/open-diagram.js';
import { trackUnsavedChanges } from '../src/unsaved-changes.js';
import labOrder from '../../examples/valid/lab-order.bpmn?raw';
import minimal from '../../examples/valid/minimal-valid.bpmn?raw';

let modeler;
let ask;
let unsaved;

beforeEach(async () => {
  modeler = new BpmnModeler({ container: document.createElement('div') });
  ask = vi.fn(() => false);
  unsaved = trackUnsavedChanges(modeler, ask);
  await importOrKeepDiagram(modeler, minimal);
  unsaved.reset();
});

afterEach(() => modeler.destroy());

const edit = () => modeler.get('modeling')
  .updateProperties(modeler.get('elementRegistry').get('Task_1'), { name: 'Changed' });

describe('unsaved changes', () => {
  it('asks nothing directly after opening', () => {
    expect(unsaved.mayReplace()).toBe(true);
    expect(unsaved.exist()).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks after an edit, and the answer decides', () => {
    edit();
    expect(unsaved.exist()).toBe(true);
    expect(unsaved.mayReplace()).toBe(false);
    ask.mockReturnValue(true);
    expect(unsaved.mayReplace()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks nothing after saving, and again after the next edit', () => {
    edit();
    unsaved.reset();
    expect(unsaved.mayReplace()).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    // An undo takes the diagram away from the saved file.
    modeler.get('commandStack').undo();
    expect(unsaved.mayReplace()).toBe(false);
  });

  it('still asks when a file could not be shown and the open diagram was put back', async () => {
    edit();
    // jsdom has no layout
    vi.spyOn(modeler.get('canvas'), 'viewbox').mockReturnValue({ x: 0, y: 0, width: 300, height: 200 });
    const broken = labOrder.replace(/(<bpmndi:BPMNPlane [^>]*bpmnElement=")[^"]+/, '$1Task_OrderTest');
    await expect(importOrKeepDiagram(modeler, broken)).rejects.toThrow(/unsupported bpmnElement/);
    // The import has emptied the undo history; the change is still there.
    expect(modeler.get('commandStack').canUndo()).toBe(false);
    expect(modeler.get('elementRegistry').get('Task_1').businessObject.name).toBe('Changed');
    expect(unsaved.exist()).toBe(true);
  });
});
