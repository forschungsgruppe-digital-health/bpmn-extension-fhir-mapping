import { h } from '@bpmn-io/properties-panel/preact';
import { useService } from 'bpmn-js-properties-panel';
import { BADGES_CHANGED_EVENT } from '../../diagram/events.js';
import { SHOW_BADGES_ENTRY_ID } from '../error-contract.js';
import { VisibilitySwitch } from './VisibilitySwitch.js';

/**
 * Global switch that shows or hides `FM` badges on annotated BPMN elements
 * and generated comments. View state only: the diagram is not changed.
 * Renders nothing when the diagram module is not installed.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} [props.id] - Entry id.
 */
export function ShowBadgesEntry({ element, id = SHOW_BADGES_ENTRY_ID }) {
  const translate = useService('translate');

  return h(VisibilitySwitch, {
    element,
    id,
    label: translate('Show FM badges'),
    service: 'fhirMappingBadgeRenderer',
    changedEvent: BADGES_CHANGED_EVENT
  });
}
