// NFR-04 in a real browser: the panel group, the toggles and the badge can be
// operated with the keyboard, have accessible names, show where the focus is
// and have enough contrast (WCAG 2.2, level AA).
//
// Contrast and focus rings are what a browser draws, with the stylesheets of
// bpmn-js, of the properties panel and of this extension applied together:
// jsdom computes none of it. The colours are those of the default theme of
// @bpmn-io/properties-panel; the group takes its colours from the custom
// properties of the host, so another theme gives other numbers.
//
// As in properties-panel.browser.test.js: real bpmn-js, real panel, no mock.
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
import '../../src/properties-panel/properties-panel.css';

import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import diagramXML from '../../../examples/valid/minimal-valid.bpmn?raw';
import { createDefaultFhirMappingModule, FhirMappingModdleDescriptor } from '../../src/modeler/index.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { addMapping } from '../../src/services/MappingModeling.js';
import r4CoreIndex from '../fixtures/fhir/hl7.fhir.r4.core-4.0.1.json';
import { backgroundOf, contrast, contrastOn, parseColor, showsPlaceholder, textContrast, textElements } from './helpers/contrast.js';
import { selectInPanel } from '../helpers/select-in-panel.js';

/** WCAG 1.4.3: text. */
const TEXT = 4.5;
/** WCAG 1.4.11: what shows a control, its state or the focus. */
const NON_TEXT = 3;
/** WCAG 2.5.8: the smallest pointer target, in CSS pixels. */
const TARGET = 24;

let modeler;
let container;

/** The registry cannot be reached: the configured package fails, and the group says so. */
async function unreachable() {
  throw new TypeError('synthetic: the registry cannot be reached');
}

beforeEach(async () => {
  container = document.createElement('div');
  container.innerHTML = '<div style="height: 400px"></div><div></div>';
  document.body.append(container);
  const [ canvas, panel ] = container.children;

  modeler = new BpmnModeler({
    container: canvas,
    propertiesPanel: { parent: panel },
    additionalModules: [
      BpmnPropertiesPanelModule,
      BpmnPropertiesProviderModule,
      createDefaultFhirMappingModule(
        { packages: [ 'example.missing.ig@1.0.0' ] },
        { indexes: [ r4CoreIndex ], fetch: unreachable, cache: false }
      )
    ],
    moddleExtensions: { fm: FhirMappingModdleDescriptor }
  });
  const { warnings } = await modeler.importXML(diagramXML);
  expect(warnings).toEqual([]);
  await modeler.get('fhirMappingServices').ready();
  // A mapping the loaded packages do not cover: the group marks it.
  addMapping(shape('End_1'), {
    resourceType: 'ServiceRequest', fhirVersion: '4.0.1', packageName: 'example.not.loaded', packageVersion: '1.0.0'
  }, { moddle: modeler.get('moddle'), modeling: modeler.get('modeling') });
});

afterEach(() => {
  modeler.get('selection').select(null);
  modeler.destroy();
  container.remove();
});

const shape = (id) => modeler.get('elementRegistry').get(id);
const group = () => container.querySelector('[data-group-id="group-fhir-mapping"]');
const mappings = () => [ ...group().querySelectorAll('.fm-mapping') ];
const settle = () => new Promise(resolve => { setTimeout(resolve, 100); });

async function find(selector) {
  await expect.poll(() => container.querySelector(selector), { message: `${selector} is not in the panel` }).not.toBeNull();
  return container.querySelector(selector);
}

