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

/**
 * Global switch for the BPMN comments generated from `fm:` data.
 *
 * When comments are visible, every shape or connection with at least one
 * `fm:Mapping` gets a `bpmn:TextAnnotation` that summarises its mappings and a
 * `bpmn:Association` to it. The annotation carries an `fm:GeneratedComment`
 * marker. Hiding the comments removes annotation, association and their
 * BPMN-DI completely; user-authored annotations and the comments of other
 * extensions are never touched, and no other element is moved.
 *
 * Undo and redo:
 *
 * - Showing or hiding is one command-stack step; undoing it restores the
 *   previous state including the switch.
 * - While comments are visible, an edit of the mappings regenerates the
 *   comment of that element within the same command, so one undo reverts
 *   both.
 * - Deleting an element also deletes its generated comment in the same step.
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
  }

  eventBus.on('import.done', () => {
    this._visible = this._getGeneratedComments().length > 0;
    if (!this._visible && this._showByDefault && this._canToggle() && this._getCommentTargets().length) {
      // Part of loading the diagram, not an edit: do not leave an undo step.
      const pristine = !this._commandStack.canUndo();
      this.setVisible(true);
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

  eventBus.on([
    'commandStack.shape.delete.preExecute',
    'commandStack.connection.delete.preExecute'
  ], ({ context }) => {
    this._removeGeneratedCommentsOf(context.shape || context.connection);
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

  // `autoResize: false` keeps pools and sub-processes at their size, so that
  // hiding the comments restores the diagram exactly.
  const comment = this._modeling.createShape(shape, position, parent, { autoResize: false });
  const association = this._modeling.connect(target, comment, { type: 'bpmn:Association' });
  if (!association) {
    throw new Error('Failed to create the association for a generated FHIR mapping comment.');
  }

  const waypoints = getGeneratedCommentAssociationWaypoints(target, comment);
  this._modeling.updateWaypoints(
    association,
    association.source === comment ? [ ...waypoints ].reverse() : waypoints
  );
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
