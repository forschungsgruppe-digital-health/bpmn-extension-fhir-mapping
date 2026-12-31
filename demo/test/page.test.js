// @vitest-environment node

// The built page in a real browser: main.js creates the modeler and connects
// the examples, the switches and the export. The other tests of the demo load
// helper modules only, so a mistake in main.js would pass them.
//
// The browser is the one of `npm run test:panel`: the installed Google Chrome,
// or the Chromium of Playwright with TEST_BROWSER_CHANNEL=chromium.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

let outDir;
let server;
let browser;
let origin;

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'fhir-mapping-demo-'));
  const config = { root, base: '/', logLevel: 'silent', build: { outDir, emptyOutDir: true } };
  await build(config);
  server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || 'chrome' });
}, 120_000);

// The timeouts are long for a machine that is busy with other work.
afterAll(async () => {
  await browser?.close();
  await server?.close();
  if (outDir) await rm(outDir, { recursive: true, force: true });
}, 60_000);

describe('demo page', () => {

  it('opens the first example, switches the comments and exports', async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // The page asks a registry for the FHIR packages. This test does without them.
    await page.route(
      url => url.origin !== origin && url.protocol.startsWith('http'),
      route => route.abort()
    );
    await page.goto(origin);
    await page.locator('#canvas .fm-badge').first().waitFor({ timeout: 10_000 }).catch(() => {});
    expect(errors).toEqual([]);
    expect(await page.locator('#canvas .fm-badge').count()).toBeGreaterThan(0);

    const annotations = page.locator('#canvas .djs-shape[data-element-id^="TextAnnotation"]');
    const before = await annotations.count();
    await page.locator('#toggle-comments').check();
    await expect.poll(() => annotations.count()).toBeGreaterThan(before);

    await page.locator('#btn-export-conceptmap').click();
    await expect.poll(() => page.locator('#export-preview').textContent()).toContain('<ConceptMap');
    expect(errors).toEqual([]);
  }, 60_000);
});
