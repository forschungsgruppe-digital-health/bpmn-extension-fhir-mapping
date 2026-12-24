/**
 * Queries on the diagram for generated comments: which elements can carry a
 * comment, which of them have mappings, and which generated comments exist.
 * Read-only; nothing here changes the diagram.
 *
 * @module comment-targets
 */

import { getMappings } from '../services/MappingHelper.js';
import { isGeneratedComment } from './generated-comment.js';

/**
 * Test whether a diagram element can carry a generated comment: a shape with
 * a size or a connection with at least two waypoints, but no label and no
 * text annotation.
 *
 * @param {object} [element] - Diagram element.
 * @returns {boolean} Whether a generated comment can be attached to it.
 */
export function isCommentTarget(element) {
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
}

/**
 * @param {object} elementRegistry - The `elementRegistry` service.
 * @returns {object[]} Every element that can carry a comment and has at least one mapping.
 */
export function getCommentTargets(elementRegistry) {
  return elementRegistry.getAll().filter(element =>
    isCommentTarget(element) && getMappings(element.businessObject).length
  );
}

/**
 * @param {object} elementRegistry - The `elementRegistry` service.
 * @returns {object[]} Every generated comment of the diagram.
 */
export function getGeneratedComments(elementRegistry) {
  return elementRegistry.getAll().filter(element =>
    isGeneratedComment(element.businessObject)
  );
}

/**
 * A generated comment is found through its association.
 *
 * @param {object} [element] - Diagram element.
 * @returns {object[]} The generated comments connected to the element.
 */
export function getGeneratedCommentsOf(element) {
  return [ ...(element?.incoming || []), ...(element?.outgoing || []) ].flatMap(connection => {
    const other = connection.source === element ? connection.target : connection.source;
    return isGeneratedComment(other?.businessObject) ? [ other ] : [];
  });
}
