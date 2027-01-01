import { h } from '@bpmn-io/properties-panel/preact';
import { useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { getFhirVersionName } from '../../diagram/generated-comment.js';
import { listPackages } from '../../services/catalog-state.js';
import { MAPPING_ROLES, hasMappingRole, isMappingRole } from '../../core/roles.js';
import { getUnresolvedPart } from '../catalog-utils.js';
import { useCatalogState } from '../useCatalogState.js';
import { useTypeLookup } from '../useTypeLookup.js';
import { MappingElements } from './MappingElements.js';
import { MappingExtensions } from './MappingExtensions.js';
import { CommitInput, fieldLabel } from './fields.js';
import { useFocusRestore } from './useFocusRestore.js';

/**
 * Editor of one mapping: label, role and profile, its FHIR extensions and its
 * element-level statements. Every change is applied through `apply(patch)` —
 * one `updateMapping()` call, one undo step.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id prefix for the controls.
 * @param {import('../../core/types.js').FhirMappingData} props.mapping - The mapping as it is stored now.
 * @param {(patch: object, fieldId?: string) => boolean} props.apply - Applies a patch, for the field
 *   that shows a rejection itself; returns `false` when it was rejected.
 * @param {{ fieldId: string, message: string }} [props.rejection] - The edit of a field the model rejected last.
 * @param {object} [props.catalog] - FHIR catalog, for the extension search.
 * @param {boolean} props.canSearchExtensions - Whether the catalog holds extensions.
 * @param {Array<{ id: string, text: string }>} props.annotations - Terminology annotations of the BPMN element.
 * @param {object} props.searchOptions - `{ debounceMs, limit }` for the extension search.
 * @param {Function} props.translate - The `translate` service.
 * @param {object} [props.eventBus] - The `eventBus` service.
 * @param {object} props.element - Selected diagram element.
 * @param {object} [props.target] - The moddle element that carries the mapping, when it is not the
 *   business object of the element.
 */
export function MappingDetails(props) {
  const {
    id, mapping, apply, rejection, catalog, canSearchExtensions, annotations, searchOptions, translate, eventBus, element
  } = props;
  const { loadState, revision } = useCatalogState(catalog, eventBus);
  const getType = useTypeLookup(catalog, mapping.resourceType, mapping.fhirVersion, revision);
  const [ localError, setLocalError ] = useState('');
  const profileFieldId = `${id}-profile`;
  const rootRef = useRef(null);
  const focusAfterRender = useFocusRestore(rootRef);

  // A role from the XML that is not known, or that the BPMN element cannot
  // have, stays until the user changes it.
  const roles = [ ...new Set([ ...(hasMappingRole(props.target || element) ? MAPPING_ROLES : []), mapping.role ]) ].filter(Boolean);
  const versionName = getFhirVersionName(mapping.fhirVersion);
  const unresolved = catalog ? getUnresolvedPart(mapping, listPackages(catalog), loadState) : undefined;

  return h('div', { class: 'fm-details', ref: rootRef },
    h(CommitInput, {
      id: `${id}-label`,
      label: translate('Label'),
      value: mapping.label,
      placeholder: mapping.resourceType,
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
      id: profileFieldId,
      label: translate('Profile (canonical URL)'),
      value: mapping.profile,
      placeholder: 'https://example.org/fhir/StructureDefinition/…',
      error: rejection?.fieldId === profileFieldId ? rejection.message : '',
      // Without a text it is the mapping that lacks a target; the list says so.
      onCommit: (value) => apply({ profile: value }, value ? profileFieldId : undefined)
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

    h(MappingExtensions, {
      id,
      mapping,
      apply,
      rejection,
      onError: setLocalError,
      catalog,
      canSearch: canSearchExtensions,
      searchOptions,
      translate,
      eventBus,
      element
    }),
    h(MappingElements, { id, mapping, apply, onError: setLocalError, getType, annotations, translate }),
    localError && h('div', { class: 'bio-properties-panel-error', role: 'alert' }, localError)
  );
}
