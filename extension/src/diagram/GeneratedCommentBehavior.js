import { getMappings } from '../services/MappingHelper.js';
import { getDrawnElement, getGeneratedCommentsOf, isCommentTarget } from './comment-targets.js';
import { isGeneratedComment } from './generated-comment.js';

/**
 * Keeps the generated comments in step with the diagram while they are
 * visible, each time as part of the command that caused the change:
 *
 * - An edit of the mappings updates the comment of that element; the comment
 *   keeps its position, also one the user gave it. An edit on the plane of a
 *   collapsed sub-process updates the comment of its shape.
 * - An element that arrives with mappings (paste, creation with a prepared
 *   business object) gets its comment.
 * - Deleting an element also deletes its generated comment, and so does
 *   deleting the association of a generated comment.
 *
 * The behaviour reads `state.visible` and steps aside while `state.syncing`
 * is set, that is while the comments are changed by this extension itself.
 * It decides when a comment is due and changes the diagram through the
 * factory only.
 *
 * @param {object} eventBus - The `eventBus` service.
 * @param {object} deps - Collaborators.
 * @param {object} deps.elementRegistry - The `elementRegistry` service.
 * @param {object} deps.state - The shared `GeneratedCommentState`.
 * @param {object} deps.comments - The `GeneratedCommentFactory`.
 */
export default function GeneratedCommentBehavior(eventBus, { elementRegistry, state, comments }) {
  this._elementRegistry = elementRegistry;
  this._state = state;
  this._comments = comments;
  // nesting depth of the running command, and what it created so far
  this._commandDepth = 0;
  this._created = new Set();
  this._deleting = new Set();

  eventBus.on([
    'commandStack.element.updateModdleProperties.postExecuted',
    'commandStack.element.updateProperties.postExecuted'
  ], ({ context }) => {
    this._syncCommentOf(context.element);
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
    if (!this._state.syncing && this._state.visible) {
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
        this._syncCommentOf(element);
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
    this._removeCommentsOf(element);
  });

  // A generated comment is found through its association. Without it the
  // comment would stay behind as an orphan, so it goes with the association.
  eventBus.on('commandStack.connection.delete.postExecute', ({ context }) => {
    if (this._state.syncing) {
      return;
    }
    const comment = (context.fhirMappingEnds || []).find(end => isGeneratedComment(end?.businessObject));
    if (comment && !this._deleting.has(comment) && this._elementRegistry.get(comment.id) === comment) {
      this._state.withoutSync(() => this._comments.removeOne(comment));
    }
  });

  eventBus.on([
    'commandStack.shape.delete.postExecuted',
    'commandStack.connection.delete.postExecuted'
  ], ({ context }) => {
    this._deleting.delete(context.shape || context.connection);
  });
}

/**
 * Forget the bookkeeping of a running command. A new diagram starts without
 * one.
 */
GeneratedCommentBehavior.prototype.reset = function() {
  this._commandDepth = 0;
  this._created.clear();
  this._deleting.clear();
};

/** Remove the generated comments of an element that is being deleted. */
GeneratedCommentBehavior.prototype._removeCommentsOf = function(element) {
  if (this._state.syncing || !isCommentTarget(element)) {
    return;
  }
  const generatedComments = getGeneratedCommentsOf(element);
  if (generatedComments.length) {
    this._state.withoutSync(() => this._comments.remove(generatedComments));
  }
};

/** Bring the generated comment of an edited element in line with its mappings. */
GeneratedCommentBehavior.prototype._syncCommentOf = function(edited) {
  if (this._state.syncing || !this._state.visible || !this._comments.isAvailable()) {
    return;
  }
  const element = getDrawnElement(edited, this._elementRegistry);
  if (!isCommentTarget(element)) {
    return;
  }

  const generatedComments = getGeneratedCommentsOf(element);
  const mappings = getMappings(element.businessObject);
  const expectedText = mappings.length ? this._comments.getText(mappings) : '';
  if (generatedComments.length === 1 && generatedComments[0].businessObject.text === expectedText) {
    return;
  }
  if (!mappings.length && !generatedComments.length) {
    return;
  }

  this._state.withoutSync(() => {
    if (mappings.length && generatedComments.length === 1) {
      // keep the comment, and with it a position the user gave it
      this._comments.update(element, generatedComments[0], expectedText);
      return;
    }
    this._comments.remove(generatedComments);
    if (mappings.length) {
      this._comments.create(element);
    }
  });
};
