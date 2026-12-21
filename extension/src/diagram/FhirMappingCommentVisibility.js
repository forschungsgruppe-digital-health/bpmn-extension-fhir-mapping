import { getMappings } from '../services/MappingHelper.js';
import {
  getGeneratedCommentAssociationWaypoints,
  placeGeneratedComment
} from './comment-placement.js';
import {
  GENERATED_COMMENT_TYPE,
  getGeneratedCommentDimensions,
  getGeneratedCommentText,
  isGeneratedComment
} from './generated-comment.js';

/** bpmn-js EventBus event fired when generated comments are shown or hidden. */
export const COMMENTS_CHANGED_EVENT = 'fhirMapping.comments.changed';

const SET_VISIBLE_COMMAND = 'fhirMapping.comments.setVisible';
const COMPLETE_COMMAND = 'fhirMapping.comments.complete';
const SET_TEXT_COMMAND = 'fhirMapping.comments.setText';

/**
 * Global switch for the BPMN comments generated from `fm:` data.
 *
 * When comments are visible, every shape or connection with at least one
 * `fm:Mapping` gets a `bpmn:TextAnnotation` that summarises its mappings and a
 * `bpmn:Association` to it. The annotation carries an `fm:GeneratedComment`
 * marker. Hiding the comments removes annotation, association and their
 * BPMN-DI completely; user-authored annotations and the comments of other
 * extensions are never touched, and no other element is moved — the external
 * label of a target stays where it is, although bpmn-js would move it out of
 * the way of the new association.
 *
 * Undo and redo:
 *
 * - Showing or hiding is one command-stack step; undoing it restores the
 *   previous state including the switch.
 * - While comments are visible, an edit of the mappings updates the comment
 *   of that element within the same command, so one undo reverts both. The
 *   comment keeps its position, also one the user gave it.
 * - An element that arrives with mappings (paste, creation with a prepared
 *   business object) gets its comment in the same step.
 * - Deleting an element also deletes its generated comment in the same step,
 *   and so does deleting the association of a generated comment.
 *
 * @param {object} eventBus - The `eventBus` service.
 * @param {object} elementRegistry - The `elementRegistry` service.
 * @param {object} graphicsFactory - The `graphicsFactory` service.
 * @param {object} injector - The injector; modeling services are optional so
 *   that the module also loads in a viewer.
 */
