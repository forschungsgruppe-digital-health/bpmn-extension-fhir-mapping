import { COMPLETE_COMMAND, SET_VISIBLE_COMMAND, registerCommentCommands } from './comment-commands.js';
import { getCommentTargets, getGeneratedComments, getGeneratedCommentsOf } from './comment-targets.js';
import GeneratedCommentBehavior from './GeneratedCommentBehavior.js';
import GeneratedCommentFactory from './GeneratedCommentFactory.js';
import GeneratedCommentState from './GeneratedCommentState.js';

/** bpmn-js EventBus event fired when generated comments are shown or hidden. */
export const COMMENTS_CHANGED_EVENT = 'fhirMapping.comments.changed';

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
 * This class is the switch and reconciles the comments when a diagram is
 * imported. It composes the parts that do the work and share one
 * `GeneratedCommentState`: `GeneratedCommentFactory` builds, updates and
 * removes a comment, `comment-commands.js` holds the handlers of the two
 * commands that work on all comments, and `GeneratedCommentBehavior` follows
 * edits, pastes and deletions.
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
  const modeling = injector.get('modeling', false);
  this._commandStack = injector.get('commandStack', false);
  const elementFactory = injector.get('elementFactory', false);
  const bpmnFactory = injector.get('bpmnFactory', false);
  const moddle = injector.get('moddle');
  const canvas = injector.get('canvas');
  const textRenderer = injector.get('textRenderer');
  this._showByDefault = Boolean(injector.get('fhirMappingPropertiesConfig', false)?.showComments);
  this._state = new GeneratedCommentState();
  this._comments = new GeneratedCommentFactory({
    elementRegistry,
    canvas,
    textRenderer,
    moddle,
    modeling,
    commandStack: this._commandStack,
    elementFactory,
    bpmnFactory
  });

  if (this._commandStack && modeling) {
    registerCommentCommands(this._commandStack, {
      state: this._state,
      comments: this._comments,
      elementRegistry,
      applyVisible: (visible) => this._applyVisible(visible)
    });
  }

  eventBus.on('import.done', () => {
    this._behavior.reset();
    this._state.visible = getGeneratedComments(elementRegistry).length > 0;
    const targets = this._canToggle() ? getCommentTargets(elementRegistry) : [];
    // Part of loading the diagram, not an edit: do not leave an undo step.
    const pristine = this._commandStack ? !this._commandStack.canUndo() : false;
    if (!this._state.visible && this._showByDefault && targets.length) {
      this.setVisible(true);
      if (pristine) {
        this._commandStack.clear();
      }
    } else if (this._state.visible && targets.some(target => !getGeneratedCommentsOf(target).length)) {
      // The diagram was saved with comments for some of its mappings only,
      // for example after an edit in a host without this module.
      this._commandStack.execute(COMPLETE_COMMAND, {});
      if (pristine) {
        this._commandStack.clear();
      }
    }
    this._refreshGeneratedComments();
    eventBus.fire(COMMENTS_CHANGED_EVENT, { visible: this._state.visible });
  });

  // Created last, so that its listeners are registered after the handlers
  // and the import listener above. Do not reorder.
  this._behavior = new GeneratedCommentBehavior(eventBus, {
    elementRegistry,
    state: this._state,
    comments: this._comments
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
  return this._state.visible;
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
  if (next === this._state.visible) {
    return;
  }
  if (!this._canToggle()) {
    throw new Error('Toggling FHIR mapping comments requires a bpmn-js modeler.');
  }

  this._commandStack.execute(SET_VISIBLE_COMMAND, { visible: next });
};

FhirMappingCommentVisibility.prototype._canToggle = function() {
  return this._comments.isAvailable();
};

FhirMappingCommentVisibility.prototype._applyVisible = function(visible) {
  this._state.visible = Boolean(visible);
  this._eventBus.fire(COMMENTS_CHANGED_EVENT, { visible: this._state.visible });
};

FhirMappingCommentVisibility.prototype._refreshGeneratedComments = function() {
  getGeneratedComments(this._elementRegistry).forEach(comment => {
    const gfx = this._elementRegistry.getGraphics(comment);
    if (gfx) {
      this._graphicsFactory.update('shape', comment, gfx);
    }
  });
};
