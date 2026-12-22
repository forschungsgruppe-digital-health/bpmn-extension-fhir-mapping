#!/usr/bin/env node
/**
 * Manual network smoke test of the FHIR package loader against a real
 * registry. NOT part of `npm run verify` (it needs the network and downloads
 * about 50 MB); run it by hand after changing the loader or the scanner:
 *
 *   node tools/fhir-registry-smoke.mjs [registry-url]
 *
 * It resolves versions, loads the core packages of all releases and two
 * implementation guides, compares the core packages with the test fixtures,
 * creates a catalog that loads by itself, and prints what was found, how large
 * the indexes are and how long it took. Exit code 0 means every step succeeded.
 */
import { readFileSync } from 'node:fs';
import {
  DEFAULT_FHIR_REGISTRY,
  FHIR_RELEASES,
  createFhirCatalog,
  listFhirPackageVersions,
  loadFhirPackage,
  resolveFhirPackageVersion
} from '../extension/src/fhir/index.js';

const registry = process.argv[2] || DEFAULT_FHIR_REGISTRY;

const describe = index => {
  const counts = {};
  for (const { kind } of index.definitions) counts[kind] = (counts[kind] || 0) + 1;
  return `FHIR ${index.fhirVersion}, ${Object.entries(counts).map(([kind, count]) => `${count} ${kind}s`).join(', ')}, ` +
    `index ${Math.round(JSON.stringify(index).length / 1000)} kB`;
};

async function load(reference) {
  const started = Date.now();
  const index = await loadFhirPackage({ ...reference, registry });
  console.log(`${index.name}@${index.version}: ${describe(index)}, ${Date.now() - started} ms`);
  return index;
}

async function main() {
  console.log(`registry: ${registry}`);

  const listing = await listFhirPackageVersions({ name: 'hl7.fhir.uv.extensions.r4', registry });
  const version = await resolveFhirPackageVersion({ name: 'hl7.fhir.uv.extensions.r4', version: '5.x', registry });
  console.log(`hl7.fhir.uv.extensions.r4: ${listing.versions.length} versions, latest tag ${listing.latest}, 5.x is ${version}`);

  for (const { corePackage, fhirVersion } of FHIR_RELEASES) {
    const index = await load({ name: corePackage, version: fhirVersion });
    const fixture = new URL(`../extension/test/fixtures/fhir/${corePackage}-${fhirVersion}.json`, import.meta.url);
    const same = JSON.stringify(index) === JSON.stringify(JSON.parse(readFileSync(fixture, 'utf8')));
    console.log(`  ${same ? 'equals' : 'DIFFERS FROM'} the fixture of the tests`);
    // Another registry may serve another archive of the same version.
    if (!same && registry === DEFAULT_FHIR_REGISTRY) throw new Error('run "npm run fhir:fixtures" and look at the difference');
  }
  const guides = [
    await load({ name: 'de.basisprofil.r4', version: '1.5.0' }),
    await load({ name: 'hl7.fhir.uv.extensions.r4', version })
  ];

  const missing = await loadFhirPackage({ name: 'example.does.not.exist', version: '0.0.1', registry }).catch(error => error);
  if (missing?.kind !== 'not-found') throw new Error(`expected a not-found error, got ${missing?.kind || missing}`);
  console.log(`unknown package: ${missing.kind} (HTTP ${missing.status})`);

  const catalog = createFhirCatalog({
    config: { registry, kinds: ['resource', 'profile', 'extension'] },
    cache: false,
    indexes: guides
  });
  const states = [catalog.getLoadState().status];
  catalog.subscribe(state => states.push(state.status));
  const result = await catalog.search({ text: 'patient', limit: 5 });
  console.log(`catalog: ${[...new Set(states)].join(' → ')}; ${catalog.listPackages().map(pkg => `${pkg.name}@${pkg.version}: ${pkg.entries} entries`).join(', ')}`);
  console.log(`search "patient": ${result.total} matches, first: ${result.entries.map(entry => `${entry.kind} ${entry.name}`).join(', ')}`);
  const facts = await catalog.getReleaseFacts();
  console.log(`release facts of ${facts.package.name}@${facts.package.version}: ${facts.resourceTypes.length} resource types`);
  if (catalog.getLoadErrors().length || catalog.getLoadState().status !== 'ready') throw new Error('the catalog did not load its packages');
  console.log('fhir-registry-smoke: OK');
}

main().catch(error => {
  console.error(`fhir-registry-smoke: FAILED — ${error.kind ? `[${error.kind}] ` : ''}${error.message}`);
  process.exit(1);
});
