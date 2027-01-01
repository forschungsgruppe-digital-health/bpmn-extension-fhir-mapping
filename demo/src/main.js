import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';
import '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel.css';
import './style.css';

import BpmnModeler from 'bpmn-js/lib/Modeler';
import {
  BpmnPropertiesPanelModule,
  BpmnPropertiesProviderModule
} from 'bpmn-js-properties-panel';

// The extension, wired the way a consumer wires it. The composition root
// returns one bpmn-js module: the FHIR catalog (loads and scans the core package
// of every active FHIR version), the "FHIR mapping" properties-panel group, the
// FM badges and the generated comments.
import {
  createDefaultFhirMappingModule,
  FhirMappingModdleDescriptor
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';
import {
  BADGES_CHANGED_EVENT,
  COMMENTS_CHANGED_EVENT
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/diagram';
import {
  exportConceptMap,
  exportFhirXml
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
import { getFhirReleaseLabel } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';
import {
  createTranslateModule,
  FHIR_MAPPING_TRANSLATIONS
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/i18n';
import { FHIR_MAPPING_ERROR_EVENT } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/properties-panel';

// bpmn-extension-medical-terminology is NOT a dependency of this demo. Its
// moddle descriptor (a copy kept with the extension's test fixtures, see
// demo/README.md) is registered so that
// `mt:` data in the examples is typed, round-trips, and can be bound to a FHIR
// element with `annotationRef`. The terminology editor itself is not here.
import medicalTerminologyModdle from '../../extension/test/fixtures/medical-terminology.moddle.json';

import { DIAGNOSTICS_CONFIG, diagnosticsModules, mountFindingsList } from './diagnostics.js';
import { showExport } from './export-dialog.js';
import { connectExportFindings } from './export-findings.js';
import { connectFhirVersions, describeVersion } from './fhir-versions.js';
import { connectDiagramFit } from './fit-diagram.js';
import { importOrKeepDiagram } from './open-diagram.js';
import { trackUnsavedChanges } from './unsaved-changes.js';
import twoFhirVersions from './examples/two-fhir-versions.bpmn?raw';
import referralPathway from '../../examples/valid/referral-pathway.bpmn?raw';
import labOrder from '../../examples/valid/lab-order.bpmn?raw';
import terminologyAndMapping from '../../examples/valid/terminology-and-fhir-mapping.bpmn?raw';
import minimal from '../../examples/valid/minimal-valid.bpmn?raw';

const SAMPLES = {
  'referral-pathway': { label: 'Referral pathway', xml: referralPathway },
  'lab-order': { label: 'Laboratory order', xml: labOrder },
  'terminology-and-fhir-mapping': { label: 'Vital sign with terminology', xml: terminologyAndMapping },
  'two-fhir-versions': {
    label: 'Two FHIR versions (R4, R5)',
    xml: twoFhirVersions,
    fhirVersions: [ '4.0.1', '5.0.0' ]
  },
  minimal: { label: 'Minimal: one mapping', xml: minimal },
  empty: { label: 'Empty diagram' }
};

const $ = (selector) => document.querySelector(selector);
const statusOutput = $('#status');

function setStatus(message, { error = false } = {}) {
  statusOutput.textContent = message;
  // The toolbar has one line for it and cuts it off at the end.
  statusOutput.title = message;
  statusOutput.classList.toggle('toolbar__status--error', error);
}

// `?lang=de` shows the group of the extension in German. The demo's own texts
// and those of bpmn-js stay English: the demo has no dictionary for them.
const language = new URLSearchParams(window.location.search).get('lang') || '';
const translations = Object.hasOwn(FHIR_MAPPING_TRANSLATIONS, language) ? FHIR_MAPPING_TRANSLATIONS[language] : undefined;

const modeler = new BpmnModeler({
  container: '#canvas',
  propertiesPanel: { parent: '#properties' },
  additionalModules: [
    BpmnPropertiesPanelModule,
    BpmnPropertiesProviderModule,
    ...(translations ? [ createTranslateModule(translations) ] : []),
    // The FHIR packages load when the page opens and are kept in the browser's
    // IndexedDB. The notice in index.html names this registry and the host it
    // redirects to; change both together.
    createDefaultFhirMappingModule({
      fhirVersions: [ 'R4' ],
      registry: 'https://packages2.fhir.org/packages',
      // Offer profiles and extensions as well as resource types. Profiles come
      // from the packages you load; the core packages contribute a few.
      kinds: [ 'resource', 'profile', 'extension' ]
    }),
    ...diagnosticsModules
  ],
  bpmPlusDiagnostics: DIAGNOSTICS_CONFIG,
  moddleExtensions: {
    fm: FhirMappingModdleDescriptor,
    mt: medicalTerminologyModdle
  }
});

const eventBus = modeler.get('eventBus');
const fhirMapping = modeler.get('fhirMappingServices');
const badges = modeler.get('fhirMappingBadgeRenderer');
const comments = modeler.get('fhirMappingCommentVisibility');

const fitDiagram = connectDiagramFit(modeler);
const versionControls = connectFhirVersions({ services: fhirMapping, eventBus, setStatus });
const findingsList = mountFindingsList(modeler, $('#findings'));
const exportFindings = connectExportFindings(modeler);
const unsaved = trackUnsavedChanges(modeler);

let fileName = 'diagram.bpmn';

// ─── Diagram: examples, open, save ───────────────────────────

/** @returns {Promise<boolean>} Whether the diagram was opened. */
async function openDiagram(xml, name) {
  try {
    const { warnings } = xml === undefined ? await modeler.createDiagram() : await importOrKeepDiagram(modeler, xml);
    unsaved.reset();
    fitDiagram();
    fileName = name;
    setStatus(warnings.length
      ? `Opened ${name} with ${warnings.length} import warning(s); see the findings below the diagram.`
      : `Opened ${name}.`);
    if (warnings.length) {
      console.warn('BPMN import warnings', warnings);
      findingsList.expand();
    }
    return true;
  } catch (error) {
    console.error('Failed to open the diagram', error);
    setStatus(`Could not open ${name}: ${error.message}. The open diagram stays.`, { error: true });
    findingsList.expand();
    return false;
  }
}

const sampleSelect = $('#sample-select');
const reloadButton = $('#btn-reload-sample');
let shownSample = '';

/** Show in the list which example is open; without a key, none of them. */
function showSample(key = '') {
  shownSample = key;
  sampleSelect.value = key;
  reloadButton.disabled = !key;
}

async function openSample(chosen) {
  const key = Object.hasOwn(SAMPLES, chosen) ? chosen : 'referral-pathway';
  const sample = SAMPLES[key];
  showSample(key);
  await openDiagram(sample.xml, sample.xml === undefined ? 'diagram.bpmn' : `${key}.bpmn`);
  // An example for certain FHIR versions switches them on; that loads their core packages.
  if (sample.fhirVersions) await versionControls.activate(sample.fhirVersions);
}

function download(content, name, type = 'application/xml') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([ content ], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

for (const [ key, sample ] of Object.entries(SAMPLES)) {
  sampleSelect.append(new Option(sample.label, key));
}
sampleSelect.addEventListener('change', () => {
  if (unsaved.mayReplace()) openSample(sampleSelect.value);
  else showSample(shownSample);
});
// Choosing the entry the list already shows is no change. The button says that
// the changes are lost, so it does not ask.
reloadButton.addEventListener('click', () => openSample(sampleSelect.value));

$('#btn-open').addEventListener('click', () => $('#file-input').click());
$('#file-input').addEventListener('change', async (event) => {
  const [ file ] = event.target.files;
  event.target.value = '';
  if (!file || !unsaved.mayReplace()) return;
  if (await openDiagram(await file.text(), file.name)) showSample();
});

$('#btn-save').addEventListener('click', async () => {
  try {
    const { xml } = await modeler.saveXML({ format: true });
    download(xml, fileName);
    unsaved.reset();
    setStatus(`Saved ${fileName}.`);
  } catch (error) {
    console.error('Failed to save the diagram', error);
    setStatus(`Could not save the diagram: ${error.message}`, { error: true });
  }
});

// Closing or reloading the page; the browser words the question.
window.addEventListener('beforeunload', (event) => {
  if (unsaved.exist()) event.preventDefault();
});

// ─── Badges and generated comments ───────────────────────────

const badgeToggle = $('#toggle-badges');
const commentToggle = $('#toggle-comments');

function syncToggles() {
  badgeToggle.checked = badges.isVisible();
  commentToggle.checked = comments.isVisible();
}

badgeToggle.addEventListener('change', () => badges.setVisible(badgeToggle.checked));
commentToggle.addEventListener('change', () => comments.setVisible(commentToggle.checked));
// The same switches exist in the properties panel; follow them.
eventBus.on([ BADGES_CHANGED_EVENT, COMMENTS_CHANGED_EVENT, 'import.done' ], syncToggles);

// ─── Export ──────────────────────────────────────────────────

async function runExport(what, action) {
  setStatus(`Exporting ${what}…`);
  try {
    const warnings = await action();
    setStatus(`Exported ${what} with ${warnings.length} warning(s).`);
  } catch (error) {
    console.error(`The export of ${what} failed`, error);
    setStatus(`The export of ${what} failed: ${error.message}`, { error: true });
  }
}

/** For example `lab-order.r4.fhir.xml`. */
function exportName(...suffixes) {
  return [ fileName.replace(/\.(bpmn|xml)$/i, '') || 'diagram', ...suffixes, 'xml' ].join('.');
}

// One FHIR version: the one chosen beside the button. The export reads the
// structure of the release from its core package and waits while that is loading.
$('#btn-export-fhir').addEventListener('click', () => {
  const version = versionControls.getExportVersion();
  return runExport(`FHIR XML for FHIR ${describeVersion(version)}`, async () => {
    // The export reads the diagram once the package is there. Wait for it here, so that
    // an edit made meanwhile is part of the export and does not outdate its warnings.
    await fhirMapping.catalog.getReleaseFacts(version);
    const reportWarnings = exportFindings.begin();
    const { xml, warnings, fhirVersion } = await exportFhirXml(modeler.getDefinitions(), {
      fhirVersion: version, catalog: fhirMapping.catalog, includeTerminology: true
    });
    if (reportWarnings(warnings, describeVersion(fhirVersion)) && warnings.length) findingsList.expand();
    showExport({
      title: `Export FHIR XML — ${describeVersion(fhirVersion)}`,
      summary: 'Bundle with PlanDefinition and ActivityDefinition resources. One export writes one FHIR version; '
        + 'mappings for other versions are left out or reported.',
      xml,
      warnings,
      fileName: exportName((getFhirReleaseLabel(fhirVersion) || fhirVersion).toLowerCase(), 'fhir'),
      download,
      onSelectElement: selectElement
    });
    return warnings;
  });
});

$('#btn-export-conceptmap').addEventListener('click', () => runExport('the ConceptMap', async () => {
  const { xml, warnings } = await exportConceptMap(modeler.getDefinitions());
  showExport({
    title: 'Export ConceptMap (experimental)',
    summary: 'All mappings of the diagram, for every FHIR version, as one ConceptMap in the form of FHIR R4. '
      + 'The diagram stores them in the same form, element by element.',
    xml,
    warnings,
    fileName: exportName('conceptmap'),
    download,
    onSelectElement: selectElement
  });
  return warnings;
}));

function selectElement(id) {
  const element = modeler.get('elementRegistry').get(id);
  if (!element) return false;
  modeler.get('selection').select(element);
  modeler.get('canvas').scrollToElement(element);
  return true;
}

// ─── Status ──────────────────────────────────────────────────

eventBus.on(FHIR_MAPPING_ERROR_EVENT, ({ operation, error }) => {
  setStatus(`FHIR mapping (${operation}): ${error?.message || 'unknown error'}`, { error: true });
});

// For trying things in the browser console.
window.modeler = modeler;

syncToggles();
openSample(sampleSelect.value);
