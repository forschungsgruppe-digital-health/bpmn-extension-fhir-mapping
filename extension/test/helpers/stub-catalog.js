import { vi } from 'vitest';

const R4 = { name: 'hl7.fhir.r4.core', version: '4.0.1' };
const SYNTHETIC_IG = { name: 'synthetic.example.ig', version: '0.1.0' };

function resource(name, level, workflowPattern, module) {
  return {
    name,
    type: name,
    title: name,
    url: `http://hl7.org/fhir/StructureDefinition/${name}`,
    kind: 'resource',
    level,
    module,
    workflowPattern,
    fhirVersion: '4.0.1',
    package: R4
  };
}

/** Synthetic catalog content: a few core resource types, one profile, two extensions. */
export const STUB_ENTRIES = Object.freeze([
  resource('Bundle', 1, null, 'Foundation'),
  resource('CapabilityStatement', 2, null, 'Conformance'),
  resource('Patient', 3, null, 'Administration'),
  resource('Observation', 4, 'event', 'Diagnostics'),
  resource('Procedure', 4, 'event', 'Clinical'),
  resource('ServiceRequest', 4, 'request', 'Workflow'),
  resource('Task', 4, 'request', 'Workflow'),
  resource('ActivityDefinition', 5, 'definition', 'Clinical Reasoning'),
  resource('PlanDefinition', 5, 'definition', 'Clinical Reasoning'),
  {
    name: 'SyntheticVitalSign',
    type: 'Observation',
    title: 'Synthetic vital sign profile',
    url: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign',
    kind: 'profile',
    baseDefinition: 'http://hl7.org/fhir/StructureDefinition/Observation',
    level: 4,
    workflowPattern: 'event',
    fhirVersion: '4.0.1',
    package: SYNTHETIC_IG
  },
  {
    name: 'SyntheticBackport',
    type: 'Extension',
    title: 'Synthetic R5 backport extension',
    url: 'https://example.invalid/fhir/5.0/StructureDefinition/extension-Synthetic.backport',
    kind: 'extension',
    workflowPattern: null,
    fhirVersion: '4.0.1',
    package: SYNTHETIC_IG
  },
  {
    name: 'SyntheticPriority',
    type: 'Extension',
    title: 'Synthetic priority extension',
    url: 'https://example.invalid/fhir/StructureDefinition/synthetic-priority',
    kind: 'extension',
    workflowPattern: null,
    fhirVersion: '4.0.1',
    package: SYNTHETIC_IG
  }
]);

export function matchesQuery(entry, query = {}) {
  const text = (query.text || '').toLowerCase();
  const pattern = entry.workflowPattern || 'other';
  return (!text || [ entry.name, entry.title, entry.type, entry.url ]
    .some(value => (value || '').toLowerCase().includes(text)))
    && (!query.kinds || query.kinds.includes(entry.kind))
    && (!query.levels || query.levels.includes(entry.level))
    && (!query.workflowPatterns || query.workflowPatterns.includes(pattern))
    && (!query.fhirVersion || entry.fhirVersion === query.fhirVersion)
    && (!query.packages || query.packages.includes(entry.package.name));
}

/**
 * In-memory `FhirCatalog` with spy functions.
 *
 * @param {object} [options]
 * @param {boolean} [options.loadable] - Add `loadPackage`.
 * @param {object[]} [options.entries] - Catalog content.
 * @param {object[]} [options.packages] - Result of `listPackages()`.
 */
export function createStubCatalog({ loadable = false, entries = STUB_ENTRIES, packages } = {}) {
  const loaded = packages || [
    { ...R4, fhirVersion: '4.0.1' },
    { ...SYNTHETIC_IG, fhirVersion: '4.0.1' }
  ];
  const catalog = {
    search: vi.fn(async (query = {}) => {
      const matches = entries.filter(entry => matchesQuery(entry, query));
      return {
        entries: query.limit ? matches.slice(0, query.limit) : matches,
        total: matches.length
      };
    }),
    get: vi.fn(async (url) => entries.find(entry => entry.url === url)),
    listPackages: vi.fn(() => [ ...loaded ])
  };
  if (loadable) {
    catalog.loadPackage = vi.fn(async ({ name, version }) => {
      loaded.push({ name, version, fhirVersion: '4.0.1' });
    });
  }
  return catalog;
}
