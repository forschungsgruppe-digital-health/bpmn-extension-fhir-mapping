import { Fragment, h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getCanonicalShortName, getFhirVersionName, getStatementValueText } from '../../diagram/generated-comment.js';
import { listPackages } from '../../services/catalog-state.js';
import { MAPPING_ROLES, hasMappingRole, isMappingRole } from '../../core/roles.js';
import { toFhirExtensionData } from '../../fhir/extensions.js';
import { isSameFhirRelease } from '../../fhir/versions.js';
import { getTargetReleases, getUnresolvedPart } from '../catalog-utils.js';
import { describeElement, toStatement } from '../element-statement.js';
import { useCatalogState } from '../useCatalogState.js';
import { CatalogSearch } from './CatalogSearch.js';
import { useFocusRestore } from './useFocusRestore.js';

/**
 * What the loaded packages say about the FHIR types a mapping can refer to.
 *
 * @param {object} [catalog] - FHIR catalog.
 * @param {string} [type] - Resource type of the mapping.
 * @param {string} [fhirVersion] - FHIR version of the mapping; it does not have to be an active one.
 * @param {number} revision - Revision of the catalog; asks again when it changes.
 * @returns {(name: string) => import('../../core/types.js').FhirTypeFacts | undefined}
 *   Looks up a type by its name. Knows none while, or because, the catalog
 *   does not hold the packages.
 */
function useTypeLookup(catalog, type, fhirVersion, revision) {
  const [ known, setKnown ] = useState({});

  useEffect(() => {
    if (!catalog || !fhirVersion) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    // Without the package there are no suggestions; that is not an error here.
    const ask = async (lookup) => {
      try {
        return await lookup();
      } catch {
        return undefined;
      }
    };
    Promise.all([
      // the resource type can be defined by another package than the data types
      ask(() => type && catalog.getTypeFacts?.(type, { fhirVersion, signal })),
      ask(() => catalog.getReleaseFacts?.(fhirVersion, { signal }))
    ]).then(([ own, release ]) => {
      if (!signal.aborted) setKnown({ catalog, type, fhirVersion, own, release });
    });
    return () => controller.abort();
  }, [ catalog, type, fhirVersion, revision ]);

  const isCurrent = known.catalog === catalog && known.type === type && known.fhirVersion === fhirVersion;
  return name => (isCurrent ? (name === type && known.own) || known.release?.getType(name) : undefined);
}

/** The data types that occur in a resource type: suggestions for an element nobody knows. */
function suggestValueTypes(typeFacts) {
  return [ ...new Set((typeFacts?.elements || []).flatMap(({ types }) => types.map(({ code }) => code))) ].sort();
}

/** An element path as a mapping states it: a choice of types is named without `[x]`. */
const toMappingPath = ({ path }) => path.replaceAll('[x]', '');

/**
 * Label of a form control.
 *
 * @param {string} controlId - Id of the control the label belongs to.
 * @param {unknown} text - The label text.
 */
function fieldLabel(controlId, text) {
  return h('label', { class: 'bio-properties-panel-label', for: controlId }, text);
}

/**
 * Text input that edits a draft and commits it when the field is left or
 * Enter is pressed, so that one edit is one undo step.
 */
function CommitInput({ id, label, value, placeholder, list, onCommit }) {
  const [ draft, setDraft ] = useState(value || '');
  // Leaving the field after Enter must not commit the same text again.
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

  return h('div', { class: 'fm-field' },
    fieldLabel(id, label),
    h('input', {
      id,
      class: 'bio-properties-panel-input',
      type: 'text',
      autocomplete: 'off',
      spellcheck: false,
      list,
      placeholder,
      value: draft,
      onInput: (event) => setDraft(event.target.value),
      // Not `onChange`: bpmn-js-properties-panel loads preact/compat, which
      // turns that into an `input` listener, and every keystroke into a step.
      onBlur: commit,
      onKeyDown: (event) => {
        if (event.key === 'Enter' && !event.isComposing) commit(event);
      }
    })
  );
}

