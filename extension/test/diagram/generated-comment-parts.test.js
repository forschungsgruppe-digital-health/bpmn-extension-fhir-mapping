// The parts `FhirMappingCommentVisibility` is composed of, each one on its own:
// no bpmn-js modeler, no DOM. The interplay in a real modeler is covered by
// FhirMappingDiagram.test.js.

import { describe, expect, it } from 'vitest';
import { setup } from '../helpers/moddle.js';
import { addMapping, removeMapping } from '../../src/services/MappingModeling.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { isGeneratedComment } from '../../src/diagram/generated-comment.js';
import {
  getCommentTarget,
  getCommentTargets,
  getDrawnElement,
  getGeneratedComments,
  getGeneratedCommentsOf,
  isBadgeTarget,
  isCommentTarget
} from '../../src/diagram/comment-targets.js';
import {
  COMPLETE_COMMAND,
  SET_VISIBLE_COMMAND,
  registerCommentCommands
} from '../../src/diagram/comment-commands.js';
import GeneratedCommentBehavior from '../../src/diagram/GeneratedCommentBehavior.js';
import GeneratedCommentFactory, {
  SET_TEXT_COMMAND,
  withFixedLabels
} from '../../src/diagram/GeneratedCommentFactory.js';
import GeneratedCommentState from '../../src/diagram/GeneratedCommentState.js';

const OBSERVATION = { resourceType: 'Observation', fhirVersion: '4.0.1' };

/** A synthetic diagram: one task with a size, a real moddle and a real command stack. */
function createDiagram() {
  const base = setup();
  const root = { id: 'Process_1', children: [] };
  const task = Object.assign(base.element, {
    x: 100, y: 100, width: 100, height: 80, incoming: [], outgoing: [], parent: root
  });
  const elements = [ task ];
  const elementRegistry = {
    getAll: () => [ ...elements ],
    get: (id) => elements.find(element => element.id === id)
  };
  return { ...base, root, task, elements, elementRegistry };
}

function addShape(diagram, id, type = 'bpmn:Task') {
  const shape = {
    id,
    businessObject: diagram.moddle.create(type, { id }),
    x: 300, y: 100, width: 100, height: 80, incoming: [], outgoing: [], parent: diagram.root
  };
  diagram.elements.push(shape);
  return shape;
}

/** Attach a generated comment to `target`, the way bpmn-js links the two. */
function attachComment(diagram, target, text, id = 'Comment_1') {
  const { moddle } = diagram;
  const businessObject = moddle.create('bpmn:TextAnnotation', {
    id,
    text,
    extensionElements: moddle.create('bpmn:ExtensionElements', {
      values: [ moddle.create('fm:GeneratedComment') ]
    })
  });
  const comment = {
    id, businessObject, x: 300, y: 300, width: 100, height: 30, incoming: [], outgoing: [], parent: diagram.root
  };
  const association = {
    id: `${id}_association`,
    businessObject: moddle.create('bpmn:Association'),
    source: target,
    target: comment,
    waypoints: [ { x: 200, y: 140 }, { x: 300, y: 315 } ],
    incoming: [],
    outgoing: []
  };
  target.outgoing.push(association);
  comment.incoming.push(association);
  diagram.elements.push(comment, association);
  return { comment, association };
}

/** Stands in for `GeneratedCommentFactory` and records what it is asked to do. */
function recordingComments(state, calls = []) {
  return {
    calls,
    isAvailable: () => true,
    getText: (mappings) => `text for ${mappings.length}`,
    create: (target) => calls.push([ 'create', target.id, state.syncing ]),
    update: (target, comment, text) => calls.push([ 'update', comment.id, text, state.syncing ]),
    remove: (comments) => {
      if (comments.length) {
        calls.push([ 'remove', comments.map(comment => comment.id), state.syncing ]);
      }
    },
    removeOne: (comment) => calls.push([ 'removeOne', comment.id, state.syncing ])
  };
}

