/**
 * Command-stack handlers that work on all generated comments of a diagram.
 * Each one is a plain object with the handler methods of diagram-js
 * (`preExecute`, `execute`, `revert`) and is registered under its command
 * name. Both do their work through the `GeneratedCommentFactory`; the command
 * that sets the text of one comment belongs to the factory itself.
 *
 * @module comment-commands
 */

import {
  getCommentTargets,
  getGeneratedComments,
  getGeneratedCommentsOf
} from './comment-targets.js';

/** Show or hide all generated comments; context `{ visible }`. */
export const SET_VISIBLE_COMMAND = 'fhirMapping.comments.setVisible';
/** Create the comments that are missing while comments are visible. */
export const COMPLETE_COMMAND = 'fhirMapping.comments.complete';

/**
 * Handler of `fhirMapping.comments.setVisible`: removes every generated
 * comment, generates them again when `visible`, and switches the state.
 * Undoing it restores the previous state including the switch.
 *
 * @param {object} deps - Collaborators.
 * @param {object} deps.state - The shared `GeneratedCommentState`.
 * @param {object} deps.comments - The `GeneratedCommentFactory`.
 * @param {object} deps.elementRegistry - The `elementRegistry` service.
 * @param {(visible: boolean) => void} deps.applyVisible - Sets the switch and announces it.
 * @returns {{ preExecute: Function, execute: Function, revert: Function }} The handler.
 */
export function createSetVisibleHandler({ state, comments, elementRegistry, applyVisible }) {
  return {
    preExecute({ visible }) {
      state.withoutSync(() => {
        comments.remove(getGeneratedComments(elementRegistry));
        if (visible) {
          for (const target of getCommentTargets(elementRegistry)) {
            comments.create(target);
          }
        }
      });
    },
    execute(context) {
      context.previous = state.visible;
      applyVisible(context.visible);
      return [];
    },
    revert(context) {
      applyVisible(context.previous);
      return [];
    }
  };
}

/**
 * Handler of `fhirMapping.comments.complete`: gives every element with
 * mappings that has no generated comment yet its comment.
 *
 * @param {object} deps - Collaborators.
 * @param {object} deps.state - The shared `GeneratedCommentState`.
 * @param {object} deps.comments - The `GeneratedCommentFactory`.
 * @param {object} deps.elementRegistry - The `elementRegistry` service.
 * @returns {{ preExecute: Function }} The handler.
 */
export function createCompleteHandler({ state, comments, elementRegistry }) {
  return {
    preExecute() {
      state.withoutSync(() => {
        for (const target of getCommentTargets(elementRegistry)) {
          if (!getGeneratedCommentsOf(target).length) {
            comments.create(target);
          }
        }
      });
    }
  };
}

/**
 * Register the two handlers under their command names.
 *
 * @param {object} commandStack - The `commandStack` service.
 * @param {object} deps - Collaborators of the handlers, see the factories above.
 */
export function registerCommentCommands(commandStack, deps) {
  commandStack.register(SET_VISIBLE_COMMAND, createSetVisibleHandler(deps));
  commandStack.register(COMPLETE_COMMAND, createCompleteHandler(deps));
}
