import { html } from 'htm/preact';
import { useEffect, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { ToggleSwitchEntry } from '@bpmn-io/properties-panel';
import { useService } from 'bpmn-js-properties-panel';
import { SHOW_AS_COMMENT_ENTRY_ID } from '../error-contract.js';

const COMMENTS_CHANGED_EVENT = 'fhirMapping.comments.changed';

/**
 * Global switch that creates BPMN comments (text annotations) from the FHIR
 * mappings, or removes them completely. Renders nothing when the diagram
 * module is not installed.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} [props.id] - Entry id.
 */
export function ShowAsCommentEntry(props) {
  const { element, id = SHOW_AS_COMMENT_ENTRY_ID } = props;
  const translate = useService('translate');
  const eventBus = useService('eventBus', false);
  const visibility = useService('fhirMappingCommentVisibility', false);
  const [ , setRefresh ] = useState(0);

  useEffect(() => {
    if (!eventBus) {
      return undefined;
    }
    const refresh = () => setRefresh((value) => value + 1);
    eventBus.on(COMMENTS_CHANGED_EVENT, refresh);
    return () => eventBus.off(COMMENTS_CHANGED_EVENT, refresh);
  }, [ eventBus ]);

  if (!visibility) {
    return null;
  }

  return html`<${ToggleSwitchEntry}
    id=${id}
    element=${element}
    label=${translate('Show FHIR mappings as BPMN comments')}
    inline=${true}
    getValue=${() => visibility.isVisible()}
    setValue=${(value) => visibility.setVisible(value)}
  />`;
}
