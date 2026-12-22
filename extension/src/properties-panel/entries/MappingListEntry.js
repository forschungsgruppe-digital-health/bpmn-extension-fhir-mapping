import { html } from '../html.js';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { useService } from 'bpmn-js-properties-panel';
import { DEFAULT_MAPPING_CONFIG } from '../../config/mapping-config.js';
import { getFhirReleaseLabel, getCanonicalShortName } from '../../diagram/generated-comment.js';
import { getMappings } from '../../services/MappingHelper.js';
import { addMapping, removeMapping, updateMapping } from '../../services/MappingModeling.js';
import { toFhirExtensionData } from '../../fhir/extensions.js';
import { toFhirMappingData } from '../../fhir/mapping-data.js';
import { DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG } from '../config.js';
import {
  FHIR_MAPPING_ENTRY_ID,
  FHIR_MAPPING_ERROR_EVENT,
  FHIR_MAPPING_PACKAGES_CHANGED_EVENT,
  FHIR_MAPPING_SEARCH_ENTRY_ID
} from '../error-contract.js';
import { getTerminologyAnnotations } from '../terminology-annotations.js';
import { usePropertiesPanelErrors } from '../usePropertiesPanelError.js';
import { CatalogSearch } from './CatalogSearch.js';
import { useFocusRestore } from './useFocusRestore.js';
import { MappingDetails } from './MappingDetails.js';
import { PropertiesPanelErrorEntry } from './PropertiesPanelErrorEntry.js';

/**
 * Test whether a mapping refers to a terminology annotation that the BPMN
 * element does not carry.
 *
 * @param {object} mapping - An `fm:Mapping` moddle element.
 * @param {string[]} annotationIds - Ids of the element's terminology annotations.
 * @returns {boolean} `true` when at least one `annotationRef` dangles.
 */
export function hasDanglingAnnotationRef(mapping, annotationIds) {
  return (mapping?.elements || []).some(statement =>
    Boolean(statement.annotationRef) && !annotationIds.includes(statement.annotationRef)
  );
}

/**
 * The mapping list of the selected BPMN element: shows its `fm:Mapping`
 * elements, adds mappings through a type-ahead search over the FHIR catalog,
 * and edits or removes them. All edits go through `addMapping`,
 * `updateMapping` and `removeMapping`, one command-stack step each.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} [props.id] - Entry id.
 */
