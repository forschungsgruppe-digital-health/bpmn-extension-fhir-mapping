/**
 * A large synthetic implementation guide for the performance budget
 * (`docs/arc42/10_quality_requirements.md`, NFR-03). Nothing here is real
 * specification content. Plain JavaScript: it runs in Node.js and in a browser.
 *
 * The default size follows the largest packages the loader meets, the FHIR
 * core packages: about 2,000 definitions to keep and about 100 MB unpacked.
 * Most files have the size of a profile with a full snapshot; a few are as
 * large as the largest definitions of a core package.
 */
import { tar } from './tar.js';

const CORE = 'http://hl7.org/fhir/StructureDefinition';
const CANONICAL = 'http://example.org/fhir/large';
const TYPES = [
  'Observation', 'Patient', 'Condition', 'Procedure', 'ServiceRequest', 'Encounter', 'MedicationRequest', 'DiagnosticReport'
];

/** Manifest of the guide. */
export const LARGE_GUIDE = Object.freeze({
  name: 'example.large.ig',
  version: '1.0.0',
  fhirVersions: [ '4.0.1' ],
  type: 'IG',
  title: 'Large synthetic implementation guide',
  canonical: CANONICAL,
  dependencies: { 'hl7.fhir.r4.core': '4.0.1' }
});

/** Number of definitions of {@link largeGuideArchive} by default. */
export const LARGE_GUIDE_DEFINITIONS = 2000;

function elements(type, count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${type}.field${index}`,
    path: `${type}.field${index}`,
    short: `Synthetic element ${index}`,
    definition: 'Synthetic definition text. '.repeat(12),
    min: 0,
    max: '1',
    type: [ { code: 'string' } ],
    constraint: [ {
      key: 'ele-1',
      severity: 'error',
      human: 'Synthetic constraint',
      expression: 'hasValue() or (children().count() > id.count())'
    } ],
    mapping: [ { identity: 'rim', map: 'n/a' } ]
  }));
}

/**
 * The definitions of the guide: three profiles to one extension. Every 250th
 * profile has a snapshot of 2,000 elements, a file of more than 1 MB.
 *
 * @param {number} [count] - Number of definitions.
 * @returns {object[]} StructureDefinition resources.
 */
export function largeGuideResources(count = LARGE_GUIDE_DEFINITIONS) {
  return Array.from({ length: count }, (_, index) => {
    const type = TYPES[index % TYPES.length];
    const extension = index % 4 === 3;
    const id = `${extension ? 'large-extension' : 'large-profile'}-${index}`;
    const snapshot = [ { id: type, path: type }, ...elements(type, index % 250 === 0 ? 2000 : 80) ];
    return {
      resourceType: 'StructureDefinition',
      id,
      url: `${CANONICAL}/StructureDefinition/${id}`,
      name: `${extension ? 'LargeExtension' : 'LargeProfile'}${index}`,
      title: `Synthetic ${type} ${extension ? 'extension' : 'profile'} ${index}`,
      description: 'Synthetic description. '.repeat(20),
      status: 'active',
      fhirVersion: '4.0.1',
      kind: extension ? 'complex-type' : 'resource',
      abstract: false,
      type: extension ? 'Extension' : type,
      baseDefinition: `${CORE}/${extension ? 'Extension' : type}`,
      derivation: 'constraint',
      ...(extension ? { context: [ { type: 'element', expression: type } ] } : {}),
      snapshot: { element: snapshot },
      differential: { element: snapshot.slice(0, 10) }
    };
  });
}

/**
 * The guide as an uncompressed tar archive, with one example resource per
 * definition: files the scanner has to skip.
 *
 * @param {number} [count] - Number of definitions.
 * @returns {Uint8Array} The archive; compress it with gzip to get a package.
 */
export function largeGuideArchive(count = LARGE_GUIDE_DEFINITIONS) {
  const entries = [
    { name: 'package/package.json', content: JSON.stringify(LARGE_GUIDE) },
    { name: 'package/.index.json', content: JSON.stringify({ 'index-version': 2, files: [] }) }
  ];
  largeGuideResources(count).forEach((resource, index) => {
    entries.push({ name: `package/StructureDefinition-${resource.id}.json`, content: JSON.stringify(resource) });
    entries.push({
      name: `package/example/Observation-example-${index}.json`,
      content: JSON.stringify({ resourceType: 'Observation', id: `example-${index}`, status: 'final', note: 'Synthetic. '.repeat(200) })
    });
  });
  return tar(entries);
}
