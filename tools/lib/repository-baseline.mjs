// What a repository lacks of the protection the template sets up: in its files
// (fileGaps) and in its GitHub settings (settingGaps, which reads them with
// `gh`). A copy inherits the files of the day it was made, and none of the
// settings (docs/using-the-template.md#2-set-up-the-repository).
//
// The files are checked for what is missing, not for how it is written: in the
// template and in a copy that has its tests, tools/test/action-pins.test.mjs
// holds the exact rule for the pins.
//
// gateGaps() is the contract of validate.yml: what the ruleset on `main` and
// the release workflow rely on, whatever jobs a repository runs as its gate
// (docs/continuous-integration.md#what-a-copy-may-change).

/** The workflow whose job `validate` the ruleset on `main` requires. */
export const GATE = '.github/workflows/validate.yml';

/** The only workflow that may publish a package. */
export const RELEASE = '.github/workflows/release-please.yml';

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

// The jobs of a workflow, by name: the lines of each, without comments.
function jobsOf(lines) {
  const body = lines.slice(lines.findIndex((line) => /^jobs\s*:/.test(line)) + 1).filter((line) => line.trim());
  const jobs = new Map();
  let current;
  for (const line of body) {
    if (!indentOf(line)) break;
    if (indentOf(line) === indentOf(body[0])) jobs.set(/^\s*(['"]?)([^'":]+)\1\s*:/.exec(line)?.[2], current = []);
    else current.push(line.replace(/\s+#.*$/, ''));
  }
  return jobs;
}

// The value of a key of a job (not of one of its steps), with the list items that follow it.
function fieldOf(job, key) {
  const at = job.findIndex((line) => indentOf(line) === indentOf(job[0]) && new RegExp(`^\\s*${key}\\s*:`).test(line));
  if (at < 0) return undefined;
  const items = [];
  for (const line of job.slice(at + 1)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (!item || indentOf(line) < indentOf(job[0])) break;
    items.push(item[1]);
  }
  return [job[at].slice(job[at].indexOf(':') + 1).trim(), ...items].filter(Boolean).join(', ');
}

// The steps of a job, each as its text.
function stepsOf(job) {
  const first = job.find((line) => /^\s*-\s/.test(line) && indentOf(line) > indentOf(job[0]));
  if (!first) return [];
  const steps = [];
  for (const line of job.slice(job.indexOf(first))) {
    if (indentOf(line) === indentOf(first) && /^\s*-\s/.test(line)) steps.push([]);
    steps.at(-1).push(line);
  }
  return steps.map((step) => step.join('\n'));
}

// The script of a step: the text after `run:`, or the lines of its block.
function runOf(step) {
  const lines = step.split('\n');
  const at = lines.findIndex((line) => /^\s*(?:-\s+)?run\s*:/.test(line));
  if (at < 0) return undefined;
  const value = lines[at].slice(lines[at].indexOf(':') + 1).trim();
  if (!/^[|>][+-]?$/.test(value)) return value.replace(/^(['"])(.*)\1$/, '$2');
  const key = lines[at].search(/run\s*:/);
  const end = lines.findIndex((line, i) => i > at && line.trim() && indentOf(line) <= key);
  return lines.slice(at + 1, end < 0 ? lines.length : end).map((line) => line.trim()).filter(Boolean).join('\n');
}

// Whether a job or step may fail without failing what waits for it: a
// `continue-on-error:` of its own (deeper keys are not its own) that is not `false`.
function mayFail(lines, indent) {
  return lines.some((line) => indentOf(line.replace(/^(\s*)-(\s)/, '$1 $2')) === indent && /^\s*(?:-\s+)?continue-on-error\s*:/.test(line) &&
    !/:\s*(['"]?)false\1\s*$/.test(line));
}
const stepMayFail = (step) => mayFail(step.split('\n'), indentOf(step) + 2);

// Whether the `if:` of the publish check lets it run whenever a publish
// variable is set, also in a release run and after a failed step: it may hold
// only the two variables, a status function and the outcome of a step.
function runsForEachVariable(condition) {
  const terms = condition.trim().replace(/^\$\{\{(.*)\}\}$/, '$1')
    .replace(/vars\.NPM_PUBLISH\s*!=\s*''/g, 'N').replace(/vars\.GITHUB_PACKAGES_PUBLISH\s*!=\s*''/g, 'G')
    .replace(/!\s*cancelled\(\)|\b(?:always|success)\(\)|\bsteps\.[\w-]+\.outcome\s*==\s*'success'/g, 'true');
  if (!/^(?:true|[NG]|&&|\|\||[\s()])+$/.test(terms)) return false;
  try {
    const runs = Function('N', 'G', `return (${terms});`);
    return runs(true, false) === true && runs(false, true) === true && runs(true, true) === true;
  } catch {
    return false;
  }
}

const quoted = (names) => names.map((name) => `\`${name}\``).join(', ');
// What the publish check reads, as the step has to pass it.
const PUBLISH_ENV = [
  'NPM_PUBLISH: ${{ vars.NPM_PUBLISH }}',
  'GITHUB_PACKAGES_PUBLISH: ${{ vars.GITHUB_PACKAGES_PUBLISH }}',
  'REPO_PRIVATE: ${{ github.event.repository.private }}'
];

/**
 * What validate.yml lacks of the contract that the ruleset on `main` and the
 * release workflow rely on: a list of messages. The gate jobs themselves are
 * the repository's own; their names, number and other steps are not checked.
 * @param {string} text the workflow
 */
export function gateGaps(text) {
  const gaps = [];
  const lines = withoutComments(text);
  // A top-level key with its block.
  const top = (key) => {
    const at = lines.findIndex((line) => new RegExp(`^(['"]?)${key}\\1\\s*:`).test(line));
    if (at < 0) return undefined;
    const end = lines.findIndex((line, i) => i > at && line.trim() && !indentOf(line));
    return lines.slice(at, end < 0 ? lines.length : end).join('\n');
  };

  const triggers = top('on') ?? '';
  if (!/\bpull_request\b/.test(triggers)) gaps.push('it does not run on `pull_request`, so a pull request never gets the required check');
  if (!/\bworkflow_call\b/.test(triggers)) {
    gaps.push('it has no `workflow_call` trigger, so the release workflow cannot run it before it tags a release');
  }
  // `push` without `branches:` runs for every branch.
  const on = triggers.split('\n');
  const at = on.findIndex((line) => /^\s+(['"]?)push\1\s*:/.test(line));
  const end = at < 0 ? -1 : on.findIndex((line, i) => i > at && line.trim() && indentOf(line) <= indentOf(on[at]));
  const push = at < 0 ? '' : on.slice(at, end < 0 ? on.length : end).join('\n');
  const all = at >= 0 && (!/\bbranches\s*:/.test(push) || /['"]\*\*['"]/.test(push));
  const pushed = all ? [] : ['main', 'dev'].filter((branch) => !new RegExp(`[\\s'"\\[,]${branch}['"\\],\\s]|[\\s'"\\[,]${branch}$`).test(push));
  if (pushed.length) gaps.push(`it does not run on a push to ${quoted(pushed)}`);
  const permissions = top('permissions');
  if (permissions === undefined) gaps.push('it has no top-level `permissions:`; give it `contents: read`');
  else if (/\bwrite\b|write-all/.test(permissions)) {
    gaps.push('its top-level `permissions:` grant a write scope; grant it on the one job that needs it');
  }

  const jobs = jobsOf(lines);
  const validate = jobs.get('validate');
  const others = [...jobs.keys()].filter((name) => name !== 'validate');
  if (!validate) gaps.push('it has no job `validate`, the check the ruleset on `main` requires');
  else {
    const needs = (fieldOf(validate, 'needs') ?? '').replace(/^\[|\]$/g, '').split(',')
      .map((name) => name.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean);
    const missing = others.filter((name) => !needs.includes(name));
    if (!others.length) gaps.push('the job `validate` is the only one; it reports the gate jobs and runs no check itself');
    if (missing.length) {
      gaps.push(`the job \`validate\` does not need ${quoted(missing)}: a failure there would not fail the required check`);
    }
    if (!/^(?:\$\{\{\s*always\(\)\s*\}\}|always\(\))$/.test(fieldOf(validate, 'if') ?? '')) {
      gaps.push('the job `validate` lacks `if: ${{ always() }}`: after a failed gate job it is skipped, and GitHub counts a skipped job as passed');
    }
    const body = validate.join('\n');
    const unread = /needs\.\*\.result|toJSON\(needs\)/.test(body) ? [] : needs.filter((name) => !body.includes(`needs.${name}.result`));
    if (unread.length) {
      gaps.push(`the job \`validate\` does not read the result of ${quoted(unread)}, so it cannot fail when that job did not succeed`);
    }
  }

  // GitHub reports a failed job with `continue-on-error` as a success.
  const lenient = [...jobs].filter(([, job]) => job.length && mayFail(job, indentOf(job[0]))).map(([name]) => name);
  if (lenient.length) {
    gaps.push(`the job ${quoted(lenient)} has \`continue-on-error\`: when it fails, the job \`validate\` still reads a success`);
  }

  const steps = others.flatMap((name) => stepsOf(jobs.get(name)));
  const check = steps.find((step) => /\bnpm run publish:check\b/.test(step));
  if (!check) gaps.push('no gate job runs `npm run publish:check`, so a release that cannot be published is found only after its tag');
  else {
    const condition = /^\s*(?:-\s+)?if\s*:(.*)$/m.exec(check)?.[1] ?? '';
    if (!runsForEachVariable(condition)) {
      gaps.push("the step with `npm run publish:check` must run whenever a publish variable is set: an `if:` with `vars.NPM_PUBLISH != '' || vars.GITHUB_PACKAGES_PUBLISH != ''` and no other condition than `!cancelled()` or the outcome of a step");
    }
    if (runOf(check) !== 'npm run publish:check') {
      gaps.push('the step with `npm run publish:check` must run only that, so that its exit code decides: `run: npm run publish:check`');
    }
    if (stepMayFail(check)) gaps.push('the step with `npm run publish:check` has `continue-on-error`, so a failed publish check does not fail the gate');
    const unset = PUBLISH_ENV.filter((entry) => !check.replace(/[ \t]+/g, ' ').includes(entry));
    if (unset.length) gaps.push(`the step with \`npm run publish:check\` does not pass ${quoted(unset)} in its \`env:\``);
  }
  const audits = steps.filter((step) => /\bnpm audit\b[^\n]*--audit-level=high\b/.test(step));
  if (!audits.length) gaps.push('no gate job runs `npm audit --audit-level=high`');
  else if (audits.every(stepMayFail)) gaps.push('the step with `npm audit --audit-level=high` has `continue-on-error`, so an advisory does not fail the gate');
  return gaps;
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
    // The ruleset requires a check named `validate`: a job of that name elsewhere would satisfy it.
    if (WORKFLOW.test(file) && file !== GATE && jobsOf(lines).has('validate')) {
      gaps.push(`\`${file}\`: a job named \`validate\`, which would satisfy the check the ruleset on \`main\` requires; only \`${GATE}\` may have one`);
    }
    // A second way to a registry, outside the publish jobs and their environments.
    if (WORKFLOW.test(file) && file !== RELEASE && lines.some((line) => /\b(?:npm|pnpm|yarn)\s+publish\b/.test(line))) {
      gaps.push(`\`${file}\`: it publishes a package too; only the publish jobs of \`${RELEASE}\` may, or a release is published twice or without their checks`);
    }
  }
  if (files.has(GATE)) gaps.push(...gateGaps(text(GATE)).map((gap) => `\`${GATE}\`: ${gap}`));

  // What the release workflow reads from the repository after it made the tag.
  if (files.has(RELEASE)) {
    const release = withoutComments(text(RELEASE)).join('\n');
    const after = 'a release would be tagged and then fail before it is published';
    if (/node-version-file:\s*['"]?\.nvmrc\b/.test(release) && !has('.nvmrc')) {
      gaps.push(`no \`.nvmrc\`, which \`${RELEASE}\` reads for its Node.js version: ${after}`);
    }
    const tools = [...new Set([...release.matchAll(/\bnode\s+(tools\/[\w./-]+\.m?js)\b/g)].map((m) => m[1]))];
    for (const tool of tools.filter((path) => !has(path))) gaps.push(`no \`${tool}\`, which \`${RELEASE}\` runs: ${after}`);
    let scripts;
    try {
      scripts = JSON.parse(text('package.json')).scripts ?? {};
    } catch {
      scripts = undefined;
    }
    if (tools.includes('tools/check-publish.mjs') && scripts && !scripts['publish:check']) {
      gaps.push('no script `publish:check` in `package.json` (`node tools/check-publish.mjs`), which the gate has to run before a release is tagged');
    }
  }
  return gaps;
}

/**
 * What the GitHub settings of `repository` ("owner/name") lack.
 * @param {(path: string) => { ok: boolean, data?: any, status?: number }} api a GET request to the GitHub API
 * @returns {{ gaps: string[], unknown: string[], publishing: string[] }} `unknown`: what could not be read, e.g.
 *   for want of admin rights; `publishing`: what the two publish variables say, which is a choice and no gap
 */
export function settingGaps(repository, api) {
  const gaps = [];
  const unknown = [];
  const repo = api(`repos/${repository}`);
  if (!repo.ok) return { gaps, unknown: [`the repository \`${repository}\` itself (HTTP ${repo.status ?? '?'})`], publishing: [] };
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

  // Publishing: the two variables, and the environments their jobs run in
  // (docs/publishing.md). An environment that is missing is one GitHub creates
  // by itself at the first release, open to every branch.
  const publishing = [];
  const variable = (name, values, on, off) => {
    const r = api(`repos/${repository}/actions/variables/${name}`);
    if (!r.ok && !(admin && r.status === 404)) {
      unknown.push(`the variable \`${name}\``);
      return undefined;
    }
    const value = r.ok ? String(r.data.value) : '';
    if (!values.includes(value)) gaps.push(`the variable \`${name}\` is \`${value.replaceAll('`', "'")}\`, which fails the checks: set it to ${values.filter(Boolean).map((v) => `\`${v}\``).join(' or ')}, or delete it`);
    else publishing.push(`\`${name}\` is ${value ? `\`${value}\`` : 'not set'}: ${on[value] ?? off}`);
    return value in on ? value : '';
  };
  const npm = variable('NPM_PUBLISH', ['', 'false', 'true', 'stage'], {
    true: `\`${RELEASE}\` publishes a release to npmjs.com`, stage: `\`${RELEASE}\` stages a release on npmjs.com, where it waits until a person approves it`
  }, `\`${RELEASE}\` does not publish to npmjs.com`);
  const packages = variable('GITHUB_PACKAGES_PUBLISH', ['', 'false', 'true'], { true: `\`${RELEASE}\` publishes a release to GitHub Packages` },
    `\`${RELEASE}\` does not publish to GitHub Packages`);
  // `used`: the value of its variable; undefined if that is unknown.
  const environment = (name, used, reviewer) => {
    const env = api(`repos/${repository}/environments/${name}`);
    if (!env.ok && env.status !== 404) return unknown.push(`the environment \`${name}\``);
    if (!env.ok) {
      if (used) gaps.push(`the environment \`${name}\` does not exist: create it and allow only the branch \`${branch}\` to deploy`);
      return undefined;
    }
    const policy = env.data.deployment_branch_policy;
    const policies = policy?.custom_branch_policies ? api(`repos/${repository}/environments/${name}/deployment-branch-policies`) : undefined;
    const allowed = policies?.ok ? policies.data.branch_policies.map((p) => (p.type === 'tag' ? `tag ${p.name}` : p.name)) : undefined;
    if (policies && !policies.ok) unknown.push(`the branches of the environment \`${name}\``);
    else if (!policy) gaps.push(`the environment \`${name}\` can be used from every branch: allow only \`${branch}\``);
    else if (!allowed) gaps.push(`the environment \`${name}\` can be used from every protected branch: allow only \`${branch}\``);
    else if (allowed.length !== 1 || allowed[0] !== branch) {
      gaps.push(`the environment \`${name}\` can be used from ${allowed.length ? allowed.map((b) => `\`${b}\``).join(', ') : 'no branch'}: allow only \`${branch}\``);
    }
    const reviewers = (env.data.protection_rules ?? []).some((rule) => rule.type === 'required_reviewers' && rule.reviewers?.length);
    if (reviewer && !reviewers) gaps.push(`the environment \`${name}\` has no required reviewer: ${reviewer}`);
    return undefined;
  };
  const branch = data.default_branch;
  environment('npm', npm);
  environment('github-packages', packages, npm === 'stage'
    ? 'a release goes to GitHub Packages before anybody approved the staged version on npmjs.com'
    : 'a release goes to GitHub Packages without the approval of a person');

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
    else if (!checks.includes('validate')) {
      gaps.push(`\`${branch}\` does not require the check \`validate\`, the result of the whole gate, but ${checks.map((c) => `\`${c}\``).join(', ')}`);
    }
    if (!rule('non_fast_forward') && !(classic && !classic.allow_force_pushes?.enabled)) gaps.push(`\`${branch}\` can be force-pushed`);
  }
  return { gaps, unknown, publishing };
}
