// What a repository lacks of the protection the template sets up: in its files
// (fileGaps) and in its GitHub settings (settingGaps, which reads them with
// `gh`). A copy inherits the files of the day it was made, and none of the
// settings (docs/using-the-template.md, Set up the repository).
//
// The files are checked for what is missing, not for how it is written: in the
// template and in a copy that has its tests, tools/test/action-pins.test.mjs
// holds the exact rule for the pins.

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
// A composite action (.github/actions/x/action.yml) uses actions as well.
const YAML = /^\.github\/.+\.ya?ml$/;
// `uses:` as a key of a step or job, also quoted or in `- { uses: … }`.
const USES = /^\s*(?:-\s+)?(?:\{(?:.*,)?\s*)?(['"]?)uses\1\s*:\s*['"]?([^\s'"#,}]+)/;
const withoutComments = (text) => (text ?? '').split(/\r?\n/).map((line) => (/^\s*#/.test(line) ? '' : line));
const indentOf = (line) => line.length - line.trimStart().length;

// The lines of the step that `uses:` in line `i` belongs to, up to the next
// step or the end of the job.
function stepAfter(lines, i) {
  const key = indentOf(lines[i]) + (/^\s*-/.test(lines[i]) ? 2 : 0);
  let end = i + 1;
  while (end < lines.length && (!lines[end].trim() || indentOf(lines[end]) >= key)) end++;
  return lines.slice(i, end).join('\n');
}

// Whether every job of a workflow has a `permissions:` of its own.
function everyJobHasPermissions(lines) {
  const body = lines.slice(lines.findIndex((line) => /^jobs\s*:/.test(line)) + 1).filter((line) => line.trim());
  const jobs = [];
  for (const line of body) {
    if (!indentOf(line)) break;
    if (indentOf(line) === indentOf(body[0])) jobs.push([]);
    else jobs.at(-1)?.push(line);
  }
  return jobs.length > 0 && jobs.every((job) => job.some((line) => indentOf(line) === indentOf(job[0]) && /^\s*permissions\s*:/.test(line)));
}

/** What the files of a repository lack: a list of messages. `tree` is a snapshot() of it. */
export function fileGaps({ files, text }) {
  const gaps = [];
  const has = (...paths) => paths.some((path) => files.has(path));
  const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

  if (!has('SECURITY.md', '.github/SECURITY.md', 'docs/SECURITY.md')) {
    gaps.push('no `SECURITY.md`, so nobody is told how to report a vulnerability privately (unless the owner\'s `.github` repository has one)');
  }
  if (!has('package-lock.json')) gaps.push('no `package-lock.json`: CI installs other versions from run to run');

  const renovate = has('renovate.json', 'renovate.json5', '.github/renovate.json', '.github/renovate.json5', '.renovaterc', '.renovaterc.json');
  const dependabot = withoutComments(text('.github/dependabot.yml') ?? text('.github/dependabot.yaml')).join('\n');
  if (!renovate) {
    const missing = ['npm', 'github-actions'].filter((name) => !new RegExp(`package-ecosystem:\\s*['"]?${name}\\b`).test(dependabot));
    if (missing.length) gaps.push(`no version updates for ${missing.join(' and ')}: \`.github/dependabot.yml\` ${has('.github/dependabot.yml', '.github/dependabot.yaml') ? 'does not list them' : 'is missing'}`);
  }

  for (const file of [...files.keys()].filter((path) => YAML.test(path)).sort()) {
    const lines = withoutComments(text(file));
    const uses = lines.map((line, i) => ({ i, ref: USES.exec(line)?.[2] })).filter(({ ref }) => ref && !ref.startsWith('./'));
    const unpinned = uses.filter(({ ref }) => !/@(?:[0-9a-f]{40}|sha256:[0-9a-f]{64})$/.test(ref));
    if (unpinned.length) {
      gaps.push(`\`${file}\`: ${count(unpinned.length, 'action')} not pinned to a commit (${[...new Set(unpinned.map(({ ref }) => `\`${ref}\``))].join(', ')})`);
    }
    const token = uses.filter(({ i, ref }) => ref.startsWith('actions/checkout@') && !/persist-credentials:\s*['"]?false/.test(stepAfter(lines, i)));
    if (token.length) {
      gaps.push(`\`${file}\`: ${count(token.length, 'checkout')} without \`persist-credentials: false\`, which leaves the job's token on disk (fine only where a later step pushes with git)`);
    }
    if (WORKFLOW.test(file) && !lines.some((line) => /^permissions\s*:/.test(line)) && !everyJobHasPermissions(lines)) {
      gaps.push(`\`${file}\`: no top-level \`permissions:\`, so a job without its own gets the repository's default token rights`);
    }
  }
  return gaps;
}