describe('comment targets', () => {
  it('accepts sized shapes and connections, but no labels, annotations or empty elements', () => {
    const diagram = createDiagram();
    const annotation = addShape(diagram, 'Note_1', 'bpmn:TextAnnotation');

    expect(isCommentTarget(diagram.task)).toBe(true);
    expect(isCommentTarget({ waypoints: [ { x: 0, y: 0 }, { x: 10, y: 0 } ] })).toBe(true);
    expect(isCommentTarget({ waypoints: [ { x: 0, y: 0 } ] })).toBe(false);
    expect(isCommentTarget({ width: 0, height: 0 })).toBe(false);
    expect(isCommentTarget({ width: 90, height: 20, labelTarget: diagram.task })).toBe(false);
    expect(isCommentTarget(annotation)).toBe(false);
    expect(isCommentTarget(undefined)).toBe(false);
  });

  it('leaves out the root of a plane, which has a size but no position', () => {
    const diagram = createDiagram();
    const { x, y, ...withoutPosition } = diagram.task;
    expect(isCommentTarget(withoutPosition)).toBe(false);
    expect(isCommentTarget({ ...diagram.task, x: NaN, y: NaN })).toBe(false);
    addMapping(diagram.task, OBSERVATION, diagram.ctx);
    expect(isBadgeTarget(diagram.task)).toBe(true);
    expect(isBadgeTarget(withoutPosition)).toBe(false);
  });

  it('finds the shape of a collapsed sub-process from the root of its plane', () => {
    const diagram = createDiagram();
    const { task, root, elementRegistry } = diagram;
    const plane = { id: 'Task_plane', businessObject: task.businessObject, width: 100, height: 80 };
    const label = { id: 'Task_label', businessObject: task.businessObject, labelTarget: task, parent: root };
    diagram.elements.unshift(plane, label);

    expect(getDrawnElement(plane, elementRegistry)).toBe(task);
    expect(getDrawnElement(task, elementRegistry)).toBe(task);
    // a process has no shape
    expect(getDrawnElement({ id: 'P', businessObject: diagram.moddle.create('bpmn:Process') }, elementRegistry)).toBeUndefined();
    expect(getDrawnElement(undefined, elementRegistry)).toBeUndefined();
  });

  it('finds the targets with mappings and the generated comments, also through the association', () => {
    const diagram = createDiagram();
    const other = addShape(diagram, 'Task_Other');
    addShape(diagram, 'Note_1', 'bpmn:TextAnnotation');
    addMapping(diagram.task, OBSERVATION, diagram.ctx);
    const { comment } = attachComment(diagram, diagram.task, 'stale');

    expect(getCommentTargets(diagram.elementRegistry)).toEqual([ diagram.task ]);
    expect(getGeneratedComments(diagram.elementRegistry)).toEqual([ comment ]);
    expect(getGeneratedCommentsOf(diagram.task)).toEqual([ comment ]);
    // found from either end of the association, and not on unrelated elements
    diagram.task.outgoing.length = 0;
    diagram.task.incoming.push({ source: comment, target: diagram.task });
    expect(getGeneratedCommentsOf(diagram.task)).toEqual([ comment ]);
    expect(getGeneratedCommentsOf(other)).toEqual([]);
    expect(getGeneratedCommentsOf(undefined)).toEqual([]);
  });

  it('puts a badge on what has mappings and on its generated comment, which finds its target', () => {
    const diagram = createDiagram();
    addMapping(diagram.task, OBSERVATION, diagram.ctx);
    const { comment, association } = attachComment(diagram, diagram.task, 'stale');
    const note = addShape(diagram, 'Note_1', 'bpmn:TextAnnotation');

    expect([ diagram.task, comment ].map(isBadgeTarget)).toEqual([ true, true ]);
    expect([ note, association, { ...diagram.task, labelTarget: diagram.task }, undefined ].some(isBadgeTarget)).toBe(false);
    expect(getCommentTarget(comment)).toBe(diagram.task);
    // from the other end of the association as well, and not without one
    comment.incoming.length = 0;
    expect(getCommentTarget(comment)).toBeUndefined();
    comment.outgoing.push({ source: comment, target: diagram.task });
    expect(getCommentTarget(comment)).toBe(diagram.task);
  });
});

