// Tests for the issue the weekly workflow keeps (tools/template-issue.mjs).
//
// The tools and the modules they import are unchanged copies from
// bpmn-extension-template, and so are the cases below. Their assertions keep
// node:assert, so that they can be compared with a later version of the
// template's tools/test/template-changes.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { describe, test } from 'vitest';
import { TOOLS, env, scratch, useScratch } from './template-repositories.js';

useScratch();

describe('the issue of the weekly workflow', { skip: process.platform === 'win32' }, () => {
  /** Runs template-issue.mjs against a stand-in gh; returns its output and the requests that write. */
  function issue(name, { status: data, issues = [], hasIssues = true }) {
    const dir = join(scratch, `issue-${name}`);
    mkdirSync(dir);
    writeFileSync(join(dir, 'status.json'), JSON.stringify(data));
    writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const [method, path] = [args[args.indexOf('--method') + 1], args.find((a) => a.startsWith('repos/'))];
if (method !== 'GET') {
  appendFileSync(${JSON.stringify(join(dir, 'log'))}, JSON.stringify({ method, path, ...JSON.parse(readFileSync(0, 'utf8')) }) + '\\n');
  console.log(JSON.stringify({ number: 12 }));
} else if (path === 'repos/o/r') console.log(JSON.stringify({ has_issues: ${hasIssues} }));
else if (path.startsWith('repos/o/r/issues?') && path.includes('creator=github-actions%5Bbot%5D') && path.includes('state=all')) console.log(${JSON.stringify(issues.map((i) => JSON.stringify(i)).join('\n'))});
else { console.error('unexpected ' + args.join(' ')); process.exit(1); }
`);
    chmodSync(join(dir, 'gh'), 0o755);
    const r = spawnSync(process.execPath, [join(TOOLS, 'template-issue.mjs'), join(dir, 'status.json')], {
      env: { ...env, GITHUB_REPOSITORY: 'o/r', PATH: `${dir}${delimiter}${process.env.PATH}` }, encoding: 'utf8'
    });
    assert.equal(r.status, 0, r.stderr);
    const log = join(dir, 'log');
    return { out: r.stdout, writes: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [] };
  }
  const behind = { behind: true, state: 'abc123', report: 'The template has changed.' };
  const text = (head) => `<!-- template-status: ${head} -->\nold`;

  test('opens one, and leaves it alone while nothing changes', () => {
    const { writes } = issue('open', { status: behind, issues: [{ number: 3, state: 'open', body: 'another issue of a workflow' }] });
    assert.equal(writes.length, 1);
    assert.deepEqual([writes[0].method, writes[0].path], ['POST', 'repos/o/r/issues']);
    assert.match(writes[0].body, /^<!-- template-status: abc123 -->\nThe template has changed\.\n/);
    // GitHub returns the text with CRLF line endings.
    const same = [{ number: 12, state: 'open', body: writes[0].body.replaceAll('\n', '\r\n') }];
    assert.deepEqual(issue('same', { status: behind, issues: same }).writes, []);
  });
  test('updates the open one', () => {
    const { writes } = issue('update', { status: behind, issues: [{ number: 5, state: 'open', body: text('def456') }] });
    assert.deepEqual(writes.map((w) => [w.method, w.path]), [['PATCH', 'repos/o/r/issues/5']]);
    assert.match(writes[0].body, /template-status: abc123/);
  });
  test('closes it when the repository is up to date', () => {
    const { writes } = issue('close', { status: { ...behind, behind: false }, issues: [{ number: 5, state: 'open', body: text('def456') }] });
    assert.deepEqual(writes.map((w) => [w.path, w.state]), [['repos/o/r/issues/5', 'closed']]);
  });
  test('respects a closed one until the template changes again', () => {
    assert.deepEqual(issue('closed', { status: behind, issues: [{ number: 5, state: 'closed', body: text('abc123') }] }).writes, []);
    assert.equal(issue('changed', { status: behind, issues: [{ number: 5, state: 'closed', body: text('def456') }] }).writes[0].method, 'POST');
  });
  test('cuts a text GitHub would reject, and does nothing without issues', () => {
    assert.ok(issue('long', { status: { ...behind, report: 'x'.repeat(70000) } }).writes[0].body.length < 65536);
    assert.deepEqual(issue('none', { status: behind, hasIssues: false }).writes, []);
  });
});
