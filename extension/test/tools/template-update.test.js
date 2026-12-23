// Tests for template:update (tools/template-update.mjs).
//
// The tools and the modules they import are unchanged copies from
// bpmn-extension-template, and so are the cases below. Their assertions keep
// node:assert, so that they can be compared with a later version of the
// template's tools/test/template-changes.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'vitest';
import {
  ACME, KEPT, advance, commit, env, git, json, lines, manifest, pair, read, status, update, useScratch, write
} from './template-repositories.js';

useScratch();

describe('template:update', () => {
  test('merges what git can merge, under the repository\'s names, and commits nothing', () => {
    const p = pair('clean');
    const head = advance(p.template);
    commit(p.repository, 'feat: own changes', {
      'tools/check.mjs': read(p.repository, 'tools/check.mjs').replace('const z = 26;', 'const z = 27;'),
      'tools/mine.mjs': 'ours\n',
      'package.json': manifest(ACME.name, { scripts: { lint: `lint ${ACME.name}`, old: 'old', test: 'our test', own: 'own' }, version: '0.4.0' })
    });
    const r = update(p);
    assert.equal(r.code, 0, r.out);
    const { repository } = p;
    assert.equal(git(repository, 'branch', '--show-current'), `template-update/${head.slice(0, 7)}`);
    assert.equal(git(repository, 'log', '-1', '--format=%s'), 'feat: own changes');
    assert.equal(git(repository, 'diff', '--name-only', '--diff-filter=U'), '');

    assert.equal(read(repository, 'tools/check.mjs'),
      lines('// checks acme', 'const a = 2; // AcmeFlow, acmeFlow, ACME, bpmn-js-acme, acme-flow/1.1', '', '', '', 'const z = 27;'));
    assert.equal(read(repository, 'tools/new.mjs'), '// new for bpmnlint-plugin-acme\n');
    assert.equal(read(repository, KEPT), 'the placeholder is still tplx\n');
    assert.equal(read(repository, 'tools/mine.mjs'), 'ours\n');
    assert.ok(!existsSync(join(repository, 'tools/gone.mjs')));
    if (process.platform !== 'win32') {
      assert.ok(statSync(join(repository, 'tools/run.sh')).mode & 0o100, 'tools/run.sh is not executable');
      assert.ok(lstatSync(join(repository, '.claude/skills/x')).isSymbolicLink());
    }
    assert.equal(read(repository, 'README.md'), '# Acme\n');
    assert.deepEqual(JSON.parse(read(repository, 'package.json')), {
      name: ACME.name, version: '0.4.0', scripts: { lint: 'lint2 bpmn-js-acme', test: 'our test', own: 'own', added: 'added' }, devDependencies: { moddle: '^2.0.0' }
    });
    assert.match(r.out, /scripts: test\n +yours: +our test\n +template: test2/);
    assert.equal(JSON.parse(read(repository, '.template.json')).commit, head);

    // Committed, the repository is up to date; the next change starts from here.
    git(repository, 'commit', '-q', '-m', 'chore: update from the template');
    assert.match(status(p).out, /^Up to date with the template/);
    assert.match(update(p).out, /^OK {3}template:update: nothing to take over; .* is in \.template\.json\.$/m);
    commit(p.template, 'fix: one more', { 'tools/new.mjs': 'newer\n' });
    const next = status(p).out;
    assert.match(next, /`tools\/new\.mjs`/);
    assert.doesNotMatch(next, /tools\/check\.mjs/);
  });

  test('leaves conflicts for git, which refuses to commit them', () => {
    const p = pair('conflict');
    const head = advance(p.template);
    commit(p.repository, 'feat: own changes', { 'tools/both.mjs': lines('one', 'two, by us', 'three'), 'tools/new.mjs': 'our own new file\n' });
    const r = update(p);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /2 of them with conflicts/);
    assert.deepEqual(git(p.repository, 'diff', '--name-only', '--diff-filter=U').split('\n'), ['tools/both.mjs', 'tools/new.mjs']);
    assert.match(read(p.repository, 'tools/both.mjs'), new RegExp(`^one\\n<<<<<<< HEAD\\ntwo, by us\\n=======\\ntwo, by the template\\n>>>>>>> \\w+ \\(template ${head.slice(0, 7)}\\)\\nthree\\n$`));
    assert.notEqual(spawnSync('git', ['commit', '-m', 'x'], { cwd: p.repository, env }).status, 0);
  });

  test('never replaces something of the repository\'s own', () => {
    const p = pair('own');
    advance(p.template);
    commit(p.repository, 'feat: own changes', { '.claude/skills': { link: '../skills' }, 'demo/old.js': null, 'demo/old.js/index.js': 'a directory now\n' });
    const r = update(p);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^Left out[^\n]*\n {2}- \.claude\/skills\/x\n {2}- demo\/old\.js$/m);
    assert.equal(git(p.repository, 'ls-files', '-s', '.claude').split(/\s/)[0], '120000');
    assert.equal(read(p.repository, 'demo/old.js/index.js'), 'a directory now\n');
  });

  test('takes over a link where the template had a directory, if it is unchanged here', () => {
    const p = pair('directory');
    const links = { '.agents/skills/x': { link: '../../skills/x' }, '.agents/skills/y': { link: '../../skills/y' } };
    commit(p.template, 'chore: links', links);
    commit(p.repository, 'chore: links', { ...links, '.template.json': json({ commit: git(p.template, 'rev-parse', 'HEAD') }) });
    commit(p.template, 'chore: link', { '.agents/skills': null });
    commit(p.template, 'chore: link', { '.agents/skills': { link: '../skills' } });
    const r = update(p);
    assert.equal(r.code, 0, r.out);
    assert.equal(git(p.repository, 'ls-files', '.agents'), '.agents/skills');
  });

  test('takes over a directory where the template had a link, if it is unchanged here', () => {
    const p = pair('link');
    commit(p.template, 'chore: link', { '.agents/skills': { link: '../skills' } });
    commit(p.repository, 'chore: link', { '.agents/skills': { link: '../skills' }, '.template.json': json({ commit: git(p.template, 'rev-parse', 'HEAD') }) });
    commit(p.template, 'chore: links', { '.agents/skills': null, '.agents/skills/x': { link: '../../skills/x' } });
    const r = update(p);
    assert.equal(r.code, 0, r.out);
    assert.equal(git(p.repository, 'ls-files', '.agents'), '.agents/skills/x');
  });

  test('works in a checkout with CRLF line endings', () => {
    const p = pair('crlf');
    advance(p.template);
    git(p.repository, 'config', 'core.autocrlf', 'true');
    git(p.repository, 'rm', '-q', '--cached', '-r', '.');
    git(p.repository, 'reset', '-q', '--hard');
    assert.match(read(p.repository, 'tools/check.mjs'), /\r\n/);
    const r = update(p);
    assert.match(r.out, /, 0 merged, 0 of them with conflicts/);
    assert.match(read(p.repository, 'tools/check.mjs'), /const a = 2;.*\r\n/);
  });

  test('changes nothing when something is in the way', () => {
    const p = pair('refuse');
    advance(p.template);
    const refused = (r, message) => {
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, message);
      assert.equal(git(p.repository, 'branch', '--format=%(refname:short)'), 'main');
    };
    write(p.repository, { 'note.txt': 'x' });
    refused(update(p), /uncommitted changes/);
    rmSync(join(p.repository, 'note.txt'));

    refused(update(p, '--start', 'abcdef0'), /--start: "abcdef0" is no commit/);
    write(p.repository, { docs: null, 'docs/x.txt': 'x' });
    git(p.repository, 'checkout', '-q', '--', 'docs');
    refused(update({ ...p, repository: join(p.repository, 'tools') }), /inside another repository/);
    rmSync(join(p.repository, 'docs/x.txt'));
    refused(update(p, '--ref', 'nowhere'), /cannot read the branch nowhere/);
    // git would overwrite an ignored file without a word.
    write(p.repository, { '.git/info/exclude': 'skills\nnew.mjs\n', 'skills': 'ignored\n', 'tools/new.mjs': 'token\n' });
    refused(update(p), /would overwrite them: skills, tools\/new\.mjs\./);
    assert.equal(read(p.repository, 'skills'), 'ignored\n');
    assert.equal(read(p.repository, 'tools/new.mjs'), 'token\n');
    rmSync(join(p.repository, 'skills'));
    rmSync(join(p.repository, 'tools/new.mjs'));

    assert.equal(update(p).code, 0);
    git(p.repository, 'reset', '-q', '--hard');
    git(p.repository, 'checkout', '-q', 'main');
    const again = update(p);
    assert.equal(again.code, 1);
    assert.match(again.out, /the branch template-update\/\w+ exists already/);
  });

  test('waits until git has finished what it is doing', () => {
    const p = pair('busy');
    advance(p.template);
    const { repository } = p;
    commit(repository, 'feat: one', { 'own.txt': 'one\n' });
    git(repository, 'checkout', '-q', '-b', 'side', 'HEAD~1');
    commit(repository, 'feat: two', { 'own.txt': 'two\n' });
    git(repository, 'checkout', '-q', 'main');
    // A merge that changes nothing is in progress, though the status is empty.
    git(repository, 'merge', '-q', '-s', 'ours', '--no-commit', 'side');
    assert.equal(git(repository, 'status', '--porcelain'), '');
    const r = update(p);
    assert.equal(r.code, 1);
    assert.match(r.out, /a merge is in progress/);
    assert.ok(existsSync(join(repository, '.git/MERGE_HEAD')));
  });

  test('keeps local edits git status does not show', () => {
    const p = pair('hidden');
    advance(p.template);
    git(p.repository, 'update-index', '--assume-unchanged', 'tools/check.mjs', 'tools/mine.mjs');
    write(p.repository, { 'tools/check.mjs': 'my edit\n', 'tools/mine.mjs': 'my other edit\n' });
    const r = update(p);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /git could not apply the changes[^]*tools\/check\.mjs/);
    assert.equal(read(p.repository, 'tools/check.mjs'), 'my edit\n');
    assert.equal(read(p.repository, 'tools/mine.mjs'), 'my other edit\n');
    assert.equal(git(p.repository, 'branch', '--format=%(refname:short)'), 'main');
    assert.ok(!existsSync(join(p.repository, '.template.json')));
  });

  test('undoes everything when git fails midway', { skip: process.platform === 'win32' || process.getuid() === 0 }, () => {
    const p = pair('midway');
    // The new .gitignore no longer covers a file that is ignored until then.
    commit(p.template, 'build: commit the lockfile', { '.gitignore': '.env\n.claude/\n' });
    commit(p.repository, 'build: ignore', { '.gitignore': '.env\n.claude/\npackage-lock.json\n' });
    advance(p.template);
    commit(p.template, 'build: commit the lockfile', { '.gitignore': '.env\n' });
    write(p.repository, { 'package-lock.json': 'mine\n', '.env': 'mine\n' });
    chmodSync(join(p.repository, 'tools'), 0o555);
    const r = update(p);
    chmodSync(join(p.repository, 'tools'), 0o755);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /git could not apply the changes/);
    assert.equal(git(p.repository, 'status', '--porcelain', '--untracked-files=all'), '');
    assert.deepEqual(readdirSync(p.repository).filter((name) => name.startsWith('.')).sort(), ['.bpmnlintrc', '.env', '.git', '.gitignore']);
    assert.equal(read(p.repository, 'package-lock.json'), 'mine\n');
    assert.equal(git(p.repository, 'branch', '--show-current'), 'main');
    assert.equal(update(p).code, 0);
  });

  test('is not stopped by a failing hook or by recorded conflict resolutions', { skip: process.platform === 'win32' }, () => {
    const p = pair('hook');
    advance(p.template);
    const { repository } = p;
    commit(repository, 'feat: own changes', { 'tools/both.mjs': lines('one', 'two, by us', 'three') });
    write(repository, { '.git/hooks/post-checkout': '#!/bin/sh\nexit 2\n' });
    chmodSync(join(repository, '.git/hooks/post-checkout'), 0o755);
    assert.match(update(p).out, /1 of them with conflicts/);
    // rerere records the resolution, and git would stage it by itself next time.
    commit(repository, 'chore: update', { 'tools/both.mjs': lines('one', 'two, by both', 'three') });
    rmSync(join(repository, '.git/hooks/post-checkout'));
    const branch = git(repository, 'branch', '--show-current');
    git(repository, 'checkout', '-q', '-');
    assert.equal(git(repository, 'branch', '--show-current'), 'main');
    git(repository, 'branch', '-q', '-D', branch);
    const r = update(p);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /git add" each file:\n {2}- tools\/both\.mjs/);
  });
});
