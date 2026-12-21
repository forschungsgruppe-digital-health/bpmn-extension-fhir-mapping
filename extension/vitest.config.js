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
