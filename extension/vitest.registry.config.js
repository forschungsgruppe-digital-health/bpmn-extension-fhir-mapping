import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// `npm run fhir:smoke:browser`: the test in test/network/ loads FHIR packages
// from the real registries in a real browser. Only a browser applies the
// same-origin policy, so only this tells whether a registry allows
// cross-origin requests (CORS). It needs the network and is therefore NOT part
// of `npm run validate`; the workflow registry-smoke.yml runs it once a week.
//
// FHIR_REGISTRY=https://fhir-packages.example.org tests that registry instead
// of the public ones, for example a mirror of your own; several are separated
// by commas.
//
// The browser is chosen as in vitest.browser.config.js.
const registries = (process.env.FHIR_REGISTRY || '').split(',').map(url => url.trim()).filter(Boolean);

export default defineConfig({
  define: {
    __FHIR_REGISTRIES__: JSON.stringify(registries)
  },
  test: {
    include: [ 'test/network/**/*.browser.test.js' ],
    // A core package is 4.5 MB; a slow line must not look like a CORS failure.
    testTimeout: 180_000,
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright({
        launchOptions: { channel: process.env.TEST_BROWSER_CHANNEL || 'chrome' }
      }),
      instances: [ { browser: 'chromium' } ]
    }
  }
});
