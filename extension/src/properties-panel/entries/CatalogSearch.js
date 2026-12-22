import { html } from 'htm/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getFhirReleaseLabel } from '../../diagram/generated-comment.js';
import {
  ENTRY_KINDS,
  FHIR_LEVELS,
  GROUP_BY_OPTIONS,
  WORKFLOW_PATTERNS,
  buildCatalogQuery,
  getEntryLabel,
  getResultSummary,
  getWorkflowPatternKey,
  groupCatalogEntries
} from '../catalog-utils.js';
import { FHIR_MAPPING_ERROR_EVENT, FHIR_MAPPING_PACKAGES_CHANGED_EVENT } from '../error-contract.js';
import { listCatalogPackages } from './PackagesEntry.js';

function toggle(list, value) {
  return list.includes(value) ? list.filter(item => item !== value) : [ ...list, value ];
}

/**
 * Type-ahead search over a FHIR catalog with filters for the module level
 * (1–5), the workflow pattern and the entry kind, and grouped results.
 *
 * The search is debounced, a newer search supersedes a running one (its
 * `AbortSignal` is passed to `catalog.search(query, { signal })`), and the
 * result list is a keyboard-operable listbox: Arrow keys move, Enter selects,
 * Escape cancels. Filter and grouping state is UI state of this component; it
 * is not stored in the diagram.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id prefix for the controls.
 * @param {object} props.catalog - FHIR catalog (`search(query, options)`).
 * @param {string[]} props.kinds - Entry kinds the search may return.
 * @param {boolean} [props.showFilters=true] - Show the level, workflow and grouping controls.
 * @param {string} props.label - Label of the search field.
 * @param {string} [props.defaultFhirVersion] - FHIR version preselected when the catalog holds several.
 * @param {number} [props.debounceMs=200] - Delay after the last keystroke.
 * @param {number} [props.limit=50] - Maximum number of results requested.
 * @param {(entry: object) => void} props.onSelect - Called with the chosen entry.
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
    kinds: availableKinds,
    showFilters = true,
    label,
    defaultFhirVersion,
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

  const packages = listCatalogPackages(catalog);
  const fhirVersions = [ ...new Set(packages.map(pkg => pkg.fhirVersion).filter(Boolean)) ];

  const [ text, setText ] = useState('');
  const [ levels, setLevels ] = useState([]);
  const [ patterns, setPatterns ] = useState([]);
  const [ kinds, setKinds ] = useState([]);
  const [ groupBy, setGroupBy ] = useState(showFilters ? 'level' : 'none');
  const [ fhirVersion, setFhirVersion ] = useState(
    fhirVersions.length > 1 && fhirVersions.includes(defaultFhirVersion) ? defaultFhirVersion : ''
  );
  const [ entries, setEntries ] = useState([]);
  const [ total, setTotal ] = useState(undefined);
  const [ busy, setBusy ] = useState(false);
  const [ error, setError ] = useState('');
  const [ searched, setSearched ] = useState(false);
  const [ activeIndex, setActiveIndex ] = useState(-1);
  const [ reloadToken, setReloadToken ] = useState(0);
  const sequence = useRef(0);
  const abortController = useRef(null);
  const timeout = useRef(null);
  const inputRef = useRef(null);
  const optionRefs = useRef([]);
  const firstRun = useRef(true);

  const selectedFhirVersion = fhirVersions.includes(fhirVersion) ? fhirVersion : '';
  const kindsKey = availableKinds.join(',');
  const criteriaKey = JSON.stringify([ text.trim(), levels, patterns, kinds, selectedFhirVersion, kindsKey, reloadToken ]);

  function reportError(message) {
    setError(message);
    onError?.(message);
  }

  async function runSearch() {
    abortController.current?.abort();
    const controller = new AbortController();
    abortController.current = controller;
    const requestId = ++sequence.current;
    const query = buildCatalogQuery({
      text,
      kinds,
      availableKinds,
      levels,
      workflowPatterns: patterns,
      fhirVersion: selectedFhirVersion,
      limit
    });

    setBusy(true);
    try {
      const result = await catalog.search(query, { signal: controller.signal });
      if (requestId !== sequence.current) return;
      const found = Array.isArray(result?.entries) ? result.entries : [];
      setEntries(found);
      setTotal(Number.isSafeInteger(result?.total) ? result.total : undefined);
      setActiveIndex(found.length ? 0 : -1);
      setSearched(true);
      reportError('');
    } catch (searchError) {
      if (requestId !== sequence.current || controller.signal.aborted) return;
      setEntries([]);
      setTotal(undefined);
      setActiveIndex(-1);
      setSearched(true);
      eventBus?.fire(FHIR_MAPPING_ERROR_EVENT, { element, error: searchError, operation: 'search' });
      reportError(translate('The FHIR catalog search failed: {message}', {
        message: searchError?.message || translate('unknown error')
      }));
    } finally {
      if (requestId === sequence.current) {
        setBusy(false);
        if (abortController.current === controller) {
          abortController.current = null;
        }
      }
    }
  }

  // Search when the criteria change: at once when the field opens or a filter
  // is toggled, debounced while typing.
  const lastText = useRef(text);
  useEffect(() => {
    if (timeout.current) {
      clearTimeout(timeout.current);
      timeout.current = null;
    }
    const typed = lastText.current !== text;
    lastText.current = text;

    if (firstRun.current || !typed || debounceMs <= 0) {
      firstRun.current = false;
      void runSearch();
      return;
    }

    // Stale results must not be selectable while the next search waits.
    sequence.current += 1;
    abortController.current?.abort();
    setBusy(true);
    setEntries([]);
    setActiveIndex(-1);
    timeout.current = setTimeout(() => {
      timeout.current = null;
      void runSearch();
    }, debounceMs);
  }, [ criteriaKey, catalog ]);

  // Nothing may reach the catalog, or report an error, after the search is gone.
  useEffect(() => () => {
    if (timeout.current) clearTimeout(timeout.current);
    abortController.current?.abort();
    sequence.current += 1;
  }, []);

  useEffect(() => {
    if (!eventBus) return undefined;
    const reload = () => setReloadToken(value => value + 1);
    eventBus.on(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, reload);
    return () => eventBus.off(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, reload);
  }, [ eventBus ]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus?.();
  }, []);

  const groups = groupCatalogEntries(entries, groupBy);
  const ordered = groups.flatMap(group => group.entries);
  const active = activeIndex >= 0 && activeIndex < ordered.length ? activeIndex : (ordered.length ? 0 : -1);

  useEffect(() => {
    optionRefs.current[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [ active, criteriaKey ]);

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!ordered.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((active + step + ordered.length) % ordered.length);
      return;
    }
    if (event.key === 'Home' && ordered.length && event.ctrlKey) {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === 'End' && ordered.length && event.ctrlKey) {
      event.preventDefault();
      setActiveIndex(ordered.length - 1);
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

  const listId = `${id}-results`;
  const inputId = `${id}-input`;
  const optionId = (index) => `${id}-option-${index}`;
  const summary = getResultSummary(ordered.length, total);
  const statusText = busy
    ? translate('Searching…')
    : error
      ? ''
      : summary
        ? translate(summary.template, summary.replacements)
        : searched ? translate('No matching FHIR definitions found.') : '';
  const showKindFilter = showFilters && availableKinds.length > 1;

  function chip({ pressed, onClick, text: chipText, title }) {
    return html`
      <button
        type="button"
        class="fm-chip ${pressed ? 'fm-chip--pressed' : ''}"
        aria-pressed=${pressed ? 'true' : 'false'}
        title=${title}
        onClick=${onClick}
      >${chipText}</button>
    `;
  }

  let optionIndex = -1;

  return html`
    <div class="fm-search">
      ${showFilters && html`
        <fieldset class="fm-filters">
          <legend>${translate('Filter')}</legend>
          <div class="fm-filter-row" role="group" aria-label=${translate('Level')}>
            <span class="fm-filter-row__label" aria-hidden="true">${translate('Level')}</span>
            ${FHIR_LEVELS.map(({ level, label: levelLabel }) => chip({
              pressed: levels.includes(level),
              onClick: () => setLevels(current => toggle(current, level)),
              text: String(level),
              title: translate(`Level {level}: ${levelLabel}`, { level })
            }))}
          </div>
          <div class="fm-filter-row" role="group" aria-label=${translate('Workflow pattern')}>
            <span class="fm-filter-row__label" aria-hidden="true">${translate('Workflow')}</span>
            ${WORKFLOW_PATTERNS.map(({ pattern, label: patternLabel }) => chip({
              pressed: patterns.includes(pattern),
              onClick: () => setPatterns(current => toggle(current, pattern)),
              text: translate(patternLabel),
              title: pattern === 'other'
                ? translate('Definitions that follow no workflow pattern')
                : translate('Workflow pattern: {pattern}', { pattern: translate(patternLabel) })
            }))}
          </div>
          ${showKindFilter && html`
            <div class="fm-filter-row" role="group" aria-label=${translate('Kind')}>
              <span class="fm-filter-row__label" aria-hidden="true">${translate('Kind')}</span>
              ${ENTRY_KINDS.filter(({ kind }) => availableKinds.includes(kind)).map(({ kind, label: kindLabel }) => chip({
                pressed: kinds.includes(kind),
                onClick: () => setKinds(current => toggle(current, kind)),
                text: translate(kindLabel),
                title: translate('Kind: {kind}', { kind: translate(kindLabel) })
              }))}
            </div>
          `}
          <div class="fm-filter-row fm-filter-row--selects">
            ${fhirVersions.length > 1 && html`
              <label class="fm-inline-field">
                <span>${translate('FHIR version')}</span>
                <select
                  class="bio-properties-panel-input"
                  value=${selectedFhirVersion}
                  onChange=${(event) => setFhirVersion(event.target.value)}
                >
                  <option value="">${translate('All versions')}</option>
                  ${fhirVersions.map(version => html`
                    <option value=${version}>${getFhirReleaseLabel(version)} (${version})</option>
                  `)}
                </select>
              </label>
            `}
            <label class="fm-inline-field">
              <span>${translate('Group by')}</span>
              <select
                class="bio-properties-panel-input"
                value=${groupBy}
                onChange=${(event) => { setGroupBy(event.target.value); setActiveIndex(0); }}
              >
                ${GROUP_BY_OPTIONS.map(option => html`
                  <option value=${option.value}>${translate(option.label)}</option>
                `)}
              </select>
            </label>
          </div>
        </fieldset>
      `}

      <label class="bio-properties-panel-label" for=${inputId}>${label}</label>
      <input
        ref=${inputRef}
        id=${inputId}
        class="bio-properties-panel-input fm-search__input"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded=${ordered.length ? 'true' : 'false'}
        aria-controls=${listId}
        aria-activedescendant=${active >= 0 ? optionId(active) : undefined}
        aria-busy=${busy ? 'true' : undefined}
        autocomplete="off"
        spellcheck=${false}
        placeholder=${translate('Name, title, type or URL')}
        value=${text}
        onInput=${(event) => setText(event.target.value)}
        onKeyDown=${handleKeyDown}
      />
      <div class="fm-hint fm-search__status" role="status" aria-live="polite">${statusText}</div>
      <div id=${listId} class="fm-results" role="listbox" aria-label=${translate('Search results')}>
        ${groups.map(group => html`
          <div class="fm-results__group" role="group" aria-label=${group.label ? translate(group.label, group.replacements) : undefined}>
            ${group.label && html`
              <div class="fm-results__group-label" aria-hidden="true">${translate(group.label, group.replacements)}</div>
            `}
            ${group.entries.map(entry => {
              optionIndex += 1;
              const index = optionIndex;
              const pattern = getWorkflowPatternKey(entry);
              const title = getEntryLabel(entry);
              return html`
                <div
                  id=${optionId(index)}
                  class="fm-result ${index === active ? 'fm-result--active' : ''}"
                  role="option"
                  aria-selected=${index === active ? 'true' : 'false'}
                  ref=${(node) => { optionRefs.current[index] = node; }}
                  onMouseMove=${() => { if (index !== active) setActiveIndex(index); }}
                  onMouseDown=${(event) => event.preventDefault()}
                  onClick=${() => onSelect(entry)}
                >
                  <div class="fm-result__title">
                    <code class="fm-code">${entry.name || entry.type}</code>
                    ${title && title !== entry.name && html`<span class="fm-result__text">${title}</span>`}
                  </div>
                  <div class="fm-result__meta">
                    <span class="fm-tag fm-tag--kind">${translate(ENTRY_KINDS.find(({ kind }) => kind === entry.kind)?.label || 'Other')}</span>
                    ${entry.kind !== 'resource' && entry.type && entry.type !== entry.name && entry.type !== 'Extension' && html`
                      <span class="fm-tag">${entry.type}</span>
                    `}
                    ${entry.level && html`
                      <span class="fm-tag" title=${translate('Level {level}', { level: entry.level })}>L${entry.level}</span>
                    `}
                    ${pattern !== 'other' && html`
                      <span class="fm-tag">${translate(WORKFLOW_PATTERNS.find(item => item.pattern === pattern).label)}</span>
                    `}
                    ${entry.package?.name && html`
                      <span class="fm-result__package">${entry.package.name}@${entry.package.version}</span>
                    `}
                  </div>
                </div>
              `;
            })}
          </div>
        `)}
      </div>
    </div>
  `;
}
