import { h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { PropertiesPanelErrorEntry } from './PropertiesPanelErrorEntry.js';

/**
 * Label of a form control.
 *
 * @param {string} controlId - Id of the control the label belongs to.
 * @param {unknown} text - The label text.
 */
export function fieldLabel(controlId, text) {
  return h('label', { class: 'bio-properties-panel-label', for: controlId }, text);
}

/**
 * Text input that edits a draft and commits it when the field is left or
 * Enter is pressed, so that one edit is one undo step. Shows `error` below it.
 */
export function CommitInput({ id, label, value, placeholder, list, error, onCommit }) {
  const [ draft, setDraft ] = useState(value || '');
  // Leaving the field after Enter must not commit the same text again.
  const committed = useRef(value || '');

  useEffect(() => {
    setDraft(value || '');
    committed.current = value || '';
  }, [ value ]);

  function commit(event) {
    const next = (event?.target?.value ?? draft).trim();
    if (next === committed.current) return;
    committed.current = next;
    if (onCommit(next) === false) {
      committed.current = value || '';
      setDraft(value || '');
    }
  }

  return h(PropertiesPanelErrorEntry, { id, className: 'fm-field', localError: error },
    fieldLabel(id, label),
    h('input', {
      id,
      class: 'bio-properties-panel-input',
      type: 'text',
      autocomplete: 'off',
      spellcheck: false,
      list,
      placeholder,
      value: draft,
      onInput: (event) => setDraft(event.target.value),
      // Not `onChange`: bpmn-js-properties-panel loads preact/compat, which
      // turns that into an `input` listener, and every keystroke into a step.
      onBlur: commit,
      onKeyDown: (event) => {
        if (event.key === 'Enter' && !event.isComposing) commit(event);
      }
    })
  );
}
