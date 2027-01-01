// @vitest-environment jsdom

import { h } from 'preact';
// As in bpmn-js-properties-panel: it changes which DOM events the handlers listen to.
import 'preact/compat';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/preact';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMappingConfig } from '../../src/config/mapping-config.js';
import { MAPPING_ROLES } from '../../src/core/roles.js';
import { getMappings } from '../../src/services/MappingHelper.js';
import { addMapping } from '../../src/services/MappingModeling.js';
import { createFhirPackageIndex } from '../../src/fhir/index.js';
import { SYNTHETIC_IG, structureDefinition, syntheticIgResources, typeDefinition } from '../fhir/helpers/packages.js';
import { conceptMapXml } from '../helpers/bpmn-js-dom.js';
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';
import { MT_NS, setup } from '../helpers/moddle.js';
import { mockPropertiesPanel, mockUseService, translate } from '../helpers/properties-panel-mocks.js';
import { createStubCatalog } from '../helpers/stub-catalog.js';

const serviceState = vi.hoisted(() => ({ current: {} }));

vi.mock('bpmn-js-properties-panel', () => mockUseService(serviceState));
vi.mock('@bpmn-io/properties-panel/preact/hooks', () => import('preact/hooks'));
// One Preact for the components, the hooks and the test renderer.
vi.mock('@bpmn-io/properties-panel/preact', () => import('preact'));
vi.mock('@bpmn-io/properties-panel', () => mockPropertiesPanel(serviceState));

let MappingListEntry;
let PackagesEntry;
let ShowAsCommentEntry;
let ShowBadgesEntry;

const ALL_KINDS = createMappingConfig({ kinds: [ 'resource', 'profile', 'extension' ] });

/** The real catalog: the R4 core package and a synthetic implementation guide with an unknown workflow pattern. */
function createRealCatalog() {
  const guide = createFhirPackageIndex(SYNTHETIC_IG, [
    ...syntheticIgResources(),
    structureDefinition({
      id: 'synthetic-pathway', name: 'SyntheticPathway', type: 'Task', workflow: 'Synthetic-Pattern',
      category: 'Synthetic.Pathways &amp; Plans', fmm: 3, standardsStatus: 'draft'
    })
  ]);
  // Supplied, but only loaded when somebody asks for it.
  const second = createFhirPackageIndex({ ...SYNTHETIC_IG, name: 'example.second.ig' }, [
    structureDefinition({ id: 'aaa', name: 'AaaSynthetic', url: 'http://example.org/second/aaa' })
  ]);
  return createFixtureCatalog({
    config: { ...ALL_KINDS, packages: [ 'example.synthetic.ig@1.2.3' ] }, indexes: [ guide, second ]
  });
}

function createContext({ withTerminology = false, config = ALL_KINDS, catalog = createStubCatalog(), ...services } = {}) {
  const context = setup({ withTerminology });
  // bpmn-js derives `elements.changed` from the command stack; the detached
  // command stack of the test does not.
  context.eventBus.on('commandStack.changed', () => {
    context.eventBus.fire('elements.changed', { elements: [ context.element ] });
  });
  const errors = [];
  context.eventBus.on('fhirMapping.error', (event) => errors.push(event));
  serviceState.current = {
    moddle: context.moddle,
    modeling: context.modeling,
    eventBus: context.eventBus,
    translate,
    fhirMappingServices: { config, catalog },
    fhirMappingPropertiesConfig: { searchDebounceMs: 0, searchLimit: 50 },
    ...services
  };
  return { ...context, catalog, errors };
}

async function importElement(context, extensionXml, name = 'task', type = 'bpmn:Task') {
  const { rootElement } = await context.moddle.fromXML(`
    <bpmn:${name} xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:mt="${MT_NS}" id="Element_Synthetic">
      <bpmn:extensionElements>${extensionXml}</bpmn:extensionElements>
    </bpmn:${name}>`, type);
  context.element.businessObject = rootElement;
  context.bo = rootElement;
  return rootElement;
}

const xmlOf = async (context) => (await context.moddle.toXML(context.element.businessObject, { format: true })).xml;
const mappingsOf = (context) => getMappings(context.element);
const options = () => [ ...document.querySelectorAll('.fm-result[role="option"]') ];
const optionNames = () => options().map(option => option.querySelector('.fm-code').textContent);
const searchInput = () => document.querySelector('input[role="combobox"]');
const searchStatus = () => document.querySelector('.fm-search__status').textContent;
const chip = (title) => [ ...document.querySelectorAll('button.fm-chip') ].find(node => node.title === title);
const press = async (title) => {
  await act(async () => { fireEvent.click(chip(title)); });
  await waitFor(() => expect(searchInput().getAttribute('aria-busy')).toBeNull());
};
const choose = async (label, value) => {
  await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); });
  await waitFor(() => expect(searchInput().getAttribute('aria-busy')).toBeNull());
};
const optionTexts = (label) => [ ...screen.getByLabelText(label).options ].map(option => option.textContent);

async function openSearch() {
  fireEvent.click(screen.getByRole('button', { name: '+ Add mapping' }));
  await waitFor(() => expect(options().length).toBeGreaterThan(0));
}

async function typeSearch(text) {
  await act(async () => { fireEvent.input(searchInput(), { target: { value: text } }); });
  await waitFor(() => expect(searchInput().getAttribute('aria-busy')).toBeNull());
}

