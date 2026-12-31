import { useError } from '@bpmn-io/properties-panel';
import { Fragment, h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { useService } from 'bpmn-js-properties-panel';
import { DEFAULT_MAPPING_CONFIG } from '../../config/mapping-config.js';
import { isMappingRole } from '../../core/roles.js';
import {
  getCanonicalShortName,
  getFhirVersionName,
  getMappedVersionNames
} from '../../diagram/generated-comment.js';
import { getActiveFhirVersions, getAvailableKinds, listPackages } from '../../services/catalog-state.js';
import { getMappings } from '../../services/MappingHelper.js';
import { addMapping, removeMapping, updateMapping } from '../../services/MappingModeling.js';
import { toFhirMappingData } from '../../fhir/mapping-data.js';
import { getTargetReleases, getUnresolvedPart } from '../catalog-utils.js';
import { DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG } from '../config.js';
import { FHIR_MAPPING_ENTRY_ID, FHIR_MAPPING_ERROR_EVENT } from '../error-contract.js';
import { addCatalogExtension } from '../mapping-extension.js';
import { getTerminologyAnnotations } from '../terminology-annotations.js';
import { useCatalogState } from '../useCatalogState.js';
import { usePropertiesPanelErrors } from '../usePropertiesPanelError.js';
import { useShowEntry } from '../useShowEntry.js';
import { CatalogSearch } from './CatalogSearch.js';
import { FhirVersionChips } from './FhirVersionChips.js';
import { useFocusRestore } from './useFocusRestore.js';
import { MappingDetails } from './MappingDetails.js';
import { PropertiesPanelErrorEntry } from './PropertiesPanelErrorEntry.js';

/**
 * Test whether a mapping refers to a terminology annotation that the BPMN
 * element does not carry.
 *
 * @param {import('../../core/types.js').FhirMappingData} mapping - Mapping of the element.
 * @param {string[]} annotationIds - Ids of the element's terminology annotations.
 * @returns {boolean} `true` when at least one `annotationRef` dangles.
 */
export function hasDanglingAnnotationRef(mapping, annotationIds) {
  return mapping.elements.some(({ annotationRef }) => annotationRef && !annotationIds.includes(annotationRef));
}

/**
 * The mapping list of the selected BPMN element: shows its mappings, adds
 * mappings through a type-ahead search over the FHIR catalog, and edits or
 * removes them. All edits go through `addMapping`, `updateMapping` and
 * `removeMapping`, one command-stack step each.
 *
 * When several FHIR versions are active, the user chooses for which of them a
 * result is mapped; that adds one mapping per version in one step. Existing
 * mappings do not depend on the catalog: they are listed and can be edited
 * while packages are loading, when loading failed, and when their type or
 * FHIR version is in no loaded package. A mapping whose package, or whose FHIR
 * version, is not loaded is marked in the list with a tag that says so.
 *
 * @param {object} props - Entry properties.
 * @param {object} props.element - Selected diagram element.
 * @param {string} [props.id] - Entry id. The catalog search of the list has this id with `-search` at the end.
 * @param {object} [props.target] - The moddle element whose mappings are listed, when it is not the
 *   business object of the element: the process of a pool.
 * @param {string} [props.title] - Translated title of the list; "FHIR mappings" when omitted.
 * @param {import('../config.js').FhirMappingPropertiesConfig} [props.displayConfig] - Resolved display
 *   options, from the provider; the defaults when omitted.
 */
export function MappingListEntry(props) {
  const { element, id = FHIR_MAPPING_ENTRY_ID, displayConfig = DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG } = props;
  // Two lists of one element must not share the errors of their searches.
  const searchEntryId = `${id}-search`;
  const moddle = useService('moddle');
  const modeling = useService('modeling');
  const translate = useService('translate');
  const eventBus = useService('eventBus', false);
  const services = useService('fhirMappingServices', false);
  const catalog = services?.catalog;
  const config = services?.config || DEFAULT_MAPPING_CONFIG;
  const canSearch = Boolean(catalog);
  const availableKinds = getAvailableKinds(catalog, config);
  const searchOptions = { debounceMs: displayConfig.searchDebounceMs, limit: displayConfig.searchLimit };

  const [ addingFor, setAddingFor ] = useState(null);
  const [ expandedId, setExpandedId ] = useState(null);
  // With `fieldId`, that field of the open mapping shows the error itself.
  const [ rejection, setRejection ] = useState({ message: '', fieldId: '' });
  const [ searchError, setSearchError ] = useState('');
  const [ chosenVersions, setChosenVersions ] = useState([]);
  const [ , setRefresh ] = useState(0);
  const addButtonRef = useRef(null);
  const restoreFocus = useRef(false);
  const rootRef = useRef(null);
  const focusAfterRender = useFocusRestore(rootRef);

  // Loaded packages, switched versions and a replaced catalog change what can be searched.
  const { loadState } = useCatalogState(catalog, eventBus);
  const packages = listPackages(catalog);
  const activeVersions = getActiveFhirVersions(catalog, config);
  const stillActive = chosenVersions.filter(fhirVersion => activeVersions.includes(fhirVersion));
  // Until the user chooses, new mappings are made for the default version.
  const targetVersions = stillActive.length ? stillActive : activeVersions.slice(0, 1);

  const bo = props.target || element.businessObject;
  // The search belongs to the element it was opened for. It must not be there
  // for another one, not even until the effect below has closed it: a control
  // that is about to go away would take the focus with it.
  const adding = addingFor === bo;
  const setAdding = open => setAddingFor(open ? bo : null);
  const actionError = rejection.message;
  const setActionError = (message, fieldId = '') => setRejection({ message, fieldId });
  const ctx = { moddle, modeling, target: bo };
  const mappings = getMappings(bo);
  const hasSeveralVersions = getMappedVersionNames(mappings).length > 1;
  const annotations = getTerminologyAnnotations(bo);
  const annotationIds = annotations.map(annotation => annotation.id);
  // A mapping is another object after every read; its id tells which one it is.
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
    eventBus.on('elements.changed', handleChanged);
    return () => eventBus.off('elements.changed', handleChanged);
  }, [ eventBus, element ]);

  useEffect(() => {
    if (restoreFocus.current && !adding) {
      restoreFocus.current = false;
      addButtonRef.current?.focus?.();
    }
  }, [ adding ]);

  const panelErrors = usePropertiesPanelErrors({
    [id]: actionError,
    [searchEntryId]: searchError
  }, eventBus);
  const entryError = panelErrors[id];
  const shownError = useError(id);

  useShowEntry(id, { rootRef, focus: [
    '.fm-mapping--expanded .fm-mapping__edit', '.fm-add__search input', '.fm-mapping__edit', '.fm-add-button:enabled'
  ] });
  useShowEntry(searchEntryId, { rootRef, focus: [ '.fm-add__search input', '.fm-add-button:enabled' ] });

  function run(operation, action, fieldId = '') {
    try {
      const result = action();
      setActionError('');
      setRefresh(current => current + 1);
      return result;
    } catch (error) {
      eventBus?.fire(FHIR_MAPPING_ERROR_EVENT, { element, error, operation });
      setActionError(translate(error?.message || 'The mapping could not be changed.'), fieldId);
      return false;
    }
  }

  function closeSearch() {
    restoreFocus.current = true;
    setAdding(false);
    setSearchError('');
  }

  /** Add a search result: one mapping for every chosen FHIR version that defines it. */
  function handleSelect(match) {
    if (match.kind === 'extension') {
      const target = expanded || (mappings.length === 1 ? mappings[0] : undefined);
      if (!target) {
        setActionError(translate(
          'An extension belongs to a mapping. Open the mapping it applies to with "Edit", then select the extension.'
        ));
        return;
      }
      const result = run('update', () => {
        const { patch, problem } = addCatalogExtension(target, match, translate);
        if (patch) updateMapping(element, target, patch, ctx);
        return { problem };
      });
      if (result === false) return;
      if (result.problem) {
        setActionError(result.problem);
        return;
      }
      setExpandedId(keyOf(target, mappings.indexOf(target)));
      closeSearch();
      return;
    }

    const created = run('add', () => addMapping(
      element, getTargetReleases(match, targetVersions).map(toFhirMappingData), ctx
    ));
    if (created !== false) {
      setExpandedId(created[0].id);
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

  function renderMapping(mapping, index) {
    const key = keyOf(mapping, index);
    const isExpanded = key === expandedId;
    const name = mapping.resourceType || getCanonicalShortName(mapping.profile) || key;
    const version = getFhirVersionName(mapping.fhirVersion);
    // Mappings of one type for several versions need the version to be told apart.
    const fullName = hasSeveralVersions && version ? `${name} (${version})` : name;
    const dangling = hasDanglingAnnotationRef(mapping, annotationIds);
    // Without a catalog nobody knows what is loaded.
    const unresolved = catalog ? getUnresolvedPart(mapping, packages, loadState) : undefined;
    const extensionCount = mapping.extensions.length;
    const elementCount = mapping.elements.length;
    const detailsId = `${id}-${index}-details`;

    return h('li', { class: `fm-mapping ${isExpanded ? 'fm-mapping--expanded' : ''}` },
      h('div', { class: 'fm-mapping__header' },
        h('code', { class: 'fm-code fm-mapping__type' }, name),
        h('button', {
          type: 'button',
          class: 'fm-mapping__edit',
          'aria-expanded': isExpanded ? 'true' : 'false',
          'aria-controls': detailsId,
          'aria-label': translate(isExpanded ? 'Close mapping {name}' : 'Edit mapping {name}', { name: fullName }),
          onClick: () => { setActionError(''); setExpandedId(isExpanded ? null : key); }
        }, isExpanded ? translate('Close') : translate('Edit')),
        h('button', {
          type: 'button',
          class: 'fm-icon-button',
          'aria-label': translate('Remove mapping {name}', { name: fullName }),
          title: translate('Remove'),
          onClick: () => handleRemove(mapping)
        }, '×')
      ),
      mapping.label && mapping.label !== name && h('div', { class: 'fm-mapping__label' }, mapping.label),
      mapping.profile && h('div', { class: 'fm-mapping__profile', title: mapping.profile }, mapping.profile),
      h('div', { class: 'fm-mapping__meta' },
        version && h('span', { class: 'fm-tag' }, version),
        mapping.profile && h('span', { class: 'fm-tag fm-tag--kind' }, translate('Profile')),
        mapping.role && h('span', { class: 'fm-tag' }, isMappingRole(mapping.role) ? translate(mapping.role) : mapping.role),
        dangling && h('span', {
          class: 'fm-warning',
          role: 'img',
          'aria-label': translate('Warning: an element mapping refers to a missing terminology annotation'),
          title: translate('An element mapping refers to a missing terminology annotation')
        }, '⚠'),
        // In words: a colour alone would not say it, and not to everybody.
        unresolved && h('span', {
          class: 'fm-tag fm-mapping__unresolved',
          title: unresolved === 'package'
            ? translate('The package {package} is not loaded. The mapping stays as it is and can be edited.', {
              package: `${mapping.packageName}${mapping.packageVersion ? `@${mapping.packageVersion}` : ''}`
            })
            : translate('No package for FHIR {version} is loaded. The mapping stays as it is and can be edited.', {
              version: mapping.fhirVersion
            })
        }, translate(unresolved === 'package' ? 'Package not loaded' : 'FHIR version not loaded')),
        !isExpanded && (extensionCount > 0 || elementCount > 0) && h('span', { class: 'fm-mapping__counts' },
          [
            extensionCount > 0 && translate('{count} extension(s)', { count: extensionCount }),
            elementCount > 0 && translate('{count} element mapping(s)', { count: elementCount })
          ].filter(Boolean).join(' · ')
        )
      ),
      h('div', { id: detailsId, hidden: !isExpanded },
        isExpanded && h(MappingDetails, {
          // a text being edited stays with its element; mappings without id are numbered per element
          key: `${element.id}|${key}`,
          id: `${id}-${index}`,
          mapping,
          apply: (patch, fieldId) => run('update', () => updateMapping(element, mapping, patch, ctx), fieldId) !== false,
          rejection,
          catalog,
          canSearchExtensions: canSearch && availableKinds.includes('extension'),
          annotations,
          searchOptions,
          translate,
          eventBus,
          element,
          target: bo
        })
      )
    );
  }

  return h('div', { class: 'fhir-mapping', 'data-entry-id': id, ref: rootRef },
    h('div', { class: 'fm-section__title', id: `${id}-list-label` }, props.title || translate('FHIR mappings')),
    mappings.length > 0 && h('ul', { class: 'fm-mapping-list', 'aria-labelledby': `${id}-list-label` },
      mappings.map(renderMapping)
    ),

    mappings.length === 0 && !adding && h('div', { class: 'fm-empty' }, translate('No FHIR mapping yet.')),

    !adding && h(Fragment, null,
      h('button', {
        ref: addButtonRef,
        type: 'button',
        class: 'fm-button fm-add-button',
        disabled: !canSearch,
        onClick: () => { setActionError(''); setAdding(true); }
      }, translate('+ Add mapping')),
      !canSearch && h('div', { class: 'fm-hint' },
        translate('No FHIR catalog is configured; mappings cannot be searched.')
      )
    ),

    adding && canSearch && h('div', { class: 'fm-add' },
      activeVersions.length > 1 && h(FhirVersionChips, {
        id: `${id}-target-versions-label`,
        label: translate('Map for'),
        versions: activeVersions.map(fhirVersion => ({
          fhirVersion,
          on: targetVersions.includes(fhirVersion),
          title: translate('Map a result for FHIR {version}, where it is defined', { version: fhirVersion })
        })),
        onToggle: (fhirVersion) => setChosenVersions(targetVersions.includes(fhirVersion)
          ? targetVersions.filter(other => other !== fhirVersion)
          : [ ...targetVersions, fhirVersion ])
      }),
      h(PropertiesPanelErrorEntry, {
        id: searchEntryId,
        className: 'fm-add__search',
        localError: searchError
      },
        h(CatalogSearch, {
          id: `${id}-search`,
          catalog,
          kinds: availableKinds,
          label: translate('Search FHIR resources and profiles'),
          targetVersions: activeVersions.length > 1 ? targetVersions : undefined,
          debounceMs: searchOptions.debounceMs,
          limit: searchOptions.limit,
          translate,
          eventBus,
          element,
          onError: setSearchError,
          onSelect: handleSelect,
          onCancel: closeSearch
        })
      ),
      h('button', { type: 'button', class: 'fm-button', onClick: closeSearch }, translate('Cancel'))
    ),

    h(PropertiesPanelErrorEntry, {
      id,
      localError: rejection.fieldId ? '' : actionError,
      // The panel still has an error that is over until it has rendered the next one.
      suppressError: entryError ? (rejection.fieldId ? actionError : searchError) : shownError
    })
  );
}
