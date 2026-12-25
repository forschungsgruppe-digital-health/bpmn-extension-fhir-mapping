import { h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { ToggleSwitchEntry } from '@bpmn-io/properties-panel';
import { useService } from 'bpmn-js-properties-panel';

/**
 * Global switch for something the diagram module shows or hides. It follows
 * changes made elsewhere, and renders nothing when the diagram module is not
 * installed.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} props.id - Entry id.
 * @param {string} props.label - Translated label.
 * @param {string} props.service - Name of the service with `isVisible()` and `setVisible(boolean)`.
 * @param {string} props.changedEvent - Event the service fires when its state changes.
 */
export function VisibilitySwitch({ element, id, label, service, changedEvent }) {
  const eventBus = useService('eventBus', false);
  const visibility = useService(service, false);
  const [ , setRefresh ] = useState(0);

  useEffect(() => {
    if (!eventBus) {
      return undefined;
    }
    const refresh = () => setRefresh((value) => value + 1);
    eventBus.on(changedEvent, refresh);
    return () => eventBus.off(changedEvent, refresh);
  }, [ eventBus, changedEvent ]);

  if (!visibility) {
    return null;
  }

  return h(ToggleSwitchEntry, {
    id,
    element,
    label,
    inline: true,
    getValue: () => visibility.isVisible(),
    setValue: (value) => visibility.setVisible(value)
  });
}
