// Tests the release workflow without a release. A mistake in it shows only after
// Release Please has made the tag, when it is too late.
//
// release-please.yml is read line by line, without a YAML parser: jobs are the keys
// indented by two spaces under `jobs:`, their fields by four. The tests then
//   - work out which jobs run after a success or a failure, from `needs` and `if`;
//   - check the rights of each job, and that no job that can publish runs code of
//     the repository;
//   - run the scripts of `pending`, `recover`, `pack`, `attest` and the publish
//     jobs as the runner would, with stand-ins for gh and npm.
//
// Run: npm run test:tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../lib/config.mjs';

const RELEASE = '.github/workflows/release-please.yml';

// { name: { code, text, permissions: { scope: level }, environment, if } }
function jobs(file) {
  const lines = readFileSync(join(ROOT, file), 'utf8').split('\n');
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  assert.ok(start >= 0, `${file} has no jobs:`);
  const out = {};
  let current;
  for (const line of lines.slice(start + 1)) {
    const header = /^ {2}([\w-]+):\s*$/.exec(line);
    if (header) {
      current = out[header[1]] = { lines: [] };
      continue;
    }
    if (/^\S/.test(line)) break;
    if (current) current.lines.push(line);
  }
  for (const job of Object.values(out)) {
    // Comments explain what a job does not do; only the YAML counts.
    job.code = job.lines.filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/\s+#.*$/, ''));
    job.text = job.code.join('\n');
    job.permissions = {};
    const at = job.code.findIndex((l) => /^ {4}permissions:/.test(l));
    if (at >= 0) {
      for (const l of job.code.slice(at + 1)) {
        const m = /^ {6}([\w-]+):\s*(\S+)/.exec(l);
        if (!m) break;
        job.permissions[m[1]] = m[2];
      }
    }
    job.environment = /^ {4}environment:\s*(\S+)/m.exec(job.text)?.[1];
    job.if = /^ {4}if:\s*(.*)$/m.exec(job.text)?.[1] ?? '';
  }
  return out;
}

// The steps of a job, each as its text from "- " to the next step.
const steps = (job) => job.text.split(/\n(?= {6}- )/).slice(1);

// The literal `run: |` block of a step, dedented.
function runBlock(step) {
  const lines = step.split('\n');
  const at = lines.findIndex((l) => /^ {8}run: \|\s*$/.test(l));
  assert.ok(at >= 0, `no run: | block in:\n${step}`);
  const body = [];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() && !l.startsWith(' '.repeat(10))) break;
    body.push(l.slice(10));
  }
  return body.join('\n').trimEnd();
}

const release = jobs(RELEASE);
const PUBLISHERS = ['publish-npm', 'publish-github-packages'];

test(`${RELEASE} has the publish jobs`, () => {
  for (const name of ['verify', 'release-please', 'release-pr', 'pack', 'attest', ...PUBLISHERS, 'publish-disabled']) {
    assert.ok(release[name], `${RELEASE} has no job "${name}"`);
  }
});

// The release-please-action step of a job: its with: inputs, by name.
function releasePleaseStep(name) {
  const found = steps(release[name]).filter((s) => /uses:\s*googleapis\/release-please-action@/.test(s));
  assert.equal(found.length, 1, `${name} runs release-please-action ${found.length} times`);
  const step = found[0];
  const uses = /uses:\s*(\S+)/.exec(step)[1];
  const lines = step.split('\n');
  const at = lines.findIndex((l) => /^ {8}with:\s*$/.test(l));
  const inputs = {};
  for (const l of lines.slice(at + 1)) {
    const m = /^ {10}([\w-]+):\s*(.*)$/.exec(l);
    if (!m) break;
    inputs[m[1]] = m[2];
  }
  return { step, uses, inputs };
}

// The outputs of release-please that the jobs after it read, and the
// expression that sets one.
const OUTPUTS = ['release_created', 'tag_name', 'sha'];
const outputExpression = (output) =>
  new RegExp(`^ {6}${output}: \\$\\{\\{ (.*) \\}\\}$`, 'm').exec(release['release-please'].text)?.[1];

// The outputs of the job, from those of its steps `release` (as
// release-please-action sets them) and `recover`. The expressions use only
// what JavaScript evaluates the same way, plus three functions of GitHub.
function jobOutputs(releaseOutputs, recoverOutputs = {}) {
  const steps = { release: { outputs: releaseOutputs }, recover: { outputs: recoverOutputs } };
  const format = (text, ...values) => text.replace(/\{(\d+)\}/g, (_, i) => values[i] ?? '');
  const join = (list, separator = ',') => [].concat(list).join(separator);
  return Object.fromEntries(OUTPUTS.map((output) => {
    const expression = outputExpression(output);
    assert.match(expression, /^(?:steps\.(?:release|recover)\.outputs(?:\.\w+)?|format|join|fromJSON|'[^']*'|[\s()[\],]|\|\|)+$/, expression);
    return [output, Function('steps', 'format', 'join', 'fromJSON', `return (${expression}) || '';`)(steps, format, join, JSON.parse)];
  }));
}

test('release-please hands on a release of the root package and of a package at any other path', () => {
  const created = { release_created: 'true', tag_name: 'bpmn-js-acme-v1.2.3', sha: 'abc' };
  const none = { release_created: '', tag_name: '', sha: '' };
  // The root package: the action sets the plain outputs.
  assert.deepEqual(jobOutputs({ releases_created: 'true', paths_released: '["."]', ...created }), created);
  // A package in extension/: only outputs named after the path.
  const prefixed = Object.fromEntries(Object.entries({ ...created, tag_name: 'acme-v1.2.3' }).map(([key, value]) => [`extension--${key}`, value]));
  assert.deepEqual(jobOutputs({ releases_created: 'true', paths_released: '["extension"]', ...prefixed }), { ...created, tag_name: 'acme-v1.2.3' });
  const nested = Object.fromEntries(Object.entries(created).map(([key, value]) => [`packages/acme--${key}`, value]));
  assert.deepEqual(jobOutputs({ releases_created: 'true', paths_released: '["packages/acme"]', ...nested }), created);
  // No release in this run, and a step that failed before it set anything.
  assert.deepEqual(jobOutputs({ releases_created: 'false', paths_released: '[]' }), none);
  assert.deepEqual(jobOutputs({}), none);
  // Release Please failed: what recover found.
  assert.deepEqual(jobOutputs({}, created), created);
  // Outputs of another path than the one released are not a release.
  assert.deepEqual(jobOutputs({ paths_released: '[]', ...prefixed }), none);
});

// Whether the step `handed` runs, and so fails the job: its if:, evaluated
// like the outputs above.
function notHandedOn(releaseOutputs, outcome = 'success') {
  const steps = { release: { outputs: releaseOutputs, outcome } };
  const format = (text, ...values) => text.replace(/\{(\d+)\}/g, (_, i) => values[i] ?? '');
  const join = (list, separator = ',') => [].concat(list).join(separator);
  const step = release['release-please'].text.split(/\n(?= {6}- )/).find((s) => /^ {8}id: handed$/m.test(s));
  const expression = /^ {8}if: \$\{\{ (.*) \}\}$/m.exec(step)?.[1];
  assert.match(expression, /^(?:steps\.release\.(?:outcome|outputs(?:\.\w+)?)|format|join|fromJSON|'[^']*'|[\s()[\],!]|==|&&|\|\|)+$/, expression);
  return Boolean(Function('steps', 'format', 'join', 'fromJSON', `return (${expression});`)(steps, format, join, JSON.parse));
}

test('a release that Release Please created and the job does not hand on fails the job', () => {
  const created = { release_created: 'true', tag_name: 'bpmn-js-acme-v1.2.3', sha: 'abc' };
  const at = (path, values = created) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`${path}--${key}`, value]));
  // Handed on, or nothing to hand on: the step is skipped.
  for (const outputs of [
    { releases_created: 'true', paths_released: '["."]', ...created },
    { releases_created: 'true', paths_released: '["extension"]', ...at('extension') },
    { releases_created: 'false', paths_released: '[]' },
    {}
  ]) {
    assert.equal(notHandedOn(outputs), false, JSON.stringify(outputs));
    assert.equal(jobOutputs(outputs).release_created, outputs.releases_created === 'true' ? 'true' : '');
  }
  // Two packages in one run, and outputs under names this workflow does not read.
  for (const outputs of [
    { releases_created: 'true', paths_released: '["a","b"]', ...at('a'), ...at('b') },
    { releases_created: 'true', paths_released: '["extension"]', ...at('extension', { created: 'true', tag: 'acme-v1.2.3' }) },
    { releases_created: 'true', ...at('extension') },
    { releases_created: 'true' }
  ]) {
    assert.equal(jobOutputs(outputs).release_created, '', JSON.stringify(outputs));
    assert.equal(notHandedOn(outputs), true, JSON.stringify(outputs));
  }
  // Release Please failed: recover decides, alone.
  assert.equal(notHandedOn({ releases_created: 'true' }, 'failure'), false);
});

