import { h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getFhirVersionName } from '../../diagram/generated-comment.js';
import { getActiveFhirVersions, getLoadState } from '../../services/catalog-state.js';
import {
  buildCatalogQuery,
  getEntryLabel,
  getReleases,
  getResultSummary,
  getTargetReleases,
  getValueText,
  groupCatalogEntries,
  keepOfferedValues
} from '../catalog-utils.js';
import { FHIR_MAPPING_ERROR_EVENT } from '../error-contract.js';
import { useCatalogState } from '../useCatalogState.js';
import { CatalogFilters } from './CatalogFilters.js';
import { CatalogLoadProblem } from './CatalogLoadProblem.js';

/** @typedef {import('../../core/types.js').FhirCatalogMatch} FhirCatalogMatch */
/** @typedef {import('../../core/types.js').FhirCatalogFacets} FhirCatalogFacets */

/**
 * @type {{ entries: FhirCatalogMatch[], total: number | undefined, facets: FhirCatalogFacets | undefined, revision: number | undefined }}
 *   `revision` is the state of the catalog that was searched; `undefined` before the first result.
 */
const NOTHING_FOUND = { entries: [], total: undefined, facets: undefined, revision: undefined };
const keyOf = entry => [ entry.url || entry.name, entry.fhirVersion, entry.package?.name ].join('|');

/**
 * Type-ahead search over a FHIR catalog with filters for everything the
 * packages state about their content, and grouped results.
 *
 * The search does not wait for packages: it shows what is loaded, says that
 * more is on its way, and repeats itself whenever the catalog changes. A
 * package that failed can be tried again from here.
 *
 * The search is debounced, a newer search supersedes a running one (its
 * `AbortSignal` is passed to the catalog), and the result list is a
 * keyboard-operable listbox: Arrow keys move, Enter selects, Escape cancels.
 * Filter and grouping state is UI state of this component; it is not stored in
 * the diagram.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id prefix for the controls.
 * @param {object} props.catalog - FHIR catalog.
 * @param {string[]} props.kinds - Entry kinds the search may return.
 * @param {string[]} [props.fhirVersions] - FHIR versions to search; the active versions when omitted.
 * @param {string[]} [props.targetVersions] - FHIR versions a result is mapped for. When given,
 *   every result shows its versions and which of them are mapped.
 * @param {boolean} [props.showFilters=true] - Show the filters and the grouping.
 * @param {string} props.label - Label of the search field.
 * @param {number} [props.debounceMs=200] - Delay after the last keystroke.
 * @param {number} [props.limit=50] - Maximum number of results requested.
 * @param {(match: FhirCatalogMatch) => void} props.onSelect - Called with the chosen result.
 * @param {() => void} [props.onCancel] - Called on Escape.
 * @param {(error: string) => void} [props.onError] - Called with the current search error text, or `''`.
 * @param {Function} props.translate - The `translate` service.
 * @param {object} [props.eventBus] - The `eventBus` service.
 * @param {object} [props.element] - Selected diagram element, for error events.
 * @param {boolean} [props.autoFocus=true] - Focus the search field when it appears.
 */
