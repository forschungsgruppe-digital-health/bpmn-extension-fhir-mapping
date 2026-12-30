// Tests for release:changes and release:sync (tools/release-changes.mjs,
// tools/release-sync.mjs).
//
// Each case works on a clone of a small repository of its own, whose `main` is
// moved the way GitHub does it: a squash merge is one commit with the files of
// the merge. A stand-in for `gh` lists the merged pull requests.
//
// Run: npm run test:tools
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = fileURLToPath(new URL('../', import.meta.url));
// Never the contributor's repository or configuration.
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_NOSYSTEM: '1'
};

let scratch;
before(() => {
  scratch = mkdtempSync(join(tmpdir(), 'dev-and-main-'));
  env.GIT_CONFIG_GLOBAL = join(scratch, 'gitconfig');
  writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\nname = t\nemail = t@example.com\n');
  const bin = join(scratch, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}\nprocess.stdout.write(process.env.PULL_REQUESTS);\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  env.PATH = `${bin}${delimiter}${process.env.PATH}`;
});
after(() => rmSync(scratch, { recursive: true, force: true }));

function git(dir, ...args) {
  const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trimEnd();
}

/** A clone `dir` with the branches `main` and `dev`, both at a first commit. */
function repository(name) {
  const origin = join(scratch, `${name}.git`);
  const dir = join(scratch, name);
  git(scratch, 'init', '-q', '--bare', '-b', 'main', origin);
  git(scratch, 'clone', '-q', origin, dir);
  const pulls = [];
  const commit = (branch, message, files = {}) => {
    if (git(dir, 'branch', '--show-current') !== branch) git(dir, 'switch', '-q', branch);
    for (const [path, content] of Object.entries(files)) writeFileSync(join(dir, path), content);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '--allow-empty', '-m', message);
    git(dir, 'push', '-q', 'origin', branch);
    return git(dir, 'rev-parse', 'HEAD');
  };
  commit('main', 'chore: start', { 'a.txt': 'one\n', 'version.txt': '0.1.0\n' });
  git(dir, 'push', '-q', 'origin', 'main:dev');
  git(dir, 'fetch', '-q');
  git(dir, 'switch', '-q', 'dev');
  return {
    dir, commit, pulls,
    /** Squash-merges `dev` into `main` as pull request `number`. */
    merge(number, message = `feat: from dev (#${number})`) {
      const head = git(dir, 'rev-parse', 'origin/dev');
      git(dir, 'switch', '-q', 'main');
      git(dir, 'merge', '-q', '--squash', 'origin/dev');
      git(dir, 'commit', '-q', '-m', message);
      git(dir, 'push', '-q', 'origin', 'main');
      git(dir, 'switch', '-q', 'dev');
      pulls.push({
        number, headRefOid: head, isCrossRepository: false, mergeCommit: { oid: git(dir, 'rev-parse', 'main') },
        mergedAt: `2026-01-${String(number).padStart(2, '0')}T00:00:00Z`
      });
    },
    run(tool, ...args) {
      const r = spawnSync(process.execPath, [join(TOOLS, tool), '--root', dir, ...args], {
        env: { ...env, PULL_REQUESTS: JSON.stringify(pulls) }, encoding: 'utf8'
      });
      return { status: r.status, out: r.stdout, err: r.stderr };
    }
  };
}