export function MappingListEntry(props) {
  const { element, id = FHIR_MAPPING_ENTRY_ID } = props;
  const moddle = useService('moddle');
  const modeling = useService('modeling');
  const translate = useService('translate');
  const eventBus = useService('eventBus', false);
  const services = useService('fhirMappingServices', false);
  const propertiesConfig = useService('fhirMappingPropertiesConfig', false)
    || DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG;
  const catalog = services?.catalog;
  const config = services?.config || DEFAULT_MAPPING_CONFIG;
  const canSearch = typeof catalog?.search === 'function';
  // The catalog knows which kinds it holds; the configuration is the fallback
  // for catalogs that do not say.
  const availableKinds = Array.isArray(catalog?.kinds) && catalog.kinds.length
    ? config.kinds.filter(kind => catalog.kinds.includes(kind))
    : config.kinds;
  const searchOptions = {
    debounceMs: propertiesConfig.searchDebounceMs ?? DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG.searchDebounceMs,
    limit: propertiesConfig.searchLimit ?? DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG.searchLimit
  };

  const [ adding, setAdding ] = useState(false);
  const [ expandedId, setExpandedId ] = useState(null);
  const [ actionError, setActionError ] = useState('');
  const [ searchError, setSearchError ] = useState('');
  const [ , setRefresh ] = useState(0);
  const addButtonRef = useRef(null);
  const restoreFocus = useRef(false);
  const rootRef = useRef(null);
  const focusAfterRender = useFocusRestore(rootRef);

  const bo = element.businessObject;
  const ctx = { moddle, modeling };
  const mappings = getMappings(bo);
  const annotations = getTerminologyAnnotations(bo);
  const annotationIds = annotations.map(annotation => annotation.id);
  const keyOf = (mapping, index) => mapping.id || `#${index}`;
  const expanded = mappings.find((mapping, index) => keyOf(mapping, index) === expandedId);

  useEffect(() => {
    setAdding(false);
    setExpandedId(null);
    setActionError('');
    setSearchError('');
  }, [ bo ]);

  useEffect(() => {
    if (!eventBus) return undefined;
    const handleChanged = ({ elements }) => {
      if (elements.includes(element)) {
        setRefresh(current => current + 1);
      }
    };
    // A loaded package or a replaced catalog changes what can be searched.
    const handleCatalogChanged = () => setRefresh(current => current + 1);
    eventBus.on('elements.changed', handleChanged);
    eventBus.on(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, handleCatalogChanged);
    return () => {
      eventBus.off('elements.changed', handleChanged);
      eventBus.off(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, handleCatalogChanged);
    };
  }, [ eventBus, element ]);

  useEffect(() => {
    if (restoreFocus.current && !adding) {
      restoreFocus.current = false;
      addButtonRef.current?.focus?.();
    }
  }, [ adding ]);

  const panelErrors = usePropertiesPanelErrors({
    [id]: actionError,
    [FHIR_MAPPING_SEARCH_ENTRY_ID]: searchError
  }, eventBus);
  const entryError = panelErrors[id];

  function run(operation, action) {
    try {
      const result = action();
      setActionError('');
      setRefresh(current => current + 1);
      return result;
    } catch (error) {
      eventBus?.fire(FHIR_MAPPING_ERROR_EVENT, { element, error, operation });
      setActionError(translate(error?.message || 'The mapping could not be changed.'));
      return false;
    }
  }

  function closeSearch() {
    restoreFocus.current = true;
    setAdding(false);
    setSearchError('');
  }

  function handleSelect(entry) {
    if (entry.kind === 'extension') {
      const target = expanded || (mappings.length === 1 ? mappings[0] : undefined);
      if (!target) {
        setActionError(translate(
          'An extension belongs to a mapping. Open the mapping it applies to with "Edit", then select the extension.'
        ));
        return;
      }
      const extensions = (target.extensions || []).map(extension => ({
        url: extension.url,
        label: extension.label,
        packageName: extension.packageName,
        packageVersion: extension.packageVersion
      }));
      if (extensions.some(extension => extension.url === entry.url)) {
        setActionError(translate('This extension is already part of the mapping.'));
        return;
      }
      if (run('update', () => updateMapping(element, target, {
        extensions: [ ...extensions, toFhirExtensionData(entry) ]
      }, ctx)) !== false) {
        setExpandedId(keyOf(target, mappings.indexOf(target)));
        closeSearch();
      }
      return;
    }

    const created = run('add', () => addMapping(element, toFhirMappingData(entry), ctx));
    if (created !== false) {
      setExpandedId(created.id);
      closeSearch();
    }
  }

  function handleRemove(mapping) {
    // the remove button disappears with its mapping: on to the next one
    focusAfterRender(
      [ '.fm-mapping__header > .fm-icon-button', '.fm-add-button', '.fm-search input' ],
      mappings.indexOf(mapping)
    );
    run('remove', () => removeMapping(element, mapping, ctx));
  }

  return html`
    <div class="fhir-mapping" data-entry-id=${id} ref=${rootRef}>
      ${mappings.length > 0 && html`
        <ul class="fm-mapping-list" aria-label=${translate('FHIR mappings')}>
          ${mappings.map((mapping, index) => {
            const key = keyOf(mapping, index);
            const isExpanded = key === expandedId;
            const name = mapping.resourceType || getCanonicalShortName(mapping.profile) || key;
            const release = getFhirReleaseLabel(mapping.fhirVersion);
            const dangling = hasDanglingAnnotationRef(mapping, annotationIds);
            const extensionCount = (mapping.extensions || []).length;
            const elementCount = (mapping.elements || []).length;
            const detailsId = `${id}-${index}-details`;
            return html`
              <li class="fm-mapping ${isExpanded ? 'fm-mapping--expanded' : ''}">
                <div class="fm-mapping__header">
                  <code class="fm-code fm-mapping__type">${name}</code>
                  ${release && html`<span class="fm-tag">${release}</span>`}
                  ${mapping.kind === 'profile' && html`<span class="fm-tag fm-tag--kind">${translate('Profile')}</span>`}
                  ${mapping.role && html`<span class="fm-tag">${mapping.role}</span>`}
                  ${dangling && html`
                    <span
                      class="fm-warning"
                      role="img"
                      aria-label=${translate('Warning: an element mapping refers to a missing terminology annotation')}
                      title=${translate('An element mapping refers to a missing terminology annotation')}
                    >⚠</span>
                  `}
                  <button
                    type="button"
                    class="fm-mapping__edit"
                    aria-expanded=${isExpanded ? 'true' : 'false'}
                    aria-controls=${detailsId}
                    aria-label=${translate(isExpanded ? 'Close mapping {name}' : 'Edit mapping {name}', { name })}
                    onClick=${() => { setActionError(''); setExpandedId(isExpanded ? null : key); }}
                  >${isExpanded ? translate('Close') : translate('Edit')}</button>
                  <button
                    type="button"
                    class="fm-icon-button"
                    aria-label=${translate('Remove mapping {name}', { name })}
                    title=${translate('Remove')}
                    onClick=${() => handleRemove(mapping)}
                  >×</button>
                </div>
                ${mapping.label && mapping.label !== name && html`
                  <div class="fm-mapping__label">${mapping.label}</div>
                `}
                ${mapping.profile && html`
                  <div class="fm-mapping__profile" title=${mapping.profile}>${mapping.profile}</div>
                `}
                ${!isExpanded && (extensionCount > 0 || elementCount > 0) && html`
                  <div class="fm-mapping__counts">
                    ${[
                      extensionCount > 0 && translate('{count} extension(s)', { count: extensionCount }),
                      elementCount > 0 && translate('{count} element mapping(s)', { count: elementCount })
                    ].filter(Boolean).join(' · ')}
                  </div>
                `}
                <div id=${detailsId} hidden=${!isExpanded}>
                  ${isExpanded && html`
                    <${MappingDetails}
                      key=${key}
                      id=${`${id}-${index}`}
                      mapping=${mapping}
                      apply=${(patch) => run('update', () => updateMapping(element, mapping, patch, ctx)) !== false}
                      catalog=${catalog}
                      canSearchExtensions=${canSearch && availableKinds.includes('extension')}
                      annotations=${annotations}
                      searchOptions=${searchOptions}
                      translate=${translate}
                      eventBus=${eventBus}
                      element=${element}
                    />
                  `}
                </div>
              </li>
            `;
          })}
        </ul>
      `}

      ${mappings.length === 0 && !adding && html`
        <div class="fm-empty">${translate('No FHIR mapping yet.')}</div>
      `}

      ${!adding && html`
        <button
          ref=${addButtonRef}
          type="button"
          class="fm-button fm-add-button"
          disabled=${!canSearch}
          onClick=${() => { setActionError(''); setAdding(true); }}
        >${translate('+ Add mapping')}</button>
        ${!canSearch && html`
          <div class="fm-hint">${translate('No FHIR catalog is configured; mappings cannot be searched.')}</div>
        `}
      `}

      ${adding && canSearch && html`
        <div class="fm-add">
          <${PropertiesPanelErrorEntry}
            id=${FHIR_MAPPING_SEARCH_ENTRY_ID}
            className="fm-add__search"
            localError=${searchError}
          >
            <${CatalogSearch}
              id=${`${id}-search`}
              catalog=${catalog}
              kinds=${availableKinds}
              label=${translate('Search FHIR resources and profiles')}
              defaultFhirVersion=${config.fhirVersion}
              debounceMs=${searchOptions.debounceMs}
              limit=${searchOptions.limit}
              translate=${translate}
              eventBus=${eventBus}
              element=${element}
              onError=${setSearchError}
              onSelect=${handleSelect}
              onCancel=${closeSearch}
            />
          <//>
          <button type="button" class="fm-button" onClick=${closeSearch}>${translate('Cancel')}</button>
        </div>
      `}

      <${PropertiesPanelErrorEntry}
        id=${id}
        localError=${actionError}
        suppressError=${searchError && entryError === searchError ? searchError : undefined}
      />
    </div>
  `;
}
