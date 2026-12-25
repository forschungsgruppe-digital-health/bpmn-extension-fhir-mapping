import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getActiveFhirVersions, getLoadState } from '../services/catalog-state.js';
import { buildCatalogQuery, keepOfferedValues } from './catalog-utils.js';
import { FHIR_MAPPING_ERROR_EVENT } from './error-contract.js';
import { useCatalogState } from './useCatalogState.js';

/** @typedef {import('../core/types.js').FhirCatalogFacets} FhirCatalogFacets */
/** @typedef {import('../core/types.js').FhirCatalogLoadState} FhirCatalogLoadState */
/** @typedef {import('../core/types.js').FhirCatalogMatch} FhirCatalogMatch */
/** @typedef {import('./catalog-utils.js').CatalogFilters} CatalogFilters */

/**
 * What the last search found.
 *
 * @typedef {object} CatalogSearchResult
 * @property {FhirCatalogMatch[]} entries - The best matches, up to the limit.
 * @property {number | undefined} total - Number of matches before the limit; `undefined` before the first result.
 * @property {FhirCatalogFacets | undefined} facets - What the catalog offers for these criteria.
 * @property {number | undefined} revision - State of the catalog that was searched; `undefined` before the first result.
 */

/** @type {CatalogSearchResult} */
const NOTHING_FOUND = { entries: [], total: undefined, facets: undefined, revision: undefined };

/**
 * A search over the FHIR catalog that repeats itself whenever its criteria or
 * the content of the catalog change.
 *
 * Typing is debounced, everything else searches at once. A newer search
 * supersedes a running one: its `AbortSignal` is passed to the catalog, and
 * its late result is ignored. The search does not wait for packages. It ends
 * with the component and with the modeler.
 *
 * An error is in the result, goes to `onError`, and is fired as
 * `fhirMapping.error` on the event bus.
 *
 * @param {object} options - What is searched, and how.
 * @param {object} options.catalog - FHIR catalog.
 * @param {string[]} options.kinds - Entry kinds the search may return.
 * @param {string[]} [options.fhirVersions] - FHIR versions to search; the active versions when omitted.
 * @param {boolean} [options.withFacets=true] - Ask what the catalog offers for the criteria, and drop
 *   filters on what it no longer offers.
 * @param {number} options.debounceMs - Delay after the last keystroke; `0` searches on every one.
 * @param {number} options.limit - Maximum number of results requested.
 * @param {(error: string) => void} [options.onError] - Called with the current error text, or `''`.
 * @param {Function} options.translate - The `translate` service.
 * @param {object} [options.eventBus] - The `eventBus` service.
 * @param {object} [options.element] - Selected diagram element, for error events.
 * @returns {{
 *   text: string, setText: (text: string) => void,
 *   filters: CatalogFilters, setFilters: (filters: CatalogFilters) => void,
 *   found: CatalogSearchResult, busy: boolean, outdated: boolean, error: string,
 *   loadState: FhirCatalogLoadState, criteriaKey: string
 * }} The criteria, the result, and the state of the search. `busy` is true while a search runs or
 *   waits, `outdated` when the result is that of the catalog as it was before. `criteriaKey` is
 *   another one after every change of the criteria.
 */
export function useCatalogSearch({
  catalog, kinds, fhirVersions, withFacets = true, debounceMs, limit, onError, translate, eventBus, element
}) {
  const { loadState, revision } = useCatalogState(catalog, eventBus);
  const [ text, setText ] = useState('');
  const [ filters, setFilters ] = useState({});
  const [ found, setFound ] = useState(NOTHING_FOUND);
  const [ busy, setBusy ] = useState(false);
  const [ error, setError ] = useState('');
  const sequence = useRef(0);
  const abortController = useRef(null);
  const timeout = useRef(null);

  const criteriaKey = JSON.stringify([ text.trim(), filters, kinds, fhirVersions ]);

  function reportError(message) {
    setError(message);
    onError?.(message);
  }

  function stop() {
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = null;
    abortController.current?.abort();
    abortController.current = null;
    sequence.current += 1;
  }

  async function runSearch() {
    stop();
    const requestId = sequence.current;
    const controller = new AbortController();
    abortController.current = controller;
    const options = { signal: controller.signal, wait: false };

    setBusy(true);
    try {
      const query = buildCatalogQuery({ text, kinds, filters, fhirVersions });
      const facets = withFacets ? await catalog.facets?.(query, options) : undefined;
      if (requestId !== sequence.current) return;
      const offered = keepOfferedValues(
        filters,
        getActiveFhirVersions(catalog),
        getLoadState(catalog).status === 'loading' ? undefined : facets
      );
      if (offered !== filters) {
        setFilters(offered); // starts the next search
        return;
      }
      const { entries, total } = await catalog.search({ ...query, limit }, options);
      if (requestId !== sequence.current) return;
      setFound({ entries, total, facets, revision });
      reportError('');
    } catch (searchError) {
      if (requestId !== sequence.current) return;
      setFound({ ...NOTHING_FOUND, revision });
      eventBus?.fire(FHIR_MAPPING_ERROR_EVENT, { element, error: searchError, operation: 'search' });
      reportError(translate('The FHIR catalog search failed: {message}', {
        message: searchError?.message || translate('unknown error')
      }));
    }
    setBusy(false);
  }

  // Search when the criteria or the catalog change: debounced while typing,
  // at once otherwise.
  const lastText = useRef(text);
  useEffect(() => {
    const typed = lastText.current !== text;
    lastText.current = text;

    if (!typed || debounceMs <= 0) {
      void runSearch();
      return;
    }

    // Stale results must not be selectable while the next search waits.
    stop();
    setBusy(true);
    setFound(current => ({ ...NOTHING_FOUND, facets: current.facets }));
    timeout.current = setTimeout(() => void runSearch(), debounceMs);
  }, [ criteriaKey, catalog, revision ]);

  // Nothing may reach the catalog, or report an error, after the search is
  // gone. A destroyed modeler does not unmount the panel.
  useEffect(() => {
    eventBus?.on('diagram.destroy', stop);
    return () => {
      eventBus?.off('diagram.destroy', stop);
      stop();
    };
  }, [ eventBus ]);

  return {
    text,
    setText,
    filters,
    setFilters,
    found,
    busy,
    outdated: found.revision !== undefined && found.revision !== revision,
    error,
    loadState,
    criteriaKey
  };
}
