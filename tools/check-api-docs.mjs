#!/usr/bin/env node
/**
 * Coverage and quality gate for the generated API reference.
 *
 * Compares the coverage report written by typedoc-plugin-coverage against a
 * committed baseline AND inspects the generated Markdown pages under
 * `docs-site/.typedoc-out/` so `@category` re-exports cannot mask missing
 * summaries, untyped `{ }` parameter objects, or bare `any` types.
 *
 * Run `node tools/check-api-docs.mjs --update` after an improvement to record
 * the new floor.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_COVERAGE = 'docs-site/.typedoc-coverage.json';
const DEFAULT_OUT_DIR = 'docs-site/.typedoc-out';
const DEFAULT_BASELINE = 'tools/api-docs-baseline.json';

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
  checkQuality = true
} = {}) {
  if (!existsSync(coveragePath)) {
    throw new Error(`No coverage report at ${coveragePath}. Run \`npm run docs:api\` first.`);
  }

  const report = JSON.parse(readFileSync(coveragePath, 'utf8'));
  const undocumented = (report.notDocumented || []).length;
  const percent = report.percent;
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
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
  if (!existsSync(DEFAULT_COVERAGE)) {
    console.error(`No coverage report at ${DEFAULT_COVERAGE}. Run \`npm run docs:api\` first.`);
    process.exit(2);
  }

  const report = JSON.parse(readFileSync(DEFAULT_COVERAGE, 'utf8'));
  const undocumented = (report.notDocumented || []).length;
  const percent = report.percent;

  if (process.argv.includes('--update')) {
    writeFileSync(
      DEFAULT_BASELINE,
      `${JSON.stringify({ percent, undocumented, documented: report.actual, expected: report.expected }, null, 2)}\n`
    );
    console.log(`Baseline updated: ${percent}% documented, ${undocumented} undocumented.`);
    process.exit(0);
  }

  const result = checkApiDocs({
    checkQuality: !process.argv.includes('--skip-quality')
  });

  if (result.regressions.length > 0) {
    console.error('::error::API documentation gate failed');
    for (const line of result.regressions) console.error(`  ${line}`);
    if (result.notDocumented.length > 0) {
      console.error('\nFirst undocumented symbols:');
      for (const name of result.notDocumented.slice(0, 20)) console.error(`  ${name}`);
    }
    process.exit(1);
  }

  if (percent > result.baseline.percent || undocumented < result.baseline.undocumented) {
    console.log(
      `::notice::API documentation improved to ${percent}% (${undocumented} undocumented). ` +
      'Run `node tools/check-api-docs.mjs --update` to lower the baseline.'
    );
  }

  console.log(
    `API documentation gate passed: ${percent}% documented, ${undocumented} undocumented ` +
    `(baseline ${result.baseline.percent}% / ${result.baseline.undocumented}), 0 quality defects.`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  cli();
}
