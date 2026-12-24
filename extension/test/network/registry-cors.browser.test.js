// Loads FHIR packages from the real registries in a real browser. The page of
// the test is served from localhost, so every request is cross-origin and the
// browser applies the same-origin policy: a registry that stops sending CORS
// headers fails here, and nowhere else. curl and Node.js do not apply the
// policy, and the other suites never touch the network.
//
// Not part of `npm run validate`. Run it with `npm run fhir:smoke:browser`
// (vitest.registry.config.js); `FHIR_REGISTRY=<url>` tests a registry of your
// own, for example a mirror, instead of the public ones.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FHIR_REGISTRY,
  FHIR_REGISTRIES,
  FHIR_RELEASES,
  getFhirPackageUrl,
  listFhirPackageVersions,
  loadFhirPackage
} from '../../src/fhir/index.js';

/* global __FHIR_REGISTRIES__ */
const configured = /** @type {string[]} */ (__FHIR_REGISTRIES__);
const registries = configured.length ? configured : [ DEFAULT_FHIR_REGISTRY, FHIR_REGISTRIES.fhir ];

// A small package (79 kB) that every public registry has.
const SMALL = { name: 'hl7.fhir.uv.subscriptions-backport.r4', version: '1.1.0' };
const UNKNOWN = { name: 'example.does.not.exist', version: '0.0.1' };

/** What went wrong, with the kind the user interface would show. */
const explain = (registry, error) => `${registry}: [${error?.kind || error?.name}] ${error?.message}`;

describe.each(registries)('FHIR package registry %s, from a browser', (registry) => {
  it('is another origin than the page, so the browser applies the same-origin policy', () => {
    expect(new URL(registry).origin).not.toBe(window.location.origin);
  });

  it('answers a plain fetch without custom headers with a readable response', async () => {
    // What the loader sends: a simple request without credentials, so no preflight.
    const response = await fetch(getFhirPackageUrl(SMALL.name, SMALL.version, registry), { credentials: 'omit', redirect: 'follow' });
    expect(response.type).toBe('cors');
    expect(response.ok).toBe(true);
    // gzip magic number: the body is readable, not an opaque response
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([ bytes[0], bytes[1] ]).toEqual([ 0x1f, 0x8b ]);
  });

  it('lists the versions of a package', async () => {
    const listing = await listFhirPackageVersions({ name: SMALL.name, registry })
      .catch(error => { throw new Error(explain(registry, error), { cause: error }); });
    expect(listing.versions.map(info => info.version)).toContain(SMALL.version);
  });

  it('delivers a package that the loader unpacks and scans', async () => {
    const index = await loadFhirPackage({ ...SMALL, registry, cache: false })
      .catch(error => { throw new Error(explain(registry, error), { cause: error }); });
    expect(index).toMatchObject(SMALL);
    expect(index.definitions.length).toBeGreaterThan(0);
  });

  it('reports an unknown package as not found, which needs the CORS header on the 404 too', async () => {
    // Without the header on the error response the browser hides the status,
    // and the user reads "could not be reached" instead of "does not know".
    const error = await loadFhirPackage({ ...UNKNOWN, registry, cache: false }).catch(caught => caught);
    expect(explain(registry, error)).toMatch(/\[not-found\]/);
    expect(error.status).toBe(404);
  });
});

describe.runIf(!configured.length)('the default registry, from a browser', () => {
  // What every installation with the default configuration loads first.
  const { corePackage, fhirVersion } = FHIR_RELEASES[0];

  it('delivers the default core package through its redirect', async () => {
    const response = await fetch(getFhirPackageUrl(corePackage, fhirVersion, DEFAULT_FHIR_REGISTRY), { credentials: 'omit' });
    await response.body?.cancel();
    expect(response.ok).toBe(true);
    // A content security policy has to allow the host the registry redirects to.
    expect({ redirected: response.redirected, host: new URL(response.url).host })
      .toEqual({ redirected: true, host: 'packages-cdn.fhir.org' });

    const index = await loadFhirPackage({ name: corePackage, version: fhirVersion, cache: false })
      .catch(error => { throw new Error(explain(DEFAULT_FHIR_REGISTRY, error), { cause: error }); });
    expect(index).toMatchObject({ name: corePackage, version: fhirVersion, fhirVersion });
    expect(index.definitions.filter(definition => definition.kind === 'resource').length).toBeGreaterThan(100);
  });
});
