import { h } from '@bpmn-io/properties-panel/preact';
import { useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getCanonicalShortName } from '../../diagram/generated-comment.js';
import { listPackages } from '../../services/catalog-state.js';
import { isSameFhirRelease } from '../../fhir/versions.js';
import { addCatalogExtension, addExtension } from '../mapping-extension.js';
import { CatalogSearch } from './CatalogSearch.js';
import { PropertiesPanelErrorEntry } from './PropertiesPanelErrorEntry.js';
import { fieldLabel } from './fields.js';
import { useFocusRestore } from './useFocusRestore.js';

// Controls that remove themselves hand the focus on; see useFocusRestore.
const ADD_BUTTON = '[data-fm-focus="add-extension"]';
const URL_FIELD = '[data-fm-focus="extension-url"]';

/**
 * The FHIR extensions of a mapping: lists and removes them, and adds one from
 * the catalog or by its URL.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id prefix for the controls.
 * @param {import('../../core/types.js').FhirMappingData} props.mapping - The mapping as it is stored now.
 * @param {(patch: object, fieldId?: string) => boolean} props.apply - Applies a patch, for the field
 *   that shows a rejection itself; returns `false` when it was rejected.
 * @param {{ fieldId: string, message: string }} [props.rejection] - The edit of a field the model rejected last.
 * @param {(error: string) => void} props.onError - Called with the current error text of the catalog
 *   search, or `''`.
 * @param {object} [props.catalog] - FHIR catalog.
 * @param {boolean} props.canSearch - Whether the catalog holds extensions.
 * @param {object} props.searchOptions - `{ debounceMs, limit }` for the search.
 * @param {Function} props.translate - The `translate` service.
 * @param {object} [props.eventBus] - The `eventBus` service.
 * @param {object} props.element - Selected diagram element.
 */
export function MappingExtensions(props) {
  const {
    id, mapping, apply, rejection, onError, catalog, canSearch, searchOptions, translate, eventBus, element
  } = props;
  const [ searching, setSearching ] = useState(false);
  const [ url, setUrl ] = useState('');
  const [ urlProblem, setUrlProblem ] = useState('');
  const rootRef = useRef(null);
  const focusAfterRender = useFocusRestore(rootRef);
  const urlFieldId = `${id}-extension-url`;

  // Extensions are written for a FHIR version: offer those of the mapping's, active or not.
  const { fhirVersion: extensionVersion } =
    listPackages(catalog).find(pkg => isSameFhirRelease(pkg.fhirVersion, mapping.fhirVersion)) || {};

  function closeSearch() {
    focusAfterRender([ ADD_BUTTON, URL_FIELD ]);
    setSearching(false);
  }

  function showErrors({ search = '', ofUrl = '' } = {}) {
    onError(search);
    setUrlProblem(ofUrl);
  }

  function handleSelect(match) {
    let change;
    try {
      change = addCatalogExtension(mapping, match, translate);
    } catch (conversionError) {
      showErrors({ search: translate(conversionError.message) });
      return;
    }
    showErrors({ search: change.problem });
    if (change.patch && apply(change.patch) !== false) closeSearch();
  }

  function handleSubmit(event) {
    event.preventDefault();
    const { patch, problem } = addExtension(mapping, { url: url.trim() }, translate);
    showErrors({ ofUrl: problem });
    if (patch && apply(patch, urlFieldId) !== false) setUrl('');
  }

  function remove(index) {
    focusAfterRender([ '.fm-row--extension .fm-icon-button', ADD_BUTTON, URL_FIELD ], index);
    showErrors();
    apply({ extensions: mapping.extensions.filter((_, position) => position !== index) });
  }

  return h('section', { class: 'fm-section', 'aria-labelledby': `${id}-extensions-title`, ref: rootRef },
    h('div', { class: 'fm-section__title', id: `${id}-extensions-title` }, translate('FHIR extensions')),
    mapping.extensions.length > 0 && h('ul', { class: 'fm-rows' },
      mapping.extensions.map((extension, index) => h('li', { class: 'fm-row fm-row--extension' },
        h('span', { class: 'fm-row__content', title: extension.url },
          h('span', { class: 'fm-row__label' }, extension.label || getCanonicalShortName(extension.url)),
          h('span', { class: 'fm-row__url' }, extension.url)
        ),
        h('button', {
          type: 'button',
          class: 'fm-icon-button',
          'aria-label': translate('Remove extension {name}', {
            name: extension.label || getCanonicalShortName(extension.url)
          }),
          title: translate('Remove'),
          onClick: () => remove(index)
        }, '×')
      ))
    ),
    canSearch && !searching && h('button', {
      type: 'button',
      class: 'fm-button fm-button--link',
      'data-fm-focus': 'add-extension',
      onClick: () => setSearching(true)
    }, translate('+ Add extension from catalog')),
    canSearch && searching && h('div', { class: 'fm-subform' },
      h(CatalogSearch, {
        id: `${id}-extension-search`,
        catalog,
        kinds: [ 'extension' ],
        fhirVersions: extensionVersion ? [ extensionVersion ] : undefined,
        showFilters: false,
        label: translate('Search FHIR extensions'),
        debounceMs: searchOptions.debounceMs,
        limit: searchOptions.limit,
        translate,
        eventBus,
        element,
        onError,
        onCancel: closeSearch,
        onSelect: handleSelect
      }),
      h('button', { type: 'button', class: 'fm-button', onClick: closeSearch }, translate('Close'))
    ),
    h('form', { class: 'fm-inline-form', onSubmit: handleSubmit },
      h(PropertiesPanelErrorEntry, {
        id: urlFieldId,
        className: 'fm-field',
        localError: urlProblem || (rejection?.fieldId === urlFieldId ? rejection.message : '')
      },
        fieldLabel(urlFieldId, translate('Extension URL')),
        h('input', {
          id: urlFieldId,
          'data-fm-focus': 'extension-url',
          class: 'bio-properties-panel-input',
          type: 'text',
          autocomplete: 'off',
          spellcheck: false,
          placeholder: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-…',
          value: url,
          onInput: (event) => setUrl(event.target.value)
        })
      ),
      h('button', { type: 'submit', class: 'fm-button' }, translate('Add extension'))
    )
  );
}