describe('GeneratedCommentState', () => {
  it('sets syncing for the duration of a call, nested and when the call throws', () => {
    const state = new GeneratedCommentState();
    expect(state).toMatchObject({ visible: false, syncing: false });

    const seen = state.withoutSync(() => {
      const inner = state.withoutSync(() => state.syncing);
      return [ inner, state.syncing ];
    });
    expect(seen).toEqual([ true, true ]);
    expect(state.syncing).toBe(false);

    expect(() => state.withoutSync(() => {
      throw new Error('synthetic');
    })).toThrow('synthetic');
    expect(state.syncing).toBe(false);
  });
});

describe('comment command handlers', () => {
  function createCommands() {
    const diagram = createDiagram();
    const state = new GeneratedCommentState();
    const comments = recordingComments(state);
    const applied = [];
    registerCommentCommands(diagram.commandStack, {
      state,
      comments,
      elementRegistry: diagram.elementRegistry,
      applyVisible: (visible) => {
        applied.push(visible);
        state.visible = visible;
      }
    });
    return { ...diagram, state, comments, applied };
  }

  it('setVisible regenerates all comments, switches the state and restores it on undo', () => {
    const commands = createCommands();
    addShape(commands, 'Task_Unmapped');
    addMapping(commands.task, OBSERVATION, commands.ctx);
    attachComment(commands, commands.task, 'stale');

    commands.commandStack.execute(SET_VISIBLE_COMMAND, { visible: true });

    expect(commands.comments.calls).toEqual([
      [ 'remove', [ 'Comment_1' ], true ],
      [ 'create', 'Task_Synthetic', true ]
    ]);
    expect(commands.state).toMatchObject({ visible: true, syncing: false });

    commands.commandStack.undo();
    expect(commands.applied).toEqual([ true, false ]);
    commands.commandStack.redo();
    expect(commands.applied).toEqual([ true, false, true ]);
  });

  it('setVisible(false) removes the comments and creates none', () => {
    const commands = createCommands();
    addMapping(commands.task, OBSERVATION, commands.ctx);
    attachComment(commands, commands.task, 'stale');
    commands.state.visible = true;

    commands.commandStack.execute(SET_VISIBLE_COMMAND, { visible: false });

    expect(commands.comments.calls).toEqual([ [ 'remove', [ 'Comment_1' ], true ] ]);
    expect(commands.applied).toEqual([ false ]);
    commands.commandStack.undo();
    expect(commands.applied).toEqual([ false, true ]);
  });

  it('complete creates only the comments that are missing', () => {
    const commands = createCommands();
    const second = addShape(commands, 'Task_Second');
    addMapping(commands.task, OBSERVATION, commands.ctx);
    addMapping(second, OBSERVATION, commands.ctx);
    attachComment(commands, commands.task, 'kept');

    commands.commandStack.execute(COMPLETE_COMMAND, {});

    expect(commands.comments.calls).toEqual([ [ 'create', 'Task_Second', true ] ]);
    expect(commands.state.syncing).toBe(false);
  });
});

