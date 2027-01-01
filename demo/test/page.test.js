// @vitest-environment node

// The built page in a real browser: main.js creates the modeler and connects
// the examples, the switches and the export. The other tests of the demo load
// helper modules only, so a mistake in main.js would pass them.
//
// The browser is the one of `npm run test:panel`: the installed Google Chrome,
// or the Chromium of Playwright with TEST_BROWSER_CHANNEL=chromium.

import { mkdtemp, readFile, rm } from 'node:fs/promises';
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

async function openPage() {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // The page asks a registry for the FHIR packages. These tests do without them.
  await page.route(
    url => url.origin !== origin && url.protocol.startsWith('http'),
    route => route.abort()
  );
  await page.goto(origin);
  await page.locator('#canvas .fm-badge').first().waitFor({ timeout: 10_000 }).catch(() => {});
  expect(errors).toEqual([]);
  return { page, errors };
}

describe('demo page', () => {

  it('opens the first example, switches the comments and exports', async () => {
    const { page, errors } = await openPage();
    expect(await page.locator('#canvas .fm-badge').count()).toBeGreaterThan(0);

    const annotations = page.locator('#canvas .djs-shape[data-element-id^="TextAnnotation"]');
    const before = await annotations.count();
    await page.locator('#toggle-comments').check();
    await expect.poll(() => annotations.count()).toBeGreaterThan(before);

    await page.locator('#btn-export-conceptmap').click();
    await expect.poll(() => page.locator('#export-preview').textContent()).toContain('<ConceptMap');
    expect(errors).toEqual([]);
  }, 60_000);

  it('asks before unsaved changes are lost', async () => {
    const { page, errors } = await openPage();
    const questions = [];
    let answer = false;
    page.on('dialog', async dialog => {
      questions.push(dialog.type());
      await (answer ? dialog.accept() : dialog.dismiss());
    });
    const list = page.locator('#sample-select');
    const shape = id => page.locator(`#canvas .djs-shape[data-element-id="${id}"]`);
    const canUndo = () => page.evaluate(() => window.modeler.get('commandStack').canUndo());
    const open = (name, buffer) => page.locator('#file-input')
      .setInputFiles({ name, mimeType: 'application/xml', buffer });

    // An unchanged diagram is replaced without a question.
    await list.selectOption('lab-order');
    await shape('Task_OrderTest').waitFor();
    expect(questions).toEqual([]);

    // After "Cancel", the changed diagram, its undo steps and the entry of the list stay.
    await page.locator('#toggle-comments').check();
    await list.selectOption('minimal');
    await expect.poll(() => questions).toEqual([ 'confirm' ]);
    expect(await list.inputValue()).toBe('lab-order');
    const other = await readFile(new URL('../../examples/valid/minimal-valid.bpmn', import.meta.url));
    await open('other.bpmn', other);
    await expect.poll(() => questions).toEqual([ 'confirm', 'confirm' ]);
    // The browser asks the same way when the tab is closed.
    await page.evaluate(() => window.location.reload());
    await expect.poll(() => questions).toEqual([ 'confirm', 'confirm', 'beforeunload' ]);
    expect(await shape('Task_OrderTest').count()).toBe(1);
    expect(await canUndo()).toBe(true);

    // Saved changes are not lost.
    questions.length = 0;
    const download = page.waitForEvent('download');
    await page.locator('#btn-save').click();
    await download;
    await expect.poll(() => page.locator('#status').textContent()).toBe('Saved lab-order.bpmn.');
    await open('other.bpmn', other);
    await shape('Task_1').waitFor();
    expect(questions).toEqual([]);

    // After "OK", the other diagram opens.
    await page.locator('#toggle-comments').check();
    answer = true;
    await list.selectOption('lab-order');
    await shape('Task_OrderTest').waitFor();
    expect(questions).toEqual([ 'confirm' ]);
    expect(errors).toEqual([]);

    await page.reload();
    expect(questions).toEqual([ 'confirm' ]);
  }, 60_000);
});
