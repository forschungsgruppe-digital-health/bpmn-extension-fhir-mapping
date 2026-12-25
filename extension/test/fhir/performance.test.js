// NFR-03: the performance budget of docs/arc42/10_quality_requirements.md,
// measured in Node.js with a large synthetic implementation guide. What only
// a browser can show, a long task of the thread that draws the editor, is in
// test/browser/performance.browser.test.js.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { createFhirCatalog, readFhirPackageArchive } from '../../src/fhir/index.js';
import { noNetwork, readCoreIndexes } from '../helpers/fhir-fixtures.js';
import { LARGE_GUIDE, LARGE_GUIDE_DEFINITIONS, largeGuideArchive } from './helpers/large-package.js';

const budget = JSON.parse(readFileSync(new URL('../fixtures/performance-budget.json', import.meta.url), 'utf8'));
const QUALITY = readFileSync(new URL('../../../docs/arc42/10_quality_requirements.md', import.meta.url), 'utf8');

// A machine that runs other work stretches every time. A budget is met when
// one of a few attempts meets it; a regression misses it in all of them.
const ATTEMPTS = 3;

async function timed(action) {
  const started = performance.now();
  const result = await action();
  return { result, duration: performance.now() - started };
}

/** The shortest of a few attempts; no further attempt once the budget is met. */
async function best(limit, measure) {
  let least = Infinity;
  for (let attempt = 0; attempt < ATTEMPTS && least > limit; attempt += 1) least = Math.min(least, await measure());
  return least;
}

let archive;
let index;

beforeAll(async () => {
  const tarball = largeGuideArchive();
  expect(tarball.length).toBeGreaterThan(100 * 1024 * 1024);
  archive = new Uint8Array(gzipSync(tarball, { level: 1 }));
}, 120_000);

describe('performance budget', () => {
  it('is the one the documentation states', () => {
    const stated = Object.fromEntries([ ...QUALITY.matchAll(/^\| `(\w+)` \|[^|]+\| (\d[\d,]*) ms \|/gm) ]
      .map(([ , name, value ]) => [ name, Number(value.replaceAll(',', '')) ]));
    expect(stated).toEqual(budget);
  });

  it('scans a large package within the budget', async () => {
    const duration = await best(budget.scanMs, async () => {
      const scan = await timed(() => readFhirPackageArchive(archive));
      index = scan.result;
      return scan.duration;
    });
    expect(index.definitions).toHaveLength(LARGE_GUIDE_DEFINITIONS);
    expect(duration).toBeLessThanOrEqual(budget.scanMs);
  }, 120_000);

  it('answers a search over all core packages and a large package within the budget', async () => {
    const create = async () => {
      const catalog = createFhirCatalog({
        config: {
          fhirVersions: [ '4.0.1', '4.3.0', '5.0.0' ],
          packages: [ `${LARGE_GUIDE.name}@${LARGE_GUIDE.version}` ],
          kinds: [ 'resource', 'profile', 'extension' ]
        },
        indexes: [ ...readCoreIndexes(), index ],
        fetch: noNetwork
      });
      await catalog.ready();
      return catalog;
    };
    // The first search after the packages changed prepares what the later ones use.
    expect(await best(budget.firstSearchMs, async () => {
      const catalog = await create();
      return (await timed(() => catalog.search({ text: 'observation', limit: 50 }))).duration;
    })).toBeLessThanOrEqual(budget.firstSearchMs);

    const catalog = await create();
    expect((await catalog.search({})).total).toBeGreaterThan(LARGE_GUIDE_DEFINITIONS);
    for (const query of [ {}, { text: 'p' }, { text: 'synthetic observation profile 17' }, { text: 'large', kinds: [ 'extension' ] }, { text: 'no such text' } ]) {
      const duration = await best(budget.searchMs, async () => (await timed(() => catalog.search({ ...query, limit: 50 }))).duration);
      expect(duration, JSON.stringify(query)).toBeLessThanOrEqual(budget.searchMs);
    }
    const facets = await best(budget.facetsMs, async () => (await timed(() => catalog.facets({ text: 'observation' }))).duration);
    expect(facets).toBeLessThanOrEqual(budget.facetsMs);
  }, 120_000);
});