/**
 * What the GitHub settings of `repository` ("owner/name") lack.
 * @param {(path: string) => { ok: boolean, data?: any, status?: number }} api a GET request to the GitHub API
 * @returns {{ gaps: string[], unknown: string[] }} `unknown`: what could not be read, e.g. for want of admin rights
 */
export function settingGaps(repository, api) {
  const gaps = [];
  const unknown = [];
  const repo = api(`repos/${repository}`);
  if (!repo.ok) return { gaps, unknown: [`the repository \`${repository}\` itself (HTTP ${repo.status ?? '?'})`] };
  const { data } = repo;

  // A pair of [what, whether it is on]; undefined: cannot be read.
  const expect = (on, gap, what) => {
    if (on === undefined) unknown.push(what);
    else if (!on) gaps.push(gap);
  };
  const admin = data.permissions?.admin === true;
  const read = (path, value) => {
    const r = admin ? api(`repos/${repository}/${path}`) : { ok: false };
    if (r.ok) return value(r.data);
    // GitHub answers 404 for "off" as well as for "no rights"; with admin rights it means "off".
    return admin && r.status === 404 ? false : undefined;
  };

  expect(read('vulnerability-alerts', () => true), 'Dependabot alerts are off', 'Dependabot alerts');
  expect(read('automated-security-fixes', (d) => d.enabled), 'Dependabot security updates are off', 'Dependabot security updates');
  if (!data.private) {
    expect(read('private-vulnerability-reporting', (d) => d.enabled), 'private vulnerability reporting is off', 'private vulnerability reporting');
  }
  const analysis = data.security_and_analysis;
  const enabled = (key) => (analysis ? analysis[key]?.status === 'enabled' : undefined);
  expect(enabled('secret_scanning'), 'secret scanning is off', 'secret scanning');
  expect(enabled('secret_scanning_push_protection'), 'push protection for secrets is off', 'push protection for secrets');

  if (data.allow_squash_merge === undefined) unknown.push('the merge settings');
  else {
    if (data.allow_merge_commit || data.allow_rebase_merge) gaps.push('merge commits or rebase merges are allowed: their commits reach `main` with subjects nobody checked');
    if (data.squash_merge_commit_title !== 'PR_TITLE') gaps.push('a squash merge does not take the pull request title, which Release Please reads');
  }
  const workflow = read('actions/permissions/workflow', (d) => d);
  if (!workflow) unknown.push('the default rights of workflows');
  else {
    if (workflow.default_workflow_permissions !== 'read') gaps.push('workflows get a read/write token by default');
    if (!workflow.can_approve_pull_request_reviews) gaps.push('GitHub Actions may not create pull requests, so Release Please cannot open its release pull request');
  }

  const branch = data.default_branch;
  const rules = api(`repos/${repository}/rules/branches/${branch}`);
  // Classic branch protection, which `rules` leaves out; only admins can read it.
  const classic = read(`branches/${branch}/protection`, (d) => d);
  if (!rules.ok || (classic === undefined && api(`repos/${repository}/branches/${branch}`).data?.protected !== false && !rules.data.length)) {
    unknown.push(`the rules for \`${branch}\``);
  } else {
    const rule = (type) => rules.data.some((r) => r.type === type);
    const checks = [
      ...rules.data.filter((r) => r.type === 'required_status_checks').flatMap((r) => r.parameters.required_status_checks.map((c) => c.context)),
      ...(classic?.required_status_checks?.contexts ?? [])
    ];
    if (!rule('pull_request') && !classic?.required_pull_request_reviews) gaps.push(`\`${branch}\` can be changed without a pull request`);
    if (!checks.length) gaps.push(`\`${branch}\` requires no status check`);
    if (!rule('non_fast_forward') && !(classic && !classic.allow_force_pushes?.enabled)) gaps.push(`\`${branch}\` can be force-pushed`);
  }
  return { gaps, unknown };
}
