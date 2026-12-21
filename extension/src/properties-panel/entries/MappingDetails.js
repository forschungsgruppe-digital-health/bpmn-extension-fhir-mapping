import { html } from 'htm/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getFhirReleaseLabel, getCanonicalShortName } from '../../diagram/generated-comment.js';
import { toMappingData } from '../../services/MappingHelper.js';
import { MAPPING_ROLES } from '../../core/roles.js';
import { toFhirExtensionData } from '../../fhir/extensions.js';
import { CatalogSearch } from './CatalogSearch.js';
import { useFocusRestore } from './useFocusRestore.js';

const ROLE_SUGGESTIONS = MAPPING_ROLES;
const VALUE_TYPE_SUGGESTIONS = [
  'code', 'string', 'boolean', 'integer', 'decimal', 'uri', 'canonical', 'dateTime',
  'CodeableConcept', 'Coding', 'Reference', 'Quantity', 'Identifier'
];

/**
 * Text input that edits a draft and commits it when the field is left or
 * Enter is pressed, so that one edit is one undo step.
 */
function CommitInput({ id, label, value, placeholder, list, onCommit }) {
  const [ draft, setDraft ] = useState(value || '');
  // Browsers fire `change` on Enter and again on blur; commit a text once.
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

  return html`
    <div class="fm-field">
      <label class="bio-properties-panel-label" for=${id}>${label}</label>
      <input
        id=${id}
        class="bio-properties-panel-input"
        type="text"
        autocomplete="off"
        spellcheck=${false}
        list=${list}
        placeholder=${placeholder}
        value=${draft}
        onInput=${(event) => setDraft(event.target.value)}
        onChange=${commit}
      />
    </div>
  `;
}

/**
 * Editor of one `fm:Mapping`: label, role, kind and profile, its FHIR
 * extensions and its element-level statements. Every change is applied
 * through `apply(patch)` — one `updateMapping()` call, one undo step.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id prefix for the controls.
 * @param {object} props.mapping - The `fm:Mapping` moddle element.
 * @param {(patch: object) => boolean} props.apply - Applies a patch; returns `false` when it was rejected.
 * @param {object} [props.catalog] - FHIR catalog, for the extension search.
 * @param {boolean} props.canSearchExtensions - Whether the catalog holds extensions.
 * @param {Array<{ id: string, text: string }>} props.annotations - Terminology annotations of the BPMN element.
 * @param {object} props.searchOptions - `{ debounceMs, limit }` for the extension search.
 * @param {Function} props.translate - The `translate` service.
 * @param {object} [props.eventBus] - The `eventBus` service.
 * @param {object} props.element - Selected diagram element.
 */
