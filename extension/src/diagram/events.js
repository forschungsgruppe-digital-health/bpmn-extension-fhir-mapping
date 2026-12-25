/**
 * The bpmn-js event bus events of the diagram module. A module of its own, so
 * that the properties panel can listen without loading the renderer.
 *
 * @module diagram/events
 */

/** bpmn-js EventBus event fired when `FM` badges are shown or hidden. */
export const BADGES_CHANGED_EVENT = 'fhirMapping.badges.changed';

/** bpmn-js EventBus event fired when generated comments are shown or hidden. */
export const COMMENTS_CHANGED_EVENT = 'fhirMapping.comments.changed';