export default function FhirMappingCommentVisibility(eventBus, elementRegistry, graphicsFactory, injector) {
  this._eventBus = eventBus;
  this._elementRegistry = elementRegistry;
  this._graphicsFactory = graphicsFactory;
  this._modeling = injector.get('modeling', false);
  this._commandStack = injector.get('commandStack', false);
  this._elementFactory = injector.get('elementFactory', false);
  this._bpmnFactory = injector.get('bpmnFactory', false);
  this._moddle = injector.get('moddle');
  this._canvas = injector.get('canvas');
  this._textRenderer = injector.get('textRenderer');
  this._showByDefault = Boolean(injector.get('fhirMappingPropertiesConfig', false)?.showComments);
  this._visible = false;
  this._syncing = false;
  // nesting depth of the running command, and what it created so far
  this._commandDepth = 0;
  this._created = new Set();
  this._deleting = new Set();

  if (this._commandStack && this._modeling) {
    this._commandStack.register(SET_VISIBLE_COMMAND, {
      preExecute: ({ visible }) => {
        this._withoutSync(() => {
          this._removeGeneratedComments();
          if (visible) {
            this._createGeneratedComments();
          }
        });
      },
      execute: (context) => {
        context.previous = this._visible;
        this._applyVisible(context.visible);
        return [];
      },
      revert: (context) => {
        this._applyVisible(context.previous);
        return [];
      }
    });
    this._commandStack.register(SET_TEXT_COMMAND, {
      execute: (context) => {
        context.previous = context.comment.businessObject.text;
        context.comment.businessObject.text = context.text;
        return [ context.comment ];
      },
      revert: (context) => {
        context.comment.businessObject.text = context.previous;
        return [ context.comment ];
      }
    });
    this._commandStack.register(COMPLETE_COMMAND, {
      preExecute: () => {
        this._withoutSync(() => {
          for (const target of this._getCommentTargets()) {
            if (!this._getGeneratedCommentsOf(target).length) {
              this._createGeneratedComment(target);
            }
          }
        });
      }
    });
  }

  eventBus.on('import.done', () => {
    this._commandDepth = 0;
    this._created.clear();
    this._deleting.clear();
    this._visible = this._getGeneratedComments().length > 0;
    const targets = this._canToggle() ? this._getCommentTargets() : [];
    // Part of loading the diagram, not an edit: do not leave an undo step.
    const pristine = this._commandStack ? !this._commandStack.canUndo() : false;
    if (!this._visible && this._showByDefault && targets.length) {
      this.setVisible(true);
      if (pristine) {
        this._commandStack.clear();
      }
    } else if (this._visible && targets.some(target => !this._getGeneratedCommentsOf(target).length)) {
      // The diagram was saved with comments for some of its mappings only,
      // for example after an edit in a host without this module.
      this._commandStack.execute(COMPLETE_COMMAND, {});
      if (pristine) {
        this._commandStack.clear();
      }
    }
    this._refreshGeneratedComments();
    eventBus.fire(COMMENTS_CHANGED_EVENT, { visible: this._visible });
  });

  eventBus.on([
    'commandStack.element.updateModdleProperties.postExecuted',
    'commandStack.element.updateProperties.postExecuted'
  ], ({ context }) => {
    this._syncGeneratedCommentFor(context.element);
  });

  // Elements that arrive with mappings (paste, creation with a prepared
  // business object) get their comment when the outermost command is done:
  // only then a pasted comment and its association are there as well.
  eventBus.on('commandStack.preExecute', () => {
    this._commandDepth += 1;
  });
  eventBus.on([
    'commandStack.shape.create.postExecuted',
    'commandStack.connection.create.postExecuted'
  ], ({ context }) => {
    if (!this._syncing && this._visible) {
      this._created.add(context.shape || context.connection);
    }
  });
  eventBus.on('commandStack.postExecuted', () => {
    this._commandDepth = Math.max(0, this._commandDepth - 1);
    if (this._commandDepth > 0 || !this._created.size) {
      return;
    }
    const created = [ ...this._created ];
    this._created.clear();
    for (const element of created) {
      if (this._elementRegistry.get(element.id) === element) {
        this._syncGeneratedCommentFor(element);
      }
    }
  });

  eventBus.on([
    'commandStack.shape.delete.preExecute',
    'commandStack.connection.delete.preExecute'
  ], ({ context }) => {
    const element = context.shape || context.connection;
    this._deleting.add(element);
    if (context.connection) {
      // deleting the connection clears its ends
      context.fhirMappingEnds = [ context.connection.source, context.connection.target ];
    }
    this._removeGeneratedCommentsOf(element);
  });

  // A generated comment is found through its association. Without it the
  // comment would stay behind as an orphan, so it goes with the association.
  eventBus.on('commandStack.connection.delete.postExecute', ({ context }) => {
    if (this._syncing || !this._modeling) {
      return;
    }
    const comment = (context.fhirMappingEnds || []).find(end => isGeneratedComment(end?.businessObject));
    if (comment && !this._deleting.has(comment) && this._elementRegistry.get(comment.id) === comment) {
      this._withoutSync(() => this._modeling.removeShape(comment));
    }
  });

  eventBus.on([
    'commandStack.shape.delete.postExecuted',
    'commandStack.connection.delete.postExecuted'
  ], ({ context }) => {
    this._deleting.delete(context.shape || context.connection);
  });
}

FhirMappingCommentVisibility.$inject = [
  'eventBus',
  'elementRegistry',
  'graphicsFactory',
  'injector'
];

/**
 * @returns {boolean} Whether generated comments are currently part of the diagram.
 */
FhirMappingCommentVisibility.prototype.isVisible = function() {
  return this._visible;
};

/**
 * Generate the comments from the current `fm:` data, or remove them
 * completely. One command-stack step.
 *
 * @param {boolean} visible - Whether generated comments are part of the diagram.
 * @throws {Error} In a viewer, which cannot change the diagram.
 */
FhirMappingCommentVisibility.prototype.setVisible = function(visible) {
  const next = Boolean(visible);
  if (next === this._visible) {
    return;
  }
  if (!this._canToggle()) {
    throw new Error('Toggling FHIR mapping comments requires a bpmn-js modeler.');
  }

  this._commandStack.execute(SET_VISIBLE_COMMAND, { visible: next });
};

FhirMappingCommentVisibility.prototype._canToggle = function() {
  return Boolean(this._modeling && this._commandStack && this._elementFactory && this._bpmnFactory);
};

FhirMappingCommentVisibility.prototype._applyVisible = function(visible) {
  this._visible = Boolean(visible);
  this._eventBus.fire(COMMENTS_CHANGED_EVENT, { visible: this._visible });
};

FhirMappingCommentVisibility.prototype._withoutSync = function(fn) {
  const before = this._syncing;
  this._syncing = true;
  try {
    return fn();
  } finally {
    this._syncing = before;
  }
};

FhirMappingCommentVisibility.prototype._getGeneratedComments = function() {
  return this._elementRegistry.getAll().filter(element =>
    isGeneratedComment(element.businessObject)
  );
};

