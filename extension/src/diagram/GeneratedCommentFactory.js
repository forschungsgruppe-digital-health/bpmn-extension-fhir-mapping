import { getMappings } from '../services/MappingHelper.js';
import {
  getGeneratedCommentAssociationWaypoints,
  placeGeneratedComment
} from './comment-placement.js';
import {
  GENERATED_COMMENT_TYPE,
  getGeneratedCommentDimensions,
  getGeneratedCommentText
} from './generated-comment.js';

/** Replace the text of one generated comment; context `{ comment, text }`. */
export const SET_TEXT_COMMAND = 'fhirMapping.comments.setText';

/**
 * Handler of `fhirMapping.comments.setText`: sets the text of a generated
 * comment on its business object and marks the comment for a redraw.
 *
 * @returns {{ execute: Function, revert: Function }} The handler.
 */
export function createSetTextHandler() {
  return {
    execute(context) {
      context.previous = context.comment.businessObject.text;
      context.comment.businessObject.text = context.text;
      return [ context.comment ];
    },
    revert(context) {
      context.comment.businessObject.text = context.previous;
      return [ context.comment ];
    }
  };
}

/**
 * Creates, updates and removes the generated comment of one target: the
 * `bpmn:TextAnnotation` with its `fm:GeneratedComment` marker and the
 * `bpmn:Association` to the target.
 *
 * Every change goes through `modeling` and the command stack, so it becomes
 * part of the command that is running. The factory does not decide when a
 * comment is due; the command handlers and the behaviour do.
 *
 * `update()` sets a text through a command of its own. The factory registers
 * that command when it is created, so a factory that is available can do
 * everything it offers. One command stack therefore takes one factory.
 *
 * @param {object} services - bpmn-js services.
 * @param {object} services.elementRegistry - The `elementRegistry` service.
 * @param {object} services.canvas - The `canvas` service.
 * @param {object} services.textRenderer - The `textRenderer` service.
 * @param {object} services.moddle - The `moddle` service.
 * @param {object} [services.modeling] - The `modeling` service; missing in a viewer.
 * @param {object} [services.commandStack] - The `commandStack` service; missing in a viewer.
 * @param {object} [services.elementFactory] - The `elementFactory` service; missing in a viewer.
 * @param {object} [services.bpmnFactory] - The `bpmnFactory` service; missing in a viewer.
 */
export default function GeneratedCommentFactory({
  elementRegistry,
  canvas,
  textRenderer,
  moddle,
  modeling,
  commandStack,
  elementFactory,
  bpmnFactory
}) {
  this._elementRegistry = elementRegistry;
  this._canvas = canvas;
  this._textRenderer = textRenderer;
  this._moddle = moddle;
  this._modeling = modeling;
  this._commandStack = commandStack;
  this._elementFactory = elementFactory;
  this._bpmnFactory = bpmnFactory;

  if (commandStack && modeling) {
    commandStack.register(SET_TEXT_COMMAND, createSetTextHandler());
  }
}

/**
 * @returns {boolean} Whether the diagram can be changed; `false` in a viewer.
 */
GeneratedCommentFactory.prototype.isAvailable = function() {
  return Boolean(this._modeling && this._commandStack && this._elementFactory && this._bpmnFactory);
};

/**
 * @param {ReadonlyArray<import('../core/types.js').FhirMappingData>} mappings - Mappings of one target.
 * @returns {string} The wrapped text of their generated comment.
 */
GeneratedCommentFactory.prototype.getText = function(mappings) {
  return getGeneratedCommentText(mappings, this._textRenderer);
};

/**
 * Create the comment of `target` from its mappings, place it next to the
 * target and connect the two.
 *
 * @param {object} target - Shape or connection with mappings.
 * @throws {Error} When the association cannot be created.
 */