export function MappingDetails(props) {
  const {
    id, mapping, apply, catalog, canSearchExtensions, annotations, searchOptions, translate, eventBus, element
  } = props;
  const data = toMappingData(mapping);
  const defaultPath = data.resourceType ? `${data.resourceType}.code` : '';

  const [ extensionSearch, setExtensionSearch ] = useState(false);
  const [ extensionUrl, setExtensionUrl ] = useState('');
  const [ elementForm, setElementForm ] = useState(null);
  const [ localError, setLocalError ] = useState('');
  // Controls that remove themselves hand the focus on; see useFocusRestore.
  const rootRef = useRef(null);
  const focusAfterRender = useFocusRestore(rootRef);
  const ADD_EXTENSION = '[data-fm-focus="add-extension"]';
  const EXTENSION_URL = '[data-fm-focus="extension-url"]';
  const ADD_ELEMENT = '[data-fm-focus="add-element"]';

  function closeExtensionSearch() {
    focusAfterRender([ ADD_EXTENSION, EXTENSION_URL ]);
    setExtensionSearch(false);
  }

  function closeElementForm() {
    focusAfterRender(ADD_ELEMENT);
    setElementForm(null);
  }

  const annotationIds = annotations.map(annotation => annotation.id);
  const release = getFhirReleaseLabel(data.fhirVersion);

  function addExtension(extension) {
    if (!extension.url) {
      setLocalError(translate('Enter the canonical URL of the extension.'));
      return false;
    }
    if (data.extensions.some(existing => existing.url === extension.url)) {
      setLocalError(translate('This extension is already part of the mapping.'));
      return false;
    }
    setLocalError('');
    return apply({ extensions: [ ...data.extensions, extension ] });
  }

  function removeExtension(index) {
    focusAfterRender([ '.fm-row--extension .fm-icon-button', ADD_EXTENSION, EXTENSION_URL ], index);
    setLocalError('');
    apply({ extensions: data.extensions.filter((_, position) => position !== index) });
  }

  function openElementForm() {
    setLocalError('');
    setElementForm({
      mode: annotations.length ? 'annotation' : 'value',
      path: defaultPath,
      value: '',
      valueType: '',
      annotationRef: annotations[0]?.id || ''
    });
  }

  function saveElement(event) {
    event?.preventDefault?.();
    const path = elementForm.path.trim();
    if (!path) {
      setLocalError(translate('Enter a FHIR element path, for example {example}.', {
        example: defaultPath || 'Observation.code'
      }));
      return;
    }
    const statement = elementForm.mode === 'annotation'
      ? { path, annotationRef: elementForm.annotationRef }
      : { path, value: elementForm.value.trim(), valueType: elementForm.valueType.trim() };
    if (elementForm.mode === 'annotation' && !statement.annotationRef) {
      setLocalError(translate('Select a terminology annotation.'));
      return;
    }
    if (elementForm.mode === 'value' && !statement.value) {
      setLocalError(translate('Enter a value.'));
      return;
    }
    setLocalError('');
    if (apply({ elements: [ ...data.elements, statement ] }) !== false) {
      closeElementForm();
    }
  }

  function removeElement(index) {
    focusAfterRender([ '.fm-row--element .fm-icon-button', ADD_ELEMENT ], index);
    setLocalError('');
    apply({ elements: data.elements.filter((_, position) => position !== index) });
  }

  return html`
    <div class="fm-details" ref=${rootRef}>
      <${CommitInput}
        id=${`${id}-label`}
        label=${translate('Label')}
        value=${data.label}
        placeholder=${data.resourceType}
        onCommit=${(value) => apply({ label: value })}
      />
      <${CommitInput}
        id=${`${id}-role`}
        label=${translate('Role')}
        value=${data.role}
        list=${`${id}-roles`}
        placeholder=${translate('for example input, output or performs')}
        onCommit=${(value) => apply({ role: value })}
      />
      <datalist id=${`${id}-roles`}>
        ${ROLE_SUGGESTIONS.map(role => html`<option value=${role}></option>`)}
      </datalist>
      <div class="fm-field">
        <label class="bio-properties-panel-label" for=${`${id}-kind`}>${translate('Kind')}</label>
        <select
          id=${`${id}-kind`}
          class="bio-properties-panel-input"
          value=${data.kind || ''}
          onChange=${(event) => {
            if (apply({ kind: event.target.value }) === false) {
              event.target.value = data.kind || '';
            }
          }}
        >
          ${!data.kind && html`<option value="">${translate('– not set –')}</option>`}
          <option value="resource">${translate('Resource')}</option>
          <option value="profile">${translate('Profile')}</option>
        </select>
      </div>
      <${CommitInput}
        id=${`${id}-profile`}
        label=${translate('Profile (canonical URL)')}
        value=${data.profile}
        placeholder="https://example.org/fhir/StructureDefinition/…"
        onCommit=${(value) => apply({ profile: value })}
      />
      <dl class="fm-facts">
        <dt>${translate('FHIR version')}</dt>
        <dd>${data.fhirVersion ? (release === data.fhirVersion ? release : `${release} (${data.fhirVersion})`) : '–'}</dd>
        <dt>${translate('Package')}</dt>
        <dd>${data.packageName ? `${data.packageName}${data.packageVersion ? `@${data.packageVersion}` : ''}` : '–'}</dd>
      </dl>

      <section class="fm-section" aria-labelledby=${`${id}-extensions-title`}>
        <div class="fm-section__title" id=${`${id}-extensions-title`}>${translate('FHIR extensions')}</div>
        ${data.extensions.length > 0 && html`
          <ul class="fm-rows">
            ${data.extensions.map((extension, index) => html`
              <li class="fm-row fm-row--extension">
                <span class="fm-row__content" title=${extension.url}>
                  <span class="fm-row__label">${extension.label || getCanonicalShortName(extension.url)}</span>
                  <span class="fm-row__url">${extension.url}</span>
                </span>
                <button
                  type="button"
                  class="fm-icon-button"
                  aria-label=${translate('Remove extension {name}', {
                    name: extension.label || getCanonicalShortName(extension.url)
                  })}
                  title=${translate('Remove')}
                  onClick=${() => removeExtension(index)}
                >×</button>
              </li>
            `)}
          </ul>
        `}
        ${canSearchExtensions && !extensionSearch && html`
          <button
            type="button"
            class="fm-button fm-button--link"
            data-fm-focus="add-extension"
            onClick=${() => setExtensionSearch(true)}
          >
            ${translate('+ Add extension from catalog')}
          </button>
        `}
        ${canSearchExtensions && extensionSearch && html`
          <div class="fm-subform">
            <${CatalogSearch}
              id=${`${id}-extension-search`}
              catalog=${catalog}
              kinds=${[ 'extension' ]}
              showFilters=${false}
              label=${translate('Search FHIR extensions')}
              debounceMs=${searchOptions.debounceMs}
              limit=${searchOptions.limit}
              translate=${translate}
              eventBus=${eventBus}
              element=${element}
              onError=${setLocalError}
              onCancel=${closeExtensionSearch}
              onSelect=${(entry) => {
                let extension;
                try {
                  extension = toFhirExtensionData(entry);
                } catch (conversionError) {
                  setLocalError(translate(conversionError.message));
                  return;
                }
                if (addExtension(extension) !== false) {
                  closeExtensionSearch();
                }
              }}
            />
            <button type="button" class="fm-button" onClick=${closeExtensionSearch}>
              ${translate('Close')}
            </button>
          </div>
        `}
        <form
          class="fm-inline-form"
          onSubmit=${(event) => {
            event.preventDefault();
            if (addExtension({ url: extensionUrl.trim() }) !== false) {
              setExtensionUrl('');
            }
          }}
        >
          <div class="fm-field">
            <label class="bio-properties-panel-label" for=${`${id}-extension-url`}>${translate('Extension URL')}</label>
            <input
              id=${`${id}-extension-url`}
              data-fm-focus="extension-url"
              class="bio-properties-panel-input"
              type="text"
              autocomplete="off"
              spellcheck=${false}
              placeholder="http://hl7.org/fhir/5.0/StructureDefinition/extension-…"
              value=${extensionUrl}
              onInput=${(event) => setExtensionUrl(event.target.value)}
            />
          </div>
          <button type="submit" class="fm-button">${translate('Add extension')}</button>
        </form>
      </section>

      <section class="fm-section" aria-labelledby=${`${id}-elements-title`}>
        <div class="fm-section__title" id=${`${id}-elements-title`}>${translate('Element mappings')}</div>
        ${data.elements.length > 0 && html`
          <ul class="fm-rows">
            ${data.elements.map((statement, index) => {
              const annotation = annotations.find(candidate => candidate.id === statement.annotationRef);
              const dangling = Boolean(statement.annotationRef) && !annotationIds.includes(statement.annotationRef);
              return html`
                <li class="fm-row fm-row--element ${dangling ? 'fm-row--warning' : ''}">
                  <span class="fm-row__content">
                    <code class="fm-code">${statement.path}</code>
                    ${statement.annotationRef
                      ? html`
                        <span class="fm-row__binding">
                          ← ${translate('annotation')} <code class="fm-code">${statement.annotationRef}</code>
                          ${annotation?.text && html` <span class="fm-row__text">${annotation.text}</span>`}
                        </span>`
                      : html`
                        <span class="fm-row__binding">
                          = <span class="fm-row__value">${statement.value ?? ''}</span>
                          ${statement.valueType && html` <span class="fm-tag">${statement.valueType}</span>`}
                        </span>`}
                    ${dangling && html`
                      <span class="fm-warning" role="note">
                        <span aria-hidden="true">⚠ </span>${translate(
                          'Annotation "{id}" was not found on this element.',
                          { id: statement.annotationRef }
                        )}
                      </span>
                    `}
                  </span>
                  <button
                    type="button"
                    class="fm-icon-button"
                    aria-label=${translate('Remove element mapping {path}', { path: statement.path })}
                    title=${translate('Remove')}
                    onClick=${() => removeElement(index)}
                  >×</button>
                </li>
              `;
            })}
          </ul>
        `}
        ${!elementForm && html`
          <button type="button" class="fm-button fm-button--link" data-fm-focus="add-element" onClick=${openElementForm}>
            ${translate('+ Add element mapping')}
          </button>
        `}
        ${elementForm && html`
          <form class="fm-subform" onSubmit=${saveElement} aria-label=${translate('Add element mapping')}>
            <div class="fm-field">
              <label class="bio-properties-panel-label" for=${`${id}-element-path`}>${translate('Element path')}</label>
              <input
                id=${`${id}-element-path`}
                class="bio-properties-panel-input"
                type="text"
                autocomplete="off"
                spellcheck=${false}
                placeholder=${defaultPath || 'Observation.code'}
                value=${elementForm.path}
                onInput=${(event) => setElementForm(current => ({ ...current, path: event.target.value }))}
              />
            </div>
            <div class="fm-field">
              <label class="bio-properties-panel-label" for=${`${id}-element-mode`}>${translate('Bound to')}</label>
              <select
                id=${`${id}-element-mode`}
                class="bio-properties-panel-input"
                value=${elementForm.mode}
                onChange=${(event) => setElementForm(current => ({ ...current, mode: event.target.value }))}
              >
                <option value="value">${translate('Fixed value')}</option>
                <option value="annotation" disabled=${annotations.length === 0}>
                  ${translate('Terminology annotation')}
                </option>
              </select>
            </div>
            ${elementForm.mode === 'annotation' ? html`
              <div class="fm-field">
                <label class="bio-properties-panel-label" for=${`${id}-element-annotation`}>
                  ${translate('Terminology annotation')}
                </label>
                <select
                  id=${`${id}-element-annotation`}
                  class="bio-properties-panel-input"
                  value=${elementForm.annotationRef}
                  onChange=${(event) => setElementForm(current => ({ ...current, annotationRef: event.target.value }))}
                >
                  ${annotations.map(annotation => html`
                    <option value=${annotation.id}>
                      ${annotation.text ? `${annotation.id} – ${annotation.text}` : annotation.id}
                    </option>
                  `)}
                </select>
              </div>
            ` : html`
              <div class="fm-field">
                <label class="bio-properties-panel-label" for=${`${id}-element-value`}>${translate('Value')}</label>
                <input
                  id=${`${id}-element-value`}
                  class="bio-properties-panel-input"
                  type="text"
                  autocomplete="off"
                  value=${elementForm.value}
                  onInput=${(event) => setElementForm(current => ({ ...current, value: event.target.value }))}
                />
              </div>
              <div class="fm-field">
                <label class="bio-properties-panel-label" for=${`${id}-element-type`}>${translate('Value type')}</label>
                <input
                  id=${`${id}-element-type`}
                  class="bio-properties-panel-input"
                  type="text"
                  autocomplete="off"
                  spellcheck=${false}
                  list=${`${id}-value-types`}
                  placeholder="code"
                  value=${elementForm.valueType}
                  onInput=${(event) => setElementForm(current => ({ ...current, valueType: event.target.value }))}
                />
                <datalist id=${`${id}-value-types`}>
                  ${VALUE_TYPE_SUGGESTIONS.map(type => html`<option value=${type}></option>`)}
                </datalist>
              </div>
            `}
            <div class="fm-actions">
              <button type="submit" class="fm-button">${translate('Add element mapping')}</button>
              <button type="button" class="fm-button" onClick=${() => { closeElementForm(); setLocalError(''); }}>
                ${translate('Cancel')}
              </button>
            </div>
          </form>
        `}
      </section>
      ${localError && html`<div class="bio-properties-panel-error" role="alert">${localError}</div>`}
    </div>
  `;
}
