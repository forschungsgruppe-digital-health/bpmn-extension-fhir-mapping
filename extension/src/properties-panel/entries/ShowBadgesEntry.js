import { html } from 'htm/preact';
import { useEffect, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { ToggleSwitchEntry } from '@bpmn-io/properties-panel';
import { useService } from 'bpmn-js-properties-panel';
import { SHOW_BADGES_ENTRY_ID } from '../error-contract.js';

const BADGES_CHANGED_EVENT = 'fhirMapping.badges.changed';

/**
 * Global switch that shows or hides `FM` badges on annotated BPMN elements
 * and generated comments. View state only: the diagram is not changed.
 * Renders nothing when the diagram module is not installed.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} [props.id] - Entry id.
 */
export function ShowBadgesEntry(props) {
  const { element, id = SHOW_BADGES_ENTRY_ID } = props;
  const translate = useService('translate');
  const eventBus = useService('eventBus', false);
  const badgeRenderer = useService('fhirMappingBadgeRenderer', false);
  const [ , setRefresh ] = useState(0);

  useEffect(() => {
    if (!eventBus) {
      return undefined;
    }
    const refresh = () => setRefresh((value) => value + 1);
    eventBus.on(BADGES_CHANGED_EVENT, refresh);
    return () => eventBus.off(BADGES_CHANGED_EVENT, refresh);
  }, [ eventBus ]);

  if (!badgeRenderer) {
    return null;
  }

  return html`<${ToggleSwitchEntry}
    id=${id}
    element=${element}
    label=${translate('Show FM badges')}
    inline=${true}
    getValue=${() => badgeRenderer.isVisible()}
    setValue=${(value) => badgeRenderer.setVisible(value)}
  />`;
}
