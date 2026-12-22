// The FHIR core packages for tests: real content from test/fixtures/fhir/, no
// network.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFhirCatalog, createFhirReleaseFacts, getFhirRelease } from '../../src/fhir/index.js';

// Not `new URL(…, import.meta.url)`: in a jsdom test Vite rewrites that expression.
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fhir');
const indexes = new Map();

/** Index of a core package, by FHIR version or release label (`4.0.1`, `R4`). Shared: do not change it. */
export function readCoreIndex(fhirVersion = '4.0.1') {
  const release = getFhirRelease(fhirVersion);
  if (!release) throw new Error(`There is no fixture for FHIR ${fhirVersion}.`);
  if (!indexes.has(release.fhirVersion)) {
    const file = join(FIXTURES, `${release.corePackage}-${release.fhirVersion}.json`);
    indexes.set(release.fhirVersion, JSON.parse(readFileSync(file, 'utf8')));
  }
  return indexes.get(release.fhirVersion);
}

/** Indexes of all three core packages, for a catalog or module that switches the FHIR version. */
export function readCoreIndexes() {
  return [ '4.0.1', '4.3.0', '5.0.0' ].map(readCoreIndex);
}

/** A `fetch` that fails the test which causes a request. */
export async function noNetwork(url) {
  throw new Error(`unexpected network request: ${url}`);
}

/**
 * The real catalog, ready at once and without any request.
 *
 * Takes the options of `createFhirCatalog()`. The core packages of all three
 * releases are supplied: the catalog holds those of its active FHIR versions,
 * the others are answered by `loadPackage()` and `getReleaseFacts()`.
 */
export function createFixtureCatalog(options = {}) {
  return createFhirCatalog({
    fetch: noNetwork,
    ...options,
    indexes: [ ...readCoreIndexes(), ...(options.indexes || []) ]
  });
}

/** Release facts of a core package without a catalog. */
export function readReleaseFacts(fhirVersion = '4.0.1') {
  return createFhirReleaseFacts(readCoreIndex(fhirVersion));
}
