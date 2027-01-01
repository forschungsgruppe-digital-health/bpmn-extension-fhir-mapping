// @vitest-environment jsdom

// bpm-plus-diagnostics next to the extension, in a real modeler with the real
// properties panel. The FHIR packages are the indexes of the extension's tests:
// nothing here touches the network.

import '../../extension/test/helpers/bpmn-js-dom.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BpmnModeler from 'bpmn-js/lib/Modeler.js';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import {
  createDefaultFhirMappingModule,
  FhirMappingModdleDescriptor
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';
import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
import { noNetwork, readCoreIndexes } from '../../extension/test/helpers/fhir-fixtures.js';
import { DIAGNOSTICS_CONFIG, diagnosticsModules, mountFindingsList } from '../src/diagnostics.js';
import { connectExportFindings, EXPORT_SOURCE } from '../src/export-findings.js';
import minimal from '../../examples/valid/minimal-valid.bpmn?raw';
import referralPathway from '../../examples/valid/referral-pathway.bpmn?raw';

const VERSION = 'R4 (4.0.1)';

let modeler;
let diagnostics;
let exportFindings;
let list;
let panel;
let findings;

beforeEach(async () => {
  const container = document.createElement('div');
  panel = document.createElement('div');
  findings = document.createElement('div');
  document.body.replaceChildren(container, panel, findings);
  modeler = new BpmnModeler({
    container,
    propertiesPanel: { parent: panel },
    additionalModules: [
      BpmnPropertiesPanelModule,
      BpmnPropertiesProviderModule,
      createDefaultFhirMappingModule({}, { fetch: noNetwork, indexes: readCoreIndexes() }),
      ...diagnosticsModules
    ],
    bpmPlusDiagnostics: DIAGNOSTICS_CONFIG,
    moddleExtensions: { fm: FhirMappingModdleDescriptor }
  });
  diagnostics = modeler.get('bpmPlusDiagnostics');
  list = mountFindingsList(modeler, findings);
  exportFindings = connectExportFindings(modeler);
  await modeler.importXML(referralPathway);
});

afterEach(() => modeler.destroy());

const reported = () => diagnostics.getBySource(EXPORT_SOURCE);
const element = id => modeler.get('elementRegistry').get(id);
const rows = () => [ ...findings.querySelectorAll('.bpd-list__finding') ];
const markers = () => [ ...document.querySelectorAll('.bpd-marker') ]
  .map(marker => marker.closest('[data-container-id]').dataset.containerId);

/** What the export button of the page does. */
async function runExport(duringExport = () => {}) {
  const report = exportFindings.begin();
  const { warnings } = await exportFhirXml(modeler.getDefinitions(), {
    catalog: modeler.get('fhirMappingServices').catalog
  });
  await duringExport();
  return { warnings, isReported: report(warnings, VERSION) };
}

const rename = () => modeler.get('modeling').updateProperties(element('Task_Assess'), { name: 'Changed' });

