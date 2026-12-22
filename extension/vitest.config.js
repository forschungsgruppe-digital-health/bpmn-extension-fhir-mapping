import { defineConfig } from 'vitest/config';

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
    // `npm run test:coverage` measures the published sources and the lint
    // plugin and fails below 80 %. `core/types.js` holds JSDoc typedefs only
    // and the index chunks are generated data, so neither is counted.
    coverage: {
      provider: 'v8',
      include: [ 'src/**/*.js', 'lint/**/*.js' ],
      exclude: [ 'src/core/types.js', 'src/fhir/index-chunks/**' ],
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
