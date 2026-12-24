#!/usr/bin/env node
/**
 * Manual network smoke test of the FHIR package loader against a real
 * registry. NOT part of `npm run verify` (it needs the network and downloads
 * about 40 MB); run it by hand after changing the loader or the scanner:
 *
 *   node tools/fhir-registry-smoke.mjs [registry-url]
 *
 * It resolves versions, loads the core packages of all releases and two
 * implementation guides, compares the core packages with the test fixtures,
 * loads all releases into one catalog in several orders, and prints what was
 * found, how large the indexes are and how long loading and searching took. Exit code 0 means
 * every step succeeded.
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

const list = facets => facets.map(({ value, count }) => `${value ?? 'not stated'} ${count}`).join(', ');

/** One catalog with all releases and a guide must not depend on the order in which packages arrive. */
async function checkCatalog() {
  const versions = FHIR_RELEASES.map(release => release.fhirVersion);
  const packages = [...FHIR_RELEASES.map(release => `${release.corePackage}@${release.fhirVersion}`), 'de.basisprofil.r4@1.5.0'];
  const config = { registry, fhirVersions: versions, packages: packages.slice(-1), kinds: ['resource', 'profile', 'extension'] };
  const answer = async catalog => JSON.stringify([await catalog.search({}), await catalog.facets(), catalog.listPackages(), catalog.getLoadState()]);

  // loads by itself; the packages are in memory from the steps before
  const catalog = createFhirCatalog({ config });
  const states = [catalog.getLoadState().status];
  catalog.subscribe(state => states.push(state.status));
  const started = Date.now();
  const facets = await catalog.facets();
  console.log(`catalog: ${[...new Set(states)].join(' → ')} in ${Date.now() - started} ms`);
  if (catalog.getLoadState().status !== 'ready') throw new Error('the catalog did not load its packages');
  console.log(`  ${catalog.listPackages().map(pkg => `${pkg.name}@${pkg.version}: ${pkg.entries} entries`).join(', ')}`);
  for (const [name, values] of Object.entries(facets)) {
    if (name !== 'total' && name !== 'types') console.log(`  ${name}: ${list(values)}`);
  }
  console.log(`  ${facets.total} results, ${facets.types.length} types`);
  // The budget for these times is in docs/arc42/10_quality_requirements.md.
  for (const text of ['', 'p', 'observation', 'blood pressure']) {
    const searchStarted = performance.now();
    const { total } = await catalog.search({ text, limit: 50 });
    console.log(`  search "${text}": ${total} results in ${(performance.now() - searchStarted).toFixed(1)} ms`);
  }

  const expected = await answer(catalog);
  for (const order of [[3, 2, 1, 0], [1, 3, 0, 2]]) {
    const other = createFhirCatalog({ config, autoLoad: false });
    for (const position of order) await other.loadPackage(packages[position]);
    if (await answer(other) !== expected) throw new Error(`the catalog answers differently when loaded in the order ${order}`);
  }
  console.log('  the same answers in every loading order');

  for (const version of versions) {
    const facts = await catalog.getReleaseFacts(version);
    const { total } = await catalog.search({ kinds: ['resource'], fhirVersions: [version] });
    console.log(`  FHIR ${version}: ${facts.resourceTypes.length} resource types`);
    if (facts.resourceTypes.length !== total) throw new Error('the release facts and the catalog disagree');
  }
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
  await load({ name: 'de.basisprofil.r4', version: '1.5.0' });
  await load({ name: 'hl7.fhir.uv.extensions.r4', version });

  const missing = await loadFhirPackage({ name: 'example.does.not.exist', version: '0.0.1', registry }).catch(error => error);
  if (missing?.kind !== 'not-found') throw new Error(`expected a not-found error, got ${missing?.kind || missing}`);
  console.log(`unknown package: ${missing.kind} (HTTP ${missing.status})`);

  await checkCatalog();
  console.log('fhir-registry-smoke: OK');
}

main().catch(error => {
  console.error(`fhir-registry-smoke: FAILED — ${error.kind ? `[${error.kind}] ` : ''}${error.message}`);
  process.exit(1);
});
