import { h } from '@bpmn-io/properties-panel/preact';
import { useService } from 'bpmn-js-properties-panel';
import { COMMENTS_CHANGED_EVENT } from '../../diagram/events.js';
import { SHOW_AS_COMMENT_ENTRY_ID } from '../error-contract.js';
import { VisibilitySwitch } from './VisibilitySwitch.js';

/**
 * Global switch that creates BPMN comments (text annotations) from the FHIR
 * mappings, or removes them completely. Renders nothing when the diagram
 * module is not installed.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} [props.id] - Entry id.
 */
export function ShowAsCommentEntry({ element, id = SHOW_AS_COMMENT_ENTRY_ID }) {
  const translate = useService('translate');

  return h(VisibilitySwitch, {
    element,
    id,
    label: translate('Show FHIR mappings as BPMN comments'),
    service: 'fhirMappingCommentVisibility',
    changedEvent: COMMENTS_CHANGED_EVENT
  });
}
