// @vitest-environment jsdom

import { h } from 'preact';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/preact';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMappingConfig } from '../../src/config/mapping-config.js';
import { getMappings, toMappingData } from '../../src/services/MappingHelper.js';
import { addMapping } from '../../src/services/MappingModeling.js';
import { FM_NS, MT_NS, createModdle, setup } from '../helpers/moddle.js';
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

async function importTask(context, extensionXml) {
  const { rootElement } = await context.moddle.fromXML(`
    <bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
      xmlns:mt="${MT_NS}" xmlns:fm="${FM_NS}" id="Task_Synthetic">
      <bpmn:extensionElements>${extensionXml}</bpmn:extensionElements>
    </bpmn:task>`, 'bpmn:Task');
  context.element.businessObject = rootElement;
  context.bo = rootElement;
  return rootElement;
}

const xmlOf = async (context) => (await context.moddle.toXML(context.element.businessObject, { format: true })).xml;
const mappingsOf = (context) => getMappings(context.element).map(toMappingData);
const options = () => [ ...document.querySelectorAll('.fm-result[role="option"]') ];
const optionNames = () => options().map(option => option.querySelector('.fm-code').textContent);
const searchInput = () => document.querySelector('input[role="combobox"]');

async function openSearch() {
  fireEvent.click(screen.getByRole('button', { name: '+ Add mapping' }));
  await waitFor(() => expect(options().length).toBeGreaterThan(0));
}

