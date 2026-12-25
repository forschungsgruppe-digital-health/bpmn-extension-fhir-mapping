// NFR-03 in a real browser: the performance budget of
// docs/arc42/10_quality_requirements.md, measured with a large synthetic
// implementation guide (test/fhir/helpers/large-package.js).
//
// Only a browser has the thread that matters here, the one that draws the
// editor, and only a browser reports its long tasks. In Chromium,
// `DecompressionStream` answers without a task of its own when the archive is
// in memory: a file the user picked, or a download that was compared with its
// checksum first. Reading it is then one task from the first byte to the last,
// unless the reader gives the thread back.
import { beforeAll, describe, expect, it } from 'vitest';
import { createFhirCatalog, readFhirPackageArchive } from '../../src/fhir/index.js';
import r4CoreIndex from '../fixtures/fhir/hl7.fhir.r4.core-4.0.1.json';
import budget from '../fixtures/performance-budget.json';
import { LARGE_GUIDE, LARGE_GUIDE_DEFINITIONS, largeGuideArchive } from '../fhir/helpers/large-package.js';

// A machine that runs other work stretches every time. A budget is met when
// one of a few attempts meets it; a regression misses it in all of them.
const ATTEMPTS = 3;

async function noNetwork(url) {
  throw new Error(`unexpected network request: ${url}`);
}

let archive;
let index;

/** Scan the archive from memory; the time it took and the long tasks of the main thread meanwhile. */
async function scan() {
  const tasks = [];
  const observer = new PerformanceObserver(list => tasks.push(...list.getEntries().map(entry => entry.duration)));
  observer.observe({ type: 'longtask' });
  const started = performance.now();
  const result = await readFhirPackageArchive(archive);
  const duration = performance.now() - started;
  // Long tasks are reported after they ended.
  await new Promise(resolve => { setTimeout(resolve, 100); });
  tasks.push(...observer.takeRecords().map(entry => entry.duration));
  observer.disconnect();
  return { result, duration, longestTask: Math.max(0, ...tasks) };
}

async function best(measure) {
  let least = Infinity;
  for (let attempt = 0; attempt < ATTEMPTS && least > 0; attempt += 1) least = Math.min(least, await measure());
  return least;
}

async function timed(action) {
  const started = performance.now();
  await action();
  return performance.now() - started;
}

beforeAll(async () => {
  const stream = new Blob([ largeGuideArchive() ]).stream().pipeThrough(new CompressionStream('gzip'));
  archive = new Uint8Array(await new Response(stream).arrayBuffer());
  ({ result: index } = await scan());
}, 120_000);

describe('performance budget in a browser', () => {
  it('the browser reports a long task', async () => {
    // Without this the budget below would be met by a browser that reports nothing.
    const tasks = [];
    const observer = new PerformanceObserver(list => tasks.push(...list.getEntries()));
    observer.observe({ type: 'longtask' });
    const until = performance.now() + 120;
    while (performance.now() < until) { /* keep the thread */ }
    await expect.poll(() => tasks.length).toBeGreaterThan(0);
    observer.disconnect();
  });

  it('scans a large package from memory without a long task, within the budget', async () => {
    expect(index.definitions).toHaveLength(LARGE_GUIDE_DEFINITIONS);
    const runs = [];
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      runs.push(await scan());
      if (runs.at(-1).longestTask <= budget.longestTaskMs && runs.at(-1).duration <= budget.scanMs) break;
    }
    expect(Math.min(...runs.map(run => run.longestTask))).toBeLessThanOrEqual(budget.longestTaskMs);
    expect(Math.min(...runs.map(run => run.duration))).toBeLessThanOrEqual(budget.scanMs);
  }, 120_000);

  it('answers a search over the core package and a large package within the budget', async () => {
    const create = async () => {
      const catalog = createFhirCatalog({
        config: { packages: [ `${LARGE_GUIDE.name}@${LARGE_GUIDE.version}` ], kinds: [ 'resource', 'profile', 'extension' ] },
        indexes: [ r4CoreIndex, index ],
        fetch: noNetwork
      });
      await catalog.ready();
      return catalog;
    };
    // The first search after the packages changed prepares what the later ones use.
    expect(await best(async () => {
      const catalog = await create();
      return timed(() => catalog.search({ text: 'observation', limit: 50 }));
    })).toBeLessThanOrEqual(budget.firstSearchMs);

    const catalog = await create();
    const { total } = await catalog.search({});
    expect(total).toBeGreaterThan(LARGE_GUIDE_DEFINITIONS);
    for (const query of [ {}, { text: 'p' }, { text: 'synthetic observation profile 17' }, { text: 'large', kinds: [ 'extension' ] }, { text: 'no such text' } ]) {
      expect(await best(() => timed(() => catalog.search({ ...query, limit: 50 }))), JSON.stringify(query))
        .toBeLessThanOrEqual(budget.searchMs);
    }
    expect(await best(() => timed(() => catalog.facets({ text: 'observation' })))).toBeLessThanOrEqual(budget.facetsMs);
  }, 120_000);
});