const needsOf = (job) => {
  const value = /^ {4}needs:\s*(.*)$/m.exec(job.text)?.[1] ?? '';
  return value.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean);
};

test('Release Please tags in release-please and opens the release PR in release-pr, which nothing waits for', () => {
  const tag = releasePleaseStep('release-please');
  const pr = releasePleaseStep('release-pr');
  assert.equal(pr.uses, tag.uses, 'the two jobs run different versions of release-please-action');
  assert.equal(tag.inputs['skip-github-pull-request'], 'true', 'release-please also opens the release PR');
  assert.equal(tag.inputs['skip-github-release'], undefined);
  assert.equal(pr.inputs['skip-github-release'], 'true', 'release-pr also creates releases');
  assert.equal(pr.inputs['skip-github-pull-request'], undefined);
  for (const input of ['token', 'config-file', 'manifest-file']) {
    assert.equal(pr.inputs[input], tag.inputs[input], `the two jobs differ in ${input}`);
  }
  assert.match(tag.step, /^ {8}id: release$/m);
  for (const output of OUTPUTS) {
    assert.equal(outputExpression(output), `steps.release.outputs.${output} || steps.release.outputs[format('{0}--${output}', ` +
      `join(fromJSON(steps.release.outputs.paths_released || '[]'), ''))] || steps.recover.outputs.${output}`, output);
  }
  for (const name of ['release-please', 'release-pr']) {
    assert.deepEqual(release[name].permissions, { contents: 'write', 'pull-requests': 'write' }, name);
  }
  assert.deepEqual(needsOf(release['release-pr']), ['release-please']);
  assert.equal(release['release-pr'].if, '', 'release-pr runs when no release failed, like the PR phase of one step');
  const others = Object.keys(release).filter((name) => !['release-please', 'release-pr'].includes(name));
  for (const name of others) {
    assert.doesNotMatch(release[name].text, /googleapis\/release-please-action@/, `${name} runs Release Please`);
    assert.ok(!needsOf(release[name]).includes('release-pr'), `${name} waits for the release PR`);
  }
});

// Which jobs of release-please.yml run, and with which result, as GitHub
// decides from each job's needs: and if: (success() implied without a status
// function): `results` fixes the result of a job that runs (default
// success), `outputs` the outputs of release-please.
function runJobs({ results = {}, outputs = {}, vars = {}, isPrivate = false } = {}) {
  const done = {};
  const pending = Object.keys(release);
  while (pending.length) {
    const i = pending.findIndex((name) => needsOf(release[name]).every((n) => n in done));
    assert.ok(i >= 0, `a cycle or an unknown job in needs: ${pending.join(', ')}`);
    const [name] = pending.splice(i, 1);
    const needs = needsOf(release[name]);
    const cond = /^\$\{\{\s*(.*?)\s*\}\}$/.exec(release[name].if)?.[1] ?? '';
    const ok = needs.every((n) => done[n] === 'success');
    const status = { 'always()': 'true', 'cancelled()': 'false', 'success()': String(ok),
      'failure()': String(needs.some((n) => done[n] === 'failure')) };
    let js = cond.replace(/\b(?:always|cancelled|success|failure)\(\)/g, (f) => status[f]);
    if (js === cond) js = cond ? `${ok} && (${js})` : String(ok);
    js = js
      .replace(/\bneeds\.([\w-]+)\.outputs\.(\w+)/g, (_, job, key) => `'${(job === 'release-please' ? outputs[key] : '') ?? ''}'`)
      .replace(/\bneeds\.([\w-]+)\.result\b/g, (_, job) => `'${done[job]}'`)
      .replace(/\bvars\.(\w+)/g, (_, key) => `'${vars[key] ?? ''}'`)
      .replace(/\bgithub\.event\.repository\.private\b/g, String(isPrivate))
      .replace(/\bgithub\.sha\b/g, "'the-sha'")
      .replace(/([!=])=/g, '$1==');
    assert.match(js, /^(?:true|false|'[\w-]*'|[\s!=&|()])*$/, `${name}: an if: the simulation cannot evaluate: ${cond}`);
    done[name] = Function(`return (${js});`)() ? (results[name] ?? 'success') : 'skipped';
  }
  return done;
}

test('a release reaches pack and the publish jobs, whatever happens to the release PR', () => {
  const created = { release_created: 'true', tag_name: 'bpmn-js-acme-v1.2.3', sha: 'the-sha' };
  const ran = (done) => Object.keys(done).filter((name) => done[name] !== 'skipped').sort();
  const npm = { NPM_PUBLISH: 'true' };
  const both = { NPM_PUBLISH: 'stage', GH_PACKAGES_PUBLISH: 'true' };

  // The release PR fails after the release was created: publishing goes on.
  let done = runJobs({ outputs: created, vars: both, results: { 'release-pr': 'failure' } });
  assert.deepEqual(ran(done), ['attest', 'pack', ...PUBLISHERS, 'release-please', 'release-pr', 'verify'].sort());
  assert.equal(done['release-pr'], 'failure');
  done = runJobs({ outputs: created, vars: npm, results: { 'release-pr': 'failure' } });
  assert.deepEqual(ran(done), ['attest', 'pack', 'publish-npm', 'release-please', 'release-pr', 'verify']);
  // No variable: the release is reported as not published.
  done = runJobs({ outputs: created, results: { 'release-pr': 'failure' } });
  assert.deepEqual(ran(done), ['publish-disabled', 'release-please', 'release-pr', 'verify']);
  // A private repository: no attestation, GitHub Packages still goes.
  done = runJobs({ outputs: created, vars: { GH_PACKAGES_PUBLISH: 'true' }, isPrivate: true });
  assert.deepEqual(ran(done), ['pack', 'publish-github-packages', 'release-please', 'release-pr', 'verify']);

  // No release in this run: only the release PR.
  done = runJobs({ vars: both });
  assert.deepEqual(ran(done), ['release-please', 'release-pr', 'verify']);
  // A failed gate, a failed release, a failed pack or attest: nothing is published.
  done = runJobs({ outputs: created, vars: both, results: { verify: 'failure' } });
  assert.deepEqual(ran(done), ['verify']);
  done = runJobs({ outputs: created, vars: both, results: { 'release-please': 'failure' } });
  assert.deepEqual(ran(done), ['release-please', 'verify']);
  for (const failed of ['pack', 'attest']) {
    done = runJobs({ outputs: created, vars: both, results: { [failed]: 'failure' } });
    for (const name of PUBLISHERS) assert.equal(done[name], 'skipped', `${name} runs after ${failed} failed`);
  }
});

// The steps of release-please around Release Please: `pending` before it,
// `recover` after it. Static checks read them without comments; the
// simulation runs their run: blocks from the raw lines, as GitHub does
// (their text is bash, where a # inside quotes is no comment).
const releaseStep = (id) => steps(release['release-please']).find((s) => new RegExp(`^ {8}id: ${id}$`, 'm').test(s));
const rawScript = (id) => runBlock(release['release-please'].lines.join('\n').split(/\n(?= {6}- )/)
  .find((s) => new RegExp(`^ {8}id: ${id}$`, 'm').test(s)));