export function CatalogSearch(props) {
  const {
    id,
    catalog,
    kinds,
    fhirVersions,
    targetVersions,
    showFilters = true,
    label,
    debounceMs = 200,
    limit = 50,
    onSelect,
    onCancel,
    onError,
    translate,
    eventBus,
    element,
    autoFocus = true
  } = props;

  const { loadState, revision } = useCatalogState(catalog, eventBus);
  const [ text, setText ] = useState('');
  const [ filters, setFilters ] = useState({});
  const [ groupBy, setGroupBy ] = useState(showFilters ? 'categories' : 'none');
  const [ found, setFound ] = useState(NOTHING_FOUND);
  const [ busy, setBusy ] = useState(false);
  const [ error, setError ] = useState('');
  const [ activeKey, setActiveKey ] = useState(undefined);
  const sequence = useRef(0);
  const abortController = useRef(null);
  const timeout = useRef(null);
  const inputRef = useRef(null);
  const optionRefs = useRef([]);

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
      const facets = showFilters ? await catalog.facets?.(query, options) : undefined;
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
  const lastCriteria = useRef(criteriaKey);
  useEffect(() => {
    const typed = lastText.current !== text;
    // After a change of the catalog the selected result stays selected.
    if (lastCriteria.current !== criteriaKey) setActiveKey(undefined);
    lastText.current = text;
    lastCriteria.current = criteriaKey;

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

  const focusInput = () => inputRef.current?.focus?.();
  useEffect(() => {
    if (autoFocus) focusInput();
  }, []);

  // Enter takes the best match of a text, so its group comes first.
  const groups = groupCatalogEntries(found.entries, groupBy, translate, { byRelevance: Boolean(text.trim()) });
  const ordered = groups.flatMap(group => group.entries);
  const active = ordered.length
    ? Math.max(0, ordered.findIndex(entry => keyOf(entry) === activeKey))
    : -1;

  useEffect(() => {
    optionRefs.current[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [ active, criteriaKey ]);

  const activate = index => setActiveKey(keyOf(ordered[index]));

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!ordered.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      activate((active + step + ordered.length) % ordered.length);
      return;
    }
    if ((event.key === 'Home' || event.key === 'End') && ordered.length && event.ctrlKey) {
      event.preventDefault();
      activate(event.key === 'Home' ? 0 : ordered.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (!busy && ordered[active]) {
        onSelect(ordered[active]);
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel?.();
    }
  }

  function getStatusText() {
    // A result of the catalog as it was before is not announced as that of the catalog as it is.
    const outdated = found.revision !== undefined && found.revision !== revision;
    if (busy || outdated) return translate('Searching…');
    if (error || found.revision === undefined) return '';
    const loading = loadState.status === 'loading' ? translate('FHIR packages are still loading…') : '';
    const summary = getResultSummary(ordered.length, found.total);
    if (summary) return [ translate(summary.template, summary.replacements), loading ].filter(Boolean).join(' · ');
    if (loading) return loading;
    return loadState.status === 'ready'
      ? translate('No matching FHIR definitions found.')
      : translate('No matching FHIR definitions found in the loaded packages.');
  }

  function renderVersions(entry) {
    const mapped = entry.kind === 'extension' ? [] : getTargetReleases(entry, targetVersions || []);
    return getReleases(entry).map(release => {
      const isMapped = mapped.includes(release);
      const name = getFhirVersionName(release.fhirVersion);
      return h('span', {
        class: `fm-tag fm-tag--version ${isMapped ? 'fm-tag--mapped' : ''}`,
        title: isMapped
          ? translate('Is mapped for {version} ({package})', { version: name, package: getPackageText(release) })
          : getPackageText(release)
      }, isMapped ? `✓ ${name}` : name);
    });
  }

  const listId = `${id}-results`;
  const inputId = `${id}-input`;
  const optionId = (index) => `${id}-option-${index}`;
  let optionIndex = -1;

  return h('div', { class: 'fm-search' },
    showFilters && h(CatalogFilters, {
      facets: found.facets,
      kinds,
      filters,
      onFilter: setFilters,
      groupBy,
      onGroupBy: (value) => { setGroupBy(value); setActiveKey(undefined); },
      onClear: () => { setFilters({}); focusInput(); },
      translate
    }),
    h('label', { class: 'bio-properties-panel-label', for: inputId }, label),
    h('input', {
      ref: inputRef,
      id: inputId,
      class: 'bio-properties-panel-input fm-search__input',
      type: 'text',
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-expanded': ordered.length ? 'true' : 'false',
      'aria-controls': listId,
      'aria-activedescendant': active >= 0 ? optionId(active) : undefined,
      'aria-busy': busy ? 'true' : undefined,
      autocomplete: 'off',
      spellcheck: false,
      placeholder: translate('Name, title, type or URL'),
      value: text,
      onInput: (event) => setText(event.target.value),
      onKeyDown: handleKeyDown
    }),
    h('div', { class: 'fm-hint fm-search__status', role: 'status', 'aria-live': 'polite' }, getStatusText()),
    h(CatalogLoadProblem, { catalog, loadState, onRecovered: focusInput, translate }),
    h('div', { id: listId, class: 'fm-results', role: 'listbox', 'aria-label': translate('Search results') },
      groups.map(group => h('div', {
        class: 'fm-results__group',
        role: 'group',
        'aria-label': group.label || undefined
      },
        group.label && h('div', { class: 'fm-results__group-label', 'aria-hidden': 'true' }, group.label),
        group.entries.map(entry => {
          optionIndex += 1;
          const index = optionIndex;
          const title = getEntryLabel(entry);
          return h('div', {
            id: optionId(index),
            class: `fm-result ${index === active ? 'fm-result--active' : ''}`,
            role: 'option',
            'aria-selected': index === active ? 'true' : 'false',
            ref: (node) => { optionRefs.current[index] = node; },
            onMouseMove: () => { if (index !== active) activate(index); },
            onMouseDown: (event) => event.preventDefault(),
            onClick: () => onSelect(entry)
          },
            h('div', { class: 'fm-result__title' },
              h('code', { class: 'fm-code' }, entry.name || entry.type),
              title && title !== entry.name && h('span', { class: 'fm-result__text' }, title)
            ),
            h('div', { class: 'fm-result__meta' },
              h('span', { class: 'fm-tag fm-tag--kind' }, getValueText('kinds', entry.kind, translate)),
              entry.kind === 'profile' && entry.type && entry.type !== entry.name
                && h('span', { class: 'fm-tag' }, entry.type),
              entry.workflowPattern
                && h('span', { class: 'fm-tag' }, getValueText('workflowPatterns', entry.workflowPattern, translate)),
              targetVersions
                ? renderVersions(entry)
                : entry.package?.name && h('span', { class: 'fm-result__package' }, getPackageText(entry))
            )
          );
        })
      ))
    )
  );
}

function getPackageText({ package: pkg }) {
  return pkg?.name ? `${pkg.name}@${pkg.version}` : '';
}
