#!/usr/bin/env node
/**
 * Coverage and quality gate for the two generated API references: the one of
 * the main entry point (`typedoc.json`) and the one of the other entry points
 * (`typedoc.entry-points.json`).
 *
 * Compares the coverage report written by typedoc-plugin-coverage against a
 * committed baseline AND inspects the generated Markdown pages under
 * `docs-site/.typedoc-out/` and `docs-site/.typedoc-out-entry-points/` so
 * `@category` re-exports cannot mask missing summaries, untyped `{ }`
 * parameter objects, or bare `any` types.
 *
 * Run `node tools/check-api-docs.mjs --update` after an improvement to record
 * the new floor.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isMain } from './lib/is-main.mjs';

const DEFAULT_COVERAGE = 'docs-site/.typedoc-coverage.json';
const DEFAULT_OUT_DIR = 'docs-site/.typedoc-out';
const DEFAULT_BASELINE = 'tools/api-docs-baseline.json';

/**
 * The references the gate covers. The baseline of the first one is the
 * baseline file itself, that of every other one the value of `baselineKey` in it.
 */
const REFERENCES = [
  { label: 'main entry point', coveragePath: DEFAULT_COVERAGE, outDir: DEFAULT_OUT_DIR },
  {
    label: 'other entry points',
    coveragePath: 'docs-site/.typedoc-coverage-entry-points.json',
    outDir: 'docs-site/.typedoc-out-entry-points',
    baselineKey: 'entryPoints'
  }
];

function markdownFiles(directory) {
  if (!existsSync(directory)) return [];
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...markdownFiles(fullPath));
    else if (entry.name.endsWith('.md')) found.push(fullPath);
  }
  return found.sort();
}

function stripFrontmatterAndCode(markdown) {
  return markdown
    .replace(/^---[\s\S]*?---\s*/, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^#\s+.+$/m, '')
    .replace(/^Defined in:.*$/gm, '')
    .trim();
}

/**
 * Inspect generated TypeDoc Markdown pages for quality defects that
 * typedoc-plugin-coverage misses (for example re-exports with `@category`
 * comments but no summary or parameter types).
 *
 * @param {string} [outDir]
 */
export function scanGeneratedApiDocs(outDir = DEFAULT_OUT_DIR) {
  const missingSummaries = [];
  const emptyObjectParams = [];
  const untypedAny = [];

  for (const file of markdownFiles(outDir)) {
    const relPath = relative(outDir, file).split('\\').join('/');
    if (relPath === 'index.md' || relPath.endsWith('/index.md')) continue;

    const text = readFileSync(file, 'utf8');
    const headerSlice = text.split(/\n##\s+/)[0] || '';
    const summaryText = stripFrontmatterAndCode(headerSlice);
    if (!summaryText) {
      missingSummaries.push(relPath);
    }

    if (/^\|\s*`[^`]+`\s*\|\s*\\\{\s*\\\}\s*\|/m.test(text)) {
      emptyObjectParams.push(relPath);
    }

    if (/`any`|\bany\b/.test(
      (text.match(/```ts[\s\S]*?```/g) || []).join('\n')
    ) || /\|\s*`any`\s*\|/.test(text)) {
      untypedAny.push(relPath);
    }
  }

  return { missingSummaries, emptyObjectParams, untypedAny };
}

export function checkApiDocs({
  coveragePath = DEFAULT_COVERAGE,
  outDir = DEFAULT_OUT_DIR,
  baselinePath = DEFAULT_BASELINE,
  baselineKey,
  checkQuality = true
} = {}) {
  if (!existsSync(coveragePath)) {
    throw new Error(`No coverage report at ${coveragePath}. Run \`npm run docs:api\` first.`);
  }

  const report = JSON.parse(readFileSync(coveragePath, 'utf8'));
  const undocumented = (report.notDocumented || []).length;
  const percent = report.percent;
  const baselines = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const baseline = baselineKey ? baselines[baselineKey] : baselines;
  if (!baseline) {
    throw new Error(`No baseline "${baselineKey}" in ${baselinePath}. Run \`node tools/check-api-docs.mjs --update\`.`);
  }
  const regressions = [];

  if (percent < baseline.percent) {
    regressions.push(`coverage fell from ${baseline.percent}% to ${percent}%`);
  }
  if (undocumented > baseline.undocumented) {
    regressions.push(`undocumented symbols rose from ${baseline.undocumented} to ${undocumented}`);
  }

  const quality = checkQuality
    ? scanGeneratedApiDocs(outDir)
    : { missingSummaries: [], emptyObjectParams: [], untypedAny: [] };

  if (quality.missingSummaries.length > 0) {
    regressions.push(
      `${quality.missingSummaries.length} symbol page(s) lack a top-level summary: ` +
      quality.missingSummaries.slice(0, 10).join(', ')
    );
  }
  if (quality.emptyObjectParams.length > 0) {
    regressions.push(
      `${quality.emptyObjectParams.length} symbol page(s) render untyped '{ }' parameters: ` +
      quality.emptyObjectParams.slice(0, 10).join(', ')
    );
  }
  if (quality.untypedAny.length > 0) {
    regressions.push(
      `${quality.untypedAny.length} symbol page(s) expose untyped 'any': ` +
      quality.untypedAny.slice(0, 10).join(', ')
    );
  }

  return {
    percent,
    undocumented,
    documented: report.actual,
    expected: report.expected,
    notDocumented: report.notDocumented || [],
    baseline,
    quality,
    regressions
  };
}

function cli() {
  const missing = REFERENCES.find(reference => !existsSync(reference.coveragePath));
  if (missing) {
    console.error(`No coverage report at ${missing.coveragePath}. Run \`npm run docs:api\` first.`);
    process.exit(2);
  }

  if (process.argv.includes('--update')) {
    const baselines = {};
    for (const { label, coveragePath, baselineKey } of REFERENCES) {
      const report = JSON.parse(readFileSync(coveragePath, 'utf8'));
      const undocumented = (report.notDocumented || []).length;
      const baseline = { percent: report.percent, undocumented, documented: report.actual, expected: report.expected };
      Object.assign(baselines, baselineKey ? { [baselineKey]: baseline } : baseline);
      console.log(`Baseline updated (${label}): ${report.percent}% documented, ${undocumented} undocumented.`);
    }
    writeFileSync(DEFAULT_BASELINE, `${JSON.stringify(baselines, null, 2)}\n`);
    process.exit(0);
  }

  let failed = false;
  for (const { label, ...reference } of REFERENCES) {
    const result = checkApiDocs({ ...reference, checkQuality: !process.argv.includes('--skip-quality') });
    const { percent, undocumented } = result;

    if (result.regressions.length > 0) {
      failed = true;
      console.error(`::error::API documentation gate failed (${label})`);
      for (const line of result.regressions) console.error(`  ${line}`);
      if (result.notDocumented.length > 0) {
        console.error('\nFirst undocumented symbols:');
        for (const name of result.notDocumented.slice(0, 20)) console.error(`  ${name}`);
      }
      continue;
    }

    if (percent > result.baseline.percent || undocumented < result.baseline.undocumented) {
      console.log(
        `::notice::API documentation improved to ${percent}% (${undocumented} undocumented, ${label}). ` +
        'Run `node tools/check-api-docs.mjs --update` to lower the baseline.'
      );
    }

    console.log(
      `API documentation gate passed (${label}): ${percent}% documented, ${undocumented} undocumented ` +
      `(baseline ${result.baseline.percent}% / ${result.baseline.undocumented}), 0 quality defects.`
    );
  }
  if (failed) process.exit(1);
}

if (isMain(import.meta.url)) {
  cli();
}