describe('FHIR mapping properties panel', () => {
  beforeAll(async () => {
    ({ MappingListEntry } = await import('../../src/properties-panel/entries/MappingListEntry.js'));
    ({ PackagesEntry } = await import('../../src/properties-panel/entries/PackagesEntry.js'));
    ({ ShowAsCommentEntry } = await import('../../src/properties-panel/entries/ShowAsCommentEntry.js'));
    ({ ShowBadgesEntry } = await import('../../src/properties-panel/entries/ShowBadgesEntry.js'));
  });

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    serviceState.current = {};
  });

  // Preact schedules effects with a timer that calls `cancelAnimationFrame`
  // when it fires (35 ms after the render that queued it). Let the timers of
  // the last test run out while the jsdom globals still exist; otherwise one
  // that fires during environment teardown fails the run with a
  // `ReferenceError` although every test passed.
  afterAll(() => new Promise(resolve => setTimeout(resolve, 100)));

  describe('switches', () => {
    function createSwitchService(eventName, initial) {
      let visible = initial;
      const listeners = new Set();
      return {
        eventBus: {
          on: vi.fn((event, listener) => { if (event === eventName) listeners.add(listener); }),
          off: vi.fn((event, listener) => { if (event === eventName) listeners.delete(listener); })
        },
        service: {
          isVisible: vi.fn(() => visible),
          setVisible: vi.fn((next) => {
            visible = Boolean(next);
            listeners.forEach(listener => listener({ visible }));
          })
        },
        listeners
      };
    }

    it('toggles FM badges and follows the change event', async () => {
      const { eventBus, service, listeners } = createSwitchService('fhirMapping.badges.changed', true);
      serviceState.current = { translate, eventBus, fhirMappingBadgeRenderer: service };
      const view = render(h(ShowBadgesEntry, { element: {} }));

      expect(view.container.querySelector('[data-entry-id="fhir-mapping-show-badges"][data-inline="true"]')).not.toBeNull();
      expect(screen.getByLabelText('Show FM badges').checked).toBe(true);
      fireEvent.click(screen.getByRole('checkbox'));
      expect(service.setVisible).toHaveBeenCalledWith(false);
      await waitFor(() => expect(screen.getByRole('checkbox').checked).toBe(false));

      view.unmount();
      expect(listeners.size).toBe(0);
    });

    it('toggles generated comments and follows the change event', async () => {
      const { eventBus, service } = createSwitchService('fhirMapping.comments.changed', false);
      serviceState.current = { translate, eventBus, fhirMappingCommentVisibility: service };
      render(h(ShowAsCommentEntry, { element: {} }));

      expect(screen.getByLabelText('Show FHIR mappings as BPMN comments').checked).toBe(false);
      fireEvent.click(screen.getByRole('checkbox'));
      expect(service.setVisible).toHaveBeenCalledWith(true);
      await waitFor(() => expect(screen.getByRole('checkbox').checked).toBe(true));
    });

    it('renders no switch when the diagram module is not installed', () => {
      serviceState.current = { translate };
      expect(render(h(ShowBadgesEntry, { element: {} })).container.innerHTML).toBe('');
      expect(render(h(ShowAsCommentEntry, { element: {} })).container.innerHTML).toBe('');
    });
  });

  describe('adding mappings', () => {
    it('shows an empty state and disables the search without a catalog', () => {
      const context = createContext({ fhirMappingServices: undefined });
      delete serviceState.current.fhirMappingServices;
      render(h(MappingListEntry, { element: context.element }));

      expect(screen.getByText('No FHIR mapping yet.')).not.toBeNull();
      expect(screen.getByRole('button', { name: '+ Add mapping' }).disabled).toBe(true);
      expect(screen.getByText('No FHIR catalog is configured; mappings cannot be searched.')).not.toBeNull();
    });

    it('lists catalog entries grouped by category with name, title, kind, package and workflow pattern', async () => {
      const context = createContext();
      const view = render(h(MappingListEntry, { element: context.element }));
      await openSearch();

      expect(context.catalog.search).toHaveBeenLastCalledWith(
        { kinds: [ 'resource', 'profile', 'extension' ], limit: 50 },
        { signal: expect.any(AbortSignal), wait: false }
      );
      expect([ ...view.container.querySelectorAll('.fm-results__group-label') ].map(node => node.textContent)).toEqual([
        'Base · Individuals',
        'Base · Workflow',
        'Clinical · Care Provision',
        'Clinical · Diagnostics',
        'Clinical · Summary',
        'Foundation · Conformance',
        'Foundation · Other',
        'Not stated'
      ]);
      expect(screen.getByRole('status').textContent).toBe('12 result(s)');
      // This catalog has no facets(), so there is nothing to filter by.
      expect(view.container.querySelectorAll('.fm-filters button.fm-chip')).toHaveLength(0);
      expect(screen.getByLabelText('Group by').value).toBe('categories');

      const profile = options().find(option => option.textContent.includes('SyntheticVitalSign'));
      expect(profile.textContent).toContain('Synthetic vital sign profile');
      expect(profile.textContent).toContain('Profile');
      expect(profile.textContent).toContain('Observation');
      expect(profile.textContent).toContain('Event');
      expect(profile.textContent).toContain('synthetic.example.ig@0.1.0');
    });

    it('is a labelled combobox with a listbox, and returns focus to the add button on Escape', async () => {
      const context = createContext();
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();

      const input = searchInput();
      expect(screen.getByLabelText('Search FHIR resources and profiles')).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(input.getAttribute('aria-expanded')).toBe('true');
      expect(input.getAttribute('aria-autocomplete')).toBe('list');
      const listbox = screen.getByRole('listbox', { name: 'Search results' });
      expect(input.getAttribute('aria-controls')).toBe(listbox.id);
      expect(input.getAttribute('aria-activedescendant')).toBe(options()[0].id);
      expect(options()[0].getAttribute('aria-selected')).toBe('true');

      fireEvent.keyDown(input, { key: 'Escape' });
      await waitFor(() => expect(searchInput()).toBeNull());
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add mapping' }));
      expect(context.commandStack.canUndo()).toBe(false);
    });

    it('offers what the packages state as filters, with counts, and stores nothing in the diagram', async () => {
      const catalog = createRealCatalog();
      const context = createContext({ catalog });
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      const before = await xmlOf(context);
      const { workflowPatterns } = await catalog.facets({ kinds: ALL_KINDS.kinds });

      // Every pattern of the packages, also one nobody has heard of, and "not stated" last.
      const patterns = () => [ ...screen.getByRole('group', { name: 'Workflow pattern' }).querySelectorAll('button') ];
      expect(patterns().map(node => node.textContent)).toEqual([
        ...workflowPatterns.slice(0, -1)
          .map(({ value, count }) => `${value[0].toUpperCase()}${value.slice(1)} (${count})`),
        `Not stated (${workflowPatterns.at(-1).count})`
      ]);
      expect(chip('Workflow pattern: Synthetic-pattern')).toBeDefined();
      expect(patterns().every(node => node.getAttribute('aria-pressed') === 'false')).toBe(true);

      await press('Workflow pattern: Synthetic-pattern');
      expect(chip('Workflow pattern: Synthetic-pattern').getAttribute('aria-pressed')).toBe('true');
      expect(optionNames()).toEqual([ 'SyntheticPathway' ]);
      // Several values of one criterion are alternatives.
      await press('Workflow pattern: Definition');
      expect(optionNames()).toContain('PlanDefinition');
      expect(optionNames()).toContain('SyntheticPathway');

      // Criteria are combined; the counts follow.
      await press('Kind: Profile');
      expect(optionNames()).toContain('SyntheticPathway');
      expect(optionNames()).not.toContain('PlanDefinition');

      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull());
      await waitFor(() => expect(searchStatus()).toMatch(/^Showing 50 of /));
      expect(document.activeElement).toBe(searchInput());

      // A category of the package: the group, its subgroups, entities decoded.
      const categories = optionTexts('Category');
      expect(categories[0]).toBe('All');
      expect(categories.at(-1)).toMatch(/^Not stated \(/);
      const position = categories.indexOf('Synthetic (1)');
      expect(categories[position + 1]).toBe('\u00a0\u00a0Pathways & Plans (1)');
      await choose('Category', JSON.stringify('Synthetic.Pathways & Plans'));
      expect(optionNames()).toEqual([ 'SyntheticPathway' ]);
      await choose('Category', JSON.stringify('Clinical'));
      expect(optionNames()).toContain('Observation');
      await choose('Category', JSON.stringify(null));
      await typeSearch('syntheticanywhere');
      expect(optionNames()).toEqual([ 'syntheticanywhere' ]);
      await choose('Category', '');
      await typeSearch('');

      // The less common criteria are one step away.
      expect(screen.getByText('More filters').closest('details').open).toBe(false);
      expect(optionTexts('Maturity').slice(0, 3).join()).toMatch(/^All,FMM 0 \(\d+\),FMM 1 \(\d+\)$/);
      await choose('Maturity', JSON.stringify('3'));
      await choose('Standards status', JSON.stringify('draft'));
      await choose('Package', JSON.stringify('example.synthetic.ig'));
      expect(optionNames()).toEqual([ 'SyntheticPathway' ]);
      expect(screen.getByText('More filters (3 set)')).not.toBeNull();
      expect(optionTexts('Resource type')).toContain('Task (1)');
      // One FHIR version is no choice.
      expect(screen.queryByLabelText('FHIR version')).toBeNull();

      expect(await xmlOf(context)).toBe(before);
      expect(context.commandStack.canUndo()).toBe(false);
    });

    it('regroups results by every criterion of the packages', async () => {
      const context = createContext({ catalog: createRealCatalog() });
      const view = render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      const labels = () => [ ...view.container.querySelectorAll('.fm-results__group-label') ].map(node => node.textContent);
      const groupBy = value => fireEvent.change(screen.getByLabelText('Group by'), { target: { value } });
      expect(optionTexts('Group by')).toEqual([
        'Kind', 'Workflow pattern', 'Category', 'Resource type', 'Maturity', 'Standards status', 'Package',
        'FHIR version', 'No grouping'
      ]);
      await typeSearch('task');

      groupBy('workflowPatterns');
      expect(labels()).toContain('Synthetic-pattern');
      groupBy('kinds');
      // the best match for the text comes first
      expect(labels()[0]).toBe('Resource');
      expect(optionNames()[0]).toBe('Task');
      expect([ ...labels() ].sort()).toEqual([ 'Extension', 'Profile', 'Resource' ]);
      groupBy('packages');
      expect([ ...labels() ].sort()).toEqual([ 'example.synthetic.ig', 'hl7.fhir.r4.core' ]);
      groupBy('fhirVersions');
      expect(labels()).toEqual([ 'R4' ]);
      const count = options().length;
      groupBy('none');
      expect(labels()).toEqual([]);
      expect(options()).toHaveLength(count);

      await typeSearch('synthetic');
      groupBy('maturities');
      expect(labels()).toEqual(expect.arrayContaining([ 'FMM 3', 'Not stated' ]));
      groupBy('standardsStatuses');
      expect(labels()).toContain('draft');
      groupBy('types');
      expect(labels()).toEqual(expect.arrayContaining([ 'Extension', 'Observation', 'ServiceRequest', 'Task' ]));
    });

    it('drops a filter whose value is no longer offered', async () => {
      const catalog = createFixtureCatalog({ config: { fhirVersions: [ 'R4', 'R5' ] } });
      const context = createContext({ catalog, config: createMappingConfig() });
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      await choose('FHIR version', JSON.stringify('5.0.0'));
      await typeSearch('Transport');
      expect(optionNames()).toEqual([ 'Transport' ]);

      await act(() => catalog.setFhirVersions([ 'R4' ]));
      await waitFor(() => expect(searchStatus()).toBe('No matching FHIR definitions found.'));
      await typeSearch('Observation');
      expect(optionNames()).toContain('Observation');
    });

    it('keeps the text and the selected result while packages arrive', async () => {
      const catalog = createRealCatalog();
      const context = createContext({ catalog });
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      await typeSearch('synthetic');
      fireEvent.keyDown(searchInput(), { key: 'ArrowDown' });
      const active = () => document.querySelector('.fm-result[aria-selected="true"] .fm-code').textContent;
      const selected = active();

      await act(() => catalog.loadPackage({ name: 'example.second.ig' }));
      await waitFor(() => expect(optionNames()).toContain('AaaSynthetic'));
      expect(searchInput().value).toBe('synthetic');
      expect(active()).toBe(selected);
    });

    it('searches a catalog that does not merge or name FHIR versions', async () => {
      const catalog = createStubCatalog({
        packages: [
          { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1' },
          { name: 'hl7.fhir.r5.core', version: '5.0.0', fhirVersion: '5.0.0' }
        ]
      });
      const r4 = { name: 'Task', type: 'Task', url: 'http://hl7.org/fhir/StructureDefinition/Task', kind: 'resource', fhirVersion: '4.0.1', package: {} };
      catalog.search.mockResolvedValue({ entries: [ r4, { ...r4, fhirVersion: '5.0.0' } ], total: 2 });
      const context = createContext({ catalog, config: createMappingConfig({ kinds: [ 'resource' ] }) });
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();

      expect(screen.queryByRole('group', { name: 'Kind' })).toBeNull();
      expect(catalog.search).toHaveBeenLastCalledWith({ kinds: [ 'resource' ], limit: 50 }, expect.anything());
      expect(options().map(option => option.querySelector('.fm-tag--version').textContent)).toEqual([ '✓ R4', '✓ R5' ]);
      fireEvent.keyDown(searchInput(), { key: 'ArrowDown' });
      fireEvent.keyDown(searchInput(), { key: 'Enter' });
      expect(mappingsOf(context)).toMatchObject([ { resourceType: 'Task', fhirVersion: '5.0.0' } ]);
    });

    it('maps a result for the chosen versions with one action', async () => {
      const catalog = createFixtureCatalog({ config: { fhirVersions: [ 'R4', 'R4B', 'R5' ] } });
      const context = createContext({ catalog, config: createMappingConfig({ fhirVersions: [ 'R4', 'R4B', 'R5' ] }) });
      const view = render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      const targets = () => [ ...screen.getByRole('group', { name: 'Map for' }).querySelectorAll('button') ]
        .map(node => [ node.textContent, node.getAttribute('aria-pressed'), node.getAttribute('aria-disabled') ]);
      // The default version, and it cannot be the last one switched off.
      expect(targets()).toEqual([ [ 'R4', 'true', 'true' ], [ 'R4B', 'false', null ], [ 'R5', 'false', null ] ]);
      fireEvent.click(chip('Map a result for FHIR 4.0.1, where it is defined'));
      expect(targets()[0][1]).toBe('true');

      fireEvent.click(chip('Map a result for FHIR 5.0.0, where it is defined'));
      fireEvent.click(chip('Map a result for FHIR 4.0.1, where it is defined'));
      fireEvent.click(chip('Map a result for FHIR 4.3.0, where it is defined'));
      expect(targets().map(([ , pressed ]) => pressed)).toEqual([ 'false', 'true', 'true' ]);

      // Defined until R4B: only one of the two chosen versions has it.
      await typeSearch('DeviceUseStatement');
      expect([ ...options()[0].querySelectorAll('.fm-tag--version') ].map(node => node.textContent)).toEqual([ 'R4', '✓ R4B' ]);
      await typeSearch('Observation');
      fireEvent.click(options()[0]);
      expect(mappingsOf(context)).toMatchObject([
        { id: 'fm-map-1', resourceType: 'Observation', fhirVersion: '4.3.0', packageName: 'hl7.fhir.r4b.core' },
        { id: 'fm-map-2', resourceType: 'Observation', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core' }
      ]);
      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(2));
      expect(screen.getByRole('button', { name: 'Close mapping Observation (R4B)' })).not.toBeNull();
      expect(screen.getByRole('button', { name: 'Edit mapping Observation (R5)' })).not.toBeNull();

      // The choice stays for the next mapping.
      await openSearch();
      expect(targets().map(([ , pressed ]) => pressed)).toEqual([ 'false', 'true', 'true' ]);

      context.commandStack.undo();
      expect(mappingsOf(context)).toEqual([]);
      expect(context.commandStack.canUndo()).toBe(false);
    });

    it('adds the keyboard-selected entry as one undoable step and records its origin', async () => {
      const context = createContext();
      const view = render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      const before = await xmlOf(context);

      await typeSearch('synthetic vital');
      expect(optionNames()).toEqual([ 'SyntheticVitalSign' ]);
      await typeSearch('e');
      const input = searchInput();
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      const active = options().find(option => option.getAttribute('aria-selected') === 'true');
      expect(input.getAttribute('aria-activedescendant')).toBe(active.id);
      expect(active).toBe(options()[1]);
      const chosen = active.querySelector('.fm-code').textContent;
      fireEvent.keyDown(input, { key: 'Enter' });

      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(1));
      expect(searchInput()).toBeNull();
      expect(mappingsOf(context)).toEqual([ {
        id: 'fm-map-1',
        resourceType: chosen,
        fhirVersion: '4.0.1',
        packageName: 'hl7.fhir.r4.core',
        packageVersion: '4.0.1',
        label: chosen,
        extensions: [],
        elements: []
      } ]);
      // The new mapping opens for editing.
      expect(screen.getByRole('button', { name: `Close mapping ${chosen}` }).getAttribute('aria-expanded')).toBe('true');
      const saved = await xmlOf(context);

      context.commandStack.undo();
      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(0));
      expect(await xmlOf(context)).toBe(before);
      expect(context.commandStack.canUndo()).toBe(false);

      context.commandStack.redo();
      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(1));
      expect(await xmlOf(context)).toBe(saved);
    });

    it('adds a profile with its canonical URL by click, and several mappings per element', async () => {
      const context = createContext();
      const view = render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      fireEvent.click(options().find(option => option.textContent.includes('SyntheticVitalSign')));
      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(1));

      await openSearch();
      fireEvent.click(options().find(option => option.textContent.includes('ServiceRequest')));
      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(2));

      expect(mappingsOf(context)).toMatchObject([
        {
          id: 'fm-map-1',
          resourceType: 'Observation',
          profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign',
          packageName: 'synthetic.example.ig',
          packageVersion: '0.1.0',
          label: 'Synthetic vital sign profile'
        },
        { id: 'fm-map-2', resourceType: 'ServiceRequest' }
      ]);
      expect(mappingsOf(context)[1]).not.toHaveProperty('profile');
      const [ first, second ] = view.container.querySelectorAll('.fm-mapping');
      expect(first.querySelector('.fm-mapping__meta').textContent).toContain('R4');
      expect(first.querySelector('.fm-tag--kind').textContent).toBe('Profile');
      expect(first.textContent).toContain('Synthetic vital sign profile');
      expect(second.querySelector('.fm-tag--kind')).toBeNull();
    });

    it('debounces typing, aborts the superseded search and ignores its late result', async () => {
      vi.useFakeTimers();
      const context = createContext();
      serviceState.current.fhirMappingPropertiesConfig = { searchDebounceMs: 200, searchLimit: 50 };
      const pending = [];
      context.catalog.search.mockImplementation((query, { signal }) => new Promise(resolve => {
        pending.push({ query, signal, resolve });
      }));
      render(h(MappingListEntry, { element: context.element }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add mapping' }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(pending).toHaveLength(1); // the initial listing starts at once

      for (const value of [ 'O', 'Ob', 'Obs' ]) {
        fireEvent.input(searchInput(), { target: { value } });
        await act(() => vi.advanceTimersByTimeAsync(100));
      }
      expect(pending).toHaveLength(1);
      expect(pending[0].signal.aborted).toBe(true);
      expect(searchInput().getAttribute('aria-busy')).toBe('true');
      expect(screen.getByRole('status').textContent).toBe('Searching…');

      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(pending).toHaveLength(2);
      expect(pending[1].query.text).toBe('Obs');

      // The late answer of the aborted search must not show up.
      await act(async () => {
        pending[0].resolve({ entries: [ { name: 'Stale', type: 'Stale', kind: 'resource', package: {} } ], total: 1 });
      });
      expect(options()).toHaveLength(0);

      await act(async () => {
        pending[1].resolve({
          entries: [ { name: 'Observation', type: 'Observation', kind: 'resource', package: {} } ],
          total: 7
        });
      });
      expect(optionNames()).toEqual([ 'Observation' ]);
      expect(screen.getByRole('status').textContent).toBe('Showing 1 of 7 results');
    });

    it('aborts a running search when the panel goes away', async () => {
      const context = createContext();
      let signal;
      context.catalog.search.mockImplementation((query, options) => {
        signal = options.signal;
        return new Promise(() => {});
      });
      const view = render(h(MappingListEntry, { element: context.element }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add mapping' }));
      await waitFor(() => expect(signal?.aborted).toBe(false));
      view.unmount();
      expect(signal.aborted).toBe(true);
    });

    it('reports a failing catalog search in the panel and on the event bus', async () => {
      const context = createContext();
      const failure = new Error('Synthetic catalog failure');
      context.catalog.search.mockRejectedValue(failure);
      const published = [];
      // Stand-in for the properties panel, which keeps the published error map.
      context.eventBus.on('propertiesPanel.setErrors', ({ errors }) => {
        serviceState.current.panelErrors = errors;
        published.push(errors);
      });
      render(h(MappingListEntry, { element: context.element }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add mapping' }));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('The FHIR catalog search failed: Synthetic catalog failure');
      expect(context.errors).toHaveLength(1);
      expect(context.errors[0]).toMatchObject({ element: context.element, error: failure, operation: 'search' });
      await waitFor(() => expect(published.at(-1)).toEqual({
        'fhir-mapping-search': 'The FHIR catalog search failed: Synthetic catalog failure'
      }));
      expect(options()).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(published.at(-1)).toEqual({}));
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('editing and removing mappings', () => {
    async function renderWithMapping(data = {}, contextOptions = {}) {
      const context = createContext(contextOptions);
      addMapping(context.element, {
        resourceType: 'Observation', fhirVersion: '4.0.1',
        packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1', label: 'Observation', ...data
      }, context.ctx);
      const view = render(h(MappingListEntry, { element: context.element }));
      return { context, view };
    }

    /** Type a text key by key, then leave the field. */
    function edit(label, text) {
      const input = screen.getByLabelText(label);
      for (let length = 0; length <= text.length; length++) {
        fireEvent.input(input, { target: { value: text.slice(0, length) } });
      }
      fireEvent.focusOut(input);
    }

    const openEditor = (name = 'Observation') =>
      fireEvent.click(screen.getByRole('button', { name: `Edit mapping ${name}` }));

    it('edits label, role and profile, each as one undo step', async () => {
      const { context } = await renderWithMapping();
      const before = await xmlOf(context);
      openEditor();

      expect(screen.getByLabelText('Label').value).toBe('Observation');
      expect(screen.getByText('R4 (4.0.1)')).not.toBeNull();
      expect(screen.getByText('hl7.fhir.r4.core@4.0.1')).not.toBeNull();

      fireEvent.input(screen.getByLabelText('Label'), { target: { value: 'Synthetic vital sign' } });
      expect(mappingsOf(context)[0].label).toBe('Observation'); // not before the field is left
      expect(context.commandStack._stackIdx).toBe(0);
      fireEvent.keyDown(screen.getByLabelText('Label'), { key: 'Enter', isComposing: true }); // of an input method
      expect(context.commandStack._stackIdx).toBe(0);
      fireEvent.keyDown(screen.getByLabelText('Label'), { key: 'Enter' });
      expect(mappingsOf(context)[0].label).toBe('Synthetic vital sign');
      fireEvent.focusOut(screen.getByLabelText('Label')); // nothing new
      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'output' } });
      edit('Profile (canonical URL)', 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign');

      expect(mappingsOf(context)[0]).toMatchObject({
        label: 'Synthetic vital sign',
        role: 'output',
        profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign'
      });
      await waitFor(() => expect(screen.getByText('Synthetic vital sign')).not.toBeNull());
      // The profile alone says that this is a mapping to one.
      expect(screen.getByText('Profile', { selector: '.fm-mapping__meta .fm-tag' })).not.toBeNull();

      for (let step = 0; step < 3; step++) {
        expect(context.commandStack.canUndo()).toBe(true);
        context.commandStack.undo();
      }
      expect(context.commandStack._stackIdx).toBe(0); // only the mapping itself is left
      expect(await xmlOf(context)).toBe(before);
      await waitFor(() => expect(screen.getByLabelText('Label').value).toBe('Observation'));
      // Clearing a field removes the value.
      edit('Label', '');
      expect(mappingsOf(context)[0].label).toBeUndefined();
    });

    it('does not carry an unfinished text over to another element', async () => {
      const context = createContext();
      // Without ids nothing but the element tells the two mappings apart.
      const xml = conceptMapXml('<target><code value="Observation" /><equivalence value="relatedto" /></target>');
      const other = { ...context.element, id: 'Task_Other', businessObject: await importElement(context, xml) };
      const first = { ...context.element, businessObject: await importElement(context, xml) };
      const view = render(h(MappingListEntry, { element: first }));
      openEditor();
      const input = screen.getByLabelText('Label');
      fireEvent.input(input, { target: { value: 'Unfinished' } });

      view.rerender(h(MappingListEntry, { element: other }));
      expect(input.isConnected).toBe(false);
      expect(screen.queryByLabelText('Label')?.value || '').toBe('');
      fireEvent.focusOut(input); // some browsers send it when a field is removed
      expect(getMappings(other)[0].label).toBeUndefined();
    });

    it('rejects an invalid edit with a message and leaves the model unchanged', async () => {
      const profile = 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign';
      const { context } = await renderWithMapping({ resourceType: undefined, profile });
      const before = await xmlOf(context);
      openEditor('synthetic-vital-sign');

      edit('Profile (canonical URL)', '');

      expect((await screen.findByRole('alert')).textContent).toBe('A mapping needs a resourceType or a profile.');
      expect(await xmlOf(context)).toBe(before);
      expect(screen.getByLabelText('Profile (canonical URL)').value).toBe(profile);
      expect(context.errors).toHaveLength(1);
      expect(context.errors[0].operation).toBe('update');

      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'input' } });
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    });

    it.each([
      [ 'not a url', 'The extension URL "not a url" must not contain spaces.' ],
      [ '', 'Enter the canonical URL of the extension.' ],
      [ 'https://example.invalid/one', 'This extension is already part of the mapping.' ]
    ])('shows at the field why the extension URL "%s" is refused, and nowhere else', async (url, message) => {
      const { context, view } = await renderWithMapping({ extensions: [ { url: 'https://example.invalid/one' } ] });
      const before = await xmlOf(context);
      // Stand-in for the properties panel, which keeps the published error map.
      context.eventBus.on('propertiesPanel.setErrors', ({ errors }) => { serviceState.current.panelErrors = errors; });
      const alerts = [];
      const observer = new MutationObserver(() => {
        alerts.push(...[ ...view.container.querySelectorAll('[role="alert"]') ].map(alert => alert.closest('.fm-field')));
      });
      observer.observe(view.container, { childList: true, subtree: true });
      openEditor();
      const field = () => screen.getByLabelText('Extension URL');
      const submit = async (value) => {
        await act(() => { fireEvent.input(field(), { target: { value } }); });
        await act(() => { fireEvent.submit(field().form); });
        view.rerender(h(MappingListEntry, { element: context.element }));
      };

      await submit(url);
      expect((await screen.findByRole('alert')).textContent).toBe(message);
      expect(screen.getByRole('alert').closest('.has-error').contains(field())).toBe(true);
      expect(field().value).toBe(url);
      expect(await xmlOf(context)).toBe(before);
      // What the model rejects is an error of the entry: findings and the marker of the element read it there.
      const isRejected = url.includes(' ');
      expect(context.errors.map(({ operation }) => operation)).toEqual(isRejected ? [ 'update' ] : []);
      expect(serviceState.current.panelErrors?.['fhir-mapping']).toBe(isRejected ? message : undefined);

      await submit('https://example.invalid/two');
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(mappingsOf(context)[0].extensions).toHaveLength(2);
      expect(serviceState.current.panelErrors?.['fhir-mapping']).toBeUndefined();
      observer.disconnect();
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts).not.toContain(null);
    });

    it('shows at the field why a profile is refused, and keeps the stored one', async () => {
      const profile = 'https://example.invalid/fhir/StructureDefinition/one';
      const { context } = await renderWithMapping({ profile });
      const before = await xmlOf(context);
      openEditor();
      const field = () => screen.getByLabelText('Profile (canonical URL)');

      edit('Profile (canonical URL)', 'not a url');
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('The profile URL "not a url" must not contain spaces.');
      expect(alert.closest('.has-error').contains(field())).toBe(true);
      expect(field().value).toBe(profile);
      expect(await xmlOf(context)).toBe(before);

      edit('Profile (canonical URL)', `${profile}-2`);
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(mappingsOf(context)[0].profile).toBe(`${profile}-2`);
    });

    it('shows a stored profile with a space, and edits the mapping', async () => {
      const context = createContext();
      await importElement(context, conceptMapXml(`<target id="fm-map-1"><code value="Observation" /><equivalence value="relatedto" />
        <product><property value="Observation.meta.profile" /><value value="not a url" /></product></target>`));
      render(h(MappingListEntry, { element: context.element }));
      openEditor();
      expect(screen.getByLabelText('Profile (canonical URL)').value).toBe('not a url');

      edit('Label', 'Changed');
      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'output' } });
      expect(mappingsOf(context)[0]).toMatchObject({ profile: 'not a url', label: 'Changed', role: 'output' });
      edit('Profile (canonical URL)', 'https://example.invalid/fhir/StructureDefinition/one');
      expect(mappingsOf(context)[0].profile).toBe('https://example.invalid/fhir/StructureDefinition/one');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows the reason for another refused edit below the mappings again', async () => {
      const { context } = await renderWithMapping({
        resourceType: undefined, profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign'
      });
      openEditor('synthetic-vital-sign');
      fireEvent.input(screen.getByLabelText('Extension URL'), { target: { value: 'not a url' } });
      fireEvent.submit(screen.getByLabelText('Extension URL').form);
      expect((await screen.findByRole('alert')).closest('.fm-field')).not.toBeNull();
      edit('Profile (canonical URL)', '');
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('A mapping needs a resourceType or a profile.'));
      expect(screen.getByRole('alert').closest('.fm-field')).toBeNull();
      expect(context.errors).toHaveLength(2);
    });

    it('removes a mapping, cleans up the container and restores it on undo', async () => {
      const { context, view } = await renderWithMapping();
      const before = await xmlOf(context);

      fireEvent.click(screen.getByRole('button', { name: 'Remove mapping Observation' }));
      expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(0);
      const removed = await xmlOf(context);
      expect(removed).not.toContain('extensionElements');
      expect(removed).not.toContain('ConceptMap');

      context.commandStack.undo();
      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(1));
      expect(await xmlOf(context)).toBe(before);
    });

    it('adds FHIR extensions from the catalog and by URL, rejects duplicates and removes them', async () => {
      const { context, view } = await renderWithMapping();
      openEditor();

      fireEvent.click(screen.getByRole('button', { name: '+ Add extension from catalog' }));
      await waitFor(() => expect(options().length).toBe(2));
      expect(screen.getByLabelText('Search FHIR extensions')).toBe(searchInput());
      expect(context.catalog.search).toHaveBeenLastCalledWith(
        { fhirVersions: [ '4.0.1' ], kinds: [ 'extension' ], limit: 50 }, expect.anything()
      );
      expect(screen.queryByLabelText('Group by')).toBeNull();
      fireEvent.click(options()[0]);

      const backport = {
        url: 'https://example.invalid/fhir/5.0/StructureDefinition/extension-Synthetic.backport',
        label: 'Synthetic R5 backport extension',
        packageName: 'synthetic.example.ig',
        packageVersion: '0.1.0'
      };
      expect(mappingsOf(context)[0].extensions).toEqual([ backport ]);
      await waitFor(() => expect(searchInput()).toBeNull());

      const manual = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-Synthetic.manual';
      fireEvent.input(screen.getByLabelText('Extension URL'), { target: { value: manual } });
      fireEvent.click(screen.getByRole('button', { name: 'Add extension' }));
      expect(mappingsOf(context)[0].extensions).toEqual([ backport, { url: manual } ]);
      await waitFor(() => expect(screen.getByLabelText('Extension URL').value).toBe(''));

      fireEvent.input(screen.getByLabelText('Extension URL'), { target: { value: manual } });
      fireEvent.click(screen.getByRole('button', { name: 'Add extension' }));
      expect((await screen.findByRole('alert')).textContent).toBe('This extension is already part of the mapping.');
      expect(mappingsOf(context)[0].extensions).toHaveLength(2);

      fireEvent.click(screen.getByRole('button', { name: 'Remove extension Synthetic R5 backport extension' }));
      expect(mappingsOf(context)[0].extensions).toEqual([ { url: manual } ]);
      await waitFor(() => expect(view.container.querySelectorAll('.fm-row--extension')).toHaveLength(1));

      context.commandStack.undo();
      expect(mappingsOf(context)[0].extensions).toEqual([ backport, { url: manual } ]);
    });

    it('attaches an extension chosen in the main search to the open mapping', async () => {
      const { context } = await renderWithMapping();
      addMapping(context.element, { resourceType: 'Task' }, context.ctx);
      cleanup();
      render(h(MappingListEntry, { element: context.element }));

      await openSearch();
      fireEvent.click(options().find(option => option.textContent.includes('SyntheticPriority')));
      expect((await screen.findByRole('alert')).textContent).toContain('An extension belongs to a mapping.');
      expect(mappingsOf(context).flatMap(mapping => mapping.extensions)).toEqual([]);

      fireEvent.click(screen.getByRole('button', { name: 'Edit mapping Task' }));
      fireEvent.click(options().find(option => option.textContent.includes('SyntheticPriority')));
      expect(mappingsOf(context)[1].extensions).toMatchObject([
        { url: 'https://example.invalid/fhir/StructureDefinition/synthetic-priority' }
      ]);
      expect(mappingsOf(context)[0].extensions).toEqual([]);
    });

    it('keeps the keyboard focus in the panel when a control removes itself', async () => {
      const { context } = await renderWithMapping({
        extensions: [ { url: 'https://example.invalid/fhir/StructureDefinition/one' }, { url: 'https://example.invalid/fhir/StructureDefinition/two' } ],
        elements: [ { path: 'Observation.status', value: 'final' } ]
      });
      addMapping(context.element, { resourceType: 'Task' }, context.ctx);
      cleanup();
      render(h(MappingListEntry, { element: context.element }));
      openEditor();
      const focused = () => document.activeElement;
      const button = (name) => screen.getByRole('button', { name });

      // extension search: Escape, the Close button and a selection
      const addExtension = () => button('+ Add extension from catalog');
      fireEvent.click(addExtension());
      await waitFor(() => expect(options().length).toBe(2));
      expect(focused()).toBe(searchInput());
      fireEvent.keyDown(searchInput(), { key: 'Escape' });
      await waitFor(() => expect(focused()).toBe(addExtension()));

      fireEvent.click(addExtension());
      await waitFor(() => expect(options().length).toBe(2));
      button('Close').focus();
      fireEvent.click(button('Close'));
      await waitFor(() => expect(focused()).toBe(addExtension()));

      fireEvent.click(addExtension());
      await waitFor(() => expect(options().length).toBe(2));
      fireEvent.keyDown(searchInput(), { key: 'ArrowDown' });
      fireEvent.keyDown(searchInput(), { key: 'Enter' });
      await waitFor(() => expect(mappingsOf(context)[0].extensions).toHaveLength(3));
      await waitFor(() => expect(focused()).toBe(addExtension()));

      // remove buttons: on to the next row, then to the last, then to the add control
      const removeExtensions = () => screen.getAllByRole('button', { name: /^Remove extension / });
      removeExtensions()[0].focus();
      fireEvent.click(removeExtensions()[0]);
      await waitFor(() => expect(removeExtensions()).toHaveLength(2));
      await waitFor(() => expect(focused()).toBe(removeExtensions()[0]));
      removeExtensions()[1].focus();
      fireEvent.click(removeExtensions()[1]);
      await waitFor(() => expect(focused()).toBe(removeExtensions()[0]));
      fireEvent.click(removeExtensions()[0]);
      await waitFor(() => expect(focused()).toBe(addExtension()));

      const removeElement = button('Remove element mapping Observation.status');
      removeElement.focus();
      fireEvent.click(removeElement);
      await waitFor(() => expect(focused()).toBe(button('+ Add element mapping')));

      // the element form
      fireEvent.click(button('+ Add element mapping'));
      button('Cancel').focus();
      fireEvent.click(button('Cancel'));
      await waitFor(() => expect(focused()).toBe(button('+ Add element mapping')));

      // mappings
      const removeFirst = button('Remove mapping Observation');
      removeFirst.focus();
      fireEvent.click(removeFirst);
      await waitFor(() => expect(focused()).toBe(button('Remove mapping Task')));
      fireEvent.click(button('Remove mapping Task'));
      await waitFor(() => expect(focused()).toBe(button('+ Add mapping')));
      expect(focused()).not.toBe(document.body);
    });

    /** Stored mapping with a role, as another tool can have written it. */
    const mappingWithRole = (code) => conceptMapXml(`
      <target id="fm-map-1">
        <extension url="http://hl7.org/fhir/5.0/StructureDefinition/extension-ConceptMap.group.element.target.property">
          <extension url="code"><valueCode value="role" /></extension>
          <extension url="value"><valueCoding>
            <system value="http://hl7.org/fhir/operation-parameter-use" /><code value="${code}" />
          </valueCoding></extension>
        </extension>
        <code value="Observation" />
        <equivalence value="relatedto" />
      </target>`);
    const roleValues = () => [ ...screen.getByLabelText('Role').options ].map(option => option.value);

    it('offers the known roles and keeps an unknown one until it is changed', async () => {
      const context = createContext();
      await importElement(context, mappingWithRole('writes'));
      render(h(MappingListEntry, { element: context.element }));
      openEditor();
      const role = screen.getByLabelText('Role');
      expect(roleValues()).toEqual([ '', ...MAPPING_ROLES, 'writes' ]);
      expect(role.value).toBe('writes');
      expect(role.selectedOptions[0].textContent).toBe('writes (unknown role)');

      // It does not stand in the way of another edit.
      edit('Label', 'Synthetic');
      expect(mappingsOf(context)[0]).toMatchObject({ label: 'Synthetic', role: 'writes' });
      expect(context.errors).toEqual([]);

      fireEvent.change(role, { target: { value: 'output' } });
      expect(mappingsOf(context)[0].role).toBe('output');
      await waitFor(() => expect(roleValues()).toEqual([ '', ...MAPPING_ROLES ]));
      fireEvent.change(role, { target: { value: '' } });
      expect(mappingsOf(context)[0].role).toBeUndefined();
    });

    it.each([ [ 'dataObjectReference', 'bpmn:DataObjectReference' ], [ 'exclusiveGateway', 'bpmn:ExclusiveGateway' ] ])(
      'asks for no role at a %s, but lets the user clear a stored one', async (name, type) => {
        const context = createContext();
        await importElement(context, conceptMapXml('<target id="fm-map-1"><code value="Observation" /></target>', type), name, type);
        render(h(MappingListEntry, { element: context.element }));
        openEditor();
        expect(screen.getByLabelText('Label')).not.toBeNull();
        expect(screen.queryByLabelText('Role')).toBeNull();
        cleanup();

        await importElement(context, mappingWithRole('in'), name, type);
        render(h(MappingListEntry, { element: context.element }));
        openEditor();
        const role = screen.getByLabelText('Role');
        expect(roleValues()).toEqual([ '', 'input' ]);
        expect(role.value).toBe('input');
        role.focus();
        fireEvent.change(role, { target: { value: '' } });
        expect(mappingsOf(context)[0].role).toBeUndefined();
        await waitFor(() => expect(screen.queryByLabelText('Role')).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Profile (canonical URL)')));
      }
    );

    it('stays open and keeps the focus while the mapping behind it is replaced', async () => {
      const { context, view } = await renderWithMapping();
      addMapping(context.element, { resourceType: 'Task', fhirVersion: '4.0.1' }, context.ctx);
      const [ first ] = mappingsOf(context);
      openEditor();
      const input = screen.getByLabelText('Label');
      const details = view.container.querySelector('.fm-details');
      input.focus();

      for (const label of [ 'First', 'Second' ]) {
        fireEvent.input(input, { target: { value: label } });
        fireEvent.keyDown(input, { key: 'Enter' });
        await waitFor(() => expect(view.container.querySelector('.fm-mapping__label').textContent).toBe(label));
        expect(mappingsOf(context)[0]).not.toBe(first);
        expect(screen.getByRole('button', { name: 'Close mapping Observation' })).not.toBeNull();
      }
      await act(() => context.commandStack.undo());
      expect(input.value).toBe('First');

      expect(view.container.querySelector('.fm-details')).toBe(details);
      expect(document.activeElement).toBe(input);
      expect(mappingsOf(context).map(({ id }) => id)).toEqual([ 'fm-map-1', 'fm-map-2' ]);
    });

    const suggestions = (label) => [ ...screen.getByLabelText(label).list.options ].map(option => option.value);
    const enter = (label, value) => act(() => { fireEvent.input(screen.getByLabelText(label), { target: { value } }); });
    const pick = (label, value) => act(() => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); });
    const submitElement = () => act(() => { fireEvent.click(screen.getByRole('button', { name: 'Add element mapping' })); });

    /** The form for an element statement, with what the core packages say. */
    async function openElementForm({ data, name, catalog = createFixtureCatalog() } = {}) {
      const { context, view } = await renderWithMapping(data, { catalog });
      openEditor(name);
      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      await waitFor(() => expect(suggestions('Element path')).not.toEqual([]));
      return { context, view, catalog };
    }

    it('suggests the paths of the core package of the mapping', async () => {
      await openElementForm();
      expect(suggestions('Element path')).toContain('Observation.effective');
      expect(suggestions('Element path').filter(path => path.includes('['))).toEqual([]);
      expect(screen.getByLabelText('Element path').value).toBe('Observation.code');
      // The proposal does not come back over what the user does.
      await enter('Element path', '');
      expect(screen.getByLabelText('Element path').value).toBe('');
      await submitElement();
      expect(screen.getByRole('alert').textContent).toBe('Enter a FHIR element path, for example Observation.code.');
      cleanup();

      // A type without `code`: no wrong path is proposed.
      await openElementForm({ data: { resourceType: 'Patient', label: 'Patient' }, name: 'Patient' });
      expect(screen.getByLabelText('Element path').value).toBe('');
      expect(screen.getByLabelText('Element path').placeholder).toMatch(/^Patient\./);
    });

    it('marks a path the resource type does not have, and stores it all the same', async () => {
      const paths = [ 'Observation.nonexistent', 'Patient.name', 'status', 'Observation.component.referenceRange', 'Observation.subject.resolve().name' ];
      const { context, view } = await openElementForm({ data: { elements: paths.map(path => ({ path, value: 'x' })) } });
      await enter('Element path', 'Observation.statsu');
      await enter('Value', 'final');
      await submitElement();

      expect(mappingsOf(context)[0].elements.at(-1)).toEqual({ path: 'Observation.statsu', value: 'final' });
      const marked = () => [ ...view.container.querySelectorAll('.fm-row--warning') ]
        .map(row => [ row.querySelector('.fm-code').textContent, row.querySelector('[role="note"]').textContent ]);
      const text = '⚠ This path names no element of Observation.';
      await waitFor(() => expect(marked()).toEqual([
        [ 'Observation.nonexistent', text ], [ 'Patient.name', text ], [ 'Observation.statsu', text ]
      ]));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('asks for the value type only where the element leaves it open', async () => {
      const { context } = await openElementForm();
      // One type: there is nothing to ask, also in a data type.
      for (const path of [ 'Observation.code', 'Observation.status', 'Observation.code.coding.code' ]) {
        await enter('Element path', path);
        expect(screen.queryByLabelText('Value type'), path).toBeNull();
      }

      // Several types: a choice of those, however the path is written.
      for (const path of [ 'Observation.value', 'Observation.value[x]' ]) {
        await enter('Element path', path);
        const type = screen.getByLabelText('Value type');
        expect(type.tagName).toBe('SELECT');
        expect([ ...type.options ].map(option => option.value)).toEqual(expect.arrayContaining([ '', 'Quantity', 'string' ]));
        expect(type.value).toBe('');
      }

      // Nobody knows the path: a text, with the types of the resource as suggestions.
      await enter('Element path', 'Observation.unheardOf');
      expect(screen.getByLabelText('Value type').tagName).toBe('INPUT');
      expect(suggestions('Value type')).toEqual(expect.arrayContaining([ 'CodeableConcept', 'Quantity' ]));

      await enter('Element path', 'Observation.value[x]');
      await pick('Value type', 'string');
      await enter('Value', 'a|b');
      await submitElement();
      expect(mappingsOf(context)[0].elements).toEqual([ { path: 'Observation.value', value: 'a|b', valueType: 'string' } ]);
    });

    it('does not keep a value type the element does not have', async () => {
      const { context } = await openElementForm();
      await enter('Element path', 'Observation.value');
      await pick('Value type', 'Quantity');
      await enter('Element path', 'Observation.effective');
      expect(screen.getByLabelText('Value type').value).toBe('');
      await enter('Value', '2020-01-01');
      await submitElement();
      expect(mappingsOf(context)[0].elements.at(-1)).toEqual({ path: 'Observation.effective', value: '2020-01-01' });

      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      await enter('Element path', 'Observation.unheardOf');
      await enter('Value type', 'Quantity');
      await enter('Element path', 'Observation.status');
      await enter('Value', 'final');
      await submitElement();
      expect(mappingsOf(context)[0].elements.at(-1)).toEqual({ path: 'Observation.status', value: 'final' });
    });

    it('enters and shows a coded value as system|code', async () => {
      const { context, view } = await openElementForm();
      const lastRow = () => [ ...view.container.querySelectorAll('.fm-row--element .fm-row__content') ].at(-1).textContent;
      expect(screen.getByLabelText('Value').placeholder).toBe('system|code');
      await enter('Value', 'https://example.invalid/cs|1.0|');
      await submitElement();
      expect(screen.getByRole('alert').textContent).toBe('Enter a value.');
      await enter('Value', 'https://example.invalid/cs|1.0|SYN-001');
      await submitElement();
      expect(mappingsOf(context)[0].elements).toEqual([
        { path: 'Observation.code', system: 'https://example.invalid/cs|1.0', value: 'SYN-001' }
      ]);
      expect(lastRow()).toBe('Observation.code= https://example.invalid/cs|1.0|SYN-001');

      // The type can be part of the path.
      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      await enter('Element path', 'Observation.value.ofType(CodeableConcept)');
      expect(screen.getByLabelText('Value type').value).toBe('CodeableConcept');
      await enter('Value', 'https://example.invalid/cs|SYN-002');
      await submitElement();
      expect(mappingsOf(context)[0].elements.at(-1)).toEqual({
        path: 'Observation.value', valueType: 'CodeableConcept', system: 'https://example.invalid/cs', value: 'SYN-002'
      });
      expect(lastRow()).toBe('Observation.value= https://example.invalid/cs|SYN-002 CodeableConcept');
    });

    it('takes the value of a CodeableReference as system|code too', async () => {
      const { context } = await openElementForm({
        data: { resourceType: 'ServiceRequest', fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core', packageVersion: '5.0.0', label: 'ServiceRequest' },
        name: 'ServiceRequest',
        catalog: createFixtureCatalog({ config: { fhirVersion: '5.0.0' } })
      });
      expect(screen.getByLabelText('Element path').value).toBe('ServiceRequest.code');
      expect(screen.getByLabelText('Value').placeholder).toBe('system|code');
      await enter('Value', 'https://example.invalid/cs|SYN-001');
      await submitElement();
      expect(mappingsOf(context)[0].elements).toEqual([
        { path: 'ServiceRequest.code', system: 'https://example.invalid/cs', value: 'SYN-001' }
      ]);
    });

    it.each([
      [ 'Observation.value', 'Value type', 'SELECT' ],
      [ 'Observation.status', 'Value', 'INPUT' ]
    ])('keeps the focus when a package says what type %s has', async (path, label, tagName) => {
      const catalog = createFixtureCatalog();
      const { fhirVersion, packageName } = { fhirVersion: '5.0.0', packageName: 'hl7.fhir.r5.core' };
      await renderWithMapping({ fhirVersion, packageName, packageVersion: fhirVersion }, { catalog });
      openEditor();
      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      await enter('Element path', path);
      screen.getByLabelText('Value type').focus();
      await enter('Value type', 'Codeable');
      expect(document.activeElement.tagName).toBe('INPUT');

      await act(() => catalog.loadPackage({ name: packageName }));
      await waitFor(() => expect(screen.queryByLabelText('Value type')?.tagName).not.toBe('INPUT'));
      expect(document.activeElement).toBe(screen.getByLabelText(label));
      expect(document.activeElement.tagName).toBe(tagName);
    });

    it('adds and removes rows of a mapping with rows that cannot be added', async () => {
      const { context, view } = await openElementForm({ data: { elements: [ { path: 'Observation.status', value: 'final' } ] } });
      // As another tool may have written it: two rows with an index, which FHIR does not allow in a path.
      const [ conceptMap ] = context.element.businessObject.extensionElements.values;
      const target = conceptMap.$children.find(({ $type }) => $type.endsWith(':group')).$children.at(-1).$children.at(-1);
      const [ row ] = target.$children.slice(-1);
      for (const path of [ 'Observation.component[0].code', 'Observation.component[1].code' ]) {
        const copy = context.moddle.createAny(row.$type, 'http://hl7.org/fhir', {});
        copy.$children = [ [ 'property', path ], [ 'value', 'x' ] ]
          .map(([ name, value ]) => context.moddle.createAny(`fhir:${name}`, 'http://hl7.org/fhir', { value }));
        target.$children.push(copy);
      }
      view.rerender(h(MappingListEntry, { element: context.element }));
      const paths = () => mappingsOf(context)[0].elements.map(({ path }) => path);
      await enter('Element path', 'Observation.code');
      await enter('Value', 'https://example.invalid/cs|SYN-001');
      await submitElement();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(paths()).toHaveLength(4);
      for (const path of [ 'Observation.component[0].code', 'Observation.status', 'Observation.component[1].code' ]) {
        await act(() => { fireEvent.click(screen.getByRole('button', { name: `Remove element mapping ${path}` })); });
      }
      expect(paths()).toEqual([ 'Observation.code' ]);
    });

    it('says why a path or a type cannot be stored', async () => {
      const { context } = await openElementForm();
      const before = await xmlOf(context);
      await enter('Value', 'SYN-001');
      await enter('Element path', 'Observation. code');
      await submitElement();
      expect(screen.getByRole('alert').textContent).toBe('The element path "Observation. code" must not contain spaces, square brackets, "%", or ":" other than before a slice name.');
      await enter('Element path', '[x]');
      await submitElement();
      expect(screen.getByRole('alert').textContent).toBe('An element mapping needs a "path".');
      await enter('Element path', 'Observation.unheardOf');
      await enter('Value type', 'no type');
      await submitElement();
      expect(screen.getByRole('alert').textContent).toBe('"no type" is not the name of a FHIR data type.');
      expect(await xmlOf(context)).toBe(before);
    });

    it('asks a catalog once per change, and never for another FHIR version', async () => {
      const catalog = createFixtureCatalog();
      const getTypeFacts = vi.spyOn(catalog, 'getTypeFacts');
      const getReleaseFacts = vi.spyOn(catalog, 'getReleaseFacts');
      const { context } = await renderWithMapping({ fhirVersion: '9.9.9' }, { catalog });
      openEditor();
      await waitFor(() => expect(getReleaseFacts).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      await enter('Element path', 'Observation.status');
      expect(screen.getByLabelText('Value type').tagName).toBe('INPUT'); // the catalog holds no package of this version
      expect([ getTypeFacts, getReleaseFacts ].map(spy => spy.mock.calls.length)).toEqual([ 1, 1 ]);
      expect(getReleaseFacts.mock.calls[0][0]).toBe('9.9.9');
      expect(catalog.fhirVersions).toEqual([ '4.0.1' ]);
      expect(context.errors).toEqual([]);

      await act(() => catalog.loadPackage({ name: 'hl7.fhir.r5.core' }));
      await waitFor(() => expect(getReleaseFacts).toHaveBeenCalledTimes(2));
    });

    it('suggests what another loaded package says about a type of its own', async () => {
      const vet = createFhirPackageIndex({ name: 'example.vet', version: '1.0.0', fhirVersions: [ '4.0.1' ] }, [
        typeDefinition('VetVisit', [ { path: 'code', type: [ { code: 'CodeableConcept' } ] }, { path: 'note', type: [ { code: 'Annotation' } ] } ]),
        typeDefinition('VetRitual', [ { path: 'steps', type: [ { code: 'string' } ] } ])
      ]);
      for (const [ type, value, paths, valueTypes ] of [
        [ 'VetVisit', 'VetVisit.code', [ 'VetVisit.code', 'VetVisit.note' ], [ 'Annotation', 'CodeableConcept' ] ],
        [ 'VetRitual', '', [ 'VetRitual.steps' ], [ 'string' ] ]
      ]) {
        const catalog = createFixtureCatalog({ config: { packages: [ 'example.vet@1.0.0' ] }, indexes: [ vet ] });
        await renderWithMapping({ resourceType: type, packageName: 'example.vet', packageVersion: '1.0.0' }, { catalog });
        openEditor(type);
        await act(() => catalog.getTypeFacts(type));
        fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
        await waitFor(() => expect(suggestions('Element path')).toEqual(paths));
        expect(screen.getByLabelText('Element path').value).toBe(value);
        // The data types come from the core package.
        await enter('Element path', type === 'VetVisit' ? 'VetVisit.note.author' : 'VetRitual.unheardOf');
        if (type === 'VetVisit') {
          expect([ ...screen.getByLabelText('Value type').options ].map(option => option.value)).toEqual([ '', 'Reference', 'string' ]);
          await enter('Element path', 'VetVisit.unheardOf');
        }
        expect(suggestions('Value type')).toEqual(valueTypes);
        cleanup();
      }
    });

    it.each([
      [ 'ready', undefined ],
      [ 'idle', () => ({ status: 'idle', versions: [], packages: [] }) ],
      [ 'failed', () => ({ status: 'failed', versions: [], packages: [] }) ]
    ])('shows and edits a mapping to a type that is in no loaded package (%s)', async (_, getLoadState) => {
      const catalog = createStubCatalog();
      if (getLoadState) Object.assign(catalog, { getLoadState, listPackages: () => [] });
      const { context } = await renderWithMapping({
        resourceType: 'SyntheticFutureThing', label: 'Synthetic', fhirVersion: '9.9.9',
        packageName: 'example.not.loaded', packageVersion: '1.0.0'
      }, { catalog });
      const before = await xmlOf(context);
      openEditor('SyntheticFutureThing');
      expect(screen.getByText('9.9.9', { selector: 'dd' })).not.toBeNull();
      expect(screen.getByText('(not loaded)').parentElement.textContent).toBe('example.not.loaded@1.0.0 (not loaded)');
      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      // Nobody says whether the type has a code.
      expect(screen.getByLabelText('Element path').value).toBe('');

      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'output' } });
      expect(mappingsOf(context)[0].role).toBe('output');
      context.commandStack.undo();
      expect(await xmlOf(context)).toBe(before);
      expect(context.errors).toEqual([]);
    });

    // FHIR-14: the diagram is the record; the list says what the catalog cannot resolve.
    it('marks a mapping whose package or FHIR version is not loaded in the list, in words', async () => {
      const context = createContext({ catalog: createFixtureCatalog() });
      addMapping(context.element, [
        { resourceType: 'Observation', fhirVersion: '4.0.1', packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1' },
        { resourceType: 'Observation', fhirVersion: '4.0.1', packageName: 'Example.Not.Loaded', packageVersion: '1.0.0', label: 'Unloaded package' },
        { resourceType: 'SyntheticFutureThing', fhirVersion: '9.9.9', label: 'Unloaded version' },
        { resourceType: 'Observation', fhirVersion: '4.0.1', label: 'No package named' },
        { resourceType: 'Patient' }
      ], context.ctx);
      const view = render(h(MappingListEntry, { element: context.element }));
      const marks = () => [ ...view.container.querySelectorAll('.fm-mapping') ]
        .map(row => row.querySelector('.fm-mapping__unresolved')?.textContent ?? null);

      expect(marks()).toEqual([ null, 'Package not loaded', 'FHIR version not loaded', null, null ]);
      const [ byPackage, byVersion ] = view.container.querySelectorAll('.fm-mapping__unresolved');
      expect(byPackage.title).toBe('The package Example.Not.Loaded@1.0.0 is not loaded. The mapping stays as it is and can be edited.');
      expect(byVersion.title).toBe('No package for FHIR 9.9.9 is loaded. The mapping stays as it is and can be edited.');
      // Text, not colour alone, and nothing that hides it from a screen reader.
      expect(byPackage.getAttribute('aria-hidden')).toBeNull();
      expect(byPackage.getAttribute('role')).toBeNull();

      // Still editable, and the editor names the same part.
      fireEvent.click(screen.getByRole('button', { name: 'Edit mapping SyntheticFutureThing (9.9.9)' }));
      expect(screen.getByText('(not loaded)').parentElement.textContent).toBe('9.9.9 (not loaded)');
      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'output' } });
      expect(mappingsOf(context)[2].role).toBe('output');
      expect(marks()).toEqual([ null, 'Package not loaded', 'FHIR version not loaded', null, null ]);
    });

    it('marks nothing while packages load, and the package once loading is over', async () => {
      const catalog = createStubCatalog({ packages: [] });
      const listeners = new Set();
      let state = { status: 'loading', versions: [], packages: [] };
      Object.assign(catalog, {
        getLoadState: () => state,
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); }
      });
      const { view } = await renderWithMapping({ packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1' }, { catalog });
      expect(view.container.querySelector('.fm-mapping__unresolved')).toBeNull();

      state = { status: 'failed', versions: [], packages: [] };
      await act(async () => { listeners.forEach(listener => listener()); });
      expect(view.container.querySelector('.fm-mapping__unresolved').textContent).toBe('Package not loaded');
    });

    it('marks nothing without a catalog: nobody knows what is loaded', () => {
      const context = createContext();
      addMapping(context.element, { resourceType: 'Observation', packageName: 'example.not.loaded' }, context.ctx);
      delete serviceState.current.fhirMappingServices;
      const view = render(h(MappingListEntry, { element: context.element }));
      expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(1);
      expect(view.container.querySelector('.fm-mapping__unresolved')).toBeNull();
    });

    it('hides the extension search when the configuration loads no extensions', async () => {
      await renderWithMapping({}, { config: createMappingConfig() });
      openEditor();
      expect(screen.queryByRole('button', { name: '+ Add extension from catalog' })).toBeNull();
      expect(screen.getByLabelText('Extension URL')).not.toBeNull();
    });

    it('adds and removes element mappings with a fixed value', async () => {
      const { context, view } = await renderWithMapping();
      openEditor();

      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      // Without terminology annotations only a fixed value can be bound.
      expect(screen.getByLabelText('Bound to').value).toBe('value');
      expect(screen.getByRole('option', { name: 'Terminology annotation' }).disabled).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'Add element mapping' }));
      expect((await screen.findByRole('alert')).textContent).toBe('Enter a FHIR element path, for example Type.element.');

      fireEvent.input(screen.getByLabelText('Element path'), { target: { value: 'Observation.status' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add element mapping' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Enter a value.'));

      fireEvent.input(screen.getByLabelText('Value'), { target: { value: 'final' } });
      fireEvent.input(screen.getByLabelText('Value type'), { target: { value: 'code' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add element mapping' }));

      expect(mappingsOf(context)[0].elements).toEqual([ { path: 'Observation.status', value: 'final', valueType: 'code' } ]);
      await waitFor(() => expect(view.container.querySelectorAll('.fm-row--element')).toHaveLength(1));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(view.container.querySelector('.fm-row--element').textContent).toContain('Observation.status');

      fireEvent.click(screen.getByRole('button', { name: 'Remove element mapping Observation.status' }));
      expect(mappingsOf(context)[0].elements).toEqual([]);
      context.commandStack.undo();
      expect(mappingsOf(context)[0].elements).toHaveLength(1);
    });

    it.each([ [ 'registered', true ], [ 'not registered', false ] ])(
      'binds a terminology annotation to a path when the mt: descriptor is %s',
      async (_, withTerminology) => {
        const context = createContext({ withTerminology });
        const bo = await importElement(context, `
          <mt:annotations>
            <mt:annotation id="mt-ann-1" text="Synthetic vital sign">
              <mt:coding system="https://example.invalid/cs" code="SYN-001" display="Synthetic vital sign" />
            </mt:annotation>
            <mt:annotation id="mt-ann-2" text="Synthetic second" />
          </mt:annotations>
          ${conceptMapXml('<target id="fm-map-1"><code value="Observation" /><equivalence value="relatedto" /></target>')}`);
        const foreign = bo.extensionElements.values[0];
        const view = render(h(MappingListEntry, { element: context.element }));
        openEditor();

        fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
        expect(screen.getByLabelText('Bound to').value).toBe('annotation');
        fireEvent.input(screen.getByLabelText('Element path'), { target: { value: 'Observation.code' } });
        const select = screen.getByLabelText('Terminology annotation');
        expect([ ...select.options ].map(option => option.textContent.trim()))
          .toEqual([ 'mt-ann-1 – Synthetic vital sign', 'mt-ann-2 – Synthetic second' ]);
        fireEvent.change(select, { target: { value: 'mt-ann-2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add element mapping' }));

        expect(mappingsOf(context)[0].elements).toEqual([ { path: 'Observation.code', annotationRef: 'mt-ann-2' } ]);
        await waitFor(() => expect(view.container.querySelector('.fm-row--element').textContent).toContain('Synthetic second'));
        expect(view.container.querySelector('.fm-warning')).toBeNull();
        // The foreign extension element is the same object, untouched.
        expect(bo.extensionElements.values[0]).toBe(foreign);
        const xml = await xmlOf(context);
        expect(xml).toContain('<mt:annotation id="mt-ann-1" text="Synthetic vital sign">');
        expect(xml).toMatch(/<property value="Observation\.code" \/>\s*<value>\s*<extension url="http:\/\/hl7\.org\/fhir\/StructureDefinition\/elementSource">\s*<valueUri value="#mt-ann-2" \/>/);
      }
    );

    it('warns about an annotationRef that does not resolve', async () => {
      const context = createContext({ withTerminology: true });
      const boundTo = (path, id) => `<product><property value="${path}" /><value>
        <extension url="http://hl7.org/fhir/StructureDefinition/elementSource"><valueUri value="#${id}" /></extension>
      </value></product>`;
      await importElement(context, `
        <mt:annotations><mt:annotation id="mt-ann-1" text="Synthetic" /></mt:annotations>
        ${conceptMapXml(`<target id="fm-map-1">
          <code value="Observation" />
          <equivalence value="relatedto" />
          ${boundTo('Observation.code', 'mt-ann-1')}
          ${boundTo('Observation.category', 'mt-missing')}
        </target>`)}`);
      const view = render(h(MappingListEntry, { element: context.element }));

      expect(screen.getByRole('img', {
        name: 'Warning: an element mapping refers to a missing terminology annotation'
      })).not.toBeNull();
      expect(view.container.querySelector('.fm-mapping__counts').textContent).toBe('2 element mapping(s)');

      openEditor();
      const rows = view.container.querySelectorAll('.fm-row--element');
      expect(rows[0].classList.contains('fm-row--warning')).toBe(false);
      expect(rows[1].classList.contains('fm-row--warning')).toBe(true);
      expect(screen.getByRole('note').textContent).toContain('Annotation "mt-missing" was not found on this element.');
    });

    it('binds a fixed value although the element has a terminology annotation', async () => {
      const context = createContext({ withTerminology: true });
      await importElement(context, `
        <mt:annotations><mt:annotation id="mt-ann-1" text="Synthetic" /></mt:annotations>
        ${conceptMapXml('<target id="fm-map-1"><code value="Observation" /><equivalence value="relatedto" /></target>')}`);
      render(h(MappingListEntry, { element: context.element }));
      openEditor();
      fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
      expect(screen.getByLabelText('Bound to').value).toBe('annotation');

      fireEvent.change(screen.getByLabelText('Bound to'), { target: { value: 'value' } });
      fireEvent.input(screen.getByLabelText('Element path'), { target: { value: 'Observation.status' } });
      fireEvent.input(await screen.findByLabelText('Value'), { target: { value: 'final' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add element mapping' }));

      const [ statement ] = mappingsOf(context)[0].elements;
      expect(statement).toMatchObject({ path: 'Observation.status', value: 'final' });
      expect(statement.annotationRef).toBeUndefined();
    });

    it('closes an open mapping', async () => {
      await renderWithMapping();
      openEditor();
      expect(screen.getByLabelText('Label')).not.toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Close mapping Observation' }));
      await waitFor(() => expect(screen.queryByLabelText('Label')).toBeNull());
      expect(screen.getByRole('button', { name: 'Edit mapping Observation' }).getAttribute('aria-expanded')).toBe('false');
    });

    it('attaches an extension chosen in the main search to the only mapping, once', async () => {
      const { context } = await renderWithMapping();
      const priority = () => options().find(option => option.textContent.includes('SyntheticPriority'));
      const url = 'https://example.invalid/fhir/StructureDefinition/synthetic-priority';

      await openSearch();
      fireEvent.click(priority());
      expect(mappingsOf(context)[0].extensions).toMatchObject([ { url } ]);
      await waitFor(() => expect(searchInput()).toBeNull());

      await openSearch();
      fireEvent.click(priority());
      expect((await screen.findByRole('alert')).textContent).toBe('This extension is already part of the mapping.');
      expect(mappingsOf(context)[0].extensions).toHaveLength(1);
    });

    it('selects the last and the first result with Ctrl+End and Ctrl+Home', async () => {
      await renderWithMapping();
      await openSearch();
      const selected = () => options().findIndex(option => option.getAttribute('aria-selected') === 'true');
      expect(options().length).toBeGreaterThan(2);

      fireEvent.keyDown(searchInput(), { key: 'End', ctrlKey: true });
      await waitFor(() => expect(selected()).toBe(options().length - 1));
      fireEvent.keyDown(searchInput(), { key: 'Home', ctrlKey: true });
      await waitFor(() => expect(selected()).toBe(0));
    });

    it('closes the editor and the search when another element is selected', async () => {
      const { context, view } = await renderWithMapping();
      openEditor();
      expect(screen.getByLabelText('Label')).not.toBeNull();

      const other = setup();
      view.rerender(h(MappingListEntry, { element: other.element }));
      await waitFor(() => expect(screen.getByText('No FHIR mapping yet.')).not.toBeNull());
      expect(screen.queryByLabelText('Label')).toBeNull();
      expect(getMappings(context.element)).toHaveLength(1);
    });
  });

  describe('FHIR versions and packages', () => {
    const items = (view) => [ ...view.container.querySelectorAll('.fm-packages__item') ]
      .map(item => item.textContent.replace(/\s+/g, ' ').trim());
    const result = (view) => view.container.querySelector('.fm-packages__result').textContent;

    /** A catalog whose load state the test sets. */
    function createStatefulCatalog(state) {
      const catalog = createStubCatalog({ packages: [] });
      const listeners = new Set();
      const complete = ({ status, versions = [], packages = [] }) => ({ status, versions, packages });
      let current = complete(state);
      return Object.assign(catalog, {
        getLoadState: () => current,
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
        retry: vi.fn(async () => current),
        listeners,
        change(next) { current = complete(next); listeners.forEach(listener => listener()); }
      });
    }

    it('shows the active FHIR version and the loaded packages, without a load form for a static catalog', () => {
      const context = createContext();
      const view = render(h(PackagesEntry, { element: context.element }));

      expect([ ...view.container.querySelectorAll('.fm-versions .fm-tag') ].map(node => [ node.tagName, node.textContent ]))
        .toEqual([ [ 'SPAN', 'R4' ] ]);
      expect(items(view)).toEqual([ 'hl7.fhir.r4.core@4.0.1R4', 'synthetic.example.ig@0.1.0R4' ]);
      expect(view.container.querySelector('.fm-load-problem')).toBeNull();
      expect(screen.queryByRole('form')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Load package' })).toBeNull();
    });

    it('shows the licence a loaded package declares, as text', () => {
      const markup = '<img src=x onerror=alert(1)>';
      const catalog = createStubCatalog({ packages: [
        { name: 'synthetic.core', version: '1.0.0', fhirVersion: '4.0.1', entries: 2, license: 'CC0-1.0' },
        { name: 'synthetic.silent.ig', version: '1.0.0', fhirVersion: '4.0.1', entries: 1, license: '' },
        { name: 'synthetic.older.ig', version: '1.0.0', fhirVersion: '4.0.1', entries: 1 },
        { name: 'synthetic.markup.ig', version: '1.0.0', fhirVersion: '4.0.1', entries: 1, license: markup }
      ] });
      const context = createContext({ catalog });
      const view = render(h(PackagesEntry, { element: context.element }));

      expect(items(view)).toEqual([
        'synthetic.core@1.0.0R42 definition(s)licence: CC0-1.0',
        // no declaration is said, because it is not a permission
        'synthetic.silent.ig@1.0.0R41 definition(s)no licence declared',
        // the catalog does not say what the package declares: nothing is claimed
        'synthetic.older.ig@1.0.0R41 definition(s)',
        `synthetic.markup.ig@1.0.0R41 definition(s)licence: ${markup}`
      ]);
      expect(view.container.querySelector('.fm-packages__list img')).toBeNull();
    });

    it('explains a missing catalog', () => {
      const context = createContext();
      delete serviceState.current.fhirMappingServices;
      render(h(PackagesEntry, { element: context.element }));
      expect(screen.getByText('No FHIR catalog is configured; mappings cannot be searched.')).not.toBeNull();
    });

    it('loads a package by name and version and announces it', async () => {
      const catalog = createStubCatalog({ loadable: true });
      const context = createContext({ catalog });
      const changed = [];
      context.eventBus.on('fhirMapping.packages.changed', (event) => changed.push(event.package));
      const view = render(h(PackagesEntry, { element: context.element }));

      expect(screen.getByRole('form', { name: 'Load FHIR package' })).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));
      expect((await screen.findByRole('alert')).textContent).toContain('Enter a package name');
      expect(catalog.loadPackage).not.toHaveBeenCalled();

      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: ' synthetic.second.ig ' } });
      fireEvent.input(screen.getByLabelText('Package version'), { target: { value: '2.0.0' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));

      await waitFor(() => expect(view.container.querySelectorAll('.fm-packages__item')).toHaveLength(3));
      expect(catalog.loadPackage).toHaveBeenCalledWith({ name: 'synthetic.second.ig', version: '2.0.0' });
      expect(changed).toEqual([ { name: 'synthetic.second.ig', version: '2.0.0' } ]);
      expect(result(view)).toBe('Loaded synthetic.second.ig@2.0.0.');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByLabelText('Package name').value).toBe('');
    });

    it('shows why a package could not be loaded', async () => {
      const catalog = createStubCatalog({ loadable: true });
      const failure = new Error('Synthetic registry failure');
      catalog.loadPackage.mockRejectedValue(failure);
      const context = createContext({ catalog });
      render(h(PackagesEntry, { element: context.element }));

      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.missing.ig' } });
      fireEvent.input(screen.getByLabelText('Package version'), { target: { value: '9.9.9' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));

      expect((await screen.findByRole('alert')).textContent)
        .toBe('Could not load synthetic.missing.ig@9.9.9: Synthetic registry failure');
      expect(context.errors).toHaveLength(1);
      expect(context.errors[0]).toMatchObject({ element: context.element, error: failure, operation: 'loadPackage' });
      expect(screen.getByRole('button', { name: 'Load package' }).getAttribute('aria-disabled')).toBeNull();
      expect(screen.getByLabelText('Package name').value).toBe('synthetic.missing.ig');
    });

    it('keeps the focus in the form while a package loads, and loads it once', async () => {
      const catalog = createStubCatalog({ loadable: true });
      const context = createContext({ catalog });
      const view = render(h(PackagesEntry, { element: context.element }));
      const name = screen.getByLabelText('Package name');
      for (const fails of [ false, true ]) {
        let finish;
        catalog.loadPackage.mockReset().mockImplementation(() => new Promise((resolve, reject) => {
          finish = () => (fails ? reject(new Error('Synthetic registry failure')) : resolve({}));
        }));
        fireEvent.input(name, { target: { value: 'synthetic.second.ig' } });
        name.focus();
        fireEvent.submit(view.container.querySelector('form')); // Enter in the field
        const submit = await screen.findByRole('button', { name: 'Loading…' });
        expect([ submit.getAttribute('aria-disabled'), submit.getAttribute('aria-busy') ]).toEqual([ 'true', 'true' ]);
        expect(name.readOnly).toBe(true);
        // A browser takes the focus from a control that gets disabled.
        expect(view.container.querySelectorAll(':disabled')).toHaveLength(0);
        fireEvent.submit(view.container.querySelector('form'));
        expect(catalog.loadPackage).toHaveBeenCalledTimes(1);

        await act(async () => finish());
        await waitFor(() => expect(submit.getAttribute('aria-disabled')).toBeNull());
        expect(name.readOnly).toBe(false);
        expect(document.activeElement).toBe(name);
      }
    });

    it('does not announce an outdated search result when packages arrive', async () => {
      const catalog = createStatefulCatalog({ status: 'loading' });
      const entries = [];
      catalog.search.mockImplementation(async () => ({ entries: [ ...entries ], total: entries.length }));
      const context = createContext({ catalog });
      const view = render(h(MappingListEntry, { element: context.element }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add mapping' }));
      const status = view.container.querySelector('.fm-search__status');
      await waitFor(() => expect(status.textContent).toBe('FHIR packages are still loading…'));

      const announced = [];
      const observer = new MutationObserver(() => announced.push(status.textContent));
      observer.observe(status, { childList: true, characterData: true, subtree: true });
      entries.push({
        name: 'Observation', type: 'Observation', kind: 'resource', fhirVersion: '4.0.1', workflowPattern: null,
        url: 'http://hl7.org/fhir/StructureDefinition/Observation', package: { name: 'hl7.fhir.r4.core', version: '4.0.1' }
      });
      catalog.change({ status: 'ready' });
      await waitFor(() => expect(options()).toHaveLength(1));
      observer.disconnect();
      expect(new Set(announced)).toEqual(new Set([ 'Searching…', '1 result(s)' ]));
    });

    it('loads the newest release without a version and reports what the catalog loaded', async () => {
      const catalog = createStubCatalog({ loadable: true });
      catalog.loadPackage.mockResolvedValueOnce({ name: 'synthetic.second.ig', version: '2.1.0', entries: 7 });
      const context = createContext({ catalog });
      const changed = [];
      context.eventBus.on('fhirMapping.packages.changed', (event) => changed.push(event.package));
      const view = render(h(PackagesEntry, { element: context.element }));

      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.second.ig' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));

      await waitFor(() => expect(result(view)).toBe('Loaded synthetic.second.ig@2.1.0: 7 definition(s).'));
      expect(catalog.loadPackage).toHaveBeenCalledWith({ name: 'synthetic.second.ig', version: 'latest' });
      expect(changed).toEqual([ { name: 'synthetic.second.ig', version: '2.1.0' } ]);

      // A package without definitions of the configured kinds is not a silent success.
      catalog.loadPackage.mockResolvedValueOnce({ name: 'synthetic.empty.ig', version: '1.0.0', entries: 0 });
      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.empty.ig' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));
      await waitFor(() => expect(result(view)).toBe(
        'Loaded synthetic.empty.ig@1.0.0, but it has no definitions of the configured kinds (resource, profile, extension).'
      ));
    });

    it('follows the load state: waiting, loading, failed, loaded', async () => {
      const ig = { name: 'synthetic.missing.ig', version: '9.9.9' };
      const catalog = createStatefulCatalog({ status: 'idle', packages: [ { ...ig, status: 'waiting' } ] });
      const context = createContext({ catalog });
      const view = render(h(PackagesEntry, { element: context.element }));
      const status = () => view.container.querySelector('.fm-packages__status').textContent;

      expect(items(view)).toEqual([ 'synthetic.missing.ig@9.9.9not loaded' ]);
      expect(screen.getByText('The FHIR packages are not loaded yet.')).not.toBeNull();
      const load = screen.getByRole('button', { name: 'Load FHIR packages' });
      catalog.retry.mockImplementationOnce(() => new Promise(() => {}));
      fireEvent.click(load);
      expect(catalog.retry).toHaveBeenCalledTimes(1);

      await act(() => catalog.change({ status: 'loading', packages: [ { ...ig, status: 'loading' } ] }));
      expect(items(view)).toEqual([ 'synthetic.missing.ig@9.9.9loading…' ]);
      expect(status()).toBe('Loading FHIR packages…');
      expect(load.isConnected).toBe(true);
      expect(load.getAttribute('aria-disabled')).toBe('true');
      expect(load.disabled).toBe(false); // it would lose the focus
      cleanup();

      catalog.change({
        status: 'failed',
        packages: [ { ...ig, status: 'failed', error: new Error('Synthetic registry failure') } ]
      });
      const second = render(h(PackagesEntry, { element: context.element }));
      expect(items(second)).toEqual([ 'synthetic.missing.ig@9.9.9failed' ]);
      expect(screen.getByRole('alert').textContent)
        .toBe('Could not load synthetic.missing.ig@9.9.9: Synthetic registry failure');

      // Another failure: the button is available again and keeps the focus.
      const retry = screen.getByRole('button', { name: 'Retry' });
      retry.focus();
      fireEvent.click(retry);
      await waitFor(() => expect(retry.getAttribute('aria-disabled')).toBeNull());
      expect(document.activeElement).toBe(retry);

      catalog.listPackages.mockReturnValue([ { ...ig, fhirVersion: '4.0.1', entries: 3 } ]);
      await act(() => catalog.change({ status: 'ready', packages: [ { ...ig, status: 'loaded' } ] }));
      expect(items(second)).toEqual([ 'synthetic.missing.ig@9.9.9R43 definition(s)' ]);
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('stops listening to the catalog when the panel goes away or the modeler is destroyed', async () => {
      const catalog = createStatefulCatalog({ status: 'loading' });
      const context = createContext({ catalog });
      const view = render(h(PackagesEntry, { element: context.element }));
      await waitFor(() => expect(catalog.listeners.size).toBe(1));
      view.unmount();
      expect(catalog.listeners.size).toBe(0);

      render(h(MappingListEntry, { element: context.element }));
      await waitFor(() => expect(catalog.listeners.size).toBe(1));
      context.eventBus.fire('diagram.destroy');
      expect(catalog.listeners.size).toBe(0);
    });

    it('switches FHIR versions on and off, but not the last one', async () => {
      const catalog = createFixtureCatalog();
      const context = createContext({ catalog });
      const view = render(h(PackagesEntry, { element: context.element }));
      const group = screen.getByRole('group', { name: 'FHIR versions' });
      const version = (name) => [ ...group.querySelectorAll('button') ].find(node => node.textContent === name);
      expect(version('R4').getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(version('R4'));
      expect(catalog.fhirVersions).toEqual([ '4.0.1' ]);

      await act(async () => { fireEvent.click(version('R5')); });
      expect(catalog.fhirVersions).toEqual([ '4.0.1', '5.0.0' ]);
      await waitFor(() => expect(items(view)).toHaveLength(2));
      expect(version('R4').title).toBe('FHIR 4.0.1, the default for new mappings');

      await act(async () => { fireEvent.click(version('R4')); });
      expect(catalog.fhirVersions).toEqual([ '5.0.0' ]);
      await waitFor(() => expect(items(view)[0]).toMatch(/^hl7\.fhir\.r4\.core@4\.0\.1R4\d+ definition\(s\), version not activelicence: CC0-1\.0$/));

      const failure = new Error('Synthetic failure');
      vi.spyOn(catalog, 'setFhirVersions').mockRejectedValue(failure);
      fireEvent.click(version('R4B'));
      expect((await screen.findByRole('alert')).textContent).toBe('Could not switch the FHIR version: Synthetic failure');
      expect(context.errors).toMatchObject([ { operation: 'setFhirVersions', error: failure } ]);
    });

    it('reports a package the user loaded with an event of its own, and the state of the catalog as always', async () => {
      const catalog = createStubCatalog({ loadable: true });
      const context = createContext({ catalog });
      const events = [];
      for (const name of [ 'fhirMapping.packages.changed', 'fhirMapping.package.loaded' ]) {
        context.eventBus.on(name, ({ type, fhirVersions, loadState, package: pkg }) => {
          events.push({ type, fhirVersions, status: loadState?.status, package: pkg });
        });
      }
      render(h(PackagesEntry, { element: context.element }));
      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.second.ig' } });
      fireEvent.input(screen.getByLabelText('Package version'), { target: { value: '2.x' } });
      catalog.loadPackage.mockResolvedValueOnce({ name: 'synthetic.second.ig', version: '2.0.0', entries: 1 });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));

      const loaded = { name: 'synthetic.second.ig', version: '2.0.0' };
      await waitFor(() => expect(events).toEqual([
        // `package` is what this event said before; it stays until the next breaking release
        { type: 'fhirMapping.packages.changed', fhirVersions: [ '4.0.1' ], status: 'ready', package: loaded },
        { type: 'fhirMapping.package.loaded', package: loaded }
      ]));
    });

    it('fires nothing after the modeler was destroyed during a load', async () => {
      const catalog = createStubCatalog({ loadable: true });
      const context = createContext({ catalog });
      const changed = vi.fn();
      context.eventBus.on([ 'fhirMapping.packages.changed', 'fhirMapping.package.loaded' ], changed);
      render(h(PackagesEntry, { element: context.element }));
      for (const settle of [ 'resolve', 'reject' ]) {
        let finish;
        catalog.loadPackage.mockImplementationOnce(() => new Promise((resolve, reject) => {
          finish = { resolve, reject }[settle];
        }));
        fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.second.ig' } });
        fireEvent.click(screen.getByRole('button', { name: 'Load package' }));
        await waitFor(() => expect(finish).toBeDefined());
        context.eventBus.fire('diagram.destroy');
        await act(async () => finish(new Error('Synthetic late failure')));
      }
      expect(changed).not.toHaveBeenCalled();
      expect(context.errors).toEqual([]);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('offers only the kinds the catalog holds', async () => {
      const catalog = createStubCatalog();
      catalog.kinds = [ 'resource' ];
      const context = createContext({ catalog });
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();

      expect(screen.queryByRole('group', { name: 'Kind' })).toBeNull();
      expect(catalog.search.mock.calls.at(-1)[0].kinds).toEqual([ 'resource' ]);
    });

    it('says which kinds can be searched when a loaded package has none of them', async () => {
      const catalog = Object.assign(createStubCatalog({ loadable: true }), { kinds: [ 'resource' ] });
      const context = createContext({ catalog });
      render(h(PackagesEntry, { element: context.element }));
      catalog.loadPackage.mockResolvedValueOnce({ name: 'synthetic.empty.ig', version: '1.0.0', entries: 0 });
      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.empty.ig' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));
      expect(await screen.findByText(/no definitions of the configured kinds \(resource\)\.$/)).toBeTruthy();
    });

    it('maps for the configured FHIR version when the catalog does not say which are active', async () => {
      const task = { name: 'Task', type: 'Task', url: 'http://hl7.org/fhir/StructureDefinition/Task', kind: 'resource', package: {} };
      const entries = [ '4.0.1', '5.0.0' ].map(fhirVersion => ({ ...task, fhirVersion }));
      const catalog = createStubCatalog({ entries, packages: [ { name: 'synthetic.core', version: '1.0.0' } ] });
      const context = createContext({ catalog, config: createMappingConfig({ fhirVersion: 'R5' }) });
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      fireEvent.keyDown(searchInput(), { key: 'ArrowDown' });
      fireEvent.keyDown(searchInput(), { key: 'Enter' });
      expect(mappingsOf(context)).toMatchObject([ { resourceType: 'Task', fhirVersion: '5.0.0' } ]);
    });

    it('refreshes an open search after a package was loaded', async () => {
      const context = createContext();
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      const calls = context.catalog.search.mock.calls.length;

      await act(async () => {
        context.eventBus.fire('fhirMapping.packages.changed', { package: { name: 'synthetic.second.ig', version: '2.0.0' } });
      });
      await waitFor(() => expect(context.catalog.search.mock.calls.length).toBe(calls + 1));
    });
  });

  // NFR-02: a package can come from any registry, so what it says is shown as
  // text. Markup in it must never become an element, and a URL never a link.
  describe('untrusted package content', () => {
    const IMG = '<img src="x" onerror="__fmUntrusted = true">';
    const SCRIPT = '<script>__fmUntrusted = true</script>';
    const LINK = '<a href="javascript:__fmUntrusted = true">link</a>';
    const URL = 'javascript:__fmUntrusted=true//<svg/onload=__fmUntrusted=true>';
    const TIGHT = '<img/src=x/onerror=__fmUntrusted=true>'; // where a space is not allowed
    const PACKAGE = { ...SYNTHETIC_IG, name: 'example.hostile.ig', version: '1.0.0-<i>x</i>', title: IMG };

    function createHostileCatalog() {
      const hostile = createFhirPackageIndex(PACKAGE, [
        structureDefinition({
          id: 'hostile', name: `Hostile${IMG}`, title: `Title ${SCRIPT}${IMG}`, description: `${LINK}${IMG}`,
          url: URL, category: `Hostile${IMG}.Sub${SCRIPT}`, standardsStatus: IMG
        })
      ]);
      return createFixtureCatalog({
        config: { ...ALL_KINDS, packages: [ `${PACKAGE.name}@${PACKAGE.version}` ] }, indexes: [ hostile ]
      });
    }

    /** Nothing that markup or a URL of a package could have created. */
    function expectTextOnly(container) {
      expect(globalThis.__fmUntrusted).toBeUndefined();
      expect([ ...container.querySelectorAll('img, script, a, b, i, svg, iframe, object, embed, link, style, [href], [src]') ]
        .map(node => node.outerHTML)).toEqual([]);
      for (const node of container.querySelectorAll('*')) {
        expect(node.getAttributeNames().filter(name => name.startsWith('on'))).toEqual([]);
      }
    }

    afterEach(() => { delete globalThis.__fmUntrusted; });

    it('shows markup in names, titles, categories and URLs of a package as text', async () => {
      const catalog = createHostileCatalog();
      await catalog.ready?.();
      const context = createContext({ catalog });
      const view = render(h('div', null, [
        h(MappingListEntry, { element: context.element }),
        h(PackagesEntry, { element: context.element })
      ]));
      await openSearch();
      await typeSearch('Hostile');

      const [ result ] = options();
      expect(result.querySelector('.fm-code').textContent).toBe(`Hostile${IMG}`);
      expect(result.textContent).toContain(`Title ${SCRIPT}${IMG}`);
      expect(result.textContent).toContain(`${PACKAGE.name}@${PACKAGE.version}`);
      expect(view.container.textContent).toContain(`Hostile${IMG} · Sub${SCRIPT}`);
      expectTextOnly(view.container);

      fireEvent.click(result);
      await waitFor(() => expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(1));
      expect(mappingsOf(context)[0]).toMatchObject({
        profile: URL, label: `Title ${SCRIPT}${IMG}`, packageName: PACKAGE.name, packageVersion: PACKAGE.version
      });
      expect(view.container.querySelector('.fm-mapping').textContent).toContain(`Title ${SCRIPT}${IMG}`);
      expectTextOnly(view.container);

      // The new mapping is open for editing.
      await waitFor(() => expect(screen.getByLabelText('Label').value).toBe(`Title ${SCRIPT}${IMG}`));
      expect(screen.getByLabelText('Profile (canonical URL)').value).toBe(URL);
      expect(view.container.textContent).toContain(`${PACKAGE.name}@${PACKAGE.version}`);
      expectTextOnly(view.container);
    });

    it('shows markup in a stored mapping as text: a diagram can come from anywhere, too', async () => {
      const context = createContext();
      addMapping(context.element, {
        resourceType: 'Observation', fhirVersion: `4.0.1${IMG}`, label: `Label ${IMG}`, profile: URL,
        packageName: `example.${TIGHT}`, packageVersion: TIGHT,
        extensions: [ { url: URL, label: `Extension ${LINK}` } ],
        elements: [ { path: 'Observation.status', value: SCRIPT, valueType: 'code' } ]
      }, context.ctx);
      const view = render(h(MappingListEntry, { element: context.element }));

      expect(view.container.querySelector('.fm-mapping').textContent).toContain(`Label ${IMG}`);
      expect(view.container.querySelector('.fm-mapping__profile').textContent).toBe(URL);
      expectTextOnly(view.container);

      fireEvent.click(screen.getByRole('button', { name: 'Edit mapping Observation' }));
      await waitFor(() => expect(screen.getByLabelText('Label').value).toBe(`Label ${IMG}`));
      expect(view.container.textContent).toContain(`Extension ${LINK}`);
      expect(view.container.textContent).toContain(`example.${TIGHT}@${TIGHT}`);
      const row = view.container.querySelector('.fm-row--element');
      expect(row.textContent + [ ...row.querySelectorAll('input') ].map(input => input.value)).toContain(SCRIPT);
      expectTextOnly(view.container);
    });
  });
});
