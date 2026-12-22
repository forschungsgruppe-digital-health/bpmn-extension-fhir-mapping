import { html } from 'htm/preact';
import { useError } from '@bpmn-io/properties-panel';

/**
 * Error-aware wrapper for custom controls that cannot use one of the standard
 * properties-panel field entries. Shows the error the properties panel holds
 * for `id`, or `localError` when the panel has none.
 *
 * @param {object} props - Component properties.
 * @param {*} [props.children] - Wrapped controls.
 * @param {string} [props.className] - Additional class names.
 * @param {string} props.id - Entry id the error belongs to.
 * @param {string} [props.localError] - Error owned by the wrapped control.
 * @param {string} [props.suppressError] - Panel error to ignore because it is shown elsewhere.
 */
export function PropertiesPanelErrorEntry({
  children,
  className = '',
  id,
  localError,
  suppressError
}) {
  const globalError = useError(id);
  const error = globalError && globalError !== suppressError
    ? globalError
    : localError;

  if (!children && !error) {
    return null;
  }

  return html`
    <div
      class=${`${className} bio-properties-panel-entry ${error ? 'has-error' : ''}`.trim()}
      data-entry-id=${id}
    >
      ${children}
      ${error && html`<div class="bio-properties-panel-error" role="alert">${error}</div>`}
    </div>
  `;
}