describe('GeneratedCommentBehavior', () => {
  function createBehavior({ visible = true } = {}) {
    const diagram = createDiagram();
    const state = new GeneratedCommentState();
    state.visible = visible;
    const comments = recordingComments(state);
    // the factory stand-in is all the behaviour changes the diagram through
    const behavior = new GeneratedCommentBehavior(diagram.eventBus, {
      elementRegistry: diagram.elementRegistry,
      state,
      comments
    });
    return { ...diagram, state, comments, behavior, calls: comments.calls };
  }

  it('creates the comment of an element whose mappings were edited, within that command', () => {
    const test = createBehavior();

    addMapping(test.task, OBSERVATION, test.ctx);

    expect(test.calls).toEqual([ [ 'create', 'Task_Synthetic', true ] ]);
    expect(test.state.syncing).toBe(false);
  });

  it('steps aside while comments are hidden, while the extension changes them, and in a viewer', () => {
    const hidden = createBehavior({ visible: false });
    addMapping(hidden.task, OBSERVATION, hidden.ctx);
    expect(hidden.calls).toEqual([]);

    const syncing = createBehavior();
    syncing.state.withoutSync(() => addMapping(syncing.task, OBSERVATION, syncing.ctx));
    expect(syncing.calls).toEqual([]);

    const viewer = createBehavior();
    viewer.comments.isAvailable = () => false;
    addMapping(viewer.task, OBSERVATION, viewer.ctx);
    expect(viewer.calls).toEqual([]);
  });

  it('updates the one existing comment in place and leaves a current one alone', () => {
    const test = createBehavior();
    const { comment } = attachComment(test, test.task, 'stale');

    addMapping(test.task, OBSERVATION, test.ctx);
    expect(test.calls).toEqual([ [ 'update', 'Comment_1', 'text for 1', true ] ]);

    test.calls.length = 0;
    comment.businessObject.text = 'text for 2';
    addMapping(test.task, { resourceType: 'Patient', fhirVersion: '4.0.1' }, test.ctx);
    expect(test.calls).toEqual([]);
  });

  it('removes the comment with the last mapping and replaces duplicates by one comment', () => {
    const test = createBehavior();
    const mapping = addMapping(test.task, OBSERVATION, test.ctx);
    attachComment(test, test.task, 'text for 1');
    test.calls.length = 0;

    removeMapping(test.task, mapping, test.ctx);
    expect(getMappings(test.task.businessObject)).toHaveLength(0);
    expect(test.calls).toEqual([ [ 'remove', [ 'Comment_1' ], true ] ]);

    test.calls.length = 0;
    attachComment(test, test.task, 'text for 1', 'Comment_2');
    addMapping(test.task, OBSERVATION, test.ctx);
    expect(test.calls).toEqual([
      [ 'remove', [ 'Comment_1', 'Comment_2' ], true ],
      [ 'create', 'Task_Synthetic', true ]
    ]);
  });

  it('gives a created element its comment once the outermost command is done', () => {
    const test = createBehavior({ visible: false });
    addMapping(test.task, OBSERVATION, test.ctx);
    test.state.visible = true;
    const gone = { id: 'Task_Gone', businessObject: test.task.businessObject, width: 100, height: 80 };

    test.eventBus.fire('commandStack.preExecute', {});
    test.eventBus.fire('commandStack.preExecute', {});
    test.eventBus.fire('commandStack.shape.create.postExecuted', { context: { shape: test.task } });
    test.eventBus.fire('commandStack.shape.create.postExecuted', { context: { shape: gone } });
    test.eventBus.fire('commandStack.postExecuted', {});
    expect(test.calls).toEqual([]);

    test.eventBus.fire('commandStack.postExecuted', {});
    // only what is still part of the diagram, and only once
    expect(test.calls).toEqual([ [ 'create', 'Task_Synthetic', true ] ]);
    test.eventBus.fire('commandStack.preExecute', {});
    test.eventBus.fire('commandStack.postExecuted', {});
    expect(test.calls).toHaveLength(1);
  });

  it('does not note elements that the extension created itself, and forgets a command on reset', () => {
    const test = createBehavior({ visible: false });
    addMapping(test.task, OBSERVATION, test.ctx);
    test.state.visible = true;

    test.eventBus.fire('commandStack.preExecute', {});
    test.state.withoutSync(() => {
      test.eventBus.fire('commandStack.connection.create.postExecuted', { context: { connection: test.task } });
    });
    test.eventBus.fire('commandStack.postExecuted', {});
    expect(test.calls).toEqual([]);

    test.eventBus.fire('commandStack.preExecute', {});
    test.eventBus.fire('commandStack.shape.create.postExecuted', { context: { shape: test.task } });
    test.behavior.reset();
    test.eventBus.fire('commandStack.postExecuted', {});
    expect(test.calls).toEqual([]);
  });

  it('removes the generated comments of an element that is deleted', () => {
    const test = createBehavior();
    attachComment(test, test.task, 'text');

    test.eventBus.fire('commandStack.shape.delete.preExecute', { context: { shape: test.task } });

    expect(test.calls).toEqual([ [ 'remove', [ 'Comment_1' ], true ] ]);
  });

  it('removes a generated comment with its association, unless the comment is being deleted itself', () => {
    const test = createBehavior();
    const { comment, association } = attachComment(test, test.task, 'text');

    const context = { connection: association };
    test.eventBus.fire('commandStack.connection.delete.preExecute', { context });
    expect(context.fhirMappingEnds).toEqual([ test.task, comment ]);
    test.eventBus.fire('commandStack.connection.delete.postExecute', { context });
    expect(test.calls).toEqual([ [ 'removeOne', 'Comment_1', true ] ]);
    test.eventBus.fire('commandStack.connection.delete.postExecuted', { context });

    // deleting the comment deletes its association: no second removal
    test.calls.length = 0;
    test.eventBus.fire('commandStack.shape.delete.preExecute', { context: { shape: comment } });
    const nested = { connection: association };
    test.eventBus.fire('commandStack.connection.delete.preExecute', { context: nested });
    test.eventBus.fire('commandStack.connection.delete.postExecute', { context: nested });
    expect(test.calls).toEqual([]);

    // once that command is done the comment is no longer remembered
    test.eventBus.fire('commandStack.shape.delete.postExecuted', { context: { shape: comment } });
    test.eventBus.fire('commandStack.connection.delete.postExecute', { context: nested });
    expect(test.calls).toEqual([ [ 'removeOne', 'Comment_1', true ] ]);
  });

  it('leaves a deleted association alone while the extension removes the comment itself', () => {
    const test = createBehavior();
    const { association } = attachComment(test, test.task, 'text');
    const context = { connection: association };

    test.state.withoutSync(() => {
      test.eventBus.fire('commandStack.connection.delete.preExecute', { context });
      test.eventBus.fire('commandStack.connection.delete.postExecute', { context });
    });

    expect(test.calls).toEqual([]);
  });
});

