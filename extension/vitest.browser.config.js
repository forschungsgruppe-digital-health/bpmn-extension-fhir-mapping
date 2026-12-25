import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// `npm run test:panel`: the tests in test/browser/ run in a real browser. The
// other suites use jsdom, which has no layout and no SVG geometry
// (test/helpers/bpmn-js-dom.js fills those gaps). Here nothing is filled in.
//
// The browser is the installed Google Chrome, so nothing is downloaded.
// TEST_BROWSER_CHANNEL=chromium takes the Chromium of Playwright instead
// (`npx playwright install chromium`), as the dev container does.
export default defineConfig({
  // Bundled before the first test. Otherwise Vite finds them one by one and
  // reloads the page each time.
  optimizeDeps: {
    include: [
      'bpmn-js/lib/Modeler',
      'bpmn-js/lib/util/ModelUtil',
      'bpmn-js-native-copy-paste',
      'bpmn-js-properties-panel',
      '@bpmn-io/properties-panel',
      '@bpmn-io/properties-panel/preact',
      '@bpmn-io/properties-panel/preact/hooks'
    ]
  },
  test: {
    include: [ 'test/browser/**/*.browser.test.js' ],
    testTimeout: 30_000,
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright({
        launchOptions: { channel: process.env.TEST_BROWSER_CHANNEL || 'chrome' },
        // native-copy-paste.browser.test.js passes the clipboard of bpmn-js
        // through that of the system, which a page may use only with a permission.
        contextOptions: { permissions: [ 'clipboard-read', 'clipboard-write' ] }
      }),
      instances: [ { browser: 'chromium' } ]
    }
  }
});
