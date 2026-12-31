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
 * parameter objects, or bare `any` types. It also fails on a page that the
 * index of its entry point does not link, on an entry point whose exports
 * have no `@category`, and, for the other entry points, on a difference
 * between the names their declaration files export and the names with a page.
 *
 * Run `node tools/check-api-docs.mjs --update` after an improvement to record
 * the new floor.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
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
    baselineKey: 'entryPoints',
    packagePath: 'extension/package.json'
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

/** The folders TypeDoc sorts the pages of an entry point into, and the headings it uses without `@category`. */
const KIND_FOLDERS = ['classes', 'enumerations', 'functions', 'interfaces', 'type-aliases', 'variables'];
const KIND_HEADINGS = /^## (Classes|Enumerations|Functions|Interfaces|Type Aliases|Variables|References)\s*$/m;

/**
 * Compare the names the declaration file of every other entry point exports
 * with the names that have a page in the generated reference.
 *
 * @param {string} outDir - Output folder of TypeDoc, with one folder per entry point.
 * @param {string} packagePath - The `package.json` whose `exports` name the declaration files.
 * @returns {Promise<{ withoutPage: string[], notExported: string[] }>} Names as `<entry point>: <name>`.
 */
export async function compareWithDeclarations(outDir, packagePath) {
  const { default: ts } = await import('typescript');
  const withoutPage = [];
  const notExported = [];
  const entries = Object.entries(JSON.parse(readFileSync(packagePath, 'utf8')).exports || {})
    .filter(([key, target]) => key !== '.' && target?.types && existsSync(join(outDir, key, 'index.md')))
    .map(([key, target]) => [key.replace(/^\.\//, ''), target]);

  for (const [key, target] of entries) {
    const file = resolve(dirname(packagePath), target.types);
    const program = ts.createProgram([file], {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      skipLibCheck: true,
      noEmit: true
    });
    const checker = program.getTypeChecker();
    const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(file));
    // The default export is a second name of something that has a page under its own name.
    const exported = new Set(checker.getExportsOfModule(moduleSymbol).map(symbol => symbol.name));
    exported.delete('default');
    const pages = new Set(KIND_FOLDERS.flatMap(kind => {
      const folder = join(outDir, key, kind);
      return existsSync(folder) ? readdirSync(folder).map(name => basename(name, '.md')) : [];
    }));
    pages.delete('default');
    for (const name of exported) if (!pages.has(name)) withoutPage.push(`${key}: ${name}`);
    for (const name of pages) if (!exported.has(name)) notExported.push(`${key}: ${name}`);
  }

  return { withoutPage: withoutPage.sort(), notExported: notExported.sort() };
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
  const unlinkedPages = [];
  const uncategorised = [];

  for (const file of markdownFiles(outDir)) {
    const relPath = relative(outDir, file).split('\\').join('/');
    const text = readFileSync(file, 'utf8');
    if (relPath === 'index.md' || relPath.endsWith('/index.md')) {
      // Without any `@category` TypeDoc groups an entry point by kind of declaration.
      if (KIND_HEADINGS.test(text)) uncategorised.push(relPath);
      continue;
    }

    // A page that the index of its entry point does not link is in no sidebar either.
    const [name, kind, ...entryPoint] = relPath.split('/').reverse();
    const index = join(outDir, ...entryPoint.reverse(), 'index.md');
    if (KIND_FOLDERS.includes(kind) && existsSync(index) && !readFileSync(index, 'utf8').includes(`(${kind}/${name})`)) {
      unlinkedPages.push(relPath);
    }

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

  return { missingSummaries, emptyObjectParams, untypedAny, unlinkedPages, uncategorised };
}

export async function checkApiDocs({
  coveragePath = DEFAULT_COVERAGE,
  outDir = DEFAULT_OUT_DIR,
  baselinePath = DEFAULT_BASELINE,
  baselineKey,
  packagePath,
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
    : { missingSummaries: [], emptyObjectParams: [], untypedAny: [], unlinkedPages: [], uncategorised: [] };
  const names = checkQuality && packagePath
    ? await compareWithDeclarations(outDir, packagePath)
    : { withoutPage: [], notExported: [] };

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

  if (quality.unlinkedPages.length > 0) {
    regressions.push(
      `${quality.unlinkedPages.length} symbol page(s) are not linked from the index of their entry point ` +
      '(a category that also holds a re-export lists only the re-export): ' +
      quality.unlinkedPages.slice(0, 10).join(', ')
    );
  }
  if (quality.uncategorised.length > 0) {
    regressions.push(
      `${quality.uncategorised.length} entry point(s) have exports without a @category: ` +
      quality.uncategorised.slice(0, 10).join(', ')
    );
  }
  if (names.withoutPage.length > 0) {
    regressions.push(
      `${names.withoutPage.length} name(s) a declaration file exports have no page: ` +
      names.withoutPage.slice(0, 10).join(', ')
    );
  }
  if (names.notExported.length > 0) {
    regressions.push(
      `${names.notExported.length} page(s) describe a name the declaration file of the entry point does not export: ` +
      names.notExported.slice(0, 10).join(', ')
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
    names,
    regressions
  };
}

async function cli() {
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
    const result = await checkApiDocs({ ...reference, checkQuality: !process.argv.includes('--skip-quality') });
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
  await cli();
}
