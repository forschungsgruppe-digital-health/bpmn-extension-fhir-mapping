// The German translation in a real bpmn-js modeler with the real properties
// panel: the module of `…/i18n` replaces the translate service, and the group
// of the extension, the package list and the badge speak German.
//
// As in properties-panel.browser.test.js, nothing is replaced by a mock, and
// a request to the network fails the test. Run it with `npm run test:panel`.
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
import '../../src/properties-panel/properties-panel.css';

import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import diagramXML from '../../../examples/valid/minimal-valid.bpmn?raw';
import { createTranslateModule, de } from '../../src/i18n/index.js';
import { createDefaultFhirMappingModule, FhirMappingModdleDescriptor } from '../../src/modeler/index.js';
import r4CoreIndex from '../fixtures/fhir/hl7.fhir.r4.core-4.0.1.json';
import { selectInPanel } from '../helpers/select-in-panel.js';

const GROUP = '[data-group-id="group-fhir-mapping"]';

let modeler;
let container;

async function noNetwork(url) {
  throw new Error(`unexpected network request: ${url}`);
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
      createDefaultFhirMappingModule({}, { indexes: [ r4CoreIndex ], fetch: noNetwork }),
      // A text of bpmn-js itself, as an application adds its own dictionary.
      createTranslateModule({ 'General': 'Allgemein' }, de)
    ],
    moddleExtensions: { fm: FhirMappingModdleDescriptor }
  });
  const { warnings } = await modeler.importXML(diagramXML);
  expect(warnings).toEqual([]);
  await modeler.get('fhirMappingServices').ready();
});

afterEach(() => {
  modeler.get('selection').select(null);
  modeler.destroy();
  container.remove();
});

async function find(selector) {
  await expect.poll(() => container.querySelector(selector), { message: `${selector} is not in the panel` }).not.toBeNull();
  return container.querySelector(selector);
}

/** Selects an element and opens the group of the extension in the panel. */
async function openGroup(elementId) {
  await selectInPanel(modeler, elementId);
  await userEvent.click(await find(`${GROUP} .bio-properties-panel-group-header`));
  return find(`${GROUP} .bio-properties-panel-group-entries.open`);
}

describe('the FHIR mapping group with the German translation', () => {
  it('is the translate service of the modeler, also for texts of the host', () => {
    const translate = modeler.get('translate');
    expect(translate('FHIR mapping')).toBe('FHIR-Mapping');
    expect(translate('General')).toBe('Allgemein');
    // what no dictionary knows stays English
    expect(translate('Append {type}', { type: 'Task' })).toBe('Append Task');
  });

  it('shows the group, the mapping list, the packages and the switches in German', async () => {
    const entries = await openGroup('Task_1');
    const header = container.querySelector(`${GROUP} .bio-properties-panel-group-header-title`);
    expect(header.textContent).toBe('FHIR-Mapping');

    const text = () => entries.textContent;
    await expect.poll(text).toContain('FHIR-Mappings');
    expect(text()).toContain('+ Mapping hinzufügen');
    expect(text()).toContain('FHIR-Versionen');
    expect(text()).toContain('FHIR-Pakete');
    expect(text()).toContain('FHIR-Mappings als BPMN-Kommentare anzeigen');
    expect(text()).toContain('FM-Badges anzeigen');
    const item = await find(`${GROUP} .fm-packages__item`);
    expect(item.textContent).toMatch(/^hl7\.fhir\.r4\.core@4\.0\.1R4\d+ Definition\(en\)Lizenz: CC0-1\.0$/);
    expect(container.querySelector(`${GROUP} .fm-mapping button[aria-label]`).getAttribute('aria-label'))
      .toMatch(/^Mapping .+ bearbeiten$/);

    // No English text of the extension is left: every phrase of the dictionary is gone.
    const phrases = Object.keys(de).filter(key => key.includes(' ') && !key.includes('{') && de[key] !== key);
    expect(phrases.length).toBeGreaterThan(40);
    expect(phrases.filter(phrase => text().includes(phrase))).toEqual([]);
  });

  it('searches and edits in German', async () => {
    const entries = await openGroup('End_1');
    await expect.poll(() => entries.textContent).toContain('Noch kein FHIR-Mapping.');
    await userEvent.click(await find('[data-entry-id="fhir-mapping"] .fm-add-button'));
    const input = await find('.fm-search__input');
    expect(input.getAttribute('placeholder')).toBe('Name, Titel, Typ oder URL');
    await userEvent.fill(input, 'ServiceRequest');
    await expect.poll(() => container.querySelector('.fm-search__status')?.textContent).toMatch(/^\d+ Ergebnis\(se\)$/);
    expect(container.querySelector('.fm-result .fm-tag--kind').textContent).toBe('Ressource');
    expect(container.querySelector('.fm-filters legend').textContent).toBe('Filter');
    expect(container.querySelector('.fm-filters').textContent).toContain('Workflow-Muster');
  });

  it('titles the badge in German', () => {
    const badge = modeler.get('elementRegistry').getGraphics('Task_1').querySelector('.fm-badge');
    expect(badge.querySelector('title').textContent).toBe('1 FHIR-Mapping(s)');
  });
});
