import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getLoadState } from '../services/catalog-state.js';
import { FHIR_MAPPING_PACKAGES_CHANGED_EVENT } from './error-contract.js';

/** @typedef {import('../core/types.js').FhirCatalogLoadState} FhirCatalogLoadState */

/**
 * Render again whenever the content of the catalog changes: a package was
 * loaded or failed, a FHIR version was switched, the catalog was replaced.
 *
 * The properties panel does not unmount its components when the modeler is
 * destroyed, so the subscription ends with `diagram.destroy` as well — a
 * catalog can outlive the modeler.
 *
 * @param {object} [catalog] - FHIR catalog.
 * @param {object} [eventBus] - The `eventBus` service.
 * @returns {{ loadState: FhirCatalogLoadState, revision: number }} The current
 *   load state, and a number that is another one after every change.
 */
export function useCatalogState(catalog, eventBus) {
  const [ revision, setRevision ] = useState(0);
  const loadState = getLoadState(catalog);
  const rendered = useRef(loadState);
  rendered.current = loadState;

  useEffect(() => {
    const changed = () => setRevision(current => current + 1);
    const unsubscribe = catalog?.subscribe?.(changed);
    const stop = () => {
      unsubscribe?.();
      eventBus?.off(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, changed);
      eventBus?.off('diagram.destroy', stop);
    };
    eventBus?.on(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, changed);
    eventBus?.on('diagram.destroy', stop);
    // something may have happened since this was rendered
    if (getLoadState(catalog) !== rendered.current) changed();
    return stop;
  }, [ catalog, eventBus ]);

  return { loadState, revision };
}
