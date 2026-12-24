#!/usr/bin/env node
//
// What a repository created from the template is missing: the template's
// changes since it was created (or last updated), what taking them over
// involves, and which protections its files lack. It changes nothing; to take
// the changes over, run tools/template-update.mjs.
//
// Works on any such repository, also one made before this tool existed: run it
// from a checkout of the template with --root <that repository>.
//
// Usage: node tools/template-status.mjs [options]   (npm run template:status)
//   --root <dir>       the repository to check (default: this one)
//   --start <sha>      the template commit it is up to date with (default: the one
//                      in .template.json, else found by the first commit's files)
//   --settings         also read the repository's settings on GitHub, with `gh`
//   --json             print { behind, state, start, head, report } for the workflow
//   --template <url>   another copy of the template to compare with
//   --ref <branch>     its branch (default: main)
//
// The report is Markdown. Exit code: 0 if the check could be made, whatever it
// found; 1 if not; 2 for a wrong argument.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  TEMPLATE_REF, TEMPLATE_URL, TemplateError, cloneTemplate, gitIn, repositoryRoot, templateChanges
} from './lib/template-changes.mjs';
import { fileGaps, settingGaps } from './lib/repository-baseline.mjs';
import { TEMPLATE_REPOSITORY, repositoryOf } from './lib/versions.mjs';

// Enough for a first look; a GitHub issue holds 65536 characters.
const MAX = 60;
// The page in the template: a repository made from it may not have the page.
const guide = (page) => `https://github.com/${TEMPLATE_REPOSITORY}/blob/main/${page}`;

let options;
try {
  options = parseArgs({
    options: {
      root: { type: 'string', default: fileURLToPath(new URL('..', import.meta.url)) },
      start: { type: 'string' },
      settings: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      template: { type: 'string', default: TEMPLATE_URL },
      ref: { type: 'string', default: TEMPLATE_REF }
    }
  }).values;
} catch (err) {
  console.error(`error: ${err.message}\nusage: node tools/template-status.mjs [--root <dir>] [--start <sha>] [--settings] [--json] [--template <url>] [--ref <branch>]`);
  process.exit(2);
}

// Commit subjects and paths come from the template: in a code span, "@name"
// and "#1" notify and link nobody when the report becomes an issue.
const code = (text) => `\`${text.replaceAll('`', "'")}\``;
const list = (items) => [...items.slice(0, MAX).map((item) => `- ${item}`), ...(items.length > MAX ? [`- … and ${items.length - MAX} more`] : [])];

function gh(path) {
  const r = spawnSync('gh', ['api', path], { encoding: 'utf8' });
  if (r.error) throw new TemplateError(`--settings needs the GitHub CLI: ${r.error.message}`);
  if (r.status !== 0) {
    const status = /HTTP (\d+)/.exec(r.stderr)?.[1];
    // Not an answer of GitHub: no login or no network, for example.
    if (!status || status === '401') throw new TemplateError(`--settings: gh cannot ask GitHub: ${r.stderr.trim()}`);
    return { ok: false, status: Number(status) };
  }
  return { ok: true, data: r.stdout.trim() ? JSON.parse(r.stdout) : undefined };
}

/**
 * "owner/name" on GitHub: the remote `origin`, or else package.json, which
 * names the template until the copy has been given its own values.
 */
function repositoryOnGitHub(git, manifest) {
  const { out } = git(['remote', 'get-url', 'origin'], { status: true });
  const repository = /^(?:\w+:\/\/(?!\/)|[^/:]+:)/.test(out) ? repositoryOf({ repository: out }) : repositoryOf(manifest);
  if (!repository || repository === TEMPLATE_REPOSITORY) {
    throw new TemplateError('--settings: it is unknown which repository on GitHub this is. Add it as the remote "origin", or enter it as "repository" in package.json.');
  }
  return repository;
}

function report(changes, settings) {
  const { start, head, commits, files, manifest, yours, added, ours, behind } = changes;
  const name = (f) => code(f.path) + (f.theirs ? '' : ' (removed)');
  const of = (kind) => files.filter((f) => f.kind === kind).map(name);
  const inManifest = (labels) => labels.map((label) => `${code('package.json')}, ${code(label)}`);
  const own = ours.files.has('tools/template-update.mjs');
  const update = own ? 'npm run template:update' : 'node tools/template-update.mjs --root <this repository>';
  const out = [];
  const section = (title, items, note) => {
    if (items.length) out.push('', `### ${title} (${items.length})`, ...(note ? ['', note] : []), '', ...list(items));
  };
  const range = `[${start.slice(0, 7)}…${head.slice(0, 7)}](https://github.com/${TEMPLATE_REPOSITORY}/compare/${start}...${head})`;

  if (!behind) out.push(`Up to date with the template: nothing to take over since ${code(start.slice(0, 7))}.`);
  else {
    out.push(`The template has changed since this repository was last up to date with it: ${range}.`);
    out.push('', '## Changes in the template', '', ...list(commits.map(({ id, subject }) => `${code(id)} ${code(subject)}`)));
    out.push('', '## What taking them over involves');
    section('Unchanged here, can be taken as they are', of('take'));
    section('New files', of('new'));
    section('Changed on both sides, have to be merged', [...of('both'), ...inManifest(manifest.conflicts.map(({ label }) => label))]);
    section('Entries of `package.json`', manifest.taken.map(code));
    section('Left out: deleted here, or something of yours is in their place', [...of('left'), ...inManifest(manifest.left)]);
    section('Yours: not touched, although the template changed its own', yours.map(name),
      `Look at the comparison above for anything you want as well. ${code(`${update}${own ? ' --' : ''} --include <path>`)} merges a file or directory of these.`);
    section('New in the template, but not taken over by themselves', added.map(code),
      'They belong to the parts that are yours. `demo/` and `tools/test/` may need some of them; `--include <path>` adds them.');
    out.push('', `To take the changes over on a branch of its own: ${code(update)}${own ? '' : ', in a checkout of the template'} ([how](${guide('docs/using-the-template.md#getting-later-template-changes')})).`);
  }
  const gaps = fileGaps(ours);
  out.push('', '## Protection', '', ...(gaps.length ? list(gaps) : ['Nothing is missing in the files.']));
  if (settings) {
    out.push('', `## Settings of ${code(settings.repository)}`, '');
    if (settings.publishing.length) out.push(...list(settings.publishing), '');
    out.push(...(settings.gaps.length ? [`To do for the owner (${settings.gaps.length}):`, '', ...settings.gaps.map((gap) => `- ${gap}`)] : settings.unknown.length ? [] : ['Nothing is missing.']));
    if (settings.unknown.length) out.push('', `Unknown, because not readable with these rights: ${settings.unknown.join(', ')}.`);
    out.push('', `[How to change them](${guide('docs/using-the-template.md#2-set-up-the-repository')})`);
  }
  return out.join('\n');
}

let template;
try {
  const git = gitIn(repositoryRoot(resolve(options.root)));
  template = cloneTemplate({ url: options.template, ref: options.ref });
  const changes = templateChanges({ git, template, start: options.start });
  let settings;
  if (options.settings) {
    const repository = repositoryOnGitHub(git, changes.ours.json('package.json'));
    settings = { repository, ...settingGaps(repository, gh) };
  }
  const text = report(changes, settings);
  const { behind, state, start, head } = changes;
  console.log(options.json ? JSON.stringify({ behind, state, start, head, report: text }) : text);
} catch (err) {
  if (!(err instanceof TemplateError)) throw err;
  console.error(`FAIL template:status: ${err.message}`);
  process.exitCode = 1;
} finally {
  template?.remove();
}