/**
 * Editor of one mapping: label, role and profile, its FHIR extensions and its
 * element-level statements. Every change is applied through `apply(patch)` —
 * one `updateMapping()` call, one undo step.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id prefix for the controls.
 * @param {import('../../core/types.js').FhirMappingData} props.mapping - The mapping as it is stored now.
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
  const { resourceType } = mapping;
  const { loadState, revision } = useCatalogState(catalog, eventBus);
  const getType = useTypeLookup(catalog, resourceType, mapping.fhirVersion, revision);
  const typeFacts = resourceType ? getType(resourceType) : undefined;
  const elementPaths = (typeFacts?.elements || []).map(toMappingPath);
  // Most mappings bind the code of a resource. Not every type has one, so it is
  // proposed only when the package that defines the type says so.
  const defaultPath = elementPaths.find(path => path === `${resourceType}.code`) || '';
  const examplePath = defaultPath || elementPaths[0] || translate('Type.element');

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

  // A role from the XML that is not known, or that the BPMN element cannot
  // have, stays until the user changes it.
  const roles = [ ...new Set([ ...(hasMappingRole(element) ? MAPPING_ROLES : []), mapping.role ]) ].filter(Boolean);

  const annotationIds = annotations.map(annotation => annotation.id);
  const versionName = getFhirVersionName(mapping.fhirVersion);
  const packages = listPackages(catalog);
  const unresolved = catalog ? getUnresolvedPart(mapping, packages, loadState) : undefined;
  // Extensions are written for a FHIR version: offer those of the mapping's, active or not.
  const { fhirVersion: extensionVersion } =
    packages.find(pkg => isSameFhirRelease(pkg.fhirVersion, mapping.fhirVersion)) || {};

  // The proposed path follows what the packages say until the user types one.
  const form = elementForm && { ...elementForm, path: elementForm.path ?? defaultPath };
  const described = form && describeElement(form, getType);
  // This field changes or goes when a package says which types the element has, also while it is in use.
  if (form && rootRef.current?.ownerDocument.activeElement?.id === `${id}-element-type`) {
    focusAfterRender([ '[id$="-element-type"]', '[id$="-element-value"]' ]);
  }

  function addExtension(extension) {
    if (!extension.url) {
      setLocalError(translate('Enter the canonical URL of the extension.'));
      return false;
    }
    if (mapping.extensions.some(existing => existing.url === extension.url)) {
      setLocalError(translate('This extension is already part of the mapping.'));
      return false;
    }
    setLocalError('');
    return apply({ extensions: [ ...mapping.extensions, extension ] });
  }

  function removeExtension(index) {
    focusAfterRender([ '.fm-row--extension .fm-icon-button', ADD_EXTENSION, EXTENSION_URL ], index);
    setLocalError('');
    apply({ extensions: mapping.extensions.filter((_, position) => position !== index) });
  }

  function openElementForm() {
    setLocalError('');
    setElementForm({
      mode: annotations.length ? 'annotation' : 'value',
      value: '',
      valueType: '',
      annotationRef: annotations[0]?.id || ''
    });
  }

  function setValueType(event) {
    setElementForm(current => ({ ...current, valueType: event.target.value }));
  }

  function saveElement(event) {
    event?.preventDefault?.();
    if (!form.path.trim()) {
      setLocalError(translate('Enter a FHIR element path, for example {example}.', {
        example: examplePath
      }));
      return;
    }
    let statement;
    try {
      statement = toStatement(form, getType);
    } catch (statementError) {
      setLocalError(translate(statementError.message));
      return;
    }
    if (form.mode === 'annotation' && !statement.annotationRef) {
      setLocalError(translate('Select a terminology annotation.'));
      return;
    }
    if (form.mode === 'value' && !statement.value) {
      setLocalError(translate('Enter a value.'));
      return;
    }
    setLocalError('');
    if (apply({ elements: [ ...mapping.elements, statement ] }) !== false) {
      closeElementForm();
    }
  }

  function removeElement(index) {
    focusAfterRender([ '.fm-row--element .fm-icon-button', ADD_ELEMENT ], index);
    setLocalError('');
    apply({ elements: mapping.elements.filter((_, position) => position !== index) });
  }

  return h('div', { class: 'fm-details', ref: rootRef },
    h(CommitInput, {
      id: `${id}-label`,
      label: translate('Label'),
      value: mapping.label,
      placeholder: resourceType,
      onCommit: (value) => apply({ label: value })
    }),
    roles.length > 0 && h('div', { class: 'fm-field' },
      fieldLabel(`${id}-role`, translate('Role')),
      h('select', {
        id: `${id}-role`,
        class: 'bio-properties-panel-input',
        value: mapping.role || '',
        onChange: (event) => {
          // the field goes with a role the BPMN element cannot have
          focusAfterRender('[id$="-profile"]');
          if (apply({ role: event.target.value }) === false) {
            event.target.value = mapping.role || '';
          }
        }
      },
        h('option', { value: '' }, translate('– not set –')),
        roles.map(role => h('option', { value: role },
          isMappingRole(role) ? translate(role) : translate('{role} (unknown role)', { role })
        ))
      )
    ),
    h(CommitInput, {
      id: `${id}-profile`,
      label: translate('Profile (canonical URL)'),
      value: mapping.profile,
      placeholder: 'https://example.org/fhir/StructureDefinition/…',
      onCommit: (value) => apply({ profile: value })
    }),
    h('dl', { class: 'fm-facts' },
      h('dt', null, translate('FHIR version')),
      h('dd', null,
        versionName === mapping.fhirVersion ? versionName : versionName ? `${versionName} (${mapping.fhirVersion})` : '–',
        unresolved === 'fhirVersion' && h('span', { class: 'fm-hint' }, ' ', translate('(not loaded)'))
      ),
      h('dt', null, translate('Package')),
      h('dd', null,
        mapping.packageName ? `${mapping.packageName}${mapping.packageVersion ? `@${mapping.packageVersion}` : ''}` : '–',
        unresolved === 'package' && h('span', { class: 'fm-hint' }, ' ', translate('(not loaded)'))
      )
    ),

    h('section', { class: 'fm-section', 'aria-labelledby': `${id}-extensions-title` },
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
            onClick: () => removeExtension(index)
          }, '×')
        ))
      ),
      canSearchExtensions && !extensionSearch && h('button', {
        type: 'button',
        class: 'fm-button fm-button--link',
        'data-fm-focus': 'add-extension',
        onClick: () => setExtensionSearch(true)
      }, translate('+ Add extension from catalog')),
      canSearchExtensions && extensionSearch && h('div', { class: 'fm-subform' },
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
          onError: setLocalError,
          onCancel: closeExtensionSearch,
          onSelect: (match) => {
            const [ definition ] = getTargetReleases(match, [ mapping.fhirVersion ]);
            let extension;
            try {
              extension = toFhirExtensionData(definition);
            } catch (conversionError) {
              setLocalError(translate(conversionError.message));
              return;
            }
            if (addExtension(extension) !== false) {
              closeExtensionSearch();
            }
          }
        }),
        h('button', { type: 'button', class: 'fm-button', onClick: closeExtensionSearch }, translate('Close'))
      ),
      h('form', {
        class: 'fm-inline-form',
        onSubmit: (event) => {
          event.preventDefault();
          if (addExtension({ url: extensionUrl.trim() }) !== false) {
            setExtensionUrl('');
          }
        }
      },
        h('div', { class: 'fm-field' },
          fieldLabel(`${id}-extension-url`, translate('Extension URL')),
          h('input', {
            id: `${id}-extension-url`,
            'data-fm-focus': 'extension-url',
            class: 'bio-properties-panel-input',
            type: 'text',
            autocomplete: 'off',
            spellcheck: false,
            placeholder: 'http://hl7.org/fhir/5.0/StructureDefinition/extension-…',
            value: extensionUrl,
            onInput: (event) => setExtensionUrl(event.target.value)
          })
        ),
        h('button', { type: 'submit', class: 'fm-button' }, translate('Add extension'))
      )
    ),

    h('section', { class: 'fm-section', 'aria-labelledby': `${id}-elements-title` },
      h('div', { class: 'fm-section__title', id: `${id}-elements-title` }, translate('Element mappings')),
      mapping.elements.length > 0 && h('ul', { class: 'fm-rows' },
        mapping.elements.map((statement, index) => {
          const annotation = annotations.find(candidate => candidate.id === statement.annotationRef);
          const dangling = Boolean(statement.annotationRef) && !annotationIds.includes(statement.annotationRef);
          const value = getStatementValueText(statement);
          return h('li', { class: `fm-row fm-row--element ${dangling ? 'fm-row--warning' : ''}` },
            h('span', { class: 'fm-row__content' },
              h('code', { class: 'fm-code' }, statement.path),
              // The text children carry the spaces between the inline parts.
              statement.annotationRef
                ? h('span', { class: 'fm-row__binding' },
                  '← ',
                  translate('annotation'),
                  ' ',
                  h('code', { class: 'fm-code' }, statement.annotationRef),
                  annotation?.text && h(Fragment, null, ' ', h('span', { class: 'fm-row__text' }, annotation.text))
                )
                : h('span', { class: 'fm-row__binding' },
                  value && h(Fragment, null, '= ', h('span', { class: 'fm-row__value' }, value)),
                  statement.valueType && h(Fragment, null, ' ', h('span', { class: 'fm-tag' }, statement.valueType))
                ),
              dangling && h('span', { class: 'fm-warning', role: 'note' },
                h('span', { 'aria-hidden': 'true' }, '⚠ '),
                translate(
                  'Annotation "{id}" was not found on this element.',
                  { id: statement.annotationRef }
                )
              )
            ),
            h('button', {
              type: 'button',
              class: 'fm-icon-button',
              'aria-label': translate('Remove element mapping {path}', { path: statement.path }),
              title: translate('Remove'),
              onClick: () => removeElement(index)
            }, '×')
          );
        })
      ),
      !form && h('button', {
        type: 'button',
        class: 'fm-button fm-button--link',
        'data-fm-focus': 'add-element',
        onClick: openElementForm
      }, translate('+ Add element mapping')),
      form && h('form', {
        class: 'fm-subform',
        onSubmit: saveElement,
        'aria-label': translate('Add element mapping')
      },
        h('div', { class: 'fm-field' },
          fieldLabel(`${id}-element-path`, translate('Element path')),
          h('input', {
            id: `${id}-element-path`,
            class: 'bio-properties-panel-input',
            type: 'text',
            autocomplete: 'off',
            spellcheck: false,
            list: `${id}-element-paths`,
            placeholder: examplePath,
            value: form.path,
            onInput: (event) => setElementForm(current => ({ ...current, path: event.target.value }))
          }),
          h('datalist', { id: `${id}-element-paths` },
            elementPaths.map(path => h('option', { value: path }))
          )
        ),
        h('div', { class: 'fm-field' },
          fieldLabel(`${id}-element-mode`, translate('Bound to')),
          h('select', {
            id: `${id}-element-mode`,
            class: 'bio-properties-panel-input',
            value: form.mode,
            onChange: (event) => setElementForm(current => ({ ...current, mode: event.target.value }))
          },
            h('option', { value: 'value' }, translate('Fixed value')),
            h('option', { value: 'annotation', disabled: annotations.length === 0 },
              translate('Terminology annotation')
            )
          )
        ),
        // Without an annotation the form has a value, and a value type where that is not clear from the element.
        form.mode === 'annotation'
          ? h('div', { class: 'fm-field' },
            fieldLabel(`${id}-element-annotation`, translate('Terminology annotation')),
            h('select', {
              id: `${id}-element-annotation`,
              class: 'bio-properties-panel-input',
              value: form.annotationRef,
              onChange: (event) => setElementForm(current => ({ ...current, annotationRef: event.target.value }))
            },
              annotations.map(annotation => h('option', { value: annotation.id },
                annotation.text ? `${annotation.id} – ${annotation.text}` : annotation.id
              ))
            )
          )
          : h(Fragment, null,
            h('div', { class: 'fm-field' },
              fieldLabel(`${id}-element-value`, translate('Value')),
              h('input', {
                id: `${id}-element-value`,
                class: 'bio-properties-panel-input',
                type: 'text',
                autocomplete: 'off',
                placeholder: described.isCoded ? translate('system|code') : undefined,
                value: form.value,
                onInput: (event) => setElementForm(current => ({ ...current, value: event.target.value }))
              })
            ),
            described.types.length !== 1 && h('div', { class: 'fm-field' },
              fieldLabel(`${id}-element-type`, translate('Value type')),
              described.types.length
                ? h('select', {
                  id: `${id}-element-type`,
                  class: 'bio-properties-panel-input',
                  value: described.valueType,
                  onChange: setValueType
                },
                  h('option', { value: '' }, translate('– not set –')),
                  described.types.map(type => h('option', { value: type }, type))
                )
                : h(Fragment, null,
                  h('input', {
                    id: `${id}-element-type`,
                    class: 'bio-properties-panel-input',
                    type: 'text',
                    autocomplete: 'off',
                    spellcheck: false,
                    list: `${id}-value-types`,
                    value: form.valueType,
                    onInput: setValueType
                  }),
                  h('datalist', { id: `${id}-value-types` },
                    suggestValueTypes(typeFacts).map(type => h('option', { value: type }))
                  )
                )
            )
          ),
        h('div', { class: 'fm-actions' },
          h('button', { type: 'submit', class: 'fm-button' }, translate('Add element mapping')),
          h('button', {
            type: 'button',
            class: 'fm-button',
            onClick: () => { closeElementForm(); setLocalError(''); }
          }, translate('Cancel'))
        )
      )
    ),
    localError && h('div', { class: 'bio-properties-panel-error', role: 'alert' }, localError)
  );
}
