import { vi } from 'vitest';
import { isSameFhirRelease } from '../../src/fhir/versions.js';

const R4 = { name: 'hl7.fhir.r4.core', version: '4.0.1' };
const SYNTHETIC_IG = { name: 'synthetic.example.ig', version: '0.1.0' };

function resource(name, category, workflowPattern) {
  return {
    name,
    type: name,
    title: name,
    url: `http://hl7.org/fhir/StructureDefinition/${name}`,
    kind: 'resource',
    ...(category && { category }),
    workflowPattern,
    fhirVersion: '4.0.1',
    package: R4
  };
}

/** Synthetic catalog content: a few core resource types, one profile, two extensions. */
export const STUB_ENTRIES = Object.freeze([
  resource('Bundle', 'Foundation.Other', null),
  resource('CapabilityStatement', 'Foundation.Conformance', null),
  resource('Patient', 'Base.Individuals', null),
  resource('Observation', 'Clinical.Diagnostics', 'event'),
  resource('Procedure', 'Clinical.Summary', 'event'),
  resource('ServiceRequest', 'Clinical.Care Provision', 'request'),
  resource('Task', 'Base.Workflow', 'request'),
  resource('ActivityDefinition', undefined, 'definition'),
  resource('PlanDefinition', undefined, 'definition'),
  {
    name: 'SyntheticVitalSign',
    type: 'Observation',
    title: 'Synthetic vital sign profile',
    url: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign',
    kind: 'profile',
    baseDefinition: 'http://hl7.org/fhir/StructureDefinition/Observation',
    category: 'Clinical.Diagnostics',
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

/** The values an entry has for each criterion of a query; none when it does not state one. */
const CRITERIA = {
  kinds: entry => [ entry.kind ],
  categories: entry => (entry.category ? [ entry.category.split('.')[0], entry.category ] : []),
  workflowPatterns: entry => (entry.workflowPattern ? [ entry.workflowPattern ] : []),
  maturities: entry => (entry.maturity ? [ entry.maturity ] : []),
  standardsStatuses: entry => (entry.standardsStatus ? [ entry.standardsStatus ] : []),
  types: entry => [ entry.type ],
  packages: entry => [ entry.package.name ]
};

function matchesQuery(entry, query = {}) {
  const text = (query.text || '').toLowerCase();
  return (!text || [ entry.name, entry.title, entry.type, entry.url, entry.description ]
    .some(value => (value || '').toLowerCase().includes(text)))
    && Object.entries(CRITERIA).every(([ name, valuesOf ]) => {
      const values = valuesOf(entry);
      return !query[name] || (values.length ? values : [ null ]).some(value => query[name].includes(value));
    });
}

/** Whether an entry belongs to one of these FHIR versions, in any spelling. */
const isOf = (fhirVersions, entry) => !fhirVersions
  || fhirVersions.some(fhirVersion => isSameFhirRelease(fhirVersion, entry.fhirVersion));

/**
 * In-memory `FhirCatalog` with spy functions: the required members only, so
 * no filters, no load state and no FHIR versions to switch. Tests of those use
 * the real catalog (`createFixtureCatalog()`).
 *
 * What it has does what the contract says: core/fhir-catalog-contract.test.js
 * asks it the same questions as the real catalog.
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
      // One result per URL, whatever number of FHIR versions defines it.
      const byUrl = Map.groupBy(entries.filter(entry => isOf(query.fhirVersions, entry)), entry => entry.url);
      const matches = [ ...byUrl.values() ].flatMap(releases => {
        const found = releases.find(entry => matchesQuery(entry, query));
        return found ? [ { ...found, releases } ] : [];
      });
      // The best matches first: names that start with the text.
      const text = (query.text || '').toLowerCase();
      if (text) matches.sort((a, b) => b.name.toLowerCase().startsWith(text) - a.name.toLowerCase().startsWith(text));
      return { entries: query.limit ? matches.slice(0, query.limit) : matches, total: matches.length };
    }),
    get: vi.fn(async (url, { fhirVersions } = {}) => {
      const canonical = url.split('|')[0];
      return entries.find(entry => entry.url === canonical && isOf(fhirVersions, entry));
    }),
    listPackages: vi.fn(() => [ ...loaded ])
  };
  if (loadable) {
    catalog.loadPackage = vi.fn(async ({ name, version }) => {
      loaded.push({ name, version, fhirVersion: '4.0.1' });
    });
  }
  return catalog;
}