describe('dev and main', { skip: process.platform === 'win32' && 'the stand-in for gh is a script' }, () => {
  test('release:changes lists the changes since the last pull request, a breaking one with its text', () => {
    const r = repository('changes');
    r.commit('dev', 'feat!: old (#1)\n\nBREAKING CHANGE: released already.', { 'a.txt': 'old\n' });
    r.merge(2);
    assert.equal(r.run('release-sync.mjs').status, 0);
    git(r.dir, 'push', '-q', 'origin', 'dev');
    // A pull request of a fork's branch `dev`, and one that was opened later but merged earlier.
    r.pulls.push({ ...r.pulls[0], number: 9, isCrossRepository: true, mergedAt: '2027-01-01T00:00:00Z', headRefOid: 'f'.repeat(40) });
    r.pulls.push({ ...r.pulls[0], number: 1, mergedAt: '2025-01-01T00:00:00Z', headRefOid: git(r.dir, 'rev-list', '--max-parents=0', 'dev') });

    r.commit('dev', 'docs: a page (#3)');
    r.commit('dev', 'fix(lint): rename the rule (#4)\n\n* fix: rename\n\nBREAKING CHANGE: the rule is called `b` now;\nchange it in `.bpmnlintrc`.\n\n* test: it\n\nCo-authored-by: t <t@example.com>', { 'b.txt': 'b\n' });
    r.commit('dev', 'perf: read once (#5)\n\nBREAKING CHANGE:\nno second read.');
    r.commit('dev', 'Update the notes', { 'c.txt': 'c\n' });
    // Merged with a merge commit: the commits of the branch count.
    git(r.dir, 'switch', '-q', '-c', 'topic');
    r.commit('topic', 'feat: a panel', { 'd.txt': 'd\n' });
    git(r.dir, 'switch', '-q', 'dev');
    git(r.dir, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #6', 'topic');
    git(r.dir, 'push', '-q', 'origin', 'dev');

    const { status, out, err } = r.run('release-changes.mjs');
    assert.equal(status, 0, err);
    assert.equal(out, [
      'BEGIN_COMMIT_OVERRIDE',
      'docs: a page (#3)',
      '',
      'BEGIN_NESTED_COMMIT',
      'fix(lint)!: rename the rule (#4)',
      '',
      'BREAKING CHANGE: the rule is called `b` now;',
      'change it in `.bpmnlintrc`.',
      'END_NESTED_COMMIT',
      'BEGIN_NESTED_COMMIT',
      'perf!: read once (#5)',
      '',
      'BREAKING CHANGE: no second read.',
      'END_NESTED_COMMIT',
      'BEGIN_NESTED_COMMIT',
      'feat: a panel',
      'END_NESTED_COMMIT',
      'END_COMMIT_OVERRIDE',
      ''
    ].join('\n'));
    assert.match(err, /^left out: \w{7} Update the notes \(no Conventional Commit\)$/m);
    assert.match(err, /^4 changes since #2\. Start the title of the pull request with "fix!: "\.$/m);
  });

  test('release:changes --release-as ends the list with the entry that sets the version', () => {
    const r = repository('release-as');
    r.commit('dev', 'feat: a panel (#1)', { 'b.txt': 'b\n' });
    r.commit('dev', 'chore: release 9.9.9\n\nRelease-As: 9.9.9');
    // The footer of a commit on dev is not carried over: only the option sets a version.
    const plain = r.run('release-changes.mjs');
    assert.equal(plain.status, 0, plain.err);
    assert.doesNotMatch(plain.out, /Release-As/);

    const { status, out, err } = r.run('release-changes.mjs', '--release-as', '1.0.0-rc.1');
    assert.equal(status, 0, err);
    assert.equal(out, [
      'BEGIN_COMMIT_OVERRIDE',
      'feat: a panel (#1)',
      '',
      'BEGIN_NESTED_COMMIT',
      'chore: release 9.9.9',
      'END_NESTED_COMMIT',
      'BEGIN_NESTED_COMMIT',
      'chore: release 1.0.0-rc.1',
      '',
      'Release-As: 1.0.0-rc.1',
      'END_NESTED_COMMIT',
      'END_COMMIT_OVERRIDE',
      ''
    ].join('\n'));
    assert.match(err, /^The last entry asks Release Please for 1\.0\.0-rc\.1\. Merge the release pull request only if its title names that version\.$/m);

    // As Release Please reads the block (splitMessages in its src/commit.ts): the
    // nested entries are messages of their own, and the footer is the last
    // paragraph of the one it belongs to.
    const body = /BEGIN_COMMIT_OVERRIDE([\s\S]*?)END_COMMIT_OVERRIDE/.exec(out)[1].trim();
    const messages = body.split('BEGIN_NESTED_COMMIT').slice(1).map((part) => part.split('END_NESTED_COMMIT')[0].trim());
    assert.deepEqual(messages.filter((message) => /^Release-As: /m.test(message)), ['chore: release 1.0.0-rc.1\n\nRelease-As: 1.0.0-rc.1']);

    for (const version of ['1.0', 'v1.0.0', '1.0.0-rc1', '1.0.0+build', '']) {
      const bad = r.run('release-changes.mjs', '--release-as', version);
      assert.equal(bad.status, 2, `${version}: ${bad.err}`);
      assert.equal(bad.out, '');
      assert.match(bad.err, /^error: --release-as: /);
    }
    // No change on dev: a version alone is nothing to merge.
    const empty = repository('release-as-empty');
    assert.equal(empty.run('release-changes.mjs', '--release-as', '1.0.0').status, 1);
  });

  test('release:changes names the usual versions after a release candidate, if the changes make a release', () => {
    for (const [path, released, next, final, change] of [
      ['.', '1.0.0-rc.1', '1.0.0-rc.2', '1.0.0', 'fix: the module (#2)'],
      ['extension', '0.2.0-rc.9', '0.2.0-rc.10', '0.2.0', 'refactor!: the module (#2)'],
      ['.', '1.0.0', null, null, 'feat: the module (#2)']
    ]) {
      const r = repository(`after-${released}`);
      mkdirSync(join(r.dir, 'extension'));
      r.commit('dev', 'docs: a page (#1)', {
        'release-please-config.json': JSON.stringify({ packages: { [path]: {} } }),
        '.release-please-manifest.json': JSON.stringify({ [path]: released }), 'extension/index.js': 'one\n'
      });
      // Documentation alone makes no release.
      assert.doesNotMatch(r.run('release-changes.mjs').err, /candidate/);

      r.commit('dev', change, { 'extension/index.js': 'two\n' });
      const { status, out, err } = r.run('release-changes.mjs');
      assert.equal(status, 0, err);
      assert.equal(out, `BEGIN_COMMIT_OVERRIDE\ndocs: a page (#1)\n\nBEGIN_NESTED_COMMIT\n${change}\nEND_NESTED_COMMIT\nEND_COMMIT_OVERRIDE\n`);
      if (!next) {
        assert.doesNotMatch(err, /candidate/);
        continue;
      }
      assert.ok(err.includes(`\nnote: the last release, ${released}, is a candidate. Without --release-as, Release Please keeps the suffix`), err);
      const commands = [...err.matchAll(/^ {2}[\w ]+: +npm run -s release:changes -- (--release-as) (\S+) > \.\.\/changes\.md$/gm)];
      assert.deepEqual(commands.map(([, , version]) => version), [next, final], err);
      // Each command as printed gives the block with its version, and no note.
      for (const [, ...args] of commands) {
        const named = r.run('release-changes.mjs', ...args);
        assert.equal(named.status, 0, named.err);
        assert.ok(named.out.endsWith(`chore: release ${args[1]}\n\nRelease-As: ${args[1]}\nEND_NESTED_COMMIT\nEND_COMMIT_OVERRIDE\n`), named.out);
        assert.doesNotMatch(named.err, /candidate/);
      }
    }
  });

  test('release:changes fails when the package is in a workspace and dev changes nothing in it', () => {
    const r = repository('workspace');
    mkdirSync(join(r.dir, 'extension'));
    r.commit('dev', 'chore: release from extension/', {
      'release-please-config.json': JSON.stringify({ packages: { extension: {} } }), 'extension/index.js': 'one\n'
    });
    r.merge(1);
    assert.equal(r.run('release-sync.mjs').status, 0);
    git(r.dir, 'push', '-q', 'origin', 'dev');
    // Release Please gives such a package only the commits with a file in its directory.
    r.commit('dev', 'feat: a schema (#2)', { 'a.txt': 'two\n' });
    for (const args of [[], ['--release-as', '1.0.0']]) {
      const outside = r.run('release-changes.mjs', ...args);
      assert.equal(outside.status, 1);
      assert.equal(outside.out, '');
      assert.match(outside.err, /^FAIL release:changes: origin\/dev changes no file in extension\/, the directory of the package .*docs\/releasing\.md#a-release-without-a-change-in-the-package\.$/m);
    }
    r.commit('dev', 'fix: the module (#3)', { 'extension/index.js': 'two\n' });
    const { status, out, err } = r.run('release-changes.mjs');
    assert.equal(status, 0, err);
    assert.equal(out, 'BEGIN_COMMIT_OVERRIDE\nfeat: a schema (#2)\n\nBEGIN_NESTED_COMMIT\nfix: the module (#3)\nEND_NESTED_COMMIT\nEND_COMMIT_OVERRIDE\n');
  });

  test('release:changes starts at main before the first pull request, and leaves out what main has', () => {
    const r = repository('first');
    const fix = r.commit('dev', 'fix: urgent (#1)', { 'b.txt': 'b\n' });
    r.commit('dev', 'feat: more (#2)', { 'c.txt': 'c\n' });
    git(r.dir, 'switch', '-q', 'main');
    // -x: else it can be the same commit, made within the same second.
    git(r.dir, 'cherry-pick', '-x', fix);
    git(r.dir, 'push', '-q', 'origin', 'main');
    const early = r.run('release-changes.mjs');
    assert.equal(early.status, 1);
    assert.equal(early.out, '');
    assert.match(early.err, /^FAIL release:changes: origin\/main has commits that origin\/dev lacks\. Run "npm run release:sync"/);

    assert.equal(r.run('release-sync.mjs').status, 0);
    git(r.dir, 'push', '-q', 'origin', 'dev');
    const { out, err } = r.run('release-changes.mjs');
    assert.equal(out, 'BEGIN_COMMIT_OVERRIDE\nfeat: more (#2)\nEND_COMMIT_OVERRIDE\n');
    assert.match(err, /^left out: \w{7} fix: urgent \(#1\) \(on main already\)\n1 change since origin\/main\. .*"feat: "/);
  });

  test('release:changes prints no block without a change, or around a marker', () => {
    const r = repository('none');
    assert.match(r.run('release-changes.mjs').err, /origin\/dev has no change that main lacks/);
    r.commit('dev', 'docs: explain BEGIN_NESTED_COMMIT');
    const { status, out, err } = r.run('release-changes.mjs');
    assert.deepEqual([status, out], [1, '']);
    assert.match(err, /holds a marker of the commit override/);
  });

  test('after a merge commit, release:changes says when to leave the list out, and release:sync merges normally', () => {
    const r = repository('merge-commit');
    r.commit('dev', 'feat: one (#1)', { 'a.txt': 'two\n' });
    const head = git(r.dir, 'rev-parse', 'dev');
    git(r.dir, 'switch', '-q', 'main');
    git(r.dir, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #2 from dev', 'dev');
    git(r.dir, 'push', '-q', 'origin', 'main');
    r.pulls.push({
      number: 2, headRefOid: head, isCrossRepository: false, mergedAt: '2026-01-02T00:00:00Z',
      mergeCommit: { oid: git(r.dir, 'rev-parse', 'main') }
    });
    r.commit('dev', 'fix: two (#3)', { 'b.txt': 'b\n' });
    const sync = r.run('release-sync.mjs');
    assert.equal(sync.out.split('\n')[0], 'Merged origin/main into dev.', sync.err);
    git(r.dir, 'push', '-q', 'origin', 'dev');
    const { status, out, err } = r.run('release-changes.mjs');
    assert.equal(status, 0, err);
    assert.equal(out, 'BEGIN_COMMIT_OVERRIDE\nfix: two (#3)\nEND_COMMIT_OVERRIDE\n');
    assert.match(err, /^note: #2 was merged with a merge commit\. If you merge the next one like that too, leave this list out/);
  });

  test('release:changes needs no merge commit that is still on main', () => {
    const r = repository('rewritten');
    r.commit('dev', 'feat: one (#1)', { 'a.txt': 'two\n' });
    r.merge(2);
    assert.equal(r.run('release-sync.mjs').status, 0);
    git(r.dir, 'push', '-q', 'origin', 'dev');
    r.pulls[0].mergeCommit.oid = 'f'.repeat(40);
    r.commit('dev', 'fix: two (#3)', { 'b.txt': 'b\n' });
    const { out, err } = r.run('release-changes.mjs');
    assert.equal(out, 'BEGIN_COMMIT_OVERRIDE\nfix: two (#3)\nEND_COMMIT_OVERRIDE\n', err);
  });

  test('both name what is missing in a clone without the full history or without main', () => {
    const r = repository('partial');
    r.commit('dev', 'feat: one (#1)', { 'a.txt': 'two\n' });
    const clone = (name, ...args) => {
      git(scratch, 'clone', '-q', ...args, '-b', 'dev', `file://${join(scratch, 'partial.git')}`, name);
      return ['release-changes.mjs', 'release-sync.mjs'].map((tool) => spawnSync(process.execPath,
        [join(TOOLS, tool), '--root', join(scratch, name)], { env: { ...env, PULL_REQUESTS: '[]' }, encoding: 'utf8' }).stderr);
    };
    for (const err of clone('shallow', '--depth', '1', '--no-single-branch')) assert.match(err, /has no full history\. Run "git fetch --unshallow" first/);
    for (const err of clone('single', '--single-branch')) assert.match(err, /there is no origin\/main here\. .*git remote set-branches origin '\*'/);
  });

  test('both stop without a common history of dev and main', () => {
    const r = repository('unrelated');
    git(r.dir, 'switch', '-q', '--orphan', 'other');
    r.commit('other', 'feat: start again', { 'z.txt': 'z\n' });
    git(r.dir, 'push', '-q', '-f', 'origin', 'other:dev');
    for (const tool of ['release-changes.mjs', 'release-sync.mjs']) {
      const { status, out, err } = r.run(tool);
      assert.deepEqual([status, out], [1, ''], tool);
      assert.match(err, /origin\/main and origin\/dev have no common history/, tool);
    }
  });

  test('release:sync records the squash commit, then merges a release, and dev into main stays free of conflicts', () => {
    const r = repository('sync');
    r.commit('dev', 'feat: one (#1)', { 'a.txt': 'two\n' });
    r.merge(2);
    // More work on the same line, before main is brought back.
    r.commit('dev', 'feat: two (#3)', { 'a.txt': 'three\n' });
    const squash = r.run('release-sync.mjs');
    assert.equal(squash.status, 0, squash.err);
    assert.match(squash.out, /^Recorded the squash commit of #2 on dev; no file changed\.\nNothing is pushed yet\./);
    assert.equal(git(r.dir, 'diff', 'origin/dev', 'dev'), '');
    assert.equal(git(r.dir, 'log', '-1', '--format=%s %P', 'dev'), `chore: merge main into dev ${git(r.dir, 'rev-parse', 'origin/dev', 'main').replace('\n', ' ')}`);
    git(r.dir, 'push', '-q', 'origin', 'dev');

    r.commit('main', 'chore(main): release 0.2.0', { 'version.txt': '0.2.0\n' });
    git(r.dir, 'switch', '-q', 'dev');
    git(r.dir, 'config', 'merge.ff', 'only');
    const release = r.run('release-sync.mjs');
    assert.equal(release.out.split('\n')[0], 'Merged origin/main into dev.', release.err);
    assert.equal(git(r.dir, 'branch', '--show-current'), 'dev');
    assert.deepEqual([readFileSync(join(r.dir, 'version.txt'), 'utf8'), readFileSync(join(r.dir, 'a.txt'), 'utf8')], ['0.2.0\n', 'three\n']);
    git(r.dir, 'push', '-q', 'origin', 'dev');
    assert.deepEqual(r.run('release-sync.mjs'), { status: 0, out: 'dev contains origin/main already.\n', err: '' });
    git(r.dir, 'merge-tree', '--write-tree', 'origin/main', 'dev');
  });

  test('release:sync does both at once when the release came first', () => {
    const r = repository('both');
    r.commit('dev', 'feat: one (#1)', { 'a.txt': 'two\n' });
    r.merge(2);
    r.commit('main', 'chore(main): release 0.2.0', { 'version.txt': '0.2.0\n' });
    assert.match(r.run('release-sync.mjs').out, /^Recorded the squash commit of #2 .*\nMerged origin\/main into dev\.\n/);
    assert.equal(git(r.dir, 'diff', 'main', 'dev'), '');
  });

  test('release:sync drops nothing of main that dev lacks', () => {
    const r = repository('missing');
    r.commit('main', 'fix: only on main', { 'b.txt': 'b\n' });
    r.commit('dev', 'feat: one (#1)', { 'a.txt': 'two\n' });
    r.merge(2);
    const before = git(r.dir, 'rev-parse', 'dev');
    const { status, err } = r.run('release-sync.mjs');
    assert.equal(status, 1);
    assert.match(err, /^FAIL release:sync: the squash commit of #2 does not have the files of its head commit/);
    assert.equal(git(r.dir, 'rev-parse', 'dev'), before);
  });

  test('release:sync stops at a conflict, at uncommitted changes and at commits that are not on origin', () => {
    const r = repository('stops');
    r.commit('main', 'chore(main): release 0.2.0', { 'version.txt': '0.2.0\n' });
    r.commit('dev', 'chore: by hand', { 'version.txt': '0.1.1\n' });
    const conflict = r.run('release-sync.mjs');
    assert.equal(conflict.status, 1);
    assert.match(conflict.err, /these files conflict:\n {2}version\.txt\nFor a version and for CHANGELOG\.md keep what main has\./);
    assert.match(r.run('release-sync.mjs').err, /there are uncommitted changes/);
    git(r.dir, 'merge', '--abort');

    git(r.dir, 'reset', '-q', '--hard', 'dev~1');
    git(r.dir, 'commit', '-q', '--allow-empty', '-m', 'chore: local only');
    assert.match(r.run('release-sync.mjs').err, /your branch dev and origin\/dev have both moved on/);
    git(r.dir, 'reset', '-q', '--hard', 'origin/dev');
    git(r.dir, 'commit', '-q', '--allow-empty', '-m', 'chore: local only');
    assert.match(r.run('release-sync.mjs').err, /your branch dev has commits that origin\/dev lacks/);
  });
});
