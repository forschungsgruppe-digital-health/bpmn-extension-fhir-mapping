#!/usr/bin/env node
/**
 * Manual network smoke test of the FHIR package loader against a real
 * registry. NOT part of `npm run verify` (it needs the network and downloads
 * a few megabytes); run it by hand after changing the loader:
 *
 *   node tools/fhir-registry-smoke.mjs [registry-url]
 *
 * It resolves versions, loads a small implementation-guide package and the
 * FHIR Extensions Pack, adds them to a catalog and prints what it found.
 * Exit code 0 means every step succeeded.
 */
import {
  DEFAULT_FHIR_REGISTRY,
  createFhirCatalog,
  listFhirPackageVersions,
  loadFhirPackage,
  resolveFhirPackageVersion
} from '../extension/src/fhir/index.js';

const registry = process.argv[2] || DEFAULT_FHIR_REGISTRY;
const count = index => {
  const counts = {};
  for (const definition of index.definitions) counts[definition.kind] = (counts[definition.kind] || 0) + 1;
  return JSON.stringify(counts);
};

async function main() {
  console.log(`registry: ${registry}`);

  const listing = await listFhirPackageVersions({ name: 'hl7.fhir.uv.extensions.r4', registry });
  console.log(`hl7.fhir.uv.extensions.r4: ${listing.versions.length} versions, latest tag ${listing.latest}`);
  const resolved = await resolveFhirPackageVersion({ name: 'hl7.fhir.uv.extensions.r4', version: '5.x', registry });
  console.log(`  5.x resolves to ${resolved}`);

  let started = Date.now();
  const backport = await loadFhirPackage({ name: 'hl7.fhir.uv.subscriptions-backport.r4', version: '1.1.0', registry });
  console.log(`${backport.name}@${backport.version} (FHIR ${backport.fhirVersion}): ${count(backport)} in ${Date.now() - started} ms`);

  started = Date.now();
  const extensions = await loadFhirPackage({ name: 'hl7.fhir.uv.extensions.r4', version: resolved, registry });
  console.log(`${extensions.name}@${extensions.version} (FHIR ${extensions.fhirVersion}): ${count(extensions)} in ${Date.now() - started} ms`);

  const missing = await loadFhirPackage({ name: 'example.does.not.exist', version: '0.0.1', registry }).catch(error => error);
  if (missing?.kind !== 'not-found') throw new Error(`expected a not-found error, got ${missing?.kind || missing}`);
  console.log(`unknown package: ${missing.kind} (HTTP ${missing.status})`);

  const catalog = createFhirCatalog({ config: { registry, kinds: ['resource', 'profile', 'extension'] } });
  catalog.addPackage(backport);
  catalog.addPackage(extensions);
  const result = await catalog.search({ text: 'subscription', limit: 5 });
  console.log(`catalog: ${catalog.listPackages().map(pkg => `${pkg.name}@${pkg.version}=${pkg.entries}`).join(', ')}`);
  console.log(`search "subscription": ${result.total} matches, first: ${result.entries.map(entry => `${entry.kind}:${entry.name}`).join(', ')}`);
  console.log('fhir-registry-smoke: OK');
}

main().catch(error => {
  console.error(`fhir-registry-smoke: FAILED — ${error.kind ? `[${error.kind}] ` : ''}${error.message}`);
  process.exit(1);
});