test('only Release Please may fail in release-please, and only recover decides what that means', () => {
  // pending, then Release Please, then recover right after it and last (a
  // failing step in between would skip recover). Any other step comes
  // before Release Please and uses an action, such as one that mints a
  // GitHub App token (docs/releasing.md#checks-that-start-by-themselves).
  const all = steps(release['release-please']);
  const ids = all.map((s) => /^ {8}id: (\S+)$/m.exec(s)?.[1]);
  const at = (id) => ids.indexOf(id);
  const order = 'release-please runs pending, then Release Please, then recover right after it, then handed, last';
  assert.ok(at('pending') >= 0 && at('pending') < at('release'), `${order}: ${ids}`);
  assert.ok(at('recover') === at('release') + 1 && at('handed') === at('recover') + 1 && at('handed') === ids.length - 1, `${order}: ${ids}`);
  all.forEach((s, i) => {
    if (['pending', 'release', 'recover', 'handed'].includes(ids[i])) return;
    assert.ok(i < at('release'), `${order}; another step goes before Release Please: ${s}`);
    assert.match(s, /^ {6}- (?:name: .*\n {8})?uses: /, `a step before Release Please other than pending uses an action: ${s}`);
    assert.doesNotMatch(s, /^ {8}run:/m, s);
  });
  assert.match(releaseStep('release'), /uses:\s*googleapis\/release-please-action@/);
  assert.match(releaseStep('release'), /^ {8}continue-on-error: true$/m);
  const pending = releaseStep('pending');
  assert.doesNotMatch(pending, /^ {8}if:/m, 'pending runs in every attempt, before Release Please');
  assert.deepEqual(stepEnv(pending, (expr) => `<${expr}>`), { GH_TOKEN: '<secrets.GITHUB_TOKEN>' });
  const recover = releaseStep('recover');
  assert.match(recover, /^ {8}if: \$\{\{ steps\.release\.outcome == 'failure' \}\}$/m);
  assert.deepEqual(stepEnv(recover, (expr) => `<${expr}>`),
    { GH_TOKEN: '<secrets.GITHUB_TOKEN>', PENDING_PR: '<steps.pending.outputs.pr>' });
  // handed only reports: it reads the paths Release Please released, no token.
  const handed = releaseStep('handed');
  assert.deepEqual(stepEnv(handed, (expr) => `<${expr}>`), { PATHS: '<steps.release.outputs.paths_released>' });
  assert.match(rawScript('handed'), /see docs\/releasing\.md#a-release-that-was-not-published\./);
  assert.match(rawScript('handed'), /\nexit 1$/);
  for (const [id, step] of [['pending', pending], ['recover', recover], ['handed', handed]]) {
    assert.match(step, /^ {8}shell: bash$/m, id);
    assert.doesNotMatch(step, /RELEASE_PLEASE_TOKEN|uses:/, id);
    assert.doesNotMatch(rawScript(id).split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'), /RELEASE_PLEASE_TOKEN/, id);
  }
  // The error of recover names the section that says what to do; doc-links.test.mjs checks that it exists.
  assert.match(rawScript('recover'), /see docs\/releasing\.md#a-release-that-was-not-published\./);
  // Nothing else may fail without failing its job.
  for (const [name, job] of Object.entries(release)) {
    const others = job.text.split('\n').filter((l) => /continue-on-error:/.test(l));
    assert.equal(others.length, name === 'release-please' ? 1 : 0, `${name}: continue-on-error`);
  }
  // A failed release-please job never reaches pack: no status function there.
  for (const name of ['release-pr', 'pack', 'attest', 'publish-disabled']) {
    assert.doesNotMatch(release[name].if, /\b(?:always|cancelled|failure|success)\(\)/, `${name}: ${release[name].if}`);
  }
  // recover mirrors Release Please's default labels and tags, takes no
  // draft and reads the one version of the manifest: a config that changes
  // any of them needs recover changed too. The package may be the root (".")
  // or a workspace such as "extension".
  const config = JSON.parse(readFileSync(join(ROOT, 'release-please-config.json'), 'utf8'));
  const paths = Object.keys(config.packages);
  assert.equal(paths.length, 1, `recover and the publish jobs release exactly one package, not ${paths.join(', ') || 'none'}`);
  for (const scope of [config, config.packages[paths[0]]]) {
    for (const key of ['label', 'release-label', 'skip-labeling', 'skip-github-release']) {
      assert.ok(!(key in scope), `release-please-config.json sets "${key}": change recover in release-please.yml with it`);
    }
    for (const [key, value] of [['include-v-in-tag', true], ['tag-separator', '-'], ['draft', false]]) {
      assert.ok(!(key in scope) || scope[key] === value,
        `release-please-config.json sets "${key}" to ${JSON.stringify(scope[key])}: change recover in release-please.yml with it`);
    }
  }
});

// A stand-in for gh api: answers each "METHOD path" from GH_ROUTES (a JSON
// map to { body } or { fail: n }, failing the first n calls), logs every call
// to GH_LOG, and fails like gh on a route it does not know (HTTP 404). Like
// gh, it writes the error body to stdout when a call fails.
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.shift() !== 'api') { console.error('stand-in gh: only gh api'); process.exit(2); }
let method;
const fields = [];
const flags = [];
let path;
while (args.length) {
  const a = args.shift();
  if (a === '-X' || a === '--method') method = args.shift();
  else if (a === '-f' || a === '--raw-field') fields.push(args.shift());
  else if (a === '--paginate' || a === '--slurp') flags.push(a);
  else if (a.startsWith('-')) { console.error('stand-in gh: unknown flag ' + a); process.exit(2); }
  else path = a;
}
method ??= fields.length ? 'POST' : 'GET';
const key = method + ' ' + path;
fs.appendFileSync(process.env.GH_LOG, JSON.stringify({ key, fields, flags }) + '\\n');
const failWith = (status, message) => {
  const body = JSON.stringify({ message, status: String(status) });
  process.stdout.write(flags.includes('--slurp') ? '[' + body + ']' : body);
  console.error('gh: ' + message + ' (HTTP ' + status + ')');
  process.exit(1);
};
const route = JSON.parse(fs.readFileSync(process.env.GH_ROUTES, 'utf8'))[key];
if (!route) failWith(404, 'Not Found');
const count = process.env.GH_LOG + '.' + Buffer.from(key).toString('hex');
const seen = fs.existsSync(count) ? Number(fs.readFileSync(count, 'utf8')) : 0;
fs.writeFileSync(count, String(seen + 1));
if (seen < (route.fail ?? 0)) failWith(502, 'Bad Gateway');
process.stdout.write(JSON.stringify(route.body ?? {}));
`;

test('recover hands on only the release this attempt met for this commit, and swaps only its labels', () => {
  const R = 'repos/acme-org/bpmn-js-acme';
  const SHA = 'c0ffee'.padEnd(40, '0');
  const TAG = 'bpmn-js-acme-v1.2.3';
  const PULLS = `GET ${R}/commits/${SHA}/pulls`;
  const manifest = Buffer.from('{\n  ".": "1.2.3"\n}\n').toString('base64');
  const PENDING = [{ name: 'autorelease: pending' }];
  const TAGGED = [{ name: 'autorelease: tagged' }];
  const pr = (change = {}) => ({
    number: 45, merged_at: '2026-12-23T10:00:00Z', merge_commit_sha: SHA, base: { ref: 'main' },
    head: { ref: 'release-please--branches--main--components--bpmn-js-acme' },
    labels: PENDING, ...change
  });
  const releaseOf = (change = {}) => ({ tag_name: TAG, target_commitish: SHA, draft: false, ...change });
  const routes = (change = {}) => ({
    [PULLS]: { body: [pr()] },
    [`GET ${R}/contents/.release-please-manifest.json?ref=${SHA}`]: { body: { content: manifest } },
    [`GET ${R}/releases?per_page=100`]: { body: [[releaseOf(), releaseOf({ tag_name: 'bpmn-js-acme-v1.2.2', target_commitish: '0'.repeat(40) })]] },
    [`GET ${R}/git/ref/tags/${TAG}`]: { body: { object: { type: 'commit', sha: SHA } } },
    [`DELETE ${R}/issues/45/labels/autorelease%3A%20pending`]: { body: [] },
    [`POST ${R}/issues/45/labels`]: { body: [] },
    ...change
  });
  // One step's run: block, with a stand-in gh and sleep on PATH.
  const runStep = (id, routeMap, outputs) => {
    const dir = mkdtempSync(join(tmpdir(), `release-${id}-`));
    try {
      mkdirSync(join(dir, 'bin'));
      writeFileSync(join(dir, 'bin', 'gh'), FAKE_GH);
      writeFileSync(join(dir, 'bin', 'sleep'), '#!/bin/sh\nexit 0\n');
      for (const f of ['gh', 'sleep']) chmodSync(join(dir, 'bin', f), 0o755);
      writeFileSync(join(dir, 'routes.json'), JSON.stringify(routeMap));
      for (const f of ['out', 'gh.log']) writeFileSync(join(dir, f), '');
      const values = { 'secrets.GITHUB_TOKEN': 'a-github-token', ...outputs };
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', rawScript(id)], {
        encoding: 'utf8',
        env: {
          PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: dir, RUNNER_TEMP: dir, GITHUB_OUTPUT: join(dir, 'out'),
          GITHUB_SHA: SHA, GITHUB_REF_NAME: 'main', GITHUB_REPOSITORY: 'acme-org/bpmn-js-acme',
          GH_ROUTES: join(dir, 'routes.json'), GH_LOG: join(dir, 'gh.log'),
          ...stepEnv(releaseStep(id), (expr) => (expr in values ? values[expr] : assert.fail(`${id}: ${expr}`)))
        }
      });
      const calls = readFileSync(join(dir, 'gh.log'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
      return { code: r.status, out: `${r.stdout}${r.stderr}`, output: readFileSync(join(dir, 'out'), 'utf8'), calls };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  // `pending` as the attempt begins (the API as `before` changes it), then
  // Release Please fails and `recover` runs on the API as `after` changes it.
  const all = [];
  const attempt = ({ before = {}, after = {} } = {}) => {
    const p = runStep('pending', routes({ ...after, ...before }), {});
    assert.equal(p.code, 0, `pending never fails the job: ${p.out}`);
    const noted = /^pr=(.*)$/m.exec(p.output)?.[1] ?? '';
    const r = runStep('recover', routes(after), { 'steps.pending.outputs.pr': noted });
    const result = { ...r, noted, pendingOut: p.out, calls: [...p.calls, ...r.calls] };
    all.push(result);
    return result;
  };
  const writes = (r) => r.calls.filter((c) => !c.key.startsWith('GET ')).map((c) => [c.key, ...c.fields].join(' '));
  const handedOn = `release_created=true\ntag_name=${TAG}\nsha=${SHA}\n`;
  const DELETE = `DELETE ${R}/issues/45/labels/autorelease%3A%20pending`;
  const POST = `POST ${R}/issues/45/labels labels[]=autorelease: tagged`;
  const pulls = (...list) => ({ [PULLS]: { body: list } });

  // Recovered: still to be tagged when the attempt began, and after Release
  // Please failed still pending (the comment or the label removal failed),
  // already tagged (it failed on a duplicate tag, the manual path), or
  // without either label (adding it failed).
  for (const [labels, expected] of [[PENDING, [DELETE, POST]], [TAGGED, []], [[], [POST]]]) {
    const r = attempt({ before: pulls(pr()), after: pulls(pr({ labels })) });
    assert.equal(r.noted, '45');
    assert.equal(r.code, 0, r.out);
    assert.equal(r.output, handedOn);
    assert.match(r.out, /^::warning title=Release recovered::The release bpmn-js-acme-v1\.2\.3 of c0ffee/m);
    assert.deepEqual(writes(r), expected, JSON.stringify(labels));
  }
  // A tag without the component; every read failing twice (gh writes the
  // error body to stdout each time); labels that cannot be swapped.
  let r = attempt({ after: {
    [`GET ${R}/releases?per_page=100`]: { body: [[releaseOf({ tag_name: 'v1.2.3' })]] },
    [`GET ${R}/git/ref/tags/v1.2.3`]: { body: { object: { type: 'commit', sha: SHA } } }
  } });
  assert.equal(r.output, `release_created=true\ntag_name=v1.2.3\nsha=${SHA}\n`, r.out);
  // A package in a workspace: the manifest names it by its path, the tag by its component.
  const manifestOf = (versions) => ({ [`GET ${R}/contents/.release-please-manifest.json?ref=${SHA}`]: { body: { content: Buffer.from(JSON.stringify(versions)).toString('base64') } } });
  r = attempt({ after: {
    ...manifestOf({ extension: '1.2.3' }),
    [`GET ${R}/releases?per_page=100`]: { body: [[releaseOf({ tag_name: 'terminology-v1.2.3' })]] },
    [`GET ${R}/git/ref/tags/terminology-v1.2.3`]: { body: { object: { type: 'commit', sha: SHA } } }
  } });
  assert.equal(r.output, `release_created=true\ntag_name=terminology-v1.2.3\nsha=${SHA}\n`, r.out);
  for (const key of [PULLS, `GET ${R}/contents/.release-please-manifest.json?ref=${SHA}`, `GET ${R}/releases?per_page=100`, `GET ${R}/git/ref/tags/${TAG}`]) {
    r = attempt({ after: { [key]: { ...routes()[key], fail: 2 } } });
    assert.equal(r.output, handedOn, `${key} failing twice: ${r.out}`);
  }
  r = attempt({ before: { [PULLS]: { body: [pr()], fail: 2 } } });
  assert.equal(r.noted, '45', r.pendingOut);
  assert.equal(r.output, handedOn, r.out);
  r = attempt({ after: { [DELETE]: { fail: 9 }, [`POST ${R}/issues/45/labels`]: { fail: 9 } } });
  assert.equal(r.code, 0, r.out);
  assert.equal(r.output, handedOn);
  assert.match(r.out, /^::warning title=Label not removed::/m);
  assert.match(r.out, /^::warning title=Label not added::/m);

  // Anything less than all the evidence, or a read that fails three times:
  // the job fails, as the failed step would have, and hands nothing on.
  const releases = (...list) => ({ [`GET ${R}/releases?per_page=100`]: { body: [list] } });
  const NOT_PENDING = /Nothing to recover: no release PR merged as c0ffee0+ was still to be tagged when this attempt began/;
  const NOT_THAT_PR = /is not the merge commit of the release PR 45/;
  const ordinary = pr({ number: 50, head: { ref: 'feat/x' }, labels: [] });
  const refusals = {
    // Release Please had nothing of this commit to tag when the attempt began.
    'a re-run of a release already handed on': [{ before: pulls(pr({ labels: TAGGED })), after: pulls(pr({ labels: TAGGED })) }, NOT_PENDING],
    'a release PR left without labels by an earlier attempt': [{ before: pulls(pr({ labels: [] })) }, NOT_PENDING],
    'a commit that is not a release PR merge': [{ after: pulls(pr({ head: { ref: 'feat/x' } })) }, NOT_PENDING],
    // An ordinary PR merged as this commit, and a release PR that is not.
    'another merge commit': [{ after: pulls(ordinary, pr({ merge_commit_sha: 'f'.repeat(40) })) }, NOT_PENDING],
    'a release PR not merged': [{ after: pulls(ordinary, pr({ merged_at: null })) }, NOT_PENDING],
    'a release PR into another branch': [{ after: pulls(ordinary, pr({ base: { ref: 'dev' } })) }, NOT_PENDING],
    'two release PRs': [{ after: pulls(pr(), pr({ number: 46 })) }, NOT_PENDING],
    'no pull requests to read before': [{ before: { [PULLS]: { fail: 3 } } }, /Could not tell which release PR was still to be tagged/],
    'no pull request listed yet before': [{ before: pulls() }, /Could not tell which release PR was still to be tagged/],
    'only an unmerged pull request listed before': [{ before: pulls(pr({ merged_at: null })) }, /Could not tell which release PR was still to be tagged/],
    // pending noted #45, and the API answers otherwise afterwards.
    'afterwards another PR': [{ before: pulls(pr()), after: pulls(pr({ number: 46 })) }, NOT_THAT_PR],
    'afterwards not a release PR': [{ before: pulls(pr()), after: pulls(pr({ head: { ref: 'feat/x' } })) }, NOT_THAT_PR],
    'afterwards two release PRs': [{ before: pulls(pr()), after: pulls(pr(), pr({ number: 46, labels: [] })) }, NOT_THAT_PR],
    'afterwards another merge commit': [{ before: pulls(pr()), after: pulls(pr({ merge_commit_sha: 'f'.repeat(40) })) }, NOT_THAT_PR],
    'afterwards not merged': [{ before: pulls(pr()), after: pulls(pr({ merged_at: null })) }, NOT_THAT_PR],
    'afterwards into another branch': [{ before: pulls(pr()), after: pulls(pr({ base: { ref: 'dev' } })) }, NOT_THAT_PR],
    'no release of this commit': [{ after: releases(releaseOf({ target_commitish: '0'.repeat(40) })) }, /0 GitHub Releases were made for/],
    'a draft only': [{ after: releases(releaseOf({ draft: true })) }, /0 GitHub Releases were made for/],
    'two releases of this commit': [{ after: releases(releaseOf(), releaseOf({ tag_name: 'v1.2.3' })) }, /2 GitHub Releases were made for/],
    'a tag of another version': [{ after: releases(releaseOf({ tag_name: 'bpmn-js-acme-v1.2.4' })) }, /has the tag bpmn-js-acme-v1\.2\.4, not one of version 1\.2\.3/],
    'a tag with other characters': [{ after: releases(releaseOf({ tag_name: 'x;y-v1.2.3' })) }, /has the tag x;y-v1\.2\.3/],
    'a tag of a longer version': [{ after: releases(releaseOf({ tag_name: 'bpmn-js-acme-v11.2.3' })) }, /not one of version 1\.2\.3/],
    'a tag without the separator': [{ after: releases(releaseOf({ tag_name: 'xv1.2.3' })) }, /not one of version 1\.2\.3/],
    'a tag without the v': [{ after: releases(releaseOf({ tag_name: 'x1.2.3' })) }, /not one of version 1\.2\.3/],
    'a tag on another commit': [{ after: { [`GET ${R}/git/ref/tags/${TAG}`]: { body: { object: { type: 'commit', sha: 'f'.repeat(40) } } } } }, /the tag .* does not point at/],
    'an annotated tag': [{ after: { [`GET ${R}/git/ref/tags/${TAG}`]: { body: { object: { type: 'tag', sha: SHA } } } } }, /the tag .* does not point at/],
    'a manifest of two packages': [{ after: manifestOf({ '.': '1.2.3', extension: '1.2.3' }) }, /the manifest holds 2 packages, not the one this workflow releases/],
    'a manifest without a package': [{ after: manifestOf({}) }, /the manifest holds 0 packages/],
    'a manifest that is not JSON': [{ after: { [`GET ${R}/contents/.release-please-manifest.json?ref=${SHA}`]: { body: { content: Buffer.from('not json').toString('base64') } } } }, /Nothing to recover: [^.\s]/],
    'no pull requests to read': [{ before: pulls(pr()), after: { [PULLS]: { fail: 3 } } }, /Could not list the pull requests of/],
    'no manifest to read': [{ after: { [`GET ${R}/contents/.release-please-manifest.json?ref=${SHA}`]: { fail: 3 } } }, /Could not read \.release-please-manifest\.json/],
    'no releases to read': [{ after: { [`GET ${R}/releases?per_page=100`]: { fail: 3 } } }, /Could not list the GitHub Releases/],
    'no tag to read': [{ after: { [`GET ${R}/git/ref/tags/${TAG}`]: { fail: 3 } } }, /Could not read the tag/]
  };
  for (const [why, [change, message]] of Object.entries(refusals)) {
    r = attempt(change);
    assert.equal(r.code, 1, `${why}: ${r.out}`);
    assert.equal(r.output, '', `${why}: handed something on`);
    assert.match(r.out, /^::error title=Release Please failed::/m, why);
    assert.match(r.out, message, why);
    assert.doesNotMatch(r.out, /Nothing to recover: \.|::error[^\n]*:: *$/m, `${why}: no reason given`);
    assert.deepEqual(writes(r), [], `${why}: wrote`);
    if (why.endsWith(' before')) {
      assert.equal(r.noted, '', `${why}: pending noted a PR it could not tell`);
      assert.match(r.pendingOut, /^::warning title=Release PR not read::Could not tell which pull request was merged as c0ffee/m, why);
    }
  }
  // Across every case: reads, and no write but the two labels.
  for (const call of all.flatMap((x) => x.calls)) {
    assert.ok(call.key.startsWith('GET ') || [DELETE, `POST ${R}/issues/45/labels`].includes(call.key), call.key);
    if (call.key.startsWith('POST ')) assert.deepEqual(call.fields, ['labels[]=autorelease: tagged']);
  }
});

test('no job that can publish runs repository code or installs dependencies', () => {
  const canPublish = Object.entries(release)
    .filter(([, job]) => job.permissions['id-token'] === 'write' || job.permissions.packages === 'write');
  assert.deepEqual(canPublish.map(([name]) => name).sort(), ['attest', ...PUBLISHERS].sort());
  for (const [name, job] of canPublish) {
    assert.doesNotMatch(job.text,
      /\bnpm (ci|clean-install|ic|install-test|install-ci-test|it|cit|test|tst|t|run|run-script|rum|urn|exec|x|pack|rebuild|rb|explore|update|up|upgrade|udpate|init|create|innit|start|restart|stop|audit|link|ln|dedupe|ddp|prune)\b|\b(npx|yarn|pnpm|bun|corepack|deno|curl|wget)\b|\bnode[ \t]+(?!-e ')|\b(bash|sh|zsh|source)[ \t]+(?!-)\S|(^|\s)\.\/\S|\bgit (clone|fetch|checkout|pull|submodule)\b/m,
      `${name} runs repository code`);
    // The one install allowed: a newer npm itself, in the npmjs.com job.
    for (const m of job.text.matchAll(/\bnpm (?:install|i|add|in|ins|inst|insta|instal|isnt|isntall)\b[^\n]*/g)) {
      assert.match(m[0], /^npm install --global "npm@\^\$need" --ignore-scripts /, `${name}: ${m[0]}`);
      assert.equal(name, 'publish-npm', `${name} installs packages: ${m[0]}`);
    }
    for (const step of steps(job).filter((s) => /^ {8}run:/m.test(s))) {
      assert.match(step, /^ {8}shell: bash$/m, `${name}: a run step without shell: bash (no pipefail):\n${step}`);
    }
    for (const step of steps(job).filter((s) => /uses:\s*actions\/checkout@/.test(s))) {
      assert.match(step, /sparse-checkout:\s*\.nvmrc/, `${name} checks out more than .nvmrc`);
      assert.match(step, /sparse-checkout-cone-mode:\s*false/, `${name}: a sparse checkout in cone mode takes the root files`);
      assert.match(step, /persist-credentials:\s*false/, `${name} leaves the token on disk`);
    }
    assert.ok(
      steps(job).some((s) => /uses:\s*actions\/download-artifact@[0-9a-f]{40}/.test(s) && /\bname: packages\b/.test(s)),
      `${name} does not take the tarballs from the packages artifact`
    );
  }
});

test('the publish jobs publish the packed tarballs, nothing else', () => {
  for (const name of PUBLISHERS) {
    const { text } = release[name];
    // Commands only, not the messages that name them.
    const commands = [...text.matchAll(/^\s*(?:(?:if|elif)\s+(?:!\s+)?)?(npm (?:stage )?publish\b[^\n]*)/gm)]
      .map((m) => m[1]);
    assert.equal(commands.length, name === 'publish-npm' ? 2 : 1, `${name}: ${commands.join('\n')}`);
    assert.ok(commands.length, `${name} has no npm publish`);
    for (const command of commands) {
      // No --tag for a stable version: npm then guards `latest` itself.
      assert.match(command, /^npm (?:stage )?publish "\$DIR\/\$file" "\$\{tag\[@\]\}"/, `${name}: ${command}`);
      assert.doesNotMatch(command, /--workspace|--registry/, `${name}: ${command}`);
    }
    assert.match(text, /tag=\(\)\n\s+if \[ "\$TAG" != latest \]; then tag=\(--tag "\$TAG"\); fi/, `${name}: the dist-tag`);
  }
  assert.match(release['publish-npm'].text, /registry-url: 'https:\/\/registry\.npmjs\.org'/);
  assert.match(release['publish-npm'].text, /--access public --provenance/);
  assert.match(release['publish-github-packages'].text, /registry-url: 'https:\/\/npm\.pkg\.github\.com'/);
  assert.match(release['publish-github-packages'].text, /NODE_AUTH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
});

const sha512 = (data) => `sha512-${createHash('sha512').update(data).digest('base64')}`;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// Writes what `pack` uploads into dir: a tarball for each file the plan
// names, even one outside dir (its sha512 in the plan, unless the plan gives
// one), and the plan. Returns the plan's sha256, the output plan-sha256 of
// `pack`.
function writePack(dir, plan) {
  if (typeof plan === 'string') {
    writeFileSync(join(dir, 'publish-plan.json'), plan);
    return sha256(plan);
  }
  const packages = plan.packages?.map((p) => {
    if (typeof p.file !== 'string') return p;
    const data = `the tarball of ${p.name}@${p.version}`;
    writeFileSync(join(dir, p.file), data);
    return { integrity: sha512(data), ...p };
  });
  const text = JSON.stringify({ ...plan, packages });
  writeFileSync(join(dir, 'publish-plan.json'), text);
  return sha256(text);
}

// The jobs after `pack` and the step in each that reads the plan, with the
// registry it passes.
const READERS = {
  attest: ['Check the tarballs against the plan', 'all'],
  'publish-npm': ['Read the publish plan', 'npm'],
  'publish-github-packages': ['Read the publish plan', 'github-packages']
};

test('every job after pack reads the plan with one script, which fails on what pack did not write', () => {
  const scripts = Object.entries(READERS).map(([job, [title, registry]]) => {
    const step = steps(release[job]).find((s) => s.includes(`- name: ${title}\n`));
    assert.ok(step, `${job} has no "${title}" step`);
    assert.match(step, /^ {10}PLAN_SHA256: \$\{\{ needs\.pack\.outputs\.plan-sha256 \}\}$/m, `${job}: PLAN_SHA256`);
    const script = runBlock(step);
    assert.ok(script.endsWith(` ${registry} "$LIST"`), `${job}: the reader does not end with ${registry} "$LIST"`);
    return script.slice(0, -` ${registry} "$LIST"`.length);
  });
  for (const script of scripts) assert.equal(script, scripts[0], 'the jobs read the plan differently');

  const read = (registry, plan, { sha } = {}) => {
    const root = mkdtempSync(join(tmpdir(), 'release-plan-'));
    const dir = join(root, 'packages');
    try {
      mkdirSync(dir);
      const planSha = writePack(dir, plan);
      writeFileSync(join(dir, 'out'), '');
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', `${scripts[0]} ${registry} "$LIST"`], {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH, PLAN: join(dir, 'publish-plan.json'), PLAN_SHA256: sha ?? planSha,
          LIST: join(dir, 'list.tsv'), GITHUB_OUTPUT: join(dir, 'out')
        }
      });
      return { code: r.status, out: `${r.stdout}${r.stderr}`, output: readFileSync(join(dir, 'out'), 'utf8'),
        list: r.status === 0 ? readFileSync(join(dir, 'list.tsv'), 'utf8') : '' };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  const plan = {
    version: '1.2.3', tag: 'rc', npm: 'stage', githubPackages: true, repository: 'acme-org/bpmn-js-acme',
    packages: [
      { name: '@acme-org/bpmn-js-acme', version: '1.2.3', file: 'acme-org-bpmn-js-acme-1.2.3.tgz', registries: ['npm', 'github-packages'] },
      { name: 'bpmnlint-plugin-acme', version: '1.2.3', file: 'bpmnlint-plugin-acme-1.2.3.tgz', registries: ['npm'] }
    ]
  };
  const both = 'acme-org-bpmn-js-acme-1.2.3.tgz\t@acme-org/bpmn-js-acme\t1.2.3\n' +
    'bpmnlint-plugin-acme-1.2.3.tgz\tbpmnlint-plugin-acme\t1.2.3\n';
  let r = read('npm', plan);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.output, 'tag=rc\nmode=stage\n');
  assert.equal(r.list, both);
  r = read('github-packages', plan);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.list, 'acme-org-bpmn-js-acme-1.2.3.tgz\t@acme-org/bpmn-js-acme\t1.2.3\n');
  r = read('all', plan);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.list, both);
  assert.equal(read('github-packages', { ...plan, packages: [plan.packages[1]] }).code, 1, 'none for GitHub Packages');

  const broken = {
    'no JSON': ['{'],
    'no packages': [{ ...plan, packages: undefined }],
    'no tag': [{ ...plan, tag: undefined }],
    'a tag that is a version': [{ ...plan, tag: '1' }],
    'the tag x': [{ ...plan, tag: 'x' }],
    'npmjs.com off': [{ ...plan, npm: 'off', githubPackages: false }],
    'an entry without a file': [{ ...plan, packages: [{ ...plan.packages[0], file: undefined }] }],
    'a file outside the artifact': [{ ...plan, packages: [{ ...plan.packages[0], file: '../main.tgz' }] }],
    'a tarball pack did not write': [{ ...plan, packages: [{ ...plan.packages[0], integrity: sha512('another') }] }],
    'a plan pack did not write': [plan, { sha: '0'.repeat(64) }],
    'no plan-sha256 from pack': [plan, { sha: '' }]
  };
  for (const [why, [bad, options]] of Object.entries(broken)) {
    r = read('npm', bad, options);
    assert.equal(r.code, 1, `${why}: ${r.out}`);
    assert.equal(r.output, '', `${why}: wrote outputs`);
  }
  assert.equal(read('npmjs', plan).code, 1, 'an unknown registry');
});

// A stand-in for npm: logs each call. `--version` prints NPM_VERSION; `view
// name@version version` finds the versions in PUBLISHED; `view name
// repository.url` answers by VIEW: missing (E404), down (another error),
// placeholder (a staged placeholder, which names no repository), mine or
// other (a repository URL). publish and stage fail for the files in FAIL.
const FAKE_NPM = `#!/usr/bin/env bash
echo "npm $*" >> "$NPM_LOG"
case "$1" in
  --version) echo "$NPM_VERSION" ;;
  view)
    if [ "$3" = version ]; then
      case " $PUBLISHED " in *" $2 "*) echo "\${2##*@}"; exit 0 ;; esac
      exit 1
    fi
    case "$VIEW" in
      missing) echo "npm error code E404" >&2; exit 1 ;;
      down) echo "npm error code ETIMEDOUT" >&2; exit 1 ;;
      placeholder) echo "" ;;
      mine) echo "git+https://github.com/acme-org/bpmn-js-acme.git" ;;
      other) echo "git+https://github.com/someone/else.git" ;;
    esac ;;
  publish|stage)
    for a in "$@"; do case " $FAIL " in *" \${a##*/} "*) echo "npm error 403" >&2; exit 1 ;; esac; done
    if [ "$1" = stage ]; then echo '{"id":"staged"}'; fi ;;
esac
`;

// The env: block of a step, each ${{ }} replaced by value(expression).
function stepEnv(step, value) {
  const lines = step.split('\n');
  const at = lines.findIndex((l) => /^ {8}env:\s*$/.test(l));
  const env = {};
  if (at < 0) return env;
  for (const l of lines.slice(at + 1)) {
    const m = /^ {10}([A-Za-z_]\w*):\s*(.*)$/.exec(l);
    if (!m) break;
    env[m[1]] = m[2].replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expr) => value(expr));
  }
  return env;
}

