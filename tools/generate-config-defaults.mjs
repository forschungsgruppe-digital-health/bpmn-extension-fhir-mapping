#!/usr/bin/env node
/**
 * Generate the default-configuration reference page from the code that
 * produces the defaults.
 *
 * The defaults live in `extension/src/config/mapping-config.json` and are
 * assembled by `extension/src/config/mapping-config.js`. A hand-written copy
 * of those values in the documentation would rot, so the page is rendered from
 * the assembled configuration itself, and `--check` fails when the page and
 * the code disagree — the same way the XSD and the namespace page are guarded.
 *
 * Usage:
 *   node tools/generate-config-defaults.mjs           write the page
 *   node tools/generate-config-defaults.mjs --check   fail if the page is stale
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMain } from './lib/is-main.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = 'extension/src/config/mapping-config.json';
const TARGET = 'docs-site/src/content/docs/configuration/defaults.md';

/** Keys rendered in a dedicated section; any other key lands in "Other settings". */
const RENDERED_KEYS = new Set([
  'fhirVersions', 'fhirVersion', 'registry', 'kinds', 'packages', 'targetTypes', 'excludeTypes'
]);

const code = value => (value === undefined || value === null || value === '' ? '—' : `\`${value}\``);

/**
 * Render the page.
 *
 * @param {object} input
 * @param {object} input.defaults - Parsed `mapping-config.json`.
 * @param {object} input.config - `DEFAULT_MAPPING_CONFIG`.
 * @param {Record<string, string>} input.corePackages - `FHIR_CORE_PACKAGES`.
 * @returns {string} Markdown of the page.
 */
export function renderDefaultsPage({ defaults, config, corePackages }) {
  // The JSON file and the assembled configuration must agree; a silent
  // difference would mean the page documents something the code does not do.
  for (const key of Object.keys(defaults)) {
    if (JSON.stringify(defaults[key]) !== JSON.stringify(config[key])) {
      throw new Error(`DEFAULT_MAPPING_CONFIG.${key} differs from ${SOURCE}.`);
    }
  }

  const lines = [
    '---',
    'title: "Default configuration"',
    'description: "Every value the extension uses when you call createMappingConfig with no arguments."',
    'editUrl: false',
    '---',
    '',
    ':::note[Generated reference]',
    `This page is generated from \`${SOURCE}\` and`,
    '`extension/src/config/mapping-config.js` by `tools/generate-config-defaults.mjs`.',
    '`npm run docs:defaults:check` (part of `npm run verify`) fails when the code and this',
    'page disagree, so it is the authoritative list of defaults; the prose pages link here',
    'instead of repeating values.',
    ':::',
    '',
    'These are the values of',
    '[`DEFAULT_MAPPING_CONFIG`](/api/variables/default_mapping_config/), which is what',
    '[`createMappingConfig`](/api/functions/createmappingconfig/) returns when it is called',
    'with no arguments. Every value can be overridden; see [Configuration](/configuration/).',
    '',
    '## FHIR version and packages',
    '',
    '| Setting | Default |',
    '| --- | --- |',
    `| \`fhirVersions\` | ${config.fhirVersions.map(code).join(', ')} |`,
    `| \`fhirVersion\` (the first of them) | ${code(config.fhirVersion)} |`,
    `| \`registry\` | ${code(config.registry)} |`,
    `| \`kinds\` | ${config.kinds.map(code).join(', ')} |`,
    '',
    'Packages loaded by default:',
    '',
    '| Package | Version |',
    '| --- | --- |',
    ...config.packages.map(pkg => `| ${code(pkg.name)} | ${code(pkg.version)} |`),
    '',
    'Which resource types, profiles and extensions there are is read from the packages. Add',
    '`extension` to `kinds` to offer extension definitions as well.',
    '',
    '## Core package per FHIR version',
    '',
    'Every active FHIR version loads its core package, listed in',
    '[`FHIR_CORE_PACKAGES`](/api/variables/fhir_core_packages/). For any other version,',
    '`packages` must be set explicitly.',
    '',
    '| FHIR version | Core package |',
    '| --- | --- |',
    ...Object.entries(corePackages).map(([version, name]) => `| ${code(version)} | ${code(name)} |`),
    '',
    '## Annotatable BPMN element types',
    '',
    `\`targetTypes\` lists the ${config.targetTypes.length} BPMN element types that can carry a FHIR mapping by default.`,
    'An element also matches when its type specialises a listed type (for example',
    '`bpmn:Transaction`, a `bpmn:SubProcess`), unless its own type is listed in `excludeTypes`.',
    '',
    ...config.targetTypes.map(type => `- ${code(type)}`),
    '',
    `Default \`excludeTypes\`: ${config.excludeTypes.length ? config.excludeTypes.map(code).join(', ') : 'none'}.`,
    '',
    'The reasons for this selection are documented in',
    '`extension/src/config/mapping-config.js`. To change it, use `targetTypes` (replace),',
    '`includeTypes` (add) and `excludeTypes` (remove); see',
    '[Configuration](/configuration/#annotatable-bpmn-element-types).',
    ''
  ];

  // A setting added to the configuration later is listed here until this
  // generator gives it a section of its own, so the page can never silently
  // omit a default.
  const others = Object.keys(config).filter(key => !RENDERED_KEYS.has(key)).sort();
  if (others.length) {
    lines.push('## Other settings', '', '| Setting | Default |', '| --- | --- |');
    for (const key of others) {
      const value = config[key];
      lines.push(`| \`${key}\` | ${code(typeof value === 'string' ? value : JSON.stringify(value))} |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

async function load() {
  const defaults = JSON.parse(readFileSync(join(repoRoot, SOURCE), 'utf8'));
  const module = await import(
    pathToFileURL(join(repoRoot, 'extension/src/config/mapping-config.js')).href
  );
  return {
    defaults,
    config: module.DEFAULT_MAPPING_CONFIG,
    corePackages: module.FHIR_CORE_PACKAGES
  };
}

async function run() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && args[0] !== '--check')) {
    throw new Error('Usage: node tools/generate-config-defaults.mjs [--check]');
  }

  const rendered = renderDefaultsPage(await load());
  const target = join(repoRoot, TARGET);

  if (args[0] === '--check') {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== rendered) {
      console.error(`${TARGET} is out of date with ${SOURCE}.`);
      console.error('Run `npm run docs:defaults` and commit the result.');
      process.exitCode = 1;
      return;
    }
    console.log('Default-configuration page is up to date.');
    return;
  }

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, rendered);
  console.log(`Wrote ${TARGET}`);
}

if (isMain(import.meta.url)) {
  try {
    await run();
  } catch (error) {
    console.error(`generate-config-defaults: ${error.message}`);
    process.exitCode = 1;
  }
}
