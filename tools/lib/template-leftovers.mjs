// What in a repository created from the template still describes the template.
//
// The rename (docs/using-the-template.md#renaming-the-placeholder) covers
// names; tools/check-package-conventions.mjs --publish finds those. This finds
// what no rename can know: who the repository belongs to and what it is. It
// reads the package.json files, the LICENSE files and the pages a consumer
// sees: README.md (also the npm page), SECURITY.md, CITATION.cff and the
// README.md of each lint plugin and of a main package in a workspace.
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { TEMPLATE_REPOSITORY, repositoryOf } from './versions.mjs';

const [OWNER, NAME] = TEMPLATE_REPOSITORY.split('/');
const HOLDER = /Forschungsgruppe Digital Health/i;
const DESCRIPTION = /^Template for a custom BPMN/i;
const TITLE = /^# BPMN Extension Template\s*$/m;
const DEMO = `${OWNER}\\.github\\.io/${NAME}\\b`;
// In "homepage" and "bugs", only a plain link to the repository is a credit.
const FIELD = new RegExp(`github\\.com/${TEMPLATE_REPOSITORY}(?:/\\w|#)|${DEMO}`, 'i');
// The pages the template's own files link to. A link to the repository, one of
// its releases or a commit is a credit and may stay.
const PAGE = new RegExp(`github\\.com/${TEMPLATE_REPOSITORY}/(?:actions|blob|issues|security)\\b|${DEMO}`, 'i');
// What docs/templates/ leaves to fill in: {{TITLE}}, but not ${{ github.sha }}.
const FILL_IN = /(?<!\$)\{\{[A-Z][A-Z_]*\}\}/g;
// The notes in docs/templates/, one form per file type.
const NOTE = { '.md': /<!--\s*template:/i, '.cff': /^\s*#\s*template:/im };

/**
 * @param {{ pkg: object, plugins: { dir: string, label: string, manifest: object }[], dir?: string }} repository
 *   the package.json of the main package, its directory (default: the root) and the lint plugins; files
 *   are read from the working directory
 * @returns {[string, string][]} [file, message] pairs
 */
export function templateLeftovers({ pkg, plugins, dir: mainDir = '.' }) {
  const mainLabel = posix.join(mainDir, 'package.json');
  const leftovers = [];
  const add = (file, message) => leftovers.push([file, message]);
  // The template's own organization keeps its name in the repositories it creates.
  const foreign = repositoryOf(pkg)?.split('/')[0] !== OWNER;

  if (DESCRIPTION.test(pkg.description || '')) add(mainLabel, '"description" still describes the template');

  for (const [label, dir, manifest] of [[mainLabel, mainDir, pkg], ...plugins.map((p) => [p.label, p.dir, p.manifest])]) {
    if (repositoryOf(manifest) === TEMPLATE_REPOSITORY) add(label, '"repository" still names the template');
    const author = typeof manifest.author === 'string' ? manifest.author : manifest.author?.name;
    if (foreign && HOLDER.test(author || '')) add(label, `"author" still names the template's author "${author}"`);
    for (const field of ['homepage', 'bugs']) {
      const value = typeof manifest[field] === 'string' ? manifest[field] : manifest[field]?.url;
      if (FIELD.test(value || '')) add(label, `"${field}" ${value} leads to the template`);
    }
    const license = posix.join(dir, 'LICENSE');
    // The template's notice may stay next to your own.
    const holders = existsSync(license) ? readFileSync(license, 'utf8').match(/^.*copyright \(c\).*$/gim) ?? [] : [];
    if (foreign && holders.length && holders.every((line) => HOLDER.test(line))) {
      add(license, `still names the template's copyright holder ("${holders[0].trim()}")`);
    }
  }

  // The README.md next to a package.json is that package's page on the registry.
  const readmes = [...new Set(['README.md', posix.join(mainDir, 'README.md'), ...plugins.map((p) => posix.join(p.dir, 'README.md'))])];
  for (const file of [...readmes, 'SECURITY.md', 'CITATION.cff']) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (file === 'README.md' && TITLE.test(text)) {
      add(file, 'is still the template\'s; replace it with docs/templates/README.md, filled in');
      continue;
    }
    const open = [...new Set(text.match(FILL_IN))];
    if (open.length) add(file, `fill in ${open.join(', ')}`);
    if (NOTE[posix.extname(file)].test(text)) add(file, 'delete the notes that start with "template:"');
    const line = text.split(/\r?\n/).findIndex((l) => PAGE.test(l)) + 1;
    if (line) add(`${file}:${line}`, 'links to a page of the template; link to your own repository');
  }
  return leftovers;
}
