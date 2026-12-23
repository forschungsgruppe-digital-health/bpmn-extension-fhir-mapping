import { useShowEntryEvent } from '@bpmn-io/properties-panel';
import { useEffect, useRef } from '@bpmn-io/properties-panel/preact/hooks';

/**
 * Let an entry of own controls answer to `propertiesPanel.showEntry`, as the
 * standard entries do: the group opens, and the focus moves to the entry. A
 * list of findings fires this event when the user follows one of its rows.
 *
 * @param {string} id - Entry id the event names.
 * @param {object} props - What to focus.
 * @param {{ current: HTMLElement | null }} props.rootRef - Element that contains the controls and the error message.
 * @param {string[]} props.focus - Selectors of the controls to focus, the preferred one first.
 */
export function useShowEntry(id, { rootRef, focus }) {
  // Opens the group, and calls `focus()` of the object in the ref after the next render.
  const ref = useShowEntryEvent(id);
  const selectors = useRef(focus);
  selectors.current = focus;

  useEffect(() => {
    ref.current = {
      focus() {
        const root = rootRef.current;
        if (!root) return;
        selectors.current.map(selector => root.querySelector(selector)).find(Boolean)?.focus();
        // The message can be far from the control, below the visible part of the panel.
        root.querySelector(`[data-entry-id="${id}"] > .bio-properties-panel-error`)?.scrollIntoView?.({ block: 'nearest' });
      }
    };
  }, [ id, ref, rootRef ]);
}