describe('the warnings of the FHIR export', () => {
  it('appear in the list and as markers', async () => {
    const { warnings, isReported } = await runExport();
    expect(isReported).toBe(true);
    expect(warnings.length).toBeGreaterThan(0);
    expect(reported().map(({ message }) => message)).toEqual(warnings.map(({ message }) => message));
    expect(rows()).toHaveLength(warnings.length);
    expect(markers().sort()).toEqual([ ...new Set(warnings.map(({ elementId }) => elementId)) ].sort());
  });

  it('are replaced by those of the next export', async () => {
    await runExport();
    const before = reported();
    await runExport();
    expect(reported()).toEqual(before);
  });

  it('go away when the diagram changes, and with an undo', async () => {
    await runExport();
    rename();
    expect(reported()).toEqual([]);
    expect(markers()).toEqual([]);

    await runExport();
    expect(reported()).not.toEqual([]);
    modeler.get('commandStack').undo();
    expect(reported()).toEqual([]);
  });

  it('go away after an export without warnings', async () => {
    await runExport();
    expect(exportFindings.begin()([], VERSION)).toBe(true);
    expect(reported()).toEqual([]);
    expect(markers()).toEqual([]);
  });

  it('leave the findings of other sources alone', async () => {
    diagnostics.set('host', [
      { key: 'host:1', severity: 'info', scope: { type: 'diagram' }, message: 'Note of the host' }
    ]);
    await runExport();
    rename();
    expect(diagnostics.getSources()).toEqual([ 'host' ]);
  });

  it('go away with another diagram', async () => {
    await runExport();
    await modeler.importXML(minimal);
    expect(reported()).toEqual([]);
  });

  it('stay when a file cannot be read, because the diagram stays', async () => {
    await runExport();
    const before = reported();
    await expect(modeler.importXML('no XML')).rejects.toThrow();
    expect(reported()).toEqual(before);
    expect(diagnostics.getBySource('import')).toHaveLength(1);
  });

  it('are not reported when the diagram changed during the export', async () => {
    const { isReported } = await runExport(rename);
    expect(isReported).toBe(false);
    expect(reported()).toEqual([]);
  });

  it('do not stop the events they listen to', async () => {
    const listener = vi.fn();
    modeler.get('eventBus').on([ 'commandStack.changed', 'diagram.clear' ], 1, () => { listener(); });
    await runExport();
    rename();
    await runExport();
    await modeler.importXML(minimal);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('the findings list', () => {
  it('starts collapsed and opens on request', () => {
    expect(findings.classList.contains('findings--collapsed')).toBe(true);
    list.expand();
    expect(findings.classList.contains('findings--collapsed')).toBe(false);
  });

  it('leads to the element of a finding', async () => {
    // jsdom has no layout to scroll in.
    const canvas = modeler.get('canvas');
    const scrollToElement = vi.spyOn(canvas, 'scrollToElement').mockImplementation(() => {});
    const scrollPage = canvas.getContainer().scrollIntoView = vi.fn();
    await runExport();
    rows()[0].click();
    const { elementId } = reported()[0].scope;
    expect(modeler.get('selection').get()).toEqual([ element(elementId) ]);
    expect(scrollToElement).toHaveBeenCalledWith(element(elementId));
    expect(scrollPage).toHaveBeenCalledOnce();
  });
});

describe('the error entries of the FHIR mapping group', () => {
  const group = () => panel.querySelector('[data-group-id="group-fhir-mapping"]');
  const entry = () => panel.querySelector('[data-entry-id="fhir-mapping-packages"]');
  const errors = () => [ ...group().querySelectorAll('.bio-properties-panel-error') ]
    .map(({ textContent }) => textContent);
  const button = name => [ ...group().querySelectorAll('button') ].find(({ textContent }) => textContent.trim() === name);
  const external = () => diagnostics.getBySource('external');
  const packages = () => diagnostics.getBySource('fhir-mapping');

  async function select(id) {
    modeler.get('selection').select(element(id));
    await vi.waitFor(() => expect(group()).not.toBeNull());
  }

  /** Without a valid name the form shows an error. */
  async function failToLoad() {
    await vi.waitFor(() => expect(entry()).not.toBeNull());
    button('Load package').click();
    await vi.waitFor(() => expect(errors()).toHaveLength(1));
  }

  it('of the package form are findings of the application, whatever is selected', async () => {
    await select('Task_Assess');
    await failToLoad();
    const [ message ] = errors();
    expect(message).toMatch(/^Enter a package name/);
    expect(packages()).toMatchObject([ { severity: 'error', message, scope: { type: 'application' } } ]);
    expect(markers()).toEqual([]);

    await select('Task_Refer');
    expect(packages()).toHaveLength(1);
    expect(external()).toEqual([]);
    expect(rows()).toHaveLength(1);

    findings.querySelector('.bpd-list__action').click();
    expect(packages()).toEqual([]);
    await vi.waitFor(() => expect(errors()).toEqual([]));
  });

  // The group sends the errors of a BPMN element to the properties panel.
  // The panel adapter stops this event and sends one map with the messages of all senders.
  it('of an element are findings of the source "external", and a click leads to the entry', async () => {
    vi.spyOn(modeler.get('canvas'), 'scrollToElement').mockImplementation(() => {});
    modeler.get('canvas').getContainer().scrollIntoView = vi.fn();
    vi.spyOn(modeler.get('fhirMappingServices').catalog, 'search').mockRejectedValue(new Error('Synthetic failure'));
    await select('Task_Assess');
    // The entry closes the search once, right after it was rendered.
    await vi.waitFor(() => {
      button('+ Add mapping')?.click();
      expect(external()).toHaveLength(1);
    });
    expect(external()[0]).toMatchObject({
      severity: 'error',
      message: errors()[0],
      scope: { type: 'entry', elementId: 'Task_Assess', entryId: 'fhir-mapping-search' }
    });
    expect(group().querySelector('.bio-properties-panel-group-entries.open')).toBeNull();

    document.activeElement.blur();
    rows()[0].click();
    await vi.waitFor(() => expect(document.activeElement).toBe(group().querySelector('.fm-search input')));
    expect(group().querySelector('.bio-properties-panel-group-entries.open')).not.toBeNull();
  });

  it('of an element end when they are solved, also after another source has sent a warning', async () => {
    vi.spyOn(modeler.get('fhirMappingServices').catalog, 'search').mockRejectedValue(new Error('Synthetic failure'));
    await select('Task_Assess');
    await vi.waitFor(() => {
      button('+ Add mapping')?.click();
      expect(external()).toHaveLength(1);
    });
    const warning = {
      key: 'host:1', severity: 'warning', message: 'Warning of the host',
      scope: { type: 'entry', elementId: 'Task_Assess', entryId: 'name' }
    };
    diagnostics.set('host', [ warning ]);
    const isWarned = () => Boolean(panel.querySelector('[data-group-id="group-general"] .bio-properties-panel-dot--warning'));
    await vi.waitFor(() => expect(isWarned()).toBe(true));
    expect(external()).toHaveLength(1);

    button('Cancel').click();
    await vi.waitFor(() => expect(external()).toEqual([]));
    expect(errors()).toEqual([]);
    expect(isWarned()).toBe(true);
  });

  it('win over a finding at the same entry and leave it in place', async () => {
    diagnostics.set('host', [ {
      key: 'host:1',
      severity: 'error',
      scope: { type: 'entry', elementId: 'Task_Assess', entryId: 'fhir-mapping-packages' },
      message: 'Error of the host'
    } ]);
    await select('Task_Assess');
    await vi.waitFor(() => expect(errors()).toEqual([ 'Error of the host' ]));
    button('Load package').click();
    await vi.waitFor(() => expect(errors()[0]).toMatch(/^Enter a package name/));
    expect(errors()).toHaveLength(1);
    expect(diagnostics.getBySource('host')).toHaveLength(1);
  });

  it('do not touch the findings of the export', async () => {
    await runExport();
    const before = reported();
    await select('Task_Assess');
    await failToLoad();
    expect(reported()).toEqual(before);
  });
});