async function openGroup(elementId) {
  await selectInPanel(modeler, elementId);
  await userEvent.click(await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-header'));
  await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-entries.open');
}

/** Opens the search with results, the filters and the list of further filters. */
async function openSearch(text = 'Obs') {
  await userEvent.click(await find('[data-entry-id="fhir-mapping"] .fm-add-button'));
  await userEvent.fill(await find('.fm-search__input'), text);
  await find('.fm-result');
  for (const closed of group().querySelectorAll('button[aria-expanded="false"], details:not([open]) > summary')) closed.click();
  await settle();
}

const drawn = (element) => {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility === 'visible';
};
const describeElement = (element) => `<${element.tagName.toLowerCase()} class="${element.getAttribute('class') || ''}"> `
  + `"${(element.textContent || element.value || element.placeholder || '').trim().slice(0, 40)}"`;

/** Texts inside `root` whose contrast with their background is below the level for text. */
function lowContrast(root = group()) {
  return textElements(root)
    // The host hides the checkbox of a toggle switch and draws a slider instead.
    .filter(element => !element.matches('input[type="checkbox"]'))
    .map(element => ({ element, ratio: textContrast(element) }))
    .filter(({ ratio }) => ratio < TEXT)
    .map(({ element, ratio }) => `${ratio.toFixed(2)}:1 ${describeElement(element)}`);
}

/** The controls of this extension in the group; those of the host have other classes. */
const ownControls = () => [ ...group().querySelectorAll('button[class*="fm-"], .fm-search__input, .fhir-mapping select, .fhir-mapping summary') ]
  .filter(drawn);

/** The name a screen reader announces: `aria-label`, a label element, or the text. */
function accessibleName(element) {
  const labelledBy = (element.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
    .map(id => document.getElementById(id)?.textContent.trim()).join(' ');
  return (element.getAttribute('aria-label') || labelledBy || element.labels?.[0]?.textContent
    || (element.matches('input, select') ? '' : element.textContent).trim() || element.title || '').trim();
}

describe('accessibility of the FHIR mapping group in a real modeler', () => {
  it('measures contrast as WCAG defines it', () => {
    const ratio = (a, b) => Number(contrast(parseColor(a), parseColor(b)).toFixed(2));
    expect(ratio('#000', '#fff')).toBe(21);
    expect(ratio('#fff', '#fff')).toBe(1);
    expect(ratio('#767676', '#fff')).toBe(4.54); // the lightest grey that passes on white
    expect(ratio('#777', '#fff')).toBe(4.48);
    // A translucent layer and a faded element count as what is seen.
    const probe = document.createElement('div');
    probe.innerHTML = '<div style="background: rgba(0, 0, 0, 0.5)"><span style="color: #fff; opacity: 0.5">x</span></div>';
    document.body.append(probe);
    const span = probe.querySelector('span');
    for (const channel of backgroundOf(span).color.slice(0, 3)) expect(Math.abs(channel - 127.5)).toBeLessThanOrEqual(1);
    // white at half strength on that grey: (0.52 + 0.05) / (0.21 + 0.05)
    expect(textContrast(span)).toBeCloseTo(2.18, 1);
    probe.remove();
  });

  it('gives all text a contrast of at least 4.5:1, in every state of the group', async () => {
    await openGroup('Task_1');
    await find('.fm-mapping');
    // the mapping list, the FHIR versions, the packages with one that failed, the switches
    expect((await find('.fm-load-problem [role="alert"]')).textContent).toMatch(/^Could not load example\.missing\.ig@1\.0\.0/);
    expect(lowContrast()).toEqual([]);

    // a mapping opened for editing
    await userEvent.click(await find('.fm-mapping .fm-mapping__edit'));
    await find('.fm-mapping select');
    expect(lowContrast()).toEqual([]);

    // the search: results, one of them active, the filters with their chips
    await openSearch();
    await userEvent.keyboard('{ArrowDown}');
    await find('.fm-result--active');
    expect(group().querySelectorAll('.fm-result .fm-tag').length).toBeGreaterThan(0);
    expect(lowContrast()).toEqual([]);
    for (const chip of [ ...group().querySelectorAll('.fm-filters button.fm-chip:not([aria-disabled="true"])') ].slice(0, 4)) chip.click();
    await settle();
    expect(group().querySelectorAll('button.fm-chip--pressed').length).toBeGreaterThan(1);
    expect(lowContrast()).toEqual([]);

    // a search without a result
    await userEvent.fill(await find('.fm-search__input'), 'no such definition');
    await expect.poll(() => group().querySelectorAll('.fm-result').length).toBe(0);
    expect(lowContrast()).toEqual([]);

    // a mapping whose package is not loaded
    modeler.get('selection').select(shape('End_1'));
    expect((await find('.fm-mapping__unresolved')).textContent).toBe('Package not loaded');
    expect(lowContrast()).toEqual([]);
  });

  it('gives every example text a contrast of at least 4.5:1, also in a focused field', async () => {
    await openGroup('Task_1');
    await userEvent.click(await find('.fm-mapping .fm-mapping__edit'));
    await openSearch('');
    const empty = () => [ ...group().querySelectorAll('input') ].filter(drawn).filter(showsPlaceholder);
    // the search, the package form, and the fields of the open mapping
    for (const field of [ '.fm-search__input', '[data-entry-id="fhir-mapping-packages"] input', '.fm-mapping input' ]) {
      expect(empty().some(input => input.matches(field)), field).toBe(true);
    }
    expect(lowContrast()).toEqual([]);

    for (const input of empty()) {
      input.focus();
      await settle();
      expect(textContrast(input), describeElement(input)).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('keeps that contrast under the pointer', async () => {
    await openGroup('Task_1');
    await find('.fm-mapping');
    await openSearch();
    for (const chip of [ ...group().querySelectorAll('.fm-filters button.fm-chip:not([aria-disabled="true"])') ].slice(0, 2)) chip.click();
    await settle();
    const targets = [ ...group().querySelectorAll('button[class*="fm-"]:not([aria-disabled="true"]), .fm-result') ].filter(drawn);
    const kinds = new Set();
    const low = [];
    for (const target of targets) {
      // one of each kind is enough: the others have the same style
      const kind = `${target.tagName} ${target.getAttribute('class')}`;
      if (kinds.has(kind) || !target.isConnected) continue;
      kinds.add(kind);
      await userEvent.hover(target);
      expect(target.matches(':hover')).toBe(true);
      low.push(...lowContrast(target.parentElement));
    }
    expect([ ...kinds ].some(kind => kind.includes('fm-chip--pressed'))).toBe(true);
    expect([ ...kinds ].some(kind => kind.includes('fm-result'))).toBe(true);
    expect(low).toEqual([]);
  });

  it('names every control and gives it a pointer target of 24 px', async () => {
    await openGroup('Task_1');
    await userEvent.click(await find('.fm-mapping .fm-mapping__edit'));
    await openSearch();

    const controls = [ ...group().querySelectorAll('button, input, select, summary') ].filter(drawn);
    expect(controls.length).toBeGreaterThan(10);
    expect(controls.filter(control => !accessibleName(control)).map(describeElement)).toEqual([]);
    // Two buttons with the same name do the same: "Retry" stands below the failed
    // package in the list and in the open search, and loads the same packages.
    const names = ownControls().filter(control => control.matches('button:not(.fm-chip)')).map(accessibleName);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([ 'Retry' ]);

    const small = ownControls().filter(control => {
      const box = control.getBoundingClientRect();
      return box.width < TARGET || box.height < TARGET;
    });
    expect(small.map(describeElement)).toEqual([]);

    // The result list is a listbox the search field controls, and its options are named by their text.
    const input = group().querySelector('.fm-search__input');
    expect(input.getAttribute('role')).toBe('combobox');
    const listbox = document.getElementById(input.getAttribute('aria-controls'));
    expect(listbox.getAttribute('role')).toBe('listbox');
    expect([ ...listbox.querySelectorAll('[role="option"]') ].every(option => option.textContent.trim())).toBe(true);
    // A chip says whether it is pressed, not only by its colour.
    expect([ ...group().querySelectorAll('button.fm-chip') ].every(chip => [ 'true', 'false' ].includes(chip.getAttribute('aria-pressed'))))
      .toBe(true);
  });

  it('reaches every control with the Tab key and shows where the focus is', async () => {
    await openGroup('Task_1');
    await userEvent.click(await find('.fm-mapping .fm-mapping__edit'));
    await openSearch();
    const expected = ownControls();

    group().querySelector('.bio-properties-panel-group-header-button').focus();
    const reached = [];
    const unmarked = [];
    for (let step = 0; step < 200; step += 1) {
      await userEvent.tab();
      const focused = document.activeElement;
      if (!group().contains(focused) || reached.includes(focused)) break;
      reached.push(focused);
      expect(focused.matches(':focus-visible')).toBe(true);
      if (!focused.matches('button[class*="fm-"]')) continue; // fields and switches have the focus style of the host
      const style = getComputedStyle(focused);
      const ring = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
        ? contrastOn(focused, style.outlineColor)
        : 0;
      if (ring < NON_TEXT) unmarked.push(`${ring.toFixed(2)}:1 ${describeElement(focused)}`);
    }
    expect(expected.filter(control => !reached.includes(control)).map(describeElement)).toEqual([]);
    expect(unmarked).toEqual([]);

    // The options are reached with the arrow keys; the active one is marked by more than its tint.
    const input = group().querySelector('.fm-search__input');
    input.focus();
    await userEvent.keyboard('{ArrowDown}');
    const active = await find('.fm-result--active');
    expect(input.getAttribute('aria-activedescendant')).toBe(active.id);
    expect(active.getAttribute('aria-selected')).toBe('true');
    expect(getComputedStyle(active).boxShadow).toContain('inset');
  });

  it('gives the bar of the active result a contrast of at least 3:1', async () => {
    await openGroup('Task_1');
    await openSearch();
    (await find('.fm-search__input')).focus();
    await userEvent.keyboard('{ArrowDown}');
    const active = await find('.fm-result--active');
    const [ , bar ] = /^(rgba?\([^)]+\)|color\([^)]+\)).* inset$|^(?:.*)$/.exec(getComputedStyle(active).boxShadow) || [];
    expect(contrastOn(active, bar, backgroundOf(active).color)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('still shows the pressed chip and the active result when the system forces its colours', async () => {
    const forceColors = (value) => cdp().send('Emulation.setEmulatedMedia', { features: [ { name: 'forced-colors', value } ] });
    await openGroup('Task_1');
    await openSearch();
    (await find('.fm-search__input')).focus();
    await userEvent.keyboard('{ArrowDown}');
    const active = await find('.fm-result--active');
    const other = [ ...group().querySelectorAll('.fm-result') ].find(result => result !== active);
    const pressed = group().querySelector('button.fm-chip--pressed');
    const unpressed = group().querySelector('button.fm-chip:not(.fm-chip--pressed)');
    try {
      await forceColors('active');
      expect(matchMedia('(forced-colors: active)').matches).toBe(true);
      // The tint and the bar of the active result are gone; a frame takes their place.
      expect(getComputedStyle(active).boxShadow).toBe('none');
      expect(backgroundOf(active).color.map(Math.round)).toEqual(backgroundOf(other).color.map(Math.round));
      expect(getComputedStyle(active).outlineStyle).toBe('solid');
      expect(Number.parseFloat(getComputedStyle(active).outlineWidth)).toBeGreaterThanOrEqual(2);
      expect(contrastOn(active, getComputedStyle(active).outlineColor, backgroundOf(active).color)).toBeGreaterThanOrEqual(NON_TEXT);
      expect(getComputedStyle(other).outlineStyle).toBe('none');
      // A pressed chip keeps a fill of its own, in the colours of the system for a selection.
      expect(getComputedStyle(pressed).backgroundColor).not.toBe(getComputedStyle(unpressed).backgroundColor);
      expect(contrast(parseColor(getComputedStyle(pressed).backgroundColor), backgroundOf(unpressed).color)).toBeGreaterThanOrEqual(NON_TEXT);
      expect(textContrast(pressed)).toBeGreaterThanOrEqual(TEXT);
      expect(lowContrast()).toEqual([]);
    } finally {
      await forceColors('');
    }
    expect(matchMedia('(forced-colors: active)').matches).toBe(false);
  });

  it('adds, edits and removes a mapping with the keyboard alone', async () => {
    await openGroup('Task_1');
    await find('.fm-mapping');
    const task = shape('Task_1');
    expect(getMappings(task)).toHaveLength(1);

    (await find('[data-entry-id="fhir-mapping"] .fm-add-button')).focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => document.activeElement?.classList.contains('fm-search__input')).toBe(true);
    await userEvent.keyboard('ServiceRequest');
    await expect.poll(() => group().querySelector('.fm-result .fm-code')?.textContent).toBe('ServiceRequest');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect.poll(() => getMappings(task)).toHaveLength(2);
    // The focus stays in the group: a keyboard user goes on from there.
    await expect.poll(() => group().contains(document.activeElement)).toBe(true);

    // Whether the new mapping opens by itself is not the point here.
    await settle();
    if (!group().querySelector('.fm-mapping select')) {
      [ ...group().querySelectorAll('.fm-mapping__edit') ].at(-1).focus();
      await userEvent.keyboard('{Enter}');
    }
    const role = await find('.fm-mapping select');
    role.focus();
    await userEvent.selectOptions(role, 'output');
    await expect.poll(() => getMappings(task).at(-1).role).toBe('output');

    const remove = [ ...group().querySelectorAll('.fm-mapping button[aria-label^="Remove mapping"]') ].at(-1);
    remove.focus();
    await userEvent.keyboard(' ');
    await expect.poll(() => getMappings(task)).toHaveLength(1);
    await expect.poll(() => group().contains(document.activeElement)).toBe(true);

    // Escape closes the search and gives the focus back.
    (await find('[data-entry-id="fhir-mapping"] .fm-add-button')).focus();
    await userEvent.keyboard('{Enter}');
    await find('.fm-search__input');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => group().querySelector('.fm-search__input')).toBeNull();
    await expect.poll(() => group().contains(document.activeElement)).toBe(true);
  });

  it('offers the two switches as labelled checkboxes that the space bar toggles', async () => {
    await openGroup('Task_1');
    const badges = () => container.querySelectorAll('.fm-badge').length;
    expect(badges()).toBeGreaterThan(0);

    for (const [ entry, label ] of [
      [ 'fhir-mapping-show-badges', 'Show FM badges' ],
      [ 'fhir-mapping-show-as-comment', 'Show FHIR mappings as BPMN comments' ]
    ]) {
      const input = await find(`[data-entry-id="${entry}"] input[type="checkbox"]`);
      expect(accessibleName(input)).toBe(label);
      expect(input.tabIndex).toBe(0);
      const before = input.checked;
      input.focus();
      await userEvent.keyboard(' ');
      await expect.poll(() => container.querySelector(`[data-entry-id="${entry}"] input[type="checkbox"]`).checked).toBe(!before);
    }
    // Both did what they say.
    expect(badges()).toBe(0);
    await expect.poll(() => modeler.get('elementRegistry').filter(element => element.type === 'bpmn:TextAnnotation').length)
      .toBeGreaterThan(0);
  });

  it('draws a badge with a name and enough contrast, and says the same in words elsewhere', async () => {
    await openGroup('Task_1');
    const gfx = modeler.get('elementRegistry').getGraphics('Task_1');
    const badge = gfx.querySelector('.fm-badge');
    expect(badge.getAttribute('role')).toBe('img');
    expect(badge.getAttribute('aria-label')).toBe('1 FHIR mapping(s)');
    expect(badge.querySelector('title').textContent).toBe('1 FHIR mapping(s)');

    const circle = badge.querySelector('circle');
    const text = badge.querySelector('text');
    const fill = parseColor(getComputedStyle(circle).fill);
    expect(fill[3]).toBe(1); // opaque: the badge brings its own background, whatever it lies on
    expect(contrast(parseColor(getComputedStyle(text).fill), fill)).toBeGreaterThanOrEqual(TEXT);
    // The outline sets the badge off against its own fill and against the white of a shape or the canvas.
    expect(contrast(parseColor(getComputedStyle(circle).stroke), fill)).toBeGreaterThanOrEqual(NON_TEXT);
    expect(contrast(parseColor(getComputedStyle(circle).stroke), [ 255, 255, 255, 1 ])).toBeGreaterThanOrEqual(NON_TEXT);

    // Without badges nothing is lost: the group lists the mapping of the selected element …
    modeler.get('fhirMappingBadgeRenderer').setVisible(false);
    expect(container.querySelectorAll('.fm-badge')).toHaveLength(0);
    expect(mappings().map(mapping => mapping.querySelector('.fm-mapping__type').textContent)).toEqual([ 'Observation' ]);
    // … and the generated comment writes it into the diagram.
    modeler.get('fhirMappingCommentVisibility').setVisible(true);
    await expect.poll(() => modeler.get('elementRegistry')
      .filter(element => element.type === 'bpmn:TextAnnotation').map(element => element.businessObject.text).join('\n'))
      .toContain('FHIR: Observation');
  });
});
