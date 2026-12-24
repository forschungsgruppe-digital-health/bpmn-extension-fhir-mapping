import { h } from '@bpmn-io/properties-panel/preact';
import { CATALOG_CRITERIA, getValueText } from '../catalog-utils.js';

/** @typedef {import('../../core/types.js').FhirCatalogFacetValue} FhirCatalogFacetValue */

/** Criteria with few values are rows of buttons, the others drop-down lists. */
const CHIP_CRITERIA = [ 'kinds', 'workflowPatterns' ];
/** Drop-down lists that are visible at once; the others are one step away. */
const MAIN_CRITERIA = [ 'categories' ];

// `null` ("not stated") is a value, no value at all means "no restriction".
const encode = value => JSON.stringify(value);
const decode = text => (text ? [ JSON.parse(text) ] : []);

/**
 * The filters of the catalog search. Offered are the criteria and values the
 * catalog reports as facets, each with its number of results; a criterion with
 * a single value is left out.
 *
 * @param {object} props - Component properties.
 * @param {import('../../core/types.js').FhirCatalogFacets} [props.facets] - What
 *   the catalog can be filtered by; without it only the grouping is offered.
 * @param {string[]} props.kinds - Entry kinds the search may return.
 * @param {import('../catalog-utils.js').CatalogFilters} props.filters - Chosen values.
 * @param {(filters: import('../catalog-utils.js').CatalogFilters) => void} props.onFilter - Called with the new choice.
 * @param {string} props.groupBy - Criterion the results are grouped by, or `none`.
 * @param {(groupBy: string) => void} props.onGroupBy - Called with the new grouping.
 * @param {() => void} props.onClear - Called to remove every filter.
 * @param {Function} props.translate - The `translate` service.
 */
export function CatalogFilters({ facets, kinds, filters, onFilter, groupBy, onGroupBy, onClear, translate }) {
  /** @type {(name: string) => ReadonlyArray<FhirCatalogFacetValue>} */
  const valuesOf = name => (facets?.[name] || []).filter(({ value }) => name !== 'kinds' || kinds.includes(value));
  const offered = CATALOG_CRITERIA.filter(({ name }) => {
    const values = valuesOf(name);
    return values.length > 1 || values.some(({ values: subgroups }) => (subgroups?.length || 0) > 1);
  });
  const chosen = name => filters[name] || [];
  const choose = (name, values) => onFilter({ ...filters, [name]: values });

  function chipRow({ name, label }) {
    return h('div', { key: name, class: 'fm-filter-row', role: 'group', 'aria-label': translate(label) },
      h('span', { class: 'fm-filter-row__label', 'aria-hidden': 'true' }, translate(label)),
      h('div', { class: 'fm-chips' }, valuesOf(name).map(({ value, count }) => {
        const pressed = chosen(name).includes(value);
        const text = getValueText(name, value, translate);
        return h('button', {
          key: encode(value),
          type: 'button',
          class: `fm-chip ${pressed ? 'fm-chip--pressed' : ''}`,
          'aria-pressed': pressed ? 'true' : 'false',
          title: `${translate(label)}: ${text}`,
          onClick: () => choose(name, pressed
            ? chosen(name).filter(other => other !== value)
            : [ ...chosen(name), value ])
        }, `${text} (${count})`);
      }))
    );
  }

  function select(label, value, onChange, options) {
    return h('label', { key: label, class: 'fm-inline-field' },
      h('span', null, translate(label)),
      h('select', {
        class: 'bio-properties-panel-input',
        value,
        onChange: event => onChange(event.target.value)
      }, options)
    );
  }

  function valueSelect({ name, label }) {
    const [ current ] = chosen(name);
    const option = ({ value, count }, text) => h('option', { value: encode(value) }, `${text} (${count})`);
    return select(label, current === undefined ? '' : encode(current), value => choose(name, decode(value)), [
      h('option', { value: '' }, translate('All')),
      valuesOf(name).flatMap(facet => [
        option(facet, getValueText(name, facet.value, translate)),
        // The subgroups follow their group, indented.
        ...(facet.values || []).map(subgroup =>
          option(subgroup, `\u00a0\u00a0${translate(subgroup.label || String(subgroup.value))}`)
        )
      ])
    ]);
  }

  const selects = offered.filter(({ name }) => !CHIP_CRITERIA.includes(name));
  const more = selects.filter(({ name }) => !MAIN_CRITERIA.includes(name));
  const set = more.filter(({ name }) => chosen(name).length > 0).length;

  return h('fieldset', { class: 'fm-filters' },
    h('legend', null, translate('Filter')),
    offered.filter(({ name }) => CHIP_CRITERIA.includes(name)).map(chipRow),
    h('div', { class: 'fm-filter-row' },
      selects.filter(({ name }) => MAIN_CRITERIA.includes(name)).map(valueSelect),
      select('Group by', groupBy, onGroupBy, [
        CATALOG_CRITERIA.map(({ name, label }) => h('option', { value: name }, translate(label))),
        h('option', { value: 'none' }, translate('No grouping'))
      ])
    ),
    more.length > 0 && h('details', { class: 'fm-more-filters' },
      h('summary', null, set ? translate('More filters ({count} set)', { count: set }) : translate('More filters')),
      h('div', { class: 'fm-filter-row' }, more.map(valueSelect))
    ),
    Object.values(filters).some(values => values.length > 0) && h('button', {
      type: 'button',
      class: 'fm-button fm-button--link',
      onClick: onClear
    }, translate('Clear filters'))
  );
}