// Whether a step runs, from its if: as GitHub evaluates it (success() is
// implied without a status function). Only the forms the workflows use: an
// expression with anything else fails the test.
function runs(step, ok, outputs) {
  const cond = /^ {8}if:\s*\$\{\{\s*(.*?)\s*\}\}\s*$/m.exec(step)?.[1];
  if (cond === undefined) {
    assert.doesNotMatch(step, /^ {8}if:/m, `an if: without \${{ }}:\n${step}`);
    return ok;
  }
  const status = { 'always()': 'true', 'cancelled()': 'false', 'success()': String(ok), 'failure()': String(!ok) };
  let js = cond.replace(/\b(?:always|cancelled|success|failure)\(\)/g, (f) => status[f]);
  if (js === cond) js = `${ok} && (${js})`;
  js = js.replace(/\bsteps\.([\w-]+)\.outputs\.([\w-]+)/g, (_, id, key) => `'${outputs[id]?.[key] ?? ''}'`)
    .replace(/([!=])=/g, '$1==');
  assert.match(js, /^(?:true|false|'[\w-]*'|[\s!=&|()])*$/, `an if: the simulation cannot evaluate: ${cond}`);
  return Function(`return (${js});`)();
}

// Runs the run: steps of a job as the runner would, after `pack` wrote the
// plan: each step only if its if: holds, with the runner's variables and the
// env its own env: block maps (an expression the simulation does not know
// fails the test). uses: steps are left out: the artifact is in place.
function simulate(jobName, { plan, view = 'mine', token = false, published = '', fail = '', npmVersion = '11.20.0',
  tamper, planSha } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'release-publish-'));
  try {
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'packages'));
    writeFileSync(join(dir, 'bin', 'npm'), FAKE_NPM);
    chmodSync(join(dir, 'bin', 'npm'), 0o755);
    const sha = writePack(join(dir, 'packages'), plan);
    if (tamper) writeFileSync(join(dir, 'packages', tamper), 'another tarball');
    for (const f of ['summary', 'npm.log']) writeFileSync(join(dir, f), '');
    const known = {
      'runner.temp': dir,
      'needs.pack.outputs.plan-sha256': planSha ?? sha,
      "secrets.NPM_TOKEN != ''": String(token),
      'secrets.NPM_TOKEN': token ? 'an-npm-token' : '',
      'secrets.GITHUB_TOKEN': 'a-github-token',
      'github.server_url': 'https://github.com',
      'github.repository': 'acme-org/bpmn-js-acme'
    };
    const outputs = {};
    const results = [];
    let ok = true;
    for (const step of steps(release[jobName]).filter((s) => /^ {8}run: \|/m.test(s))) {
      const name = /- name: (.*)/.exec(step)?.[1];
      if (!runs(step, ok, outputs)) {
        results.push({ name, skipped: true });
        continue;
      }
      const env = stepEnv(step, (expr) => {
        const m = /^steps\.([\w-]+)\.outputs\.([\w-]+)$/.exec(expr);
        if (m) return outputs[m[1]]?.[m[2]] ?? '';
        assert.ok(Object.hasOwn(known, expr), `${jobName}: the simulation does not know \${{ ${expr} }} in:\n${step}`);
        return known[expr];
      });
      const output = join(dir, `output-${results.length}`);
      writeFileSync(output, '');
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', runBlock(step)], {
        encoding: 'utf8',
        env: {
          PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: dir, RUNNER_TEMP: dir,
          GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(dir, 'summary'),
          GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'acme-org/bpmn-js-acme',
          NPM_LOG: join(dir, 'npm.log'), NPM_VERSION: npmVersion, VIEW: view, PUBLISHED: published, FAIL: fail,
          ...env
        }
      });
      const id = /^ {8}id: (\S+)/m.exec(step)?.[1];
      if (id) {
        outputs[id] = Object.fromEntries(readFileSync(output, 'utf8').split('\n').filter(Boolean)
          .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
      }
      results.push({ name, code: r.status, out: `${r.stdout}${r.stderr}` });
      if (r.status !== 0) ok = false;
    }
    const calls = readFileSync(join(dir, 'npm.log'), 'utf8').split('\n').filter(Boolean)
      .map((l) => l.replaceAll(`${join(dir, 'packages')}/`, ''));
    const failed = results.find((s) => s.code > 0);
    return { ok, results, failed, out: results.map((s) => s.out ?? '').join(''), calls,
      summary: readFileSync(join(dir, 'summary'), 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const releasePlan = (tag, npm = 'publish') => ({
  version: '1.2.3', tag, npm, githubPackages: true, repository: 'acme-org/bpmn-js-acme',
  packages: [
    { name: '@acme-org/bpmn-js-acme', version: '1.2.3', file: 'main.tgz', registries: ['npm', 'github-packages'] },
    { name: '@acme-org/bpmnlint-plugin-acme', version: '1.2.3', file: 'plugin.tgz', registries: ['npm', 'github-packages'] }
  ]
});
const publishCalls = (r) => r.calls.filter((c) => /^npm (stage )?publish /.test(c));
const installs = (r) => r.calls.filter((c) => /^npm install /.test(c));

test('the npmjs.com job publishes each tarball once, with the right tag and npm, and fails without stopping', () => {
  // Stable: no --tag, so npm gives `latest` and guards it.
  let r = simulate('publish-npm', { plan: releasePlan('latest') });
  assert.ok(r.ok, r.out);
  assert.deepEqual(publishCalls(r), [
    'npm publish main.tgz --access public --provenance',
    'npm publish plugin.tgz --access public --provenance'
  ]);
  assert.deepEqual(installs(r), []);
  assert.equal(r.summary, '', 'a summary of staged versions without stage');
  // A prerelease names its tag; stage stages and lists what it staged.
  r = simulate('publish-npm', { plan: releasePlan('rc', 'stage') });
  assert.ok(r.ok, r.out);
  assert.deepEqual(publishCalls(r), [
    'npm stage publish main.tgz --tag rc --access public --provenance --json',
    'npm stage publish plugin.tgz --tag rc --access public --provenance --json'
  ]);
  assert.match(r.summary, /^## Staged on npmjs\.com, not public yet$/m);
  assert.match(r.summary, /\{"id":"staged"\}\n\{"id":"staged"\}/);
  // npm is upgraded only when it is too old for the mode.
  r = simulate('publish-npm', { plan: releasePlan('latest'), npmVersion: '11.10.0' });
  assert.deepEqual(installs(r), []);
  r = simulate('publish-npm', { plan: releasePlan('latest'), npmVersion: '11.4.2' });
  assert.deepEqual(installs(r), ['npm install --global npm@^11.5.1 --ignore-scripts --no-audit --no-fund']);
  r = simulate('publish-npm', { plan: releasePlan('latest', 'stage'), npmVersion: '11.10.0' });
  assert.deepEqual(installs(r), ['npm install --global npm@^11.15.0 --ignore-scripts --no-audit --no-fund']);

  // Already there: skipped. A failing package: the other still goes, the job fails.
  r = simulate('publish-npm', { plan: releasePlan('latest'), published: '@acme-org/bpmn-js-acme@1.2.3', fail: 'plugin.tgz' });
  assert.equal(r.failed?.name, 'Publish or stage on npmjs.com', r.out);
  assert.match(r.out, /already on npmjs\.com, not publishing it again/);
  assert.match(r.out, /::error::npm could not publish @acme-org\/bpmnlint-plugin-acme@1\.2\.3/);
  assert.deepEqual(publishCalls(r), ['npm publish plugin.tgz --access public --provenance']);
  r = simulate('publish-npm', { plan: releasePlan('latest'), fail: 'main.tgz' });
  assert.equal(r.failed?.name, 'Publish or stage on npmjs.com', r.out);
  assert.deepEqual(publishCalls(r).map((c) => c.split(' ')[2]), ['main.tgz', 'plugin.tgz']);
  // Staged before, or nothing new: the summary says nothing was staged.
  r = simulate('publish-npm', {
    plan: releasePlan('latest', 'stage'), published: '@acme-org/bpmn-js-acme@1.2.3 @acme-org/bpmnlint-plugin-acme@1.2.3'
  });
  assert.ok(r.ok, r.out);
  assert.deepEqual(publishCalls(r), []);
  assert.equal(r.summary, 'Nothing was staged on npmjs.com in this run.\n');

  // Before anything is published: no token for a first publish, or no
  // answer from the registry, stops the job; with stage the summary says so.
  for (const [view, why] of [['missing', /is not on npmjs\.com yet/], ['down', /npm view @acme-org\/bpmn-js-acme failed: npm error code ETIMEDOUT/]]) {
    r = simulate('publish-npm', { plan: releasePlan('latest', 'stage'), view });
    assert.equal(r.failed?.name, 'Check that every package can be published', r.out);
    assert.match(r.out, why);
    assert.deepEqual(publishCalls(r), []);
    assert.equal(r.summary, 'Nothing was staged on npmjs.com in this run.\n');
  }
  r = simulate('publish-npm', { plan: releasePlan('latest'), view: 'missing', token: true });
  assert.ok(r.ok, r.out);
  // A latest version from another repository (a rename or transfer, or
  // someone else's name, which npm refuses itself) warns; a staged
  // placeholder names none and passes.
  r = simulate('publish-npm', { plan: releasePlan('latest'), view: 'other' });
  assert.ok(r.ok, r.out);
  assert.match(r.out, /::warning::@acme-org\/bpmn-js-acme is on npmjs\.com already, and its latest version names the repository https:\/\/github\.com\/someone\/else, not https:\/\/github\.com\/acme-org\/bpmn-js-acme/);
  assert.equal(publishCalls(r).length, 2);
  r = simulate('publish-npm', { plan: releasePlan('latest'), view: 'placeholder' });
  assert.ok(r.ok, r.out);
  assert.doesNotMatch(r.out, /::warning::/);

  // A plan or tarball pack did not write: nothing reaches npm.
  for (const options of [{ tamper: 'plugin.tgz' }, { planSha: sha256('another plan') }]) {
    r = simulate('publish-npm', { plan: releasePlan('latest'), ...options });
    assert.equal(r.failed?.name, 'Read the publish plan', r.out);
    assert.deepEqual(r.calls, []);
  }
});

test('the GitHub Packages job publishes each tarball once, with the right tag, and fails without stopping', () => {
  let r = simulate('publish-github-packages', { plan: releasePlan('beta'), fail: 'main.tgz' });
  assert.equal(r.failed?.name, 'Publish to GitHub Packages', r.out);
  assert.deepEqual(publishCalls(r), ['npm publish main.tgz --tag beta', 'npm publish plugin.tgz --tag beta']);
  assert.equal(r.summary, '- `@acme-org/bpmnlint-plugin-acme@1.2.3` (dist-tag `beta`): ' +
    'https://github.com/acme-org/bpmn-js-acme/pkgs/npm/bpmnlint-plugin-acme\n' +
    'A new package on GitHub Packages may start private. Check its visibility (docs/publishing.md#4-set-up-github-packages).\n');
  r = simulate('publish-github-packages', { plan: releasePlan('latest') });
  assert.ok(r.ok, r.out);
  assert.deepEqual(publishCalls(r), ['npm publish main.tgz', 'npm publish plugin.tgz']);
  r = simulate('publish-github-packages', {
    plan: releasePlan('latest'), published: '@acme-org/bpmn-js-acme@1.2.3 @acme-org/bpmnlint-plugin-acme@1.2.3'
  });
  assert.ok(r.ok, r.out);
  assert.deepEqual(publishCalls(r), []);
  assert.equal(r.summary, '', 'a visibility reminder although nothing was published');
  r = simulate('publish-github-packages', { plan: releasePlan('latest'), tamper: 'main.tgz' });
  assert.equal(r.failed?.name, 'Read the publish plan', r.out);
  assert.deepEqual(r.calls, []);
});

test('attest signs only the tarballs pack wrote', () => {
  const s = steps(release.attest);
  const check = s.findIndex((x) => x.includes('- name: Check the tarballs against the plan\n'));
  const sign = s.findIndex((x) => /uses:\s*actions\/attest@[0-9a-f]{40}/.test(x));
  assert.ok(check >= 0 && sign > check, 'attest signs before it checks the tarballs');
  assert.match(s[sign], /^ {10}subject-path: \$\{\{ runner\.temp \}\}\/packages\/\*\.tgz$/m);
  assert.ok(simulate('attest', { plan: releasePlan('latest') }).ok);
  let r = simulate('attest', { plan: releasePlan('latest'), tamper: 'main.tgz' });
  assert.match(r.out, /main\.tgz is not the tarball pack wrote/);
  r = simulate('attest', { plan: releasePlan('latest'), planSha: sha256('another plan') });
  assert.match(r.out, /but pack wrote/);
  assert.equal(r.ok, false);
});

test('pack runs the publish check, passes its outputs on and holds no write scope', () => {
  const job = release.pack;
  assert.deepEqual(job.permissions, { contents: 'read' });
  const command = 'node tools/check-publish.mjs --pack "$RUNNER_TEMP/packages" --release-tag "$RELEASE_TAG"';
  const step = steps(job).find((s) => s.split('\n').includes(`        run: ${command}`));
  assert.ok(step, `pack does not run ${command}`);
  assert.match(step, /^ {8}id: pack$/m);
  assert.deepEqual(stepEnv(step, (expr) => `<${expr}>`), {
    NPM_PUBLISH: '<vars.NPM_PUBLISH>',
    GH_PACKAGES_PUBLISH: '<vars.GH_PACKAGES_PUBLISH>',
    REPO_PRIVATE: '<github.event.repository.private>',
    RELEASE_TAG: '<needs.release-please.outputs.tag_name>'
  });
  assert.match(job.text, /^ {4}outputs:\n {6}plan-sha256: \$\{\{ steps\.pack\.outputs\.plan-sha256 \}\}$/m);
  assert.ok(
    steps(job).some((s) => /uses:\s*actions\/upload-artifact@[0-9a-f]{40}/.test(s) && /\bname: packages\b/.test(s)),
    'pack does not upload the packages artifact'
  );
  assert.doesNotMatch(job.text, /\bnpm (ci|clean-install|ic|i|install|add)\b/, 'pack installs dependencies');
  assert.match(job.text, /package-manager-cache: false/, 'pack restores an npm cache');
});

// A re-run of an older run can tag a newer release (docs/releasing.md): the
// tag then names another version than the files of this commit. The step is
// run as the runner would, in a copy of the package files that can be published.
test('pack fails unless the tag of the release is the one of the version it packs', () => {
  const step = steps(release.pack).find((s) => /^ {8}id: pack$/m.test(s));
  const command = /^ {8}run: (.+)$/m.exec(step)?.[1];
  assert.ok(command, 'the step pack has no one-line run:');
  // The tag comes from release-please and reaches the script through env only.
  assert.doesNotMatch(command, /\$\{\{/, 'an expression in the script of pack');
  assert.doesNotMatch(steps(release.pack).filter((s) => /^ {8}id: pack$/m.test(s)).join('\n'), /continue-on-error/);
  assert.doesNotMatch(release.pack.text, /^ {4}continue-on-error/m);
  // Nothing may publish what pack refused.
  for (const name of PUBLISHERS) assert.match(release[name].if, /needs\.pack\.result == 'success'/);

  const dir = mkdtempSync(join(tmpdir(), 'release-pack-'));
  try {
    const repo = join(dir, 'repo');
    const skip = (src) => /(^|[\\/])(node_modules|test)$/.test(src);
    mkdirSync(repo);
    for (const file of ['package.json', 'LICENSE', 'release-please-config.json']) cpSync(join(ROOT, file), join(repo, file));
    for (const part of ['extension', 'tools']) cpSync(join(ROOT, part), join(repo, part), { recursive: true, filter: (src) => !skip(src) });
    mkdirSync(join(repo, 'demo'));
    cpSync(join(ROOT, 'demo', 'package.json'), join(repo, 'demo', 'package.json'));
    // Changed here: the template reads the root package.json, which it releases.
    // This repository releases the package in extension/, from its own GitHub
    // repository, so the test takes both from release-please-config.json and
    // from the package.
    const [packagePath] = Object.keys(JSON.parse(readFileSync(join(repo, 'release-please-config.json'), 'utf8')).packages);
    const manifest = packagePath === '.' ? 'package.json' : `${packagePath}/package.json`;
    const pkg = JSON.parse(readFileSync(join(repo, manifest), 'utf8'));
    const { version } = pkg;
    const repository = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(pkg.repository?.url ?? '')?.[1] ?? 'acme-org/bpmn-js-acme';
    const [major, minor, patch] = version.split('-')[0].split('.').map(Number);
    const newer = `${major}.${minor + 1}.0`;
    let count = 0;
    const run = (tag, vars = { NPM_PUBLISH: 'true' }) => {
      const out = join(dir, `temp-${++count}`);
      mkdirSync(out);
      const values = { 'needs.release-please.outputs.tag_name': tag, 'github.event.repository.private': 'false' };
      const r = spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', command], {
        cwd: repo,
        env: {
          PATH: process.env.PATH, HOME: dir, RUNNER_TEMP: out, GITHUB_OUTPUT: join(out, 'output'),
          GITHUB_REPOSITORY: repository,
          ...stepEnv(step, (expr) => values[expr] ?? vars[expr.replace(/^vars\./, '')] ?? '')
        },
        encoding: 'utf8'
      });
      return { code: r.status, out: `${r.stdout}${r.stderr}`, packed: existsSync(join(out, 'packages')) };
    };
    const refusal = (tag) => `FAIL publish: the release has the tag ${tag}, but ${manifest} has the version ${version}`;

    // The tag of a newer release, with and without a component; the version
    // before; a prefix of the version; no tag at all.
    for (const tag of [`v${newer}`, `bpmn-js-acme-v${newer}`, `v${major}.${minor}.${patch}0`, version]) {
      const r = run(tag);
      assert.equal(r.code, 1, `${tag}: ${r.out}`);
      assert.ok(r.out.includes(refusal(tag)), `${tag}: ${r.out}`);
      assert.equal(r.packed, false, `${tag}: pack wrote files`);
    }
    const none = run('');
    assert.equal(none.code, 1, none.out);
    assert.match(none.out, /^FAIL publish: no release tag was given/m);
    assert.equal(none.packed, false);
    const ghOnly = run(`v${newer}`, { GH_PACKAGES_PUBLISH: 'true' });
    assert.equal(ghOnly.code, 1, ghOnly.out);
    assert.ok(ghOnly.out.includes(refusal(`v${newer}`)), ghOnly.out);

    // The tag of this version is not refused. (In the template the placeholders
    // still stop the publish check; a repository with names of its own packs.)
    for (const tag of [`v${version}`, `bpmn-js-acme-v${version}`]) {
      const r = run(tag);
      assert.doesNotMatch(r.out, /the release has the tag|no release tag was given/, `${tag}: ${r.out}`);
      assert.match(r.out, /^(OK {3}publish: wrote \d+ tarball|FAIL publish: `check-package-conventions\.mjs --publish` failed)/m, `${tag}: ${r.out}`);
      assert.equal(r.packed, r.code === 0, `${tag}: ${r.out}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every checkout leaves no token on disk', () => {
  for (const [name, job] of Object.entries(release)) {
    for (const step of steps(job).filter((s) => /uses:\s*actions\/checkout@/.test(s))) {
      assert.match(step, /persist-credentials:\s*false/, `${name} leaves the token on disk`);
    }
  }
});

test('only the npmjs.com job runs in the environment npm', () => {
  assert.equal(release['publish-npm'].environment, 'npm');
  assert.equal(release['publish-github-packages'].environment, 'github-packages');
  assert.deepEqual(release['publish-npm'].permissions, { contents: 'read', 'id-token': 'write' });
  assert.deepEqual(release['publish-github-packages'].permissions, { contents: 'read', packages: 'write' });
  assert.deepEqual(release.attest.permissions, { contents: 'read', 'id-token': 'write', attestations: 'write' });
  for (const [name, job] of Object.entries(release)) {
    if (name !== 'publish-npm') assert.notEqual(job.environment, 'npm', `${name} runs in the environment npm`);
  }
});

test('each publish job is gated on a created release and on the values the publish check accepts', () => {
  const created = "needs.release-please.outputs.release_created == 'true'";
  const ghOn = "vars.GH_PACKAGES_PUBLISH == 'true'";
  // The publish jobs wait for attest, which a private repository skips.
  const afterAttest = `!cancelled() && ${created} && needs.pack.result == 'success' && needs.attest.result != 'failure'`;
  assert.equal(release.pack.if,
    `\${{ ${created} && (vars.NPM_PUBLISH == 'true' || vars.NPM_PUBLISH == 'stage' || ${ghOn}) }}`);
  assert.equal(release['publish-npm'].if,
    `\${{ ${afterAttest} && (vars.NPM_PUBLISH == 'true' || vars.NPM_PUBLISH == 'stage') }}`);
  assert.equal(release['publish-github-packages'].if, `\${{ ${afterAttest} && ${ghOn} }}`);
  assert.equal(release['publish-disabled'].if,
    `\${{ ${created} && vars.NPM_PUBLISH != 'true' && vars.NPM_PUBLISH != 'stage' && vars.GH_PACKAGES_PUBLISH != 'true' }}`);
  for (const name of ['attest', ...PUBLISHERS]) {
    assert.match(release[name].code.find((l) => /^ {4}needs:/.test(l)) ?? '', /\bpack\b/, `${name} does not need pack`);
  }
  for (const name of PUBLISHERS) {
    assert.match(release[name].code.find((l) => /^ {4}needs:/.test(l)), /\battest\b/, `${name} does not wait for attest`);
  }
});
