#!/usr/bin/env node
/**
 * Publishing-convention check for the workspace packages (BLOCKING on errors).
 *
 * Verifies the bpmn.io / npm conventions for each publishable package under
 * `extension/`:
 *
 *   ERROR (exit 1):
 *     - name uses an accepted prefix:
 *         @forschungsgruppe-digital-health/*  |  bpmn-js-*  |  bpmnlint-plugin-*
 *     - "type": "module"            (the repo ships raw ESM, no build step)
 *     - a license is declared
 *     - has an entry point          (main and/or exports)
 *     - LICENSE (identical to the repository LICENSE) and
 *       THIRD_PARTY_NOTICES.md exist and are listed in "files"
 *     - every JavaScript entry point in "exports" has a "types" condition
 *     - every bare import in src/ names a declared dependency or peer
 *       dependency (a package that only resolves because npm hoists it does
 *       not resolve under pnpm or Yarn PnP)
 *
 *   WARN (exit 0):
 *     - no `exports` map            (recommended over bare `main`)
 *     - no peerDependencies         (bpmn-js modules should declare bpmn-js etc.)
 *     - no repository.directory     (monorepo provenance)
 *     - no publishConfig.registry   (target registry for `npm publish`)
 *     - a bare import listed in UNDECLARED_PENDING_DECISION below
 *
 * Packages marked `"private": true` (root, demo app) are skipped for the
 * publish-specific rules but still must be ESM.
 *
 * Usage: node tools/check-package-conventions.mjs
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const packagePath = join(repoRoot, 'extension', 'package.json');

const ACCEPTED_NAME = (name) =>
  name.startsWith('@forschungsgruppe-digital-health/') ||
  name.startsWith('bpmn-js-') ||
  name.startsWith('bpmnlint-plugin-');

/**
 * Bare imports that are known to be undeclared and wait for a maintainer
 * decision (AGENTS.md: adding a runtime dependency is "ask first"). They are
 * reported as warnings; every other undeclared import is an error.
 *
 * - htm: imported by src/properties-panel/html.js. It reaches a host only as
 *   a transitive dependency of diagram-js. To be declared as a dependency or
 *   peer dependency, or replaced.
 */
const UNDECLARED_PENDING_DECISION = new Set(['htm']);

function listSourceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listSourceFiles(path));
    else if (/\.(?:js|mjs)$/.test(entry.name)) files.push(path);
  }
  return files;
}

/** Package names of the bare module specifiers a source file imports. */
function listBareImports(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const names = new Set();
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s*)(['"])([^'"\n]+)\1/gm;
  for (const match of code.matchAll(pattern)) {
    const specifier = match[2];
    if (/^(?:\.|\/|node:|virtual:|data:)/.test(specifier)) continue;
    const parts = specifier.split('/');
    names.add(specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
  }
  return names;
}

function listPackageJsons() {
  return existsSync(packagePath) ? [packagePath] : [];
}

let errors = 0;
let warnings = 0;
const err = (pkg, msg) => {
  console.log(`  ✖ ${pkg}: ${msg}`);
  errors++;
};
const warn = (pkg, msg) => {
  console.log(`  ⚠ ${pkg}: ${msg}`);
  warnings++;
};

const files = listPackageJsons();
if (!files.length) {
  console.log('check-package-conventions: no extension package found — nothing to check.');
  process.exit(0);
}

console.log(`check-package-conventions: checking ${files.length} package(s)…\n`);

for (const file of files) {
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  const label = pkg.name || file;
  console.log(`• ${label}`);

  // ESM is required for every package (incl. private ones).
  if (pkg.type !== 'module') err(label, 'missing "type": "module" (the repo ships raw ESM)');

  if (pkg.private === true) {
    console.log('    (private — skipping publish-specific checks)');
    continue;
  }

  if (!pkg.name) err(label, 'missing "name"');
  else if (!ACCEPTED_NAME(pkg.name))
    err(
      label,
      `name "${pkg.name}" does not match an accepted prefix ` +
        '(@forschungsgruppe-digital-health/*, bpmn-js-*, bpmnlint-plugin-*)'
    );

  if (!pkg.license) err(label, 'missing "license"');

  // The licence text and the third-party notices must ship inside the tarball.
  const packageDir = dirname(file);
  const packageLicense = join(packageDir, 'LICENSE');
  if (!existsSync(packageLicense)) err(label, 'missing LICENSE next to package.json');
  else if (readFileSync(packageLicense, 'utf8') !== readFileSync(join(repoRoot, 'LICENSE'), 'utf8'))
    err(label, 'LICENSE differs from the repository LICENSE — copy it again');
  for (const required of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    if (!Array.isArray(pkg.files) || !pkg.files.includes(required))
      err(label, `"files" does not include ${required}`);
    else if (!existsSync(join(packageDir, required))) err(label, `${required} is listed in "files" but missing`);
  }

  if (!pkg.main && !pkg.exports) err(label, 'no entry point (neither "main" nor "exports")');
  else if (!pkg.exports) warn(label, 'no "exports" map — recommended over bare "main"');

  for (const [subpath, target] of Object.entries(pkg.exports || {})) {
    const file = typeof target === 'string' ? target : target.default;
    if (typeof file === 'string' && file.endsWith('.js') && (typeof target === 'string' || !target.types))
      err(label, `export "${subpath}" has no "types" condition`);
    for (const referenced of typeof target === 'string' ? [target] : Object.values(target))
      if (!existsSync(join(packageDir, referenced))) err(label, `export "${subpath}" points to missing ${referenced}`);
  }

  const declared = new Set([
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.peerDependencies || {}),
    pkg.name
  ]);
  const sourceDir = join(packageDir, 'src');
  const undeclared = new Map();
  for (const sourceFile of existsSync(sourceDir) ? listSourceFiles(sourceDir) : []) {
    for (const name of listBareImports(readFileSync(sourceFile, 'utf8'))) {
      if (declared.has(name)) continue;
      if (!undeclared.has(name)) undeclared.set(name, []);
      undeclared.get(name).push(sourceFile.slice(packageDir.length + 1));
    }
  }
  for (const [name, importers] of undeclared) {
    const where = `imported by ${importers.slice(0, 3).join(', ')}${importers.length > 3 ? ', …' : ''}`;
    if (UNDECLARED_PENDING_DECISION.has(name))
      warn(label, `"${name}" is imported but not a declared dependency (decision pending) — ${where}`);
    else err(label, `"${name}" is imported but neither a dependency nor a peer dependency — ${where}`);
  }

  if (!pkg.peerDependencies) warn(label, 'no "peerDependencies" (bpmn-js modules should declare them)');
  if (!pkg.repository || !pkg.repository.directory)
    warn(label, 'no "repository.directory" — set it for monorepo provenance');
  if (!pkg.publishConfig || !pkg.publishConfig.registry)
    warn(label, 'no "publishConfig.registry" — set the target registry for `npm publish`');
}

console.log(`\ncheck-package-conventions: ${errors} error(s), ${warnings} warning(s).`);
process.exit(errors ? 1 : 0);
