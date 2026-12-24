import { useLayoutEffect, useRef } from '@bpmn-io/properties-panel/preact/hooks';

/**
 * Keep the keyboard focus inside a component when the focused control
 * removes itself (a remove button, a sub-form that closes).
 *
 * The returned function names where the focus should go after the next
 * render: the element at `index` of the elements matching the first selector
 * that matches anything (the last one when the list became shorter). Nothing
 * happens when the focus is still on a control, for example because the
 * change was rejected and the button is still there.
 *
 * @param {{ current: Element | null }} rootRef - Ref of the element to search in.
 * @returns {(selectors: string | string[], index?: number) => void} Requests the focus move.
 */
export function useFocusRestore(rootRef) {
  const pending = useRef(null);

  // Right after the DOM changed: a late effect of an earlier render would find
  // the control still there and drop the request.
  useLayoutEffect(() => {
    const request = pending.current;
    const root = rootRef.current;
    if (!request || !root) return;
    pending.current = null;

    const document = root.ownerDocument;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;

    for (const selector of request.selectors) {
      const candidates = root.querySelectorAll(selector);
      const next = candidates[Math.min(request.index, candidates.length - 1)];
      if (next && typeof next.focus === 'function') {
        next.focus();
        return;
      }
    }
  });

  return (selectors, index = 0) => {
    pending.current = { selectors: [].concat(selectors), index };
  };
}