GeneratedCommentFactory.prototype.create = function(target) {
  const text = this.getText(getMappings(target.businessObject));
  const dimensions = getGeneratedCommentDimensions(text, this._textRenderer);
  const businessObject = this._bpmnFactory.create('bpmn:TextAnnotation', {
    text,
    textFormat: 'text/plain'
  });
  const generatedMarker = this._moddle.create(GENERATED_COMMENT_TYPE);
  const extensionElements = this._moddle.create('bpmn:ExtensionElements', {
    values: [ generatedMarker ]
  });
  generatedMarker.$parent = extensionElements;
  extensionElements.$parent = businessObject;
  businessObject.extensionElements = extensionElements;

  const shape = this._elementFactory.createShape({
    type: 'bpmn:TextAnnotation',
    businessObject,
    ...dimensions
  });
  const { position, parent } = placeGeneratedComment(target, shape, this._elementRegistry, this._canvas);
  // Bounds instead of a centre: a centre is rounded to half pixels for odd dimensions.
  const bounds = {
    x: Math.round(position.x - dimensions.width / 2),
    y: Math.round(position.y - dimensions.height / 2),
    ...dimensions
  };

  // `autoResize: false` keeps pools and sub-processes at their size, so that
  // hiding the comments restores the diagram exactly.
  const comment = this._modeling.createShape(shape, bounds, parent, { autoResize: false });
  withFixedLabels(target, () => {
    const association = this._modeling.connect(target, comment, { type: 'bpmn:Association' });
    if (!association) {
      throw new Error('Failed to create the association for a generated FHIR mapping comment.');
    }

    const waypoints = getGeneratedCommentAssociationWaypoints(target, comment);
    this._modeling.updateWaypoints(
      association,
      association.source === comment ? [ ...waypoints ].reverse() : waypoints
    );
  });
};

/**
 * Give an existing generated comment a new text; position and association stay.
 *
 * @param {object} target - The element the comment belongs to.
 * @param {object} comment - The generated comment shape.
 * @param {string} text - The new text.
 */
GeneratedCommentFactory.prototype.update = function(target, comment, text) {
  const dimensions = getGeneratedCommentDimensions(text, this._textRenderer);
  // Not `updateProperties`: for a text it runs the label editing of bpmn-js,
  // which resizes the annotation itself and leaves an empty BPMNLabel on undo.
  this._commandStack.execute(SET_TEXT_COMMAND, { comment, text });
  if (dimensions.width !== comment.width || dimensions.height !== comment.height) {
    withFixedLabels(target, () => {
      this._modeling.resizeShape(comment, { x: comment.x, y: comment.y, ...dimensions });
    });
  }
};

/**
 * Remove generated comments; their associations and BPMN-DI go with them.
 * Does nothing in a viewer.
 *
 * @param {object[]} comments - Generated comment shapes; may be empty.
 */
GeneratedCommentFactory.prototype.remove = function(comments) {
  if (this._modeling && comments.length) {
    this._modeling.removeElements(comments);
  }
};

/**
 * Remove one generated comment as a single shape deletion. This is for the
 * comment whose association is being deleted: unlike `remove()` it adds no
 * `elements.delete` command around the deletion of the shape. Does nothing
 * in a viewer.
 *
 * @param {object} comment - A generated comment shape.
 */
GeneratedCommentFactory.prototype.removeOne = function(comment) {
  if (this._modeling) {
    this._modeling.removeShape(comment);
  }
};

/**
 * Run `fn` while the external labels of `target` are detached from it.
 *
 * bpmn-js moves the external label of an element out of the way whenever a
 * connection of the element is created or laid out
 * (`AdaptiveLabelPositioningBehavior`). For the association of a generated
 * comment that would move a label that hiding the comments cannot move back.
 * The behaviour looks the label up through `element.label`, so it finds none
 * while the label is detached.
 *
 * @param {object} target - The element whose labels stay where they are.
 * @param {Function} fn - Creates or lays out a connection of `target`.
 * @returns {*} What `fn` returns.
 */
export function withFixedLabels(target, fn) {
  const labels = target.labels && typeof target.labels.remove === 'function' ? [ ...target.labels ] : [];
  labels.forEach(label => target.labels.remove(label));
  try {
    return fn();
  } finally {
    labels.forEach((label, index) => target.labels.add(label, index));
  }
}
