/**
 * Queries on the diagram for badges and generated comments: which elements can
 * carry one, which of them have mappings, which generated comments exist, and
 * how a comment and its target find each other. Read-only; nothing here
 * changes the diagram.
 *
 * @module comment-targets
 */

import { getMappings } from '../services/MappingHelper.js';
import { hasBounds, isConnection } from './comment-placement.js';
import { isGeneratedComment } from './generated-comment.js';

/**
 * Test whether a diagram element is drawn on its own: a shape with bounds or a
 * connection with at least two waypoints, but no label. Nothing else can carry
 * a badge or a comment. That leaves out the root of a plane (a process, a
 * collaboration, the inside of a collapsed sub-process): bpmn-js gives it a
 * size, but no position.
 *
 * @param {object} [element] - Diagram element.
 * @returns {boolean} Whether there is a place for a badge or a comment.
 */
function isShapeOrConnection(element) {
  if (!element || element.labelTarget) {
    return false;
  }
  return isConnection(element) || (!element.waypoints && hasBounds(element));
}

/**
 * Test whether a diagram element can carry a generated comment: any shape or
 * connection but a text annotation.
 *
 * @param {object} [element] - Diagram element.
 * @returns {boolean} Whether a generated comment can be attached to it.
 */
export function isCommentTarget(element) {
  return isShapeOrConnection(element) && element.businessObject?.$type !== 'bpmn:TextAnnotation';
}

/**
 * The element that is drawn for an element which was edited. A collapsed
 * sub-process has two in the diagram with the same business object: its shape
 * and the root of its own plane. The user can edit the mappings on both; the
 * comment belongs to the shape.
 *
 * @param {object} [element] - Diagram element.
 * @param {object} elementRegistry - The `elementRegistry` service.
 * @returns {object | undefined} The element itself unless it is a root; for a
 *   root its shape, or `undefined` when it has none, like a process.
 */
export function getDrawnElement(element, elementRegistry) {
  if (!element || element.parent) {
    return element;
  }
  return elementRegistry.getAll().find(other =>
    other.parent && !other.labelTarget && other.businessObject === element.businessObject
  );
}

/**
 * Test whether a diagram element has a badge while badges are shown: a shape
 * or connection with mappings, or a comment generated from them.
 *
 * @param {object} [element] - Diagram element.
 * @returns {boolean} Whether the badge is drawn on it.
 */
export function isBadgeTarget(element) {
  return isShapeOrConnection(element)
    && (getMappings(element.businessObject).length > 0 || isGeneratedComment(element.businessObject));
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
 * What an element is connected with. A generated comment and its target find
 * each other like this, through the association between them.
 */
function getConnectedElements(element) {
  return [ ...(element?.incoming || []), ...(element?.outgoing || []) ]
    .map(connection => (connection.source === element ? connection.target : connection.source));
}

/**
 * @param {object} [element] - Diagram element.
 * @returns {object[]} The generated comments connected to the element.
 */
export function getGeneratedCommentsOf(element) {
  return getConnectedElements(element).filter(other => isGeneratedComment(other?.businessObject));
}

/**
 * @param {object} comment - A generated comment.
 * @returns {object | undefined} The element the comment belongs to.
 */
export function getCommentTarget(comment) {
  return getConnectedElements(comment)[0];
}