describe('GeneratedCommentFactory', () => {
  const LINE_HEIGHT = 30;
  const textRenderer = {
    createText: () => ({ querySelectorAll: () => [] }),
    getDefaultStyle: () => ({}),
    getTextAnnotationBounds: (bounds, text) => ({
      x: 0, y: 0, width: bounds.width, height: LINE_HEIGHT * text.split('\n').length
    })
  };

  /** External labels of an element, like the collection diagram-js keeps. */
  function labelsOf(...labels) {
    const collection = [ ...labels ];
    collection.add = (label, index) => collection.splice(index, 0, label);
    collection.remove = (label) => collection.splice(collection.indexOf(label), 1);
    return collection;
  }

  function createFactory({ connect } = {}) {
    const diagram = createDiagram();
    const calls = [];
    const modeling = {
      createShape: (shape, bounds, parent, hints) => {
        calls.push([ 'createShape', bounds, parent.id, hints ]);
        return Object.assign(shape, bounds, { parent });
      },
      connect: connect || ((source, target, attrs) => {
        calls.push([ 'connect', source.id, target.id, attrs, [ ...(source.labels || []) ] ]);
        return { id: 'Association_new', source, target };
      }),
      updateWaypoints: (connection, waypoints) => calls.push([ 'updateWaypoints', connection.id, waypoints ]),
      resizeShape: (shape, bounds) => calls.push([ 'resizeShape', shape.id, bounds ]),
      removeElements: (elements) => calls.push([ 'removeElements', elements.map(element => element.id) ]),
      removeShape: (shape) => calls.push([ 'removeShape', shape.id ])
    };
    const registered = [];
    const services = {
      elementRegistry: diagram.elementRegistry,
      canvas: { getRootElement: () => diagram.root },
      textRenderer,
      moddle: diagram.moddle,
      modeling,
      commandStack: {
        register: (command) => registered.push(command),
        execute: (command, context) => calls.push([ 'execute', command, context ])
      },
      elementFactory: { createShape: (attrs) => ({ id: 'Comment_new', incoming: [], outgoing: [], ...attrs }) },
      bpmnFactory: { create: (type, attrs) => diagram.moddle.create(type, attrs) }
    };
    const factory = new GeneratedCommentFactory(services);
    return { ...diagram, factory, calls, modeling, services, registered };
  }

  it('is available only when the diagram can be changed', () => {
    const diagram = createDiagram();
    const viewer = new GeneratedCommentFactory({
      elementRegistry: diagram.elementRegistry,
      canvas: {},
      textRenderer,
      moddle: diagram.moddle
    });

    expect(viewer.isAvailable()).toBe(false);
    expect(createFactory().factory.isAvailable()).toBe(true);
  });

  it('registers the command its update needs, so an available factory can update', () => {
    // A real command stack: the stub above would accept a command nobody registered.
    const diagram = createDiagram();
    const { comment } = attachComment(diagram, diagram.task, 'before');
    Object.assign(comment, { width: 100, height: LINE_HEIGHT });
    const factory = new GeneratedCommentFactory({
      ...createFactory().services,
      commandStack: diagram.commandStack
    });
    const changed = [];
    diagram.eventBus.on('elements.changed', ({ elements }) => changed.push(elements));

    expect(factory.isAvailable()).toBe(true);
    factory.update(diagram.task, comment, 'after');
    expect(comment.businessObject.text).toBe('after');
    diagram.commandStack.undo();
    expect(comment.businessObject.text).toBe('before');
    diagram.commandStack.redo();
    expect(comment.businessObject.text).toBe('after');
    // the comment is marked changed each time, so that it is drawn again
    expect(changed).toEqual([ [ comment ], [ comment ], [ comment ] ]);
  });

  it('registers its command once, and only where the diagram can be changed', () => {
    const test = createFactory();
    expect(test.registered).toEqual([ SET_TEXT_COMMAND ]);

    // a command stack without modeling: nothing could execute the command
    const registered = [];
    const partial = new GeneratedCommentFactory({
      ...test.services,
      modeling: undefined,
      commandStack: { register: (command) => registered.push(command) }
    });
    expect(registered).toEqual([]);
    expect(partial.isAvailable()).toBe(false);
  });

  it('creates a marked annotation next to the target and connects it without moving labels', () => {
    const test = createFactory();
    addMapping(test.task, OBSERVATION, test.ctx);
    const label = { id: 'Task_Synthetic_label' };
    const second = { id: 'Task_Synthetic_label_2' };
    test.task.labels = labelsOf(label, second);

    test.factory.create(test.task);

    const [ createShape, connect, updateWaypoints ] = test.calls;
    const [ , bounds, parentId, hints ] = createShape;
    expect(parentId).toBe('Process_1');
    expect(hints).toEqual({ autoResize: false });
    expect(Number.isInteger(bounds.x) && Number.isInteger(bounds.y)).toBe(true);
    expect(bounds.x).toBeGreaterThanOrEqual(test.task.x + test.task.width);
    expect(bounds.height).toBe(LINE_HEIGHT);

    // labels are detached while the association is created, and back in order afterwards
    expect(connect).toEqual([ 'connect', 'Task_Synthetic', 'Comment_new', { type: 'bpmn:Association' }, [] ]);
    expect([ ...test.task.labels ]).toEqual([ label, second ]);
    expect(updateWaypoints).toEqual([ 'updateWaypoints', 'Association_new', [
      { x: 200, y: 140 },
      { x: bounds.x, y: bounds.y + bounds.height / 2 }
    ] ]);
  });

  it('builds the business object with text, format and the fm:GeneratedComment marker', () => {
    const test = createFactory();
    addMapping(test.task, OBSERVATION, test.ctx);
    let created;
    test.modeling.createShape = (shape, bounds, parent) => {
      created = shape;
      return Object.assign(shape, bounds, { parent });
    };

    test.factory.create(test.task);

    const { businessObject } = created;
    expect(isGeneratedComment(businessObject)).toBe(true);
    expect(businessObject.textFormat).toBe('text/plain');
    expect(businessObject.text).toBe(test.factory.getText(getMappings(test.task.businessObject)));
    expect(businessObject.text).toContain('FHIR: Observation (R4)');
    expect(businessObject.extensionElements.$parent).toBe(businessObject);
    expect(businessObject.extensionElements.values[0].$parent).toBe(businessObject.extensionElements);
  });

  it('routes the association from the target when bpmn-js created it from the comment', () => {
    const test = createFactory({
      connect: (source, target) => ({ id: 'Association_reversed', source: target, target: source })
    });
    addMapping(test.task, OBSERVATION, test.ctx);

    test.factory.create(test.task);

    const [ , , waypoints ] = test.calls.find(([ name ]) => name === 'updateWaypoints');
    expect(waypoints[1]).toEqual({ x: 200, y: 140 });
  });

  it('fails when the association cannot be created, and still puts the labels back', () => {
    const test = createFactory({ connect: () => undefined });
    addMapping(test.task, OBSERVATION, test.ctx);
    const label = { id: 'Task_Synthetic_label' };
    test.task.labels = labelsOf(label);

    expect(() => test.factory.create(test.task))
      .toThrow('Failed to create the association for a generated FHIR mapping comment.');
    expect([ ...test.task.labels ]).toEqual([ label ]);
  });

  it('updates the text through its command and resizes only when the size changes', () => {
    const test = createFactory();
    const { comment } = attachComment(test, test.task, 'one line');
    Object.assign(comment, { width: 100, height: LINE_HEIGHT });

    test.factory.update(test.task, comment, 'another line');
    expect(test.calls).toEqual([ [ 'execute', SET_TEXT_COMMAND, { comment, text: 'another line' } ] ]);

    test.calls.length = 0;
    test.factory.update(test.task, comment, 'two\nlines');
    expect(test.calls).toEqual([
      [ 'execute', SET_TEXT_COMMAND, { comment, text: 'two\nlines' } ],
      [ 'resizeShape', 'Comment_1', { x: 300, y: 300, width: 100, height: 2 * LINE_HEIGHT } ]
    ]);
  });

  it('removes comments in one call and does nothing for an empty list', () => {
    const test = createFactory();
    const { comment } = attachComment(test, test.task, 'text');

    test.factory.remove([]);
    expect(test.calls).toEqual([]);
    test.factory.remove([ comment ]);
    expect(test.calls).toEqual([ [ 'removeElements', [ 'Comment_1' ] ] ]);
  });

  it('removes one comment as a plain shape deletion', () => {
    const test = createFactory();
    const { comment } = attachComment(test, test.task, 'text');

    test.factory.removeOne(comment);
    expect(test.calls).toEqual([ [ 'removeShape', 'Comment_1' ] ]);
  });

  it('removes nothing in a viewer', () => {
    const diagram = createDiagram();
    const { comment } = attachComment(diagram, diagram.task, 'text');
    const viewer = new GeneratedCommentFactory({
      elementRegistry: diagram.elementRegistry,
      canvas: {},
      textRenderer,
      moddle: diagram.moddle
    });

    expect(() => viewer.remove([ comment ])).not.toThrow();
    expect(() => viewer.removeOne(comment)).not.toThrow();
    expect(diagram.elements).toContain(comment);
  });

  it('withFixedLabels leaves elements without a label collection alone', () => {
    expect(withFixedLabels({}, () => 'done')).toBe('done');
  });
});
