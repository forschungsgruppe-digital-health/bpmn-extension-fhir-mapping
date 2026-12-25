import { configDefaults, defineConfig } from 'vitest/config';

// The bpmn.io libraries are written for bundlers: ES modules without a
// package `type`, with extensionless and directory imports. Tests that load
// the real properties panel let Vite resolve their ES module builds instead
// of handing the CommonJS builds to Node.js.
export default defineConfig({
  resolve: {
    mainFields: [ 'module', 'main' ]
  },
  ssr: {
    resolve: {
      mainFields: [ 'module', 'main' ]
    }
  },
  test: {
    // test/browser/ needs a real browser: `npm run test:panel`
    // (vitest.browser.config.js). test/network/ needs a browser and the FHIR
    // package registries: `npm run fhir:smoke:browser` (vitest.registry.config.js).
    exclude: [ ...configDefaults.exclude, 'test/browser/**', 'test/network/**' ],
    // On a busy machine the tests of the properties panel take longer than
    // the default of 5 seconds.
    testTimeout: 15_000,
    // `npm run test:coverage` measures the published sources and the lint
    // plugin and fails below 80 %. `core/types.js` holds JSDoc typedefs only
    // and is not counted.
    coverage: {
      provider: 'v8',
      include: [ 'src/**/*.js', 'lint/**/*.js' ],
      exclude: [ 'src/core/types.js' ],
      reporter: [ 'text-summary', 'json-summary', 'html' ],
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80
      }
    },
    server: {
      deps: {
        inline: [
          /bpmn-js-properties-panel/,
          /@bpmn-io\//,
          /bpmn-js/,
          /diagram-js/
        ]
      }
    }
  }
});
