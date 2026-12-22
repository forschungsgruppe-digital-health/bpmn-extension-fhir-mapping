import { h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';

/**
 * Says which FHIR packages could not be loaded, or that none was requested
 * yet, with a button that loads them. Renders nothing when there is nothing to
 * do. The button stays in place, and keeps the focus, until the attempt is over.
 *
 * @param {object} props - Component properties.
 * @param {object} props.catalog - FHIR catalog.
 * @param {import('../../core/types.js').FhirCatalogLoadState} props.loadState - Load state of the catalog.
 * @param {() => void} [props.onRecovered] - Called when the button disappears while it has the focus.
 * @param {Function} props.translate - The `translate` service.
 */
export function CatalogLoadProblem({ catalog, loadState, onRecovered, translate }) {
  const [ retrying, setRetrying ] = useState(false);
  const buttonRef = useRef(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const failed = loadState.packages.filter(pkg => pkg.status === 'failed');
  const idle = loadState.status === 'idle';
  if (!failed.length && !idle && !retrying) return null;

  async function handleRetry() {
    if (retrying) return;
    setRetrying(true);
    const { status } = await catalog.retry();
    if (!mounted.current) return;
    const button = buttonRef.current;
    if (status === 'ready' && button && button.ownerDocument.activeElement === button) onRecovered?.();
    setRetrying(false);
  }

  return h('div', { class: 'fm-load-problem' },
    failed.length > 0 && h('div', { role: 'alert' },
      failed.map(pkg => h('div', { class: 'fm-warning' },
        translate('Could not load {name}@{version}: {message}', {
          name: pkg.name,
          version: pkg.version,
          message: pkg.error?.message || translate('unknown error')
        })
      ))
    ),
    idle && !retrying && h('div', { class: 'fm-hint' }, translate('The FHIR packages are not loaded yet.')),
    typeof catalog?.retry === 'function' && h('button', {
      ref: buttonRef,
      type: 'button',
      class: 'fm-button',
      'aria-disabled': retrying ? 'true' : undefined,
      onClick: handleRetry
    }, retrying ? translate('Loading…') : idle ? translate('Load FHIR packages') : translate('Retry'))
  );
}
