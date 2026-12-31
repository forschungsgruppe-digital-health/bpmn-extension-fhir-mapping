#!/usr/bin/env node
/**
 * Build a task-organised sidebar for the two generated API references: the
 * one of the main entry point (`/api/`) and the one of the other entry points
 * (`/api-entry-points/`).
 *
 * starlight-typedoc autogenerates its sidebar from the output directory, and
 * typedoc-plugin-markdown lays that directory out by declaration kind. The
 * result is five buckets — classes, functions, interfaces, type aliases,
 * variables — which tells a reader what a symbol IS but not what it is FOR.
 *
 * The `@category` tags on an entry point already group its index by task.
 * This script reads the indexes and turns the same grouping into sidebar
 * entries, so the navigation and the indexes agree and neither is
 * hand-maintained: one group per category for the main entry point, one group
 * per entry point for the others.
 *
 * Run by `prebuild` and `predev`. If TypeDoc has never run, it is invoked once.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const target = join(here, '..', 'src', 'generated', 'api-sidebar.json');

/** The output of TypeDoc at the repository root and where the site serves the same pages. */
const MAIN = { out: join(repoRoot, 'docs-site', '.typedoc-out'), base: '/api', options: [] };
const ENTRY_POINTS = {
  out: join(repoRoot, 'docs-site', '.typedoc-out-entry-points'),
  base: '/api-entry-points',
  options: ['--options', 'typedoc.entry-points.json']
};

/** The index of a reference; TypeDoc runs once when it is not there. */
function readIndex(reference, ...path) {
  const index = join(reference.out, ...path, 'index.md');
  if (!existsSync(index)) {
    console.log(`No TypeDoc index at ${reference.base}/; running TypeDoc once to derive the API sidebar.`);
    const run = spawnSync(
      process.execPath,
      [join(repoRoot, 'node_modules', 'typedoc', 'bin', 'typedoc'), ...reference.options],
      { cwd: repoRoot, stdio: 'inherit' }
    );
    if (run.status !== 0 || !existsSync(index)) {
      console.error('TypeDoc did not produce an index. Run `npm run docs:api` at the repository root.');
      process.exit(1);
    }
  }
  return readFileSync(index, 'utf8');
}

/** `functions/createMappingConfig.md` below `/api` -> `/api/functions/createmappingconfig/` */
function toSitePath(base, href) {
  const withoutExtension = href.replace(/\.md$/, '').replace(/(^|\/)index$/, '');
  return `${base}/${withoutExtension.toLowerCase()}/`.replace(/\/+$/, '/');
}

/** The headings of an index, each with the links of the list below it. */
function readGroups(markdown, base) {
  const groups = [];
  let current = null;

  for (const line of markdown.split('\n')) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      current = { label: heading[1], collapsed: true, items: [] };
      groups.push(current);
      continue;
    }
    const bullet = line.match(/^-\s+\[([^\]]+)\]\(([^)]+)\)\s*$/);
    if (bullet && current) {
      const label = bullet[1].replace(/\\([_*`[\]])/g, '$1');
      current.items.push({ label, link: toSitePath(base, bullet[2]) });
    }
  }

  return groups.filter(group => group.items.length > 0);
}

const categories = readGroups(readIndex(MAIN), MAIN.base);

if (categories.length === 0) {
  console.error('Parsed no categories from the TypeDoc index. Are the @category tags still on the entry point?');
  process.exit(1);
}

// One group per entry point: its overview first, then its names in the order of its index.
const [modules] = readGroups(readIndex(ENTRY_POINTS), ENTRY_POINTS.base);
const entryPoints = (modules?.items || []).map(({ label, link }) => {
  const path = link.slice(ENTRY_POINTS.base.length + 1, -1);
  const names = readGroups(readIndex(ENTRY_POINTS, ...path.split('/')), link.slice(0, -1))
    .flatMap(group => group.items);
  return { label: `…/${label}`, collapsed: true, items: [{ label: 'Overview', link }, ...names] };
});

if (entryPoints.length === 0 || entryPoints.some(entryPoint => entryPoint.items.length < 2)) {
  console.error('Parsed no names from the TypeDoc index of the other entry points. Does typedoc.entry-points.json still list them?');
  process.exit(1);
}

// The overview page first, then one collapsed group per category or entry point.
const sidebar = [
  {
    label: 'API reference',
    collapsed: true,
    items: [{ label: 'Overview', link: `${MAIN.base}/` }, ...categories]
  },
  {
    label: 'API reference: other entry points',
    collapsed: true,
    items: [{ label: 'Overview', link: `${ENTRY_POINTS.base}/` }, ...entryPoints]
  }
];

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(sidebar, null, 2)}\n`);

const count = groups => groups.reduce((sum, group) => sum + group.items.length, 0);
console.log(
  `API sidebar: ${categories.length} categories, ${count(categories)} symbols; ` +
  `${entryPoints.length} other entry points, ${count(entryPoints) - entryPoints.length} symbols.`
);
