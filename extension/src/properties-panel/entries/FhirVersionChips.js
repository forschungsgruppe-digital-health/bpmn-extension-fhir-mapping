import { h } from '@bpmn-io/properties-panel/preact';
import { getFhirVersionName } from '../../diagram/generated-comment.js';

/**
 * A labelled row of FHIR versions of which one or several are switched on. The
 * last one that is on cannot be switched off.
 *
 * @param {object} props - Component properties.
 * @param {string} props.id - Id of the label.
 * @param {string} props.label - Label of the row.
 * @param {Array<{ fhirVersion: string, on: boolean, title?: string }>} props.versions - The versions.
 * @param {(fhirVersion: string) => void} props.onToggle - Called with the version to switch.
 */
export function FhirVersionChips({ id, label, versions, onToggle }) {
  const isLast = versions.filter(version => version.on).length === 1;

  return h('div', { class: 'fm-filter-row fm-versions', role: 'group', 'aria-labelledby': id },
    h('span', { class: 'fm-filter-row__label', id }, label),
    h('div', { class: 'fm-chips' }, versions.map(({ fhirVersion, on, title }) => {
      const locked = on && isLast;
      return h('button', {
        key: fhirVersion,
        type: 'button',
        class: `fm-chip ${on ? 'fm-chip--pressed' : ''}`,
        'aria-pressed': on ? 'true' : 'false',
        'aria-disabled': locked ? 'true' : undefined,
        title,
        onClick: () => { if (!locked) onToggle(fhirVersion); }
      }, getFhirVersionName(fhirVersion));
    }))
  );
}
