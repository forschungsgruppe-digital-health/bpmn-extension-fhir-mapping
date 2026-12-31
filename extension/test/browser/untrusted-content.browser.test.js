// NFR-02 in a real browser: a FHIR package is untrusted input. Markup in the
// names, titles and URLs of a package would run here if the panel, the badge
// or a generated comment wrote it into the page as HTML; jsdom loads no image
// and runs no handler, so only this test sees that.
//
// As in properties-panel.browser.test.js: real bpmn-js, real panel, no mock.
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
import '../../src/properties-panel/properties-panel.css';

import BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnPropertiesPanelModule, BpmnPropertiesProviderModule } from 'bpmn-js-properties-panel';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import diagramXML from '../../../examples/valid/minimal-valid.bpmn?raw';
import { isGeneratedComment } from '../../src/diagram/index.js';
import { createFhirPackageIndex } from '../../src/fhir/index.js';
import { createDefaultFhirMappingModule, FhirMappingModdleDescriptor } from '../../src/modeler/index.js';
import r4CoreIndex from '../fixtures/fhir/hl7.fhir.r4.core-4.0.1.json';
import { selectInPanel } from '../helpers/select-in-panel.js';

// Each of these sets the flag when a browser treats it as markup or follows it.
const IMG = '<img src="x" onerror="__fmUntrusted = true">';
const SVG = '<svg onload="__fmUntrusted = true"></svg>';
const SCRIPT = '<script>__fmUntrusted = true</script>';
const URL = 'javascript:__fmUntrusted=true//<img/src=x/onerror=__fmUntrusted=true>';
const NAME = `Hostile${IMG}`;
const TITLE = `Title ${SVG}${SCRIPT}${IMG}`;

const HOSTILE_PACKAGE = createFhirPackageIndex({
  name: 'example.hostile.ig',
  version: `1.0.0-${IMG}`,
  fhirVersions: [ '4.0.1' ],
  type: 'IG',
  title: IMG,
  canonical: 'http://example.org/fhir',
  dependencies: { 'hl7.fhir.r4.core': '4.0.1' }
}, [ {
  resourceType: 'StructureDefinition',
  id: 'hostile',
  url: URL,
  name: NAME,
  title: TITLE,
  description: `${IMG}${SVG}${SCRIPT}`,
  status: 'active',
  fhirVersion: '4.0.1',
  kind: 'resource',
  abstract: false,
  type: 'Observation',
  baseDefinition: 'http://hl7.org/fhir/StructureDefinition/Observation',
  derivation: 'constraint',
  extension: [ {
    url: 'http://hl7.org/fhir/StructureDefinition/structuredefinition-category',
    valueString: `Hostile${IMG}.Sub${SVG}`
  } ]
} ]);

let modeler;
let container;

async function noNetwork(url) {
  throw new Error(`unexpected network request: ${url}`);
}

beforeEach(async () => {
  delete globalThis.__fmUntrusted;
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
        { packages: [ `${HOSTILE_PACKAGE.name}@${HOSTILE_PACKAGE.version}` ] },
        { indexes: [ r4CoreIndex, HOSTILE_PACKAGE ], fetch: noNetwork }
      )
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
  delete globalThis.__fmUntrusted;
});

const group = () => container.querySelector('[data-group-id="group-fhir-mapping"]');

async function find(selector) {
  await expect.poll(() => container.querySelector(selector), { message: `${selector} is not in the panel` }).not.toBeNull();
  return container.querySelector(selector);
}

/** Elements that only markup or a URL of the package could have created in `node`. */
function injected(node) {
  return [ ...node.querySelectorAll('img, script, a, iframe, object, embed, foreignObject, image, [href], [src], [onerror], [onload]') ]
    .map(found => found.outerHTML);
}

describe('untrusted package content in a real modeler', () => {
  it('this browser runs the markup when it is written as HTML', async () => {
    // Without this the test below would prove nothing.
    const probe = document.createElement('div');
    document.body.append(probe);
    probe.innerHTML = IMG;
    await expect.poll(() => globalThis.__fmUntrusted).toBe(true);
    probe.remove();
  });

  it('shows markup of a package as text in the panel, the badge and the generated comment', async () => {
    await selectInPanel(modeler, 'End_1');
    await userEvent.click(await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-header'));
    await find('[data-group-id="group-fhir-mapping"] .bio-properties-panel-group-entries.open');
    expect((await find('[data-entry-id="fhir-mapping-packages"]')).textContent)
      .toContain(`${HOSTILE_PACKAGE.name}@${HOSTILE_PACKAGE.version}`);

    await userEvent.click(await find('[data-entry-id="fhir-mapping"] .fm-add-button'));
    await userEvent.fill(await find('.fm-search__input'), 'Hostile');
    await expect.poll(() => container.querySelector('.fm-result .fm-code')?.textContent).toBe(NAME);
    expect(container.querySelector('.fm-result').textContent).toContain(TITLE);
    expect(injected(group())).toEqual([]);

    await userEvent.click(container.querySelector('.fm-result'));
    await expect.poll(() => container.querySelectorAll('.fm-mapping').length).toBe(1);
    expect(container.querySelector('.fm-mapping').textContent).toContain(TITLE);
    expect(container.querySelector('.fm-mapping__profile').textContent).toBe(URL);

    await userEvent.click(
      await find('[data-entry-id="fhir-mapping-show-as-comment"] .bio-properties-panel-toggle-switch__slider')
    );
    const comments = () => modeler.get('elementRegistry').getAll()
      .filter(element => isGeneratedComment(element.businessObject));
    // One for the mapping the diagram came with, one for the new one.
    await expect.poll(() => comments()).toHaveLength(2);
    const registry = modeler.get('elementRegistry');
    const commentGfx = registry.getGraphics(comments().find(comment => comment.businessObject.text.includes('Title')));
    expect(commentGfx.querySelector('text').textContent.replace(/\s+/g, '')).toContain(TITLE.replace(/\s+/g, ''));
    expect(registry.getGraphics('End_1').querySelector('.fm-badge')).not.toBeNull();

    expect(injected(group())).toEqual([]);
    expect(injected(commentGfx)).toEqual([]);
    expect(injected(registry.getGraphics('End_1'))).toEqual([]);
    // Time for an image to fail to load and for a handler to run.
    await new Promise(resolve => { setTimeout(resolve, 300); });
    expect(globalThis.__fmUntrusted).toBeUndefined();
  });
});
