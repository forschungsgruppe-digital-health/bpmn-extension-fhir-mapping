#!/usr/bin/env node
//
// Keep one GitHub issue about the template's changes up to date. Run by
// .github/workflows/template-status.yml with the output of
// `node tools/template-status.mjs --json`:
//
//   - behind the template: open the issue, or update its text if it is open;
//   - up to date: close it;
//   - someone closed it: leave it closed until the template changes again.
//
// The issue is found by a marker in its text, among the issues GitHub Actions
// has opened. The marker names the state of the template (`state`), which a
// mere release of the template does not change. Needs `gh` with a token that may
// write issues (GH_TOKEN) and the repository in GITHUB_REPOSITORY.
//
// Usage: node tools/template-issue.mjs <status.json>
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const TITLE = 'Changes in the template to take over';
const MARKER = /<!-- template-status: ([0-9a-f]+) -->/;
const AUTHOR = 'github-actions[bot]';
// GitHub rejects a longer text (65536 characters).
const MAX = 60000;

const repository = process.env.GITHUB_REPOSITORY;
const [file] = process.argv.slice(2);
if (!file || !repository) {
  console.error('usage: GITHUB_REPOSITORY=<owner>/<repo> node tools/template-issue.mjs <status.json>');
  process.exit(2);
}
const { behind, state, report } = JSON.parse(readFileSync(file, 'utf8'));

function api(path, { method = 'GET', fields, jq } = {}) {
  const args = ['api', '--method', method, `repos/${repository}${path}`];
  if (jq) args.push('--paginate', '--jq', jq);
  if (fields) args.push('--input', '-');
  const r = spawnSync('gh', args, { encoding: 'utf8', input: fields && JSON.stringify(fields), maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) {
    console.error(`FAIL template-issue: ${method} ${path || '/'}: ${(r.error?.message ?? r.stderr).trim()}`);
    process.exit(1);
  }
  return r.stdout;
}

if (!JSON.parse(api('')).has_issues) {
  console.log('OK   template-issue: this repository has no issues; see the summary of this run instead.');
  process.exit(0);
}

const issues = api(`/issues?state=all&creator=${encodeURIComponent(AUTHOR)}&per_page=100`, {
  jq: '.[] | select(.pull_request | not) | {number, state, body}'
}).split('\n').filter(Boolean).map((line) => JSON.parse(line))
  .map((issue) => ({ ...issue, about: MARKER.exec(issue.body ?? '')?.[1] }))
  .filter((issue) => issue.about);
const open = issues.find((issue) => issue.state === 'open');

const text = report.length > MAX ? `${report.slice(0, MAX)}\n\n… (cut off; run \`npm run template:status\` for the rest)` : report;
const body = `<!-- template-status: ${state} -->\n${text}\n\n---\nThe \`template-status\` workflow keeps this issue up to date and closes it once the changes are taken over. ` +
  'Nothing here for you? Close it: it stays closed until the template changes again.\n';

if (!behind) {
  if (open) api(`/issues/${open.number}`, { method: 'PATCH', fields: { state: 'closed', state_reason: 'completed' } });
  console.log(`OK   template-issue: up to date with the template${open ? `; closed issue ${open.number}` : ''}.`);
} else if (open) {
  const same = open.body.replaceAll('\r\n', '\n').trim() === body.trim();
  if (!same) api(`/issues/${open.number}`, { method: 'PATCH', fields: { title: TITLE, body } });
  console.log(`OK   template-issue: issue ${open.number} ${same ? 'is up to date' : 'updated'}.`);
} else if (issues.some((issue) => issue.about === state)) {
  console.log('OK   template-issue: the issue for this state of the template was closed, so it stays closed.');
} else {
  const { number } = JSON.parse(api('/issues', { method: 'POST', fields: { title: TITLE, body } }));
  console.log(`OK   template-issue: opened issue ${number}.`);
}
