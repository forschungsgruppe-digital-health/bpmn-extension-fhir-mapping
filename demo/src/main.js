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
// of the configured release), the "FHIR mapping" properties-panel group, the FM
// badges and the generated comments.
import {
  createDefaultFhirMappingModule,
  fhirMappingModdle
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/modeler';
import {
  exportConceptMap,
  exportFhirXml,
  toFhirXml
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
import {
  SUPPORTED_FHIR_VERSIONS,
  getFhirReleaseLabel
} from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/fhir';

// bpmn-extension-medical-terminology is published to GitHub Packages only and
// is NOT a dependency of this demo. Its moddle descriptor (a copy kept with
// the extension's test fixtures, see demo/README.md) is registered so that
// `mt:` data in the examples is typed, round-trips, and can be bound to a FHIR
// element with `annotationRef`. The terminology editor itself is not here.
import medicalTerminologyModdle from '../../extension/test/fixtures/medical-terminology.moddle.json';

import { showExport } from './export-dialog.js';
import referralPathway from '../../examples/valid/referral-pathway.bpmn?raw';
import labOrder from '../../examples/valid/lab-order.bpmn?raw';
import terminologyAndMapping from '../../examples/valid/terminology-and-fhir-mapping.bpmn?raw';
import minimal from '../../examples/valid/minimal-valid.bpmn?raw';

const SAMPLES = {
  'referral-pathway': {
    label: 'Referral pathway — mappings, extensions, element mappings, mt: binding',
    xml: referralPathway
  },
  'lab-order': { label: 'Laboratory order — profile and cross-version extension', xml: labOrder },
  'terminology-and-fhir-mapping': {
    label: 'Vital sign — mt: annotation bound with annotationRef',
    xml: terminologyAndMapping
  },
  minimal: { label: 'Minimal — one mapping', xml: minimal },
  empty: { label: 'Empty diagram' }
};

const DEFAULT_FHIR_VERSION = '4.0.1';

const $ = (selector) => document.querySelector(selector);
const statusOutput = $('#status');

function setStatus(message, { error = false } = {}) {
  statusOutput.textContent = message;
  statusOutput.classList.toggle('toolbar__status--error', error);
}

const modeler = new BpmnModeler({
  container: '#canvas',
  propertiesPanel: { parent: '#properties' },
  additionalModules: [
    BpmnPropertiesPanelModule,
    BpmnPropertiesProviderModule,
    createDefaultFhirMappingModule({
      fhirVersion: DEFAULT_FHIR_VERSION,
      // Offer profiles and extensions as well as resource types. Profiles come
      // from the packages you load; the core packages contribute a few.
      kinds: [ 'resource', 'profile', 'extension' ]
    })
  ],
  moddleExtensions: {
    fm: fhirMappingModdle,
    mt: medicalTerminologyModdle
  }
});

const eventBus = modeler.get('eventBus');
const fhirMapping = modeler.get('fhirMappingServices');
const badges = modeler.get('fhirMappingBadgeRenderer');
const comments = modeler.get('fhirMappingCommentVisibility');

let fileName = 'diagram.bpmn';

// ─── Diagram: examples, open, save ───────────────────────────

async function openDiagram(xml, name) {
  try {
    const { warnings } = xml === undefined ? await modeler.createDiagram() : await modeler.importXML(xml);
    modeler.get('canvas').zoom('fit-viewport');
    fileName = name;
    setStatus(warnings.length
      ? `Opened ${name} with ${warnings.length} import warning(s); see the browser console.`
      : `Opened ${name}.`);
    if (warnings.length) console.warn('BPMN import warnings', warnings);
  } catch (error) {
    console.error('Failed to open the diagram', error);
    setStatus(`Could not open ${name}: ${error.message}`, { error: true });
  }
}

function openSample(key) {
  const sample = SAMPLES[key] || SAMPLES['referral-pathway'];
  return openDiagram(sample.xml, sample.xml === undefined ? 'diagram.bpmn' : `${key}.bpmn`);
}

function download(content, name, type = 'application/xml') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([ content ], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

const sampleSelect = $('#sample-select');
for (const [ key, sample ] of Object.entries(SAMPLES)) {
  sampleSelect.append(new Option(sample.label, key));
}
sampleSelect.addEventListener('change', () => openSample(sampleSelect.value));

$('#btn-open').addEventListener('click', () => $('#file-input').click());
$('#file-input').addEventListener('change', async (event) => {
  const [ file ] = event.target.files;
  event.target.value = '';
  if (file) await openDiagram(await file.text(), file.name);
});

$('#btn-save').addEventListener('click', async () => {
  try {
    const { xml } = await modeler.saveXML({ format: true });
    download(xml, fileName);
    setStatus(`Saved ${fileName}.`);
  } catch (error) {
    console.error('Failed to save the diagram', error);
    setStatus(`Could not save the diagram: ${error.message}`, { error: true });
  }
});

// ─── FHIR version ────────────────────────────────────────────

const versionSelect = $('#fhir-version');
for (const version of SUPPORTED_FHIR_VERSIONS) {
  versionSelect.append(new Option(`${getFhirReleaseLabel(version)} (${version})`, version));
}
versionSelect.value = fhirMapping.config.fhirVersion;
versionSelect.addEventListener('change', async () => {
  const version = versionSelect.value;
  versionSelect.disabled = true;
  try {
    // A new catalog for that release replaces the current one; packages loaded
    // for the previous release are dropped. Mappings in the diagram keep the
    // version they were created with.
    await fhirMapping.setFhirVersion(version);
    setStatus(`The catalog now offers FHIR ${getFhirReleaseLabel(version)} (${version}).`);
  } catch (error) {
    console.error('Failed to switch the FHIR version', error);
    setStatus(`Could not switch to FHIR ${version}: ${error.message}`, { error: true });
    versionSelect.value = fhirMapping.config.fhirVersion;
  } finally {
    versionSelect.disabled = false;
  }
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
eventBus.on([ 'fhirMapping.badges.changed', 'fhirMapping.comments.changed', 'import.done' ], syncToggles);

// ─── Export ──────────────────────────────────────────────────

function baseName() {
  return fileName.replace(/\.(bpmn|xml)$/i, '') || 'diagram';
}

function exportOptions() {
  return {
    // The export writes the release chosen above and asks the same catalog
    // for the workflow pattern of each mapping target.
    fhirVersion: fhirMapping.config.fhirVersion,
    catalog: fhirMapping.catalog,
    includeTerminology: true
  };
}

$('#btn-export-fhir').addEventListener('click', async () => {
  try {
    const { xml, warnings, fhirVersion } = await exportFhirXml(modeler.getDefinitions(), exportOptions());
    showExport({
      title: 'Export FHIR XML',
      summary: `Bundle with PlanDefinition and ActivityDefinition resources, FHIR ${getFhirReleaseLabel(fhirVersion)} (${fhirVersion}).`,
      xml,
      warnings,
      fileName: `${baseName()}.fhir.xml`,
      download,
      onSelectElement: selectElement
    });
    setStatus(`Exported FHIR XML with ${warnings.length} warning(s).`);
  } catch (error) {
    console.error('FHIR export failed', error);
    setStatus(`The FHIR export failed: ${error.message}`, { error: true });
  }
});

$('#btn-export-conceptmap').addEventListener('click', async () => {
  try {
    const { conceptMap, warnings, fhirVersion } = await exportConceptMap(modeler.getDefinitions(), exportOptions());
    showExport({
      title: 'Export ConceptMap (experimental)',
      summary: `ConceptMap from BPMN element types to FHIR resource types, FHIR ${getFhirReleaseLabel(fhirVersion)} (${fhirVersion}). Documentation only; the extension does not read it back.`,
      xml: toFhirXml(conceptMap, { facts: await fhirMapping.catalog.getReleaseFacts(fhirVersion) }),
      warnings,
      fileName: `${baseName()}.conceptmap.xml`,
      download,
      onSelectElement: selectElement
    });
    setStatus(`Exported a ConceptMap with ${warnings.length} warning(s).`);
  } catch (error) {
    console.error('ConceptMap export failed', error);
    setStatus(`The ConceptMap export failed: ${error.message}`, { error: true });
  }
});

function selectElement(id) {
  const element = modeler.get('elementRegistry').get(id);
  if (!element) return false;
  modeler.get('selection').select(element);
  modeler.get('canvas').scrollToElement(element);
  return true;
}

// ─── Status ──────────────────────────────────────────────────

eventBus.on('fhirMapping.error', ({ operation, error }) => {
  setStatus(`FHIR mapping (${operation}): ${error?.message || 'unknown error'}`, { error: true });
});
eventBus.on('fhirMapping.packages.changed', (event) => {
  if (event.package) setStatus(`Loaded FHIR package ${event.package.name}@${event.package.version}.`);
});

$('#registry-host').textContent = new URL(fhirMapping.config.registry).host;

// For trying things in the browser console.
window.modeler = modeler;

syncToggles();
openSample(sampleSelect.value);