async function typeSearch(text) {
  fireEvent.input(searchInput(), { target: { value: text } });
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

    it('lists catalog entries grouped by level with name, title, kind, package, level and workflow pattern', async () => {
      const context = createContext();
      const view = render(h(MappingListEntry, { element: context.element }));
      await openSearch();

      expect(context.catalog.search).toHaveBeenLastCalledWith(
        { kinds: [ 'resource', 'profile', 'extension' ], limit: 50 },
        { signal: expect.any(AbortSignal) }
      );
      expect([ ...view.container.querySelectorAll('.fm-results__group-label') ].map(node => node.textContent)).toEqual([
        'Level 1: Foundation',
        'Level 2: Implementation support',
        'Level 3: Administration',
        'Level 4: Record-keeping and data exchange',
        'Level 5: Clinical reasoning',
        'No level'
      ]);
      expect(screen.getByRole('status').textContent).toBe('12 result(s)');

      const profile = options().find(option => option.textContent.includes('SyntheticVitalSign'));
      expect(profile.textContent).toContain('Synthetic vital sign profile');
      expect(profile.textContent).toContain('Profile');
      expect(profile.textContent).toContain('Observation');
      expect(profile.textContent).toContain('L4');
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
      expect(screen.getByRole('group', { name: 'Level' }).querySelectorAll('button[aria-pressed="false"]')).toHaveLength(5);

      fireEvent.keyDown(input, { key: 'Escape' });
      await waitFor(() => expect(searchInput()).toBeNull());
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add mapping' }));
      expect(context.commandStack.canUndo()).toBe(false);
    });

    it('filters by level, workflow pattern and kind without storing the filter in the diagram', async () => {
      const context = createContext();
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      const before = await xmlOf(context);

      fireEvent.click(screen.getByRole('button', { name: '4' }));
      await waitFor(() => expect(optionNames()).toEqual(
        [ 'Observation', 'Procedure', 'ServiceRequest', 'Task', 'SyntheticVitalSign' ]
      ));
      expect(screen.getByRole('button', { name: '4' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('button', { name: '4' }).title).toBe('Level 4: Record-keeping and data exchange');

      fireEvent.click(screen.getByRole('button', { name: 'Request' }));
      await waitFor(() => expect(optionNames()).toEqual([ 'ServiceRequest', 'Task' ]));
      expect(context.catalog.search).toHaveBeenLastCalledWith(
        { kinds: [ 'resource', 'profile', 'extension' ], levels: [ 4 ], workflowPatterns: [ 'request' ], limit: 50 },
        expect.anything()
      );

      fireEvent.click(screen.getByRole('button', { name: 'Request' }));
      fireEvent.click(screen.getByRole('button', { name: '4' }));
      fireEvent.click(screen.getByRole('button', { name: 'Profile' }));
      await waitFor(() => expect(optionNames()).toEqual([ 'SyntheticVitalSign' ]));

      fireEvent.click(screen.getByRole('button', { name: 'Profile' }));
      fireEvent.click(screen.getByRole('button', { name: 'Other' }));
      fireEvent.click(screen.getByRole('button', { name: 'Definition' }));
      await waitFor(() => expect(optionNames()).toContain('PlanDefinition'));
      expect(optionNames()).toContain('Patient');
      expect(optionNames()).not.toContain('Observation');

      expect(await xmlOf(context)).toBe(before);
      expect(context.commandStack.canUndo()).toBe(false);
    });

    it('regroups results by workflow pattern and by kind', async () => {
      const context = createContext();
      const view = render(h(MappingListEntry, { element: context.element }));
      await openSearch();
      const labels = () => [ ...view.container.querySelectorAll('.fm-results__group-label') ].map(node => node.textContent);

      fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'workflowPattern' } });
      expect(labels()).toEqual([ 'Request', 'Definition', 'Event', 'Other' ]);
      expect(optionNames().slice(0, 2)).toEqual([ 'ServiceRequest', 'Task' ]);
      expect(screen.getByRole('group', { name: 'Request' })).not.toBeNull();

      fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'kind' } });
      expect(labels()).toEqual([ 'Resource', 'Profile', 'Extension' ]);

      fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'none' } });
      expect(labels()).toEqual([]);
      expect(options()).toHaveLength(12);
    });

    it('offers only the configured kinds and a FHIR version choice when the catalog holds several', async () => {
      const catalog = createStubCatalog({
        packages: [
          { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1' },
          { name: 'hl7.fhir.r5.core', version: '5.0.0', fhirVersion: '5.0.0' }
        ]
      });
      const context = createContext({ catalog, config: createMappingConfig({ kinds: [ 'resource' ] }) });
      render(h(MappingListEntry, { element: context.element }));
      await openSearch();

      expect(screen.queryByRole('group', { name: 'Kind' })).toBeNull();
      expect(catalog.search).toHaveBeenLastCalledWith(
        { kinds: [ 'resource' ], fhirVersions: [ '4.0.1' ], limit: 50 },
        expect.anything()
      );
      expect(optionNames()).not.toContain('SyntheticVitalSign');

      const versions = screen.getByLabelText('FHIR version');
      expect([ ...versions.options ].map(option => option.textContent.trim()))
        .toEqual([ 'All versions', 'R4 (4.0.1)', 'R5 (5.0.0)' ]);
      fireEvent.change(versions, { target: { value: '5.0.0' } });
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe('No matching FHIR definitions found.'));
      expect(catalog.search).toHaveBeenLastCalledWith(
        { kinds: [ 'resource' ], fhirVersions: [ '5.0.0' ], limit: 50 },
        expect.anything()
      );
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
        kind: 'resource',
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
          kind: 'profile',
          profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign',
          packageName: 'synthetic.example.ig',
          packageVersion: '0.1.0',
          label: 'Synthetic vital sign profile'
        },
        { id: 'fm-map-2', resourceType: 'ServiceRequest', kind: 'resource' }
      ]);
      const first = view.container.querySelector('.fm-mapping');
      expect(first.textContent).toContain('R4');
      expect(first.textContent).toContain('Profile');
      expect(first.textContent).toContain('Synthetic vital sign profile');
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
          entries: [ { name: 'Observation', type: 'Observation', kind: 'resource', level: 4, package: {} } ],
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
      expect(signal.aborted).toBe(false);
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
        resourceType: 'Observation', kind: 'resource', fhirVersion: '4.0.1',
        packageName: 'hl7.fhir.r4.core', packageVersion: '4.0.1', label: 'Observation', ...data
      }, context.ctx);
      const view = render(h(MappingListEntry, { element: context.element }));
      return { context, view };
    }

    const openEditor = (name = 'Observation') =>
      fireEvent.click(screen.getByRole('button', { name: `Edit mapping ${name}` }));

    it('edits label, role, kind and profile, each as one undo step', async () => {
      const { context } = await renderWithMapping();
      const before = await xmlOf(context);
      openEditor();

      expect(screen.getByLabelText('Label').value).toBe('Observation');
      expect(screen.getByText('R4 (4.0.1)')).not.toBeNull();
      expect(screen.getByText('hl7.fhir.r4.core@4.0.1')).not.toBeNull();

      fireEvent.input(screen.getByLabelText('Label'), { target: { value: 'Synthetic vital sign' } });
      expect(mappingsOf(context)[0].label).toBe('Observation'); // not before the field is left
      fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Synthetic vital sign' } });
      fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Synthetic vital sign' } });
      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'output' } });
      fireEvent.change(screen.getByLabelText('Profile (canonical URL)'), {
        target: { value: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign' }
      });
      fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'profile' } });

      expect(mappingsOf(context)[0]).toMatchObject({
        label: 'Synthetic vital sign',
        role: 'output',
        kind: 'profile',
        profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign'
      });
      await waitFor(() => expect(screen.getByText('Synthetic vital sign')).not.toBeNull());

      for (let step = 0; step < 4; step++) {
        expect(context.commandStack.canUndo()).toBe(true);
        context.commandStack.undo();
      }
      expect(await xmlOf(context)).toBe(before);
      await waitFor(() => expect(screen.getByLabelText('Label').value).toBe('Observation'));
      // Clearing a field removes the attribute.
      fireEvent.change(screen.getByLabelText('Label'), { target: { value: '' } });
      expect(mappingsOf(context)[0].label).toBeUndefined();
    });

    it('rejects an invalid edit with a message and leaves the model unchanged', async () => {
      const { context } = await renderWithMapping();
      const before = await xmlOf(context);
      openEditor();

      fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'profile' } });

      expect((await screen.findByRole('alert')).textContent).toBe('A mapping of kind "profile" needs a profile URL.');
      expect(await xmlOf(context)).toBe(before);
      expect(screen.getByLabelText('Kind').value).toBe('resource');
      expect(context.errors).toHaveLength(1);
      expect(context.errors[0].operation).toBe('update');

      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'input' } });
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    });

    it('removes a mapping, cleans up the container and restores it on undo', async () => {
      const { context, view } = await renderWithMapping();
      const before = await xmlOf(context);

      fireEvent.click(screen.getByRole('button', { name: 'Remove mapping Observation' }));
      expect(view.container.querySelectorAll('.fm-mapping')).toHaveLength(0);
      const removed = await xmlOf(context);
      expect(removed).not.toContain('extensionElements');
      expect(removed).not.toContain('fm:');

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
      expect(context.catalog.search).toHaveBeenLastCalledWith({ kinds: [ 'extension' ], limit: 50 }, expect.anything());
      expect(screen.queryByRole('group', { name: 'Level' })).toBeNull();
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
      expect(screen.getByLabelText('Element path').value).toBe('Observation.code');

      fireEvent.click(screen.getByRole('button', { name: 'Add element mapping' }));
      expect((await screen.findByRole('alert')).textContent).toBe('Enter a value.');

      fireEvent.input(screen.getByLabelText('Element path'), { target: { value: 'Observation.status' } });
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
        const bo = await importTask(context, `
          <mt:annotations>
            <mt:annotation id="mt-ann-1" text="Synthetic vital sign">
              <mt:coding system="https://example.invalid/cs" code="SYN-001" display="Synthetic vital sign" />
            </mt:annotation>
            <mt:annotation id="mt-ann-2" text="Synthetic second" />
          </mt:annotations>
          <fm:mappings><fm:mapping id="fm-map-1" resourceType="Observation" kind="resource" /></fm:mappings>`);
        const foreign = bo.extensionElements.values[0];
        const view = render(h(MappingListEntry, { element: context.element }));
        openEditor();

        fireEvent.click(screen.getByRole('button', { name: '+ Add element mapping' }));
        expect(screen.getByLabelText('Bound to').value).toBe('annotation');
        expect(screen.getByLabelText('Element path').value).toBe('Observation.code');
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
        expect(xml).toContain('<fm:elementMapping path="Observation.code" annotationRef="mt-ann-2" />');
      }
    );

    it('warns about an annotationRef that does not resolve', async () => {
      const context = createContext({ withTerminology: true });
      await importTask(context, `
        <mt:annotations><mt:annotation id="mt-ann-1" text="Synthetic" /></mt:annotations>
        <fm:mappings>
          <fm:mapping id="fm-map-1" resourceType="Observation">
            <fm:elementMapping path="Observation.code" annotationRef="mt-ann-1" />
            <fm:elementMapping path="Observation.category" annotationRef="mt-missing" />
          </fm:mapping>
        </fm:mappings>`);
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

  describe('FHIR version and packages', () => {
    it('shows the active FHIR version and the loaded packages, without a load form for a static catalog', () => {
      const context = createContext();
      const view = render(h(PackagesEntry, { element: context.element }));

      expect(view.container.querySelector('.fm-packages__version').textContent).toContain('R4 (4.0.1)');
      expect([ ...view.container.querySelectorAll('.fm-packages__item') ].map(item => item.textContent.replace(/\s+/g, ' ').trim()))
        .toEqual([ 'hl7.fhir.r4.core@4.0.1R4', 'synthetic.example.ig@0.1.0R4' ]);
      expect(screen.queryByRole('form')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Load package' })).toBeNull();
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
      expect(screen.getByRole('status').textContent).toBe('Loaded synthetic.second.ig@2.0.0.');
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
      expect(screen.getByRole('button', { name: 'Load package' }).disabled).toBe(false);
      expect(screen.getByLabelText('Package name').value).toBe('synthetic.missing.ig');
    });

    it('loads the newest release without a version and reports what the catalog loaded', async () => {
      const catalog = createStubCatalog({ loadable: true });
      catalog.loadPackage.mockResolvedValueOnce({ name: 'synthetic.second.ig', version: '2.1.0', entries: 7 });
      const context = createContext({ catalog });
      const changed = [];
      context.eventBus.on('fhirMapping.packages.changed', (event) => changed.push(event.package));
      render(h(PackagesEntry, { element: context.element }));

      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.second.ig' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));

      await waitFor(() => expect(screen.getByRole('status').textContent)
        .toBe('Loaded synthetic.second.ig@2.1.0: 7 definition(s).'));
      expect(catalog.loadPackage).toHaveBeenCalledWith({ name: 'synthetic.second.ig', version: 'latest' });
      expect(changed).toEqual([ { name: 'synthetic.second.ig', version: '2.1.0' } ]);

      // A package without definitions of the configured kinds is not a silent success.
      catalog.loadPackage.mockResolvedValueOnce({ name: 'synthetic.empty.ig', version: '1.0.0', entries: 0 });
      fireEvent.input(screen.getByLabelText('Package name'), { target: { value: 'synthetic.empty.ig' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load package' }));
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(
        'Loaded synthetic.empty.ig@1.0.0, but it has no definitions of the configured kinds (resource, profile, extension).'
      ));
    });

    it('lists packages once the catalog is ready and shows the ones that failed', async () => {
      const packages = [];
      const catalog = createStubCatalog({ packages });
      let resolveReady;
      catalog.ready = vi.fn(() => new Promise(resolve => { resolveReady = resolve; }));
      catalog.getLoadErrors = vi.fn(() => [
        { package: { name: 'synthetic.missing.ig', version: '9.9.9' }, error: new Error('Synthetic registry failure') }
      ]);
      const context = createContext({ catalog });
      const view = render(h(PackagesEntry, { element: context.element }));

      expect(screen.getByText('No FHIR package is loaded.')).not.toBeNull();
      packages.push({ name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1' });
      await waitFor(() => expect(catalog.ready).toHaveBeenCalled());
      await act(async () => resolveReady());
      await waitFor(() => expect(view.container.querySelectorAll('.fm-packages__item')).toHaveLength(1));
      expect(view.container.querySelector('.fm-packages__errors').textContent.trim())
        .toBe('Could not load synthetic.missing.ig@9.9.9: Synthetic registry failure');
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
});
