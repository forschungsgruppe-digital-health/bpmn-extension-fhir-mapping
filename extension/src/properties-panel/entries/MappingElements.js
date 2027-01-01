import { Fragment, h } from '@bpmn-io/properties-panel/preact';
import { useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getStatementValueText } from '../../diagram/generated-comment.js';
import { lacksElement } from '../../fhir/element-types.js';
import { addStatement, describeElement } from '../element-statement.js';
import { fieldLabel } from './fields.js';
import { useFocusRestore } from './useFocusRestore.js';

// Controls that remove themselves hand the focus on; see useFocusRestore.
const ADD_BUTTON = '[data-fm-focus="add-element"]';

/** The data types that occur in a resource type: suggestions for an element nobody knows. */
function suggestValueTypes(typeFacts) {
  return [ ...new Set((typeFacts?.elements || []).flatMap(({ types }) => types.map(({ code }) => code))) ].sort();
}

/** An element path as a mapping states it: a choice of types is named without `[x]`. */
const toMappingPath = ({ path }) => path.replaceAll('[x]', '');

/**
 * The element-level statements of a mapping: lists and removes them, and adds
 * one with a form. The form suggests what the loaded packages say about the
 * resource type, and a path they do not know in it is marked.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id prefix for the controls.
 * @param {import('../../core/types.js').FhirMappingData} props.mapping - The mapping as it is stored now.
 * @param {(patch: object) => boolean} props.apply - Applies a patch; returns `false` when it was rejected.
 * @param {(error: string) => void} props.onError - Called with the current error text, or `''`.
 * @param {(name: string) => import('../../core/types.js').FhirTypeFacts | undefined} props.getType - Lookup of a FHIR type.
 * @param {Array<{ id: string, text: string }>} props.annotations - Terminology annotations of the BPMN element.
 * @param {Function} props.translate - The `translate` service.
 */
export function MappingElements(props) {
  const { id, mapping, apply, onError, getType, annotations, translate } = props;
  const { resourceType } = mapping;
  const typeFacts = resourceType ? getType(resourceType) : undefined;
  const elementPaths = (typeFacts?.elements || []).map(toMappingPath);
  // Most mappings bind the code of a resource. Not every type has one, so it is
  // proposed only when the package that defines the type says so.
  const defaultPath = elementPaths.find(path => path === `${resourceType}.code`) || '';
  const examplePath = defaultPath || elementPaths[0] || translate('Type.element');

  const [ fields, setFields ] = useState(null);
  const rootRef = useRef(null);
  const focusAfterRender = useFocusRestore(rootRef);
  const annotationIds = annotations.map(annotation => annotation.id);

  // The proposed path follows what the packages say until the user types one.
  const form = fields && { ...fields, path: fields.path ?? defaultPath };
  const described = form && describeElement(form, getType);
  // This field changes or goes when a package says which types the element has, also while it is in use.
  if (form && rootRef.current?.ownerDocument.activeElement?.id === `${id}-element-type`) {
    focusAfterRender([ '[id$="-element-type"]', '[id$="-element-value"]' ]);
  }

  function openForm() {
    onError('');
    setFields({
      mode: annotations.length ? 'annotation' : 'value',
      value: '',
      valueType: '',
      annotationRef: annotations[0]?.id || ''
    });
  }

  function closeForm() {
    focusAfterRender(ADD_BUTTON);
    setFields(null);
  }

  function setValueType(event) {
    setFields(current => ({ ...current, valueType: event.target.value }));
  }

  function handleSubmit(event) {
    event?.preventDefault?.();
    const { patch, problem } = addStatement(mapping, form, { getType, examplePath, translate });
    onError(problem || '');
    if (patch && apply(patch) !== false) closeForm();
  }

  function remove(index) {
    focusAfterRender([ '.fm-row--element .fm-icon-button', ADD_BUTTON ], index);
    onError('');
    apply({ elements: mapping.elements.filter((_, position) => position !== index) });
  }

  return h('section', { class: 'fm-section', 'aria-labelledby': `${id}-elements-title`, ref: rootRef },
    h('div', { class: 'fm-section__title', id: `${id}-elements-title` }, translate('Element mappings')),
    mapping.elements.length > 0 && h('ul', { class: 'fm-rows' },
      mapping.elements.map((statement, index) => {
        const annotation = annotations.find(candidate => candidate.id === statement.annotationRef);
        const dangling = Boolean(statement.annotationRef) && !annotationIds.includes(statement.annotationRef);
        const unknown = lacksElement(getType, resourceType, statement.path);
        const value = getStatementValueText(statement);
        return h('li', { class: `fm-row fm-row--element ${dangling || unknown ? 'fm-row--warning' : ''}` },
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
            unknown && h('span', { class: 'fm-warning', role: 'note' },
              h('span', { 'aria-hidden': 'true' }, '⚠ '),
              translate('This path names no element of {type}.', { type: resourceType })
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
            onClick: () => remove(index)
          }, '×')
        );
      })
    ),
    !form && h('button', {
      type: 'button',
      class: 'fm-button fm-button--link',
      'data-fm-focus': 'add-element',
      onClick: openForm
    }, translate('+ Add element mapping')),
    form && h('form', {
      class: 'fm-subform',
      onSubmit: handleSubmit,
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
          onInput: (event) => setFields(current => ({ ...current, path: event.target.value }))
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
          onChange: (event) => setFields(current => ({ ...current, mode: event.target.value }))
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
            onChange: (event) => setFields(current => ({ ...current, annotationRef: event.target.value }))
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
              onInput: (event) => setFields(current => ({ ...current, value: event.target.value }))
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
          onClick: () => { closeForm(); onError(''); }
        }, translate('Cancel'))
      )
    )
  );
}
