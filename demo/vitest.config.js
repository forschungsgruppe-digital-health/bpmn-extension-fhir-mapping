import { mergeConfig } from 'vitest/config';
import extension from '../extension/vitest.config.js';

// The settings of the extension's tests; bpm-plus-diagnostics imports
// stylesheets only through this demo, and Vite has to resolve them.
export default mergeConfig(extension, {
  test: {
    server: { deps: { inline: [ /bpm-plus-diagnostics/ ] } }
  }
});
