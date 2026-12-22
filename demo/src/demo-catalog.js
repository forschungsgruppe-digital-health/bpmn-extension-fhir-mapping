// A small in-memory FHIR catalog so that the properties panel can be tried by
// hand. It implements the `FhirCatalog` contract of the extension with a
// handful of FHIR R4 resource types and synthetic profile/extension entries;
// it does not load FHIR packages. The real package-backed catalog replaces it
// when the FHIR package loading lands.

const CORE = { name: 'hl7.fhir.r4.core', version: '4.0.1' };
const SYNTHETIC = { name: 'synthetic.example.ig', version: '0.1.0' };

// [ resource type, module level 1–5, workflow pattern ]
const RESOURCES = [
  [ 'Bundle', 1, null ],
  [ 'Binary', 1, null ],
  [ 'CapabilityStatement', 2, null ],
  [ 'StructureDefinition', 2, null ],
  [ 'ValueSet', 2, null ],
  [ 'Patient', 3, null ],
  [ 'Practitioner', 3, null ],
  [ 'PractitionerRole', 3, null ],
  [ 'Organization', 3, null ],
  [ 'Location', 3, null ],
  [ 'Encounter', 3, 'event' ],
  [ 'Appointment', 3, 'request' ],
  [ 'Observation', 4, 'event' ],
  [ 'DiagnosticReport', 4, 'event' ],
  [ 'Procedure', 4, 'event' ],
  [ 'Condition', 4, null ],
  [ 'Specimen', 4, null ],
  [ 'DocumentReference', 4, 'event' ],
  [ 'MedicationRequest', 4, 'request' ],
  [ 'MedicationAdministration', 4, 'event' ],
  [ 'ServiceRequest', 4, 'request' ],
  [ 'Task', 4, 'request' ],
  [ 'CarePlan', 4, 'request' ],
  [ 'Communication', 4, 'event' ],
  [ 'ActivityDefinition', 5, 'definition' ],
  [ 'PlanDefinition', 5, 'definition' ],
  [ 'Questionnaire', 5, 'definition' ],
  [ 'Measure', 5, 'definition' ]
];

const ENTRIES = [
  ...RESOURCES.map(([ name, level, workflowPattern ]) => ({
    name,
    type: name,
    title: name,
    url: `http://hl7.org/fhir/StructureDefinition/${name}`,
    kind: 'resource',
    level,
    workflowPattern,
    fhirVersion: '4.0.1',
    package: CORE
  })),
  {
    name: 'SyntheticLabObservation',
    type: 'Observation',
    title: 'Synthetic laboratory observation (demo profile)',
    url: 'https://example.invalid/fhir/StructureDefinition/synthetic-lab-observation',
    kind: 'profile',
    level: 4,
    workflowPattern: 'event',
    fhirVersion: '4.0.1',
    package: SYNTHETIC
  },
  {
    name: 'SyntheticBackport',
    type: 'Extension',
    title: 'Synthetic cross-version extension (demo)',
    url: 'https://example.invalid/fhir/5.0/StructureDefinition/extension-Synthetic.backport',
    kind: 'extension',
    workflowPattern: null,
    fhirVersion: '4.0.1',
    package: SYNTHETIC
  }
];

function matches(entry, query) {
  const text = (query.text || '').toLowerCase();
  return (!text || [ entry.name, entry.title, entry.type, entry.url ].some(value => value.toLowerCase().includes(text)))
    && (!query.kinds || query.kinds.includes(entry.kind))
    && (!query.levels || query.levels.includes(entry.level))
    && (!query.workflowPatterns || query.workflowPatterns.includes(entry.workflowPattern || 'other'))
    && (!query.fhirVersion || entry.fhirVersion === query.fhirVersion)
    && (!query.packages || query.packages.includes(entry.package.name));
}

export const demoCatalog = {
  async search(query = {}) {
    const found = ENTRIES.filter(entry => matches(entry, query));
    return { entries: query.limit ? found.slice(0, query.limit) : found, total: found.length };
  },
  async get(url) {
    return ENTRIES.find(entry => entry.url === url);
  },
  listPackages() {
    return [ { ...CORE, fhirVersion: '4.0.1' }, { ...SYNTHETIC, fhirVersion: '4.0.1' } ];
  }
};