FhirMappingCommentVisibility.prototype._getGeneratedCommentsOf = function(element) {
  return [ ...(element?.incoming || []), ...(element?.outgoing || []) ].flatMap(connection => {
    const other = connection.source === element ? connection.target : connection.source;
    return isGeneratedComment(other?.businessObject) ? [ other ] : [];
  });
};

FhirMappingCommentVisibility.prototype._removeGeneratedComments = function() {
  const comments = this._getGeneratedComments();
  if (comments.length) {
    this._modeling.removeElements(comments);
  }
};

FhirMappingCommentVisibility.prototype._removeGeneratedCommentsOf = function(element) {
  if (this._syncing || !this._modeling || !this._isCommentTarget(element)) {
    return;
  }
  const comments = this._getGeneratedCommentsOf(element);
  if (comments.length) {
    this._withoutSync(() => this._modeling.removeElements(comments));
  }
};

FhirMappingCommentVisibility.prototype._isCommentTarget = function(element) {
  if (
    !element
    || element.labelTarget
    || element.businessObject?.$type === 'bpmn:TextAnnotation'
  ) {
    return false;
  }

  const isShape = !element.waypoints && element.width > 0 && element.height > 0;
  const isConnection = Array.isArray(element.waypoints) && element.waypoints.length >= 2;
  return isShape || isConnection;
};

FhirMappingCommentVisibility.prototype._getCommentTargets = function() {
  return this._elementRegistry.getAll().filter(element =>
    this._isCommentTarget(element) && getMappings(element.businessObject).length
  );
};

FhirMappingCommentVisibility.prototype._createGeneratedComments = function() {
  for (const target of this._getCommentTargets()) {
    this._createGeneratedComment(target);
  }
};

FhirMappingCommentVisibility.prototype._createGeneratedComment = function(target) {
  const text = getGeneratedCommentText(getMappings(target.businessObject), this._textRenderer);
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
  this._withFixedLabels(target, () => {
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
 * Run `fn` while the external labels of `target` are detached from it.
 *
 * bpmn-js moves the external label of an element out of the way whenever a
 * connection of the element is created or laid out
 * (`AdaptiveLabelPositioningBehavior`). For the association of a generated
 * comment that would move a label that hiding the comments cannot move back.
 * The behaviour looks the label up through `element.label`, so it finds none
 * while the label is detached.
 */
FhirMappingCommentVisibility.prototype._withFixedLabels = function(target, fn) {
  const labels = target.labels && typeof target.labels.remove === 'function' ? [ ...target.labels ] : [];
  labels.forEach(label => target.labels.remove(label));
  try {
    return fn();
  } finally {
    labels.forEach((label, index) => target.labels.add(label, index));
  }
};

/** Give an existing generated comment a new text; position and association stay. */
FhirMappingCommentVisibility.prototype._updateGeneratedComment = function(target, comment, text) {
  const dimensions = getGeneratedCommentDimensions(text, this._textRenderer);
  // Not `updateProperties`: for a text it runs the label editing of bpmn-js,
  // which resizes the annotation itself and leaves an empty BPMNLabel on undo.
  this._commandStack.execute(SET_TEXT_COMMAND, { comment, text });
  if (dimensions.width !== comment.width || dimensions.height !== comment.height) {
    this._withFixedLabels(target, () => {
      this._modeling.resizeShape(comment, { x: comment.x, y: comment.y, ...dimensions });
    });
  }
};

FhirMappingCommentVisibility.prototype._syncGeneratedCommentFor = function(element) {
  if (this._syncing || !this._visible || !this._canToggle() || !this._isCommentTarget(element)) {
    return;
  }

  const generatedComments = this._getGeneratedCommentsOf(element);
  const mappings = getMappings(element.businessObject);
  const expectedText = mappings.length
    ? getGeneratedCommentText(mappings, this._textRenderer)
    : '';
  if (generatedComments.length === 1 && generatedComments[0].businessObject.text === expectedText) {
    return;
  }
  if (!mappings.length && !generatedComments.length) {
    return;
  }

  this._withoutSync(() => {
    if (mappings.length && generatedComments.length === 1) {
      // keep the comment, and with it a position the user gave it
      this._updateGeneratedComment(element, generatedComments[0], expectedText);
      return;
    }
    if (generatedComments.length) {
      this._modeling.removeElements(generatedComments);
    }
    if (mappings.length) {
      this._createGeneratedComment(element);
    }
  });
};

FhirMappingCommentVisibility.prototype._refreshGeneratedComments = function() {
  this._getGeneratedComments().forEach(comment => {
    const gfx = this._elementRegistry.getGraphics(comment);
    if (gfx) {
      this._graphicsFactory.update('shape', comment, gfx);
    }
  });
};
