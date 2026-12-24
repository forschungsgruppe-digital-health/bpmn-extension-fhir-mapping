// Tests for template:status (tools/template-status.mjs) and for the modules it
// shares with template:update, with the options --include and --record of the
// latter.
//
// The tools and the modules they import are unchanged copies from
// bpmn-extension-template, and so are the cases below. Their assertions keep
// node:assert, so that they can be compared with a later version of the
// template's tools/test/template-changes.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, readdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { describe, test } from 'vitest';
import { FILES, mergeManifest, ownNames, renamer } from '../../../tools/lib/template-changes.mjs';
import { fileGaps, settingGaps } from '../../../tools/lib/repository-baseline.mjs';
import { TEMPLATE_REPOSITORY } from '../../../tools/lib/versions.mjs';
import {
  ACME, KEPT, ROOT, SAMPLE, TOOLS, advance, commit, env, extension, git, init, json, lines, manifest, pair, read, scratch, status, tree, update, useScratch, write
} from './template-repositories.js';

useScratch();

describe('template:status', () => {
  test('finds the starting point and sorts the template\'s changes', () => {
    const p = pair('status');
    advance(p.template);
    commit(p.repository, 'feat: own changes', { 'tools/both.mjs': lines('one', 'two, by us', 'three'), 'demo/old.js': null });
    const r = status(p);
    assert.equal(r.code, 0, r.out);
    const section = (title) => new RegExp(`### ${title}[^\\n]*\\n(?:\\n[^-\\n][^\\n]*\\n)?\\n((?:- [^\\n]*\\n)+)`).exec(r.out)?.[1].match(/`[^`]+`(?: \(removed\))?/g);
    assert.deepEqual(section('Unchanged here'), [`\`${KEPT}\``, '`tools/check.mjs`', '`tools/gone.mjs` (removed)', '`tools/run.sh`']);
    assert.deepEqual(section('New files'), ['`.claude/skills/x`', '`skills/x/SKILL.md`', '`tools/new.mjs`']);
    assert.deepEqual(section('Changed on both sides'), ['`tools/both.mjs`']);
    assert.deepEqual(section('Left out'), ['`demo/old.js`']);
    assert.deepEqual(section('New in the template'), ['`extension/src/more.js`']);
    assert.deepEqual(section('Entries of `package.json`'), ['`scripts: lint`', '`scripts: old`', '`scripts: test`', '`scripts: added`', '`devDependencies: moddle`']);
    // The lint plugin's package.json differs only in the release version.
    assert.deepEqual(section('Yours'), ['`README.md`', '`extension/model/acmeModel.json`', '`package.json: overrides`']);
    // In a code span, the subject notifies nobody and links nothing.
    assert.match(r.out, /^- `[0-9a-f]+` `fix: better checks, thanks @someone \(#7\)`$/m);
    assert.equal(git(p.repository, 'status', '--porcelain'), '');

    const data = JSON.parse(status(p, '--json').out);
    assert.deepEqual([data.behind, data.start, data.head], [true, p.start, git(p.template, 'rev-parse', 'HEAD')]);
  });

  test('says when the template removed a file that was changed here', () => {
    const p = pair('removed');
    advance(p.template);
    commit(p.repository, 'feat: own changes', { 'tools/gone.mjs': 'changed here\n' });
    const r = update(p);
    assert.match(r.out, /tools\/gone\.mjs \(the template removed it, you changed it/);
    assert.equal(read(p.repository, 'tools/gone.mjs'), 'changed here\n');
  });

  test('--include merges files of the repository as well, without the template\'s version', () => {
    const p = pair('include');
    advance(p.template);
    const model = 'extension/model/acmeModel.json';
    commit(p.repository, 'chore: release', { [model]: read(p.repository, model).replace('0.1.0', '0.7.0') });
    const r = update(p, '--include', './extension/', '--include', 'package.json');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(JSON.parse(read(p.repository, 'package.json')).overrides, { tar: '^7.0.0' });
    assert.equal(JSON.parse(read(p.repository, 'package.json')).version, '0.1.0');
    assert.match(r.out, /, 0 of them with conflicts/);
    assert.deepEqual(JSON.parse(read(p.repository, model)), { name: ACME.title, prefix: ACME.prefix, uri: ACME.uri, version: '0.7.0', types: [] });
    assert.equal(read(p.repository, 'extension/src/more.js'), '// AcmeFlow\n');
    assert.equal(JSON.parse(read(p.repository, 'extension/lint/bpmnlint-plugin-acme/package.json')).version, '0.1.0');
    assert.equal(read(p.repository, 'README.md'), '# Acme\n');
  });

  test('--include gets what earlier updates left out, also after they are committed', () => {
    const p = pair('later');
    advance(p.template);
    const model = 'extension/model/tplExtension.json';
    assert.equal(update(p).code, 0);
    commit(p.repository, 'chore: update from the template');
    const branch = git(p.repository, 'branch', '--show-current');
    // On the branch of the update, it goes on there.
    let r = update(p, '--include', 'extension/src');
    assert.equal(r.code, 0, r.out);
    assert.equal(git(p.repository, 'branch', '--show-current'), branch);
    assert.equal(git(p.repository, 'diff', 'HEAD', '--name-only'), 'extension/src/more.js');
    commit(p.repository, 'chore: more');
    // The template goes on. Both of its changes to a file never taken over arrive.
    commit(p.template, 'feat: more', { [model]: json({ ...JSON.parse(read(p.template, model)), enumerations: [] }) });
    r = update(p, '--include', '.');
    assert.equal(r.code, 0, r.out);
    const { types, enumerations, version } = JSON.parse(read(p.repository, 'extension/model/acmeModel.json'));
    assert.deepEqual([types, enumerations, version], [[], [], '0.1.0']);
    assert.deepEqual(JSON.parse(read(p.repository, 'package.json')).overrides, { tar: '^7.0.0' });

    git(p.repository, 'reset', '-q', '--hard');
    for (const path of ['extension/lnt', '/extension', 'CHANGELOG.md', 'extension/lint/bpmnlint-plugin-tplx']) {
      const wrong = update(p, '--include', path);
      assert.equal(wrong.code, 1, wrong.out);
      assert.match(wrong.out, /--include: ".*" is no file or directory to merge/);
    }
  });

  test('a sample file the repository has deleted is of no interest', () => {
    const p = pair('sample');
    commit(p.repository, 'feat: own extension', { 'extension/src/AcmeFlowPropertiesProvider.js': null });
    commit(p.template, 'fix: the sample', { 'extension/src/TplExtPropertiesProvider.js': '// better\n' });
    assert.match(status(p).out, /^Up to date/);
  });

  test('takes the list of maintained files from the template, which knows paths added since', () => {
    const p = pair('lists');
    commit(p.template, 'build: lint the code', {
      'eslint.config.mjs': '// tplx\n', 'tools/lib/template-files.json': json({ ...FILES, maintained: [...FILES.maintained, 'eslint.config.mjs'] })
    });
    assert.equal(update(p).code, 0);
    assert.equal(read(p.repository, 'eslint.config.mjs'), '// acme\n');
  });

  test('a commit recorded from another branch of the template is found, and nothing goes backwards', () => {
    const p = pair('branches');
    git(p.template, 'checkout', '-q', '-b', 'dev');
    const ahead = advance(p.template);
    assert.equal(update(p, '--ref', 'dev').code, 0);
    commit(p.repository, 'chore: update');
    assert.equal(JSON.parse(read(p.repository, '.template.json')).commit, ahead);
    // main is behind dev: nothing to take over.
    assert.match(status(p, '--ref', 'main').out, /^Up to date/);
    // dev reaches main as a squash commit, with one more change.
    commit(p.template, 'fix: later', { 'tools/new.mjs': 'later\n' });
    git(p.template, 'checkout', '-q', 'main');
    git(p.template, 'merge', '-q', '--squash', 'dev');
    commit(p.template, 'feat: all of dev');
    const { out } = status(p, '--ref', 'main');
    assert.match(out, /`tools\/new\.mjs`/);
    assert.doesNotMatch(out, /`tools\/check\.mjs`/);
  });

  test('the state a report is about does not change with a release of the template', () => {
    const p = pair('state');
    const state = () => JSON.parse(status(p, '--json').out).state;
    advance(p.template);
    const before = state();
    commit(p.repository, 'chore: take one over', { 'tools/new.mjs': '// new for bpmnlint-plugin-acme\n' });
    const model = read(p.repository, 'extension/model/acmeModel.json');
    commit(p.repository, 'feat!: another namespace', { 'extension/model/acmeModel.json': model.replace('acme-flow', 'acme-flows') });
    commit(p.template, 'chore(main): release 0.3.0', {
      'CHANGELOG.md': '0.3.0\n',
      ...Object.fromEntries(['package.json', 'extension/model/tplExtension.json', 'extension/lint/bpmnlint-plugin-tplx/package.json']
        .map((path) => [path, read(p.template, path).replace('"0.2.0"', '"0.3.0"')]))
    });
    assert.equal(state(), before);
    commit(p.template, 'fix: more', { 'tools/new.mjs': 'more\n' });
    assert.notEqual(state(), before);
  });

  test('--settings reads the repository of the remote, not the one package.json was copied with', { skip: process.platform === 'win32' }, () => {
    const p = pair('settings');
    const bin = join(scratch, 'bin');
    write(bin, { gh: `#!${process.execPath}\nconst [, path] = process.argv.slice(2);\nif (process.env.OFFLINE) { console.error('please run: gh auth login'); process.exit(4); }\nif (path !== 'repos/acme-org/acme') { console.error('HTTP 404 ' + path); process.exit(1); }\nconsole.log('{"default_branch":"main","private":true}');\n` });
    chmodSync(join(bin, 'gh'), 0o755);
    commit(p.repository, 'chore: x', { 'package.json': manifest(ACME.name, { repository: `github:${TEMPLATE_REPOSITORY}` }) });
    const settings = (more = {}) => {
      const r = spawnSync(process.execPath, [join(TOOLS, 'template-status.mjs'), '--root', p.repository, '--template', p.template, '--settings'], {
        env: { ...env, ...more, PATH: `${bin}${delimiter}${process.env.PATH}` }, encoding: 'utf8'
      });
      return r.stdout + r.stderr;
    };
    assert.match(settings(), /^FAIL template:status: --settings: it is unknown which repository/);
    git(p.repository, 'remote', 'add', 'origin', 'git@github.com:acme-org/acme.git');
    assert.match(settings(), /^## Settings of `acme-org\/acme`$/m);
    assert.match(settings({ OFFLINE: '1' }), /^FAIL template:status: --settings: gh cannot ask GitHub: please run: gh auth login/);
  });

  test('--record notes the template\'s commit and nothing else', () => {
    const p = pair('record');
    const head = advance(p.template);
    // What was taken over by hand need not be committed first.
    write(p.repository, { 'tools/mine.mjs': 'by hand\n' });
    const r = update(p, '--record');
    assert.equal(r.code, 0, r.out);
    assert.equal(git(p.repository, 'status', '--porcelain', '--untracked-files=all'), ' M tools/mine.mjs\n?? .template.json');
    assert.deepEqual(JSON.parse(read(p.repository, '.template.json')), { template: `https://github.com/${TEMPLATE_REPOSITORY}`, commit: head });
    commit(p.repository, 'chore: record');
    assert.match(status(p).out, /^Up to date/);
    assert.equal(update(p, '--record', '--start', p.start.slice(0, 10)).code, 0);
    assert.equal(JSON.parse(read(p.repository, '.template.json')).commit, p.start);
    // Back to what is committed: the file counts, not the last commit.
    assert.equal(update(p, '--record').code, 0);
    assert.equal(JSON.parse(read(p.repository, '.template.json')).commit, head);
  });

  test('says what to do when the starting point is unknown', () => {
    const p = pair('unknown');
    const head = advance(p.template);
    const fork = join(scratch, 'fork');
    git(scratch, 'clone', '-q', p.template, fork);
    assert.match(status({ ...p, repository: fork }).out, /^FAIL template:status: this is the template itself, or a fork/);

    const shallow = join(scratch, 'shallow');
    git(scratch, 'clone', '-q', '--depth', '1', `file://${p.repository}`, shallow);
    assert.match(status({ ...p, repository: shallow }).out, /git fetch --unshallow/);

    const other = init('other');
    commit(other, 'Initial commit', { 'README.md': 'something else\n', 'package.json': '{}\n' });
    const r = status({ ...p, repository: other });
    assert.equal(r.code, 1);
    assert.match(r.out, new RegExp(`Pass that commit: --start <sha>, .*--record.* The template's last commit before .* is ${head.slice(0, 7)}`));
    assert.equal(status({ ...p, repository: other }, '--start', p.start).code, 0);
    assert.equal(spawnSync(process.execPath, [join(TOOLS, 'template-status.mjs'), '--rot'], { env }).status, 2);
  });
});

describe('the names', () => {
  test('a longer name is not taken for a shorter one inside it, and a missing name stays', () => {
    const rename = renamer(new Map([['ab', 'xy'], ['js-ab', 'js-ab-cd']]));
    assert.equal(rename('js-ab ab Ab'), 'js-ab-cd xy Ab');
  });

  test('package.json is merged entry by entry, and other fields only on request', () => {
    const sides = {
      base: { name: 'tplx', version: '1.0.0', main: 'a.js', files: ['a'], peers: { x: '1', y: '1' }, scripts: { a: 'a', b: 'b', c: 'c' } },
      theirs: { name: 'tplx', version: '2.0.0', main: 'tplx.js', files: ['a', 'b'], peers: { x: '2', y: '2' }, scripts: { a: 'a2', b: 'b2', c: 'c2' }, overrides: { z: '1' } },
      ours: { name: 'acme', version: '0.3.0', main: 'a.js', files: ['a', 'c'], peers: { x: '1', y: '3' }, scripts: { a: 'a', b: 'own' } },
      rename: (text) => text.replaceAll('tplx', 'acme')
    };
    const some = mergeManifest(sides);
    assert.deepEqual(some.merged, { ...sides.ours, scripts: { a: 'a2', b: 'own' } });
    assert.deepEqual([some.taken, some.left, some.yours], [['scripts: a'], ['scripts: c'], ['main', 'files', 'peers', 'overrides']]);
    const all = mergeManifest({ ...sides, all: true });
    assert.deepEqual(all.merged, { ...sides.ours, main: 'acme.js', peers: { x: '2', y: '3' }, scripts: { a: 'a2', b: 'own' }, overrides: { z: '1' } });
    assert.deepEqual(all.conflicts.map(({ label }) => label), ['files', 'peers: y', 'scripts: b']);
    assert.deepEqual(all.yours, []);
  });

  test('the lines decide what a name has become, where the files that set it no longer do', () => {
    const base = tree({
      ...extension(SAMPLE),
      'docs/a.md': lines('see tpl-ext/1.1 in comments', 'import TplExtModule from "bpmn-js-tpl-ext";', 'the service tplExtPanel', 'the plugin bpmnlint-plugin-tplx here', 'bpmnlint-plugin-tplx and more'),
      'docs/b.md': lines('again tpl-ext/1.1 in comments', 'new TplExtModule()', 'again tplExtPanel')
    });
    const ours = tree({
      ...extension(ACME),
      // A second descriptor, listed first, a second provider and a scoped plugin in the same directory.
      '.bpmnlintrc': json({ moddleExtensions: { audit: './extension/model/audit.json', acme: './extension/model/acmeModel.json' } }),
      'extension/model/audit.json': json({ name: 'Audit', prefix: 'audit', uri: 'https://schemas.acme.org/audit/1.0' }),
      'extension/src/AuditPropertiesProvider.js': '',
      'extension/lint/bpmnlint-plugin-acme/package.json': json({ name: '@acme-org/bpmnlint-plugin-acme' }),
      'docs/a.md': lines('see notes/1.1 in comments', 'import AcmeFlowModule from "bpmn-js-acme";', 'the service acmeFlowPanel', 'the plugin @acme-org/bpmnlint-plugin-acme here', '@acme-org/bpmnlint-plugin-acme and more'),
      'docs/b.md': lines('again notes/1.1 in comments', 'new AcmeFlowModule()', 'again acmeFlowPanel', 'an own line')
    });
    const rename = renamer(ownNames({ base, theirs: base, ours }));
    assert.equal(
      rename('tplx Tplx tpl-ext tplExtension TplExt tplExt bpmnlint-plugin-tplx extension/lint/bpmnlint-plugin-tplx/index.js'),
      'acme Acme notes acmeModel AcmeFlow acmeFlow @acme-org/bpmnlint-plugin-acme extension/lint/bpmnlint-plugin-acme/index.js'
    );
    assert.equal(rename('http://example.com/schema/tpl-ext/1.0'), 'https://schemas.acme.org/acme-flow/1.0');
  });
});

describe('the protection of a repository', () => {
  const sha = 'a'.repeat(40);

  test('names what the files lack', () => {
    const gaps = fileGaps(tree({
      '.github/dependabot.yml': 'updates:\n  - package-ecosystem: npm\n',
      '.github/workflows/a.yml': lines(
        'jobs:', '  a:', '    steps:', '      - uses: actions/checkout@v7', '        with:', '          fetch-depth: 0',
        `      - uses: actions/checkout@${sha} # v7.0.1`, '        with:', '          persist-credentials: false',
        '      - uses: ./.github/actions/own'
      )
    }));
    assert.equal(gaps.length, 6, gaps.join('\n'));
    assert.match(gaps[0], /no `SECURITY\.md`/);
    assert.match(gaps[1], /no `package-lock\.json`/);
    assert.match(gaps[2], /no version updates for github-actions/);
    assert.match(gaps[3], /1 action not pinned to a commit \(`actions\/checkout@v7`\)/);
    assert.match(gaps[4], /1 checkout without `persist-credentials: false`/);
    assert.match(gaps[5], /no top-level `permissions:`/);
  });

  test('reads composite actions, other spellings and permissions per job', () => {
    const gaps = fileGaps(tree({
      'SECURITY.md': '', 'package-lock.json': '',
      '.github/dependabot.yml': lines('updates:', '#  - package-ecosystem: npm', '  - package-ecosystem: "github-actions"'),
      '.github/actions/setup/action.yml': lines('runs:', '  steps:', '    - uses: actions/setup-node@v6'),
      '.github/workflows/a.yml': lines(
        'jobs:', '  a:', '    permissions:', '      contents: read', '    steps:', '      - { uses: actions/cache@v5 }',
        '      # - uses: actions/checkout@v1', '  b:', '    permissions: {}', '    uses: ./.github/workflows/b.yml'
      ),
      '.github/workflows/b.yml': lines('jobs:', '  a:', '    permissions: {}', '  b:', '    runs-on: x')
    }));
    assert.equal(gaps.length, 4, gaps.join('\n'));
    assert.match(gaps[0], /no version updates for npm: .* does not list them/);
    assert.match(gaps[1], /setup\/action\.yml`: 1 action not pinned/);
    assert.match(gaps[2], /a\.yml`: 1 action not pinned to a commit \(`actions\/cache@v5`\)/);
    assert.match(gaps[3], /b\.yml`: no top-level/);
  });

  test('names a second workflow that publishes, and what the release workflow would miss after the tag', () => {
    const release = lines(
      'permissions:', '  contents: read', 'jobs:', '  pack:', '    steps:', `      - uses: actions/setup-node@${sha} # v7`, '        with:',
      '          node-version-file: .nvmrc', '      - run: node tools/check-publish.mjs --pack out', '      # - run: node tools/old.mjs',
      '  publish-npm:', '    steps:', '      - run: npm publish out.tgz'
    );
    const own = lines('on:', '  release:', '    types: [published]', 'permissions:', '  contents: read', 'jobs:', '  publish:', '    steps:', '      - run: npm publish --registry=https://npm.pkg.github.com');
    const complete = {
      'SECURITY.md': '', 'package-lock.json': '', '.github/dependabot.yml': lines('updates:', '  - package-ecosystem: npm', '  - package-ecosystem: github-actions'),
      '.github/workflows/release-please.yml': release, '.nvmrc': '24', 'tools/check-publish.mjs': '',
      'package.json': json({ scripts: { 'publish:check': 'node tools/check-publish.mjs' } })
    };
    assert.deepEqual(fileGaps(tree(complete)), []);
    // Nothing asks for these files where the release workflow is another one.
    assert.deepEqual(fileGaps(tree({ ...complete, '.github/workflows/release-please.yml': lines('permissions: {}', 'jobs:', '  release:', '    steps: []'), '.nvmrc': undefined, 'tools/check-publish.mjs': undefined })).length, 0);
    const { '.nvmrc': _, 'tools/check-publish.mjs': __, ...bare } = complete;
    const gaps = fileGaps(tree({
      ...bare, 'package.json': json({ scripts: {} }), '.github/workflows/publish.yml': own,
      '.github/workflows/docs.yml': lines('permissions: {}', 'jobs:', '  a:', '    steps:', '      # npm publish is not run here', '      - run: npm run docs')
    }));
    assert.equal(gaps.length, 4, gaps.join('\n'));
    assert.match(gaps[0], /^`\.github\/workflows\/publish\.yml`: it publishes a package too; only the publish jobs of `\.github\/workflows\/release-please\.yml` may/);
    assert.match(gaps[1], /^no `\.nvmrc`, which .* reads for its Node\.js version: a release would be tagged and then fail/);
    assert.match(gaps[2], /^no `tools\/check-publish\.mjs`, which .* runs/);
    assert.match(gaps[3], /^no script `publish:check` in `package\.json`/);
  });

  test('finds nothing missing in the workflows of this repository', () => {
    const dir = join(ROOT, '.github/workflows');
    const files = Object.fromEntries(readdirSync(dir).map((name) => [`.github/workflows/${name}`, read(dir, name)]));
    assert.deepEqual(fileGaps(tree(files)).filter((gap) => gap.startsWith('`.github/')), []);
  });

  const good = {
    'repos/o/r': {
      default_branch: 'main', private: false, permissions: { admin: true }, allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false,
      squash_merge_commit_title: 'PR_TITLE', security_and_analysis: { secret_scanning: { status: 'enabled' }, secret_scanning_push_protection: { status: 'enabled' } }
    },
    'repos/o/r/vulnerability-alerts': undefined,
    'repos/o/r/automated-security-fixes': { enabled: true },
    'repos/o/r/private-vulnerability-reporting': { enabled: true },
    'repos/o/r/actions/permissions/workflow': { default_workflow_permissions: 'read', can_approve_pull_request_reviews: true },
    'repos/o/r/rules/branches/main': [
      { type: 'pull_request' }, { type: 'non_fast_forward' },
      { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'validate' }] } }
    ]
  };
  const api = (answers) => (path) => (path in answers ? { ok: true, data: answers[path] } : { ok: false, status: 404 });

  test('names the settings that are off, and those it cannot read', () => {
    assert.deepEqual({ ...settingGaps('o/r', api(good)), publishing: [] }, { gaps: [], unknown: [], publishing: [] });

    const { 'repos/o/r/vulnerability-alerts': _, ...off } = good;
    const bare = settingGaps('o/r', api({
      ...off,
      'repos/o/r': { ...good['repos/o/r'], allow_merge_commit: true, squash_merge_commit_title: 'COMMIT_OR_PR_TITLE', security_and_analysis: {} },
      'repos/o/r/private-vulnerability-reporting': { enabled: false },
      'repos/o/r/rules/branches/main': []
    }));
    assert.equal(bare.gaps.length, 9, bare.gaps.join('\n'));
    assert.deepEqual(bare.unknown, []);

    // Without admin rights, a 404 does not mean "off".
    const reader = settingGaps('o/r', api({ 'repos/o/r': { default_branch: 'main', private: false }, 'repos/o/r/rules/branches/main': good['repos/o/r/rules/branches/main'] }));
    assert.deepEqual(reader.gaps, []);
    assert.equal(reader.unknown.length, 9, reader.unknown.join('\n'));
    // Classic protection is there, but only admins can read what it says.
    const classic = settingGaps('o/r', api({
      'repos/o/r': { default_branch: 'main', private: false }, 'repos/o/r/rules/branches/main': [], 'repos/o/r/branches/main': { protected: true }
    }));
    assert.deepEqual(classic.gaps, []);
    assert.ok(classic.unknown.includes('the rules for `main`'));
    assert.equal(settingGaps('o/r', api({})).unknown.length, 1);
  });

  test('reports the publish variables, their environments and the required check', () => {
    const env = (branches, rules = []) => ({
      deployment_branch_policy: branches ? { protected_branches: false, custom_branch_policies: true } : null, protection_rules: rules
    });
    const policies = (...names) => ({ total_count: names.length, branch_policies: names.map((name) => ({ name, type: 'branch' })) });
    const reviewer = [{ type: 'required_reviewers', reviewers: [{ type: 'User', reviewer: { login: 'a' } }] }];
    const staged = {
      ...good,
      'repos/o/r/actions/variables/NPM_PUBLISH': { name: 'NPM_PUBLISH', value: 'stage' },
      'repos/o/r/actions/variables/GITHUB_PACKAGES_PUBLISH': { name: 'GITHUB_PACKAGES_PUBLISH', value: 'true' },
      'repos/o/r/environments/npm': env(true),
      'repos/o/r/environments/npm/deployment-branch-policies': policies('main'),
      'repos/o/r/environments/github-packages': env(true, reviewer),
      'repos/o/r/environments/github-packages/deployment-branch-policies': policies('main')
    };
    assert.deepEqual(settingGaps('o/r', api(staged)), {
      gaps: [], unknown: [],
      publishing: [
        '`NPM_PUBLISH` is `stage`: `.github/workflows/release-please.yml` stages a release on npmjs.com, where it waits until a person approves it',
        '`GITHUB_PACKAGES_PUBLISH` is `true`: `.github/workflows/release-please.yml` publishes a release to GitHub Packages'
      ]
    });
    // Nothing is published: no environment is needed, and none is asked for.
    assert.deepEqual(settingGaps('o/r', api(good)).publishing, [
      '`NPM_PUBLISH` is not set: `.github/workflows/release-please.yml` does not publish to npmjs.com',
      '`GITHUB_PACKAGES_PUBLISH` is not set: `.github/workflows/release-please.yml` does not publish to GitHub Packages'
    ]);

    const gaps = (change) => settingGaps('o/r', api({ ...staged, ...change })).gaps;
    const { 'repos/o/r/environments/npm': _, ...noEnvironment } = staged;
    assert.deepEqual(settingGaps('o/r', api(noEnvironment)).gaps, ['the environment `npm` does not exist: create it and allow only the branch `main` to deploy']);
    assert.deepEqual(gaps({ 'repos/o/r/environments/npm': env(false) }), ['the environment `npm` can be used from every branch: allow only `main`']);
    assert.deepEqual(gaps({ 'repos/o/r/environments/npm': { deployment_branch_policy: { protected_branches: true, custom_branch_policies: false } } }),
      ['the environment `npm` can be used from every protected branch: allow only `main`']);
    assert.deepEqual(gaps({ 'repos/o/r/environments/npm/deployment-branch-policies': policies('main', 'dev') }),
      ['the environment `npm` can be used from `main`, `dev`: allow only `main`']);
    assert.deepEqual(gaps({ 'repos/o/r/environments/npm/deployment-branch-policies': { branch_policies: [{ name: 'main', type: 'tag' }] } }),
      ['the environment `npm` can be used from `tag main`: allow only `main`']);
    assert.deepEqual(gaps({ 'repos/o/r/environments/github-packages': env(true) }),
      ['the environment `github-packages` has no required reviewer: a release goes to GitHub Packages before anybody approved the staged version on npmjs.com']);
    assert.deepEqual(gaps({ 'repos/o/r/environments/github-packages': env(true), 'repos/o/r/actions/variables/NPM_PUBLISH': { value: 'true' } }),
      ['the environment `github-packages` has no required reviewer: a release goes to GitHub Packages without the approval of a person']);
    assert.deepEqual(gaps({ 'repos/o/r/actions/variables/NPM_PUBLISH': { value: 'yes' } }),
      ['the variable `NPM_PUBLISH` is `yes`, which fails the checks: set it to `false` or `true` or `stage`, or delete it']);
    assert.deepEqual(gaps({ 'repos/o/r/actions/variables/GITHUB_PACKAGES_PUBLISH': { value: 'stage' } }).length, 1);
    // An environment that is there is checked, also before its variable is set.
    assert.deepEqual(settingGaps('o/r', api({ ...good, 'repos/o/r/environments/npm': env(false) })).gaps, ['the environment `npm` can be used from every branch: allow only `main`']);

    const rules = (...contexts) => ({
      'repos/o/r/rules/branches/main': [
        { type: 'pull_request' }, { type: 'non_fast_forward' },
        { type: 'required_status_checks', parameters: { required_status_checks: contexts.map((context) => ({ context })) } }
      ]
    });
    assert.deepEqual(gaps(rules('gate (Node 24)', 'lint')),
      ['`main` does not require the check `validate`, the result of the whole gate, but `gate (Node 24)`, `lint`']);
    assert.deepEqual(gaps(rules('validate', 'lint')), []);

    // Without admin rights a variable that cannot be read is unknown, not unset.
    const { permissions, ...repo } = good['repos/o/r'];
    const { 'repos/o/r/actions/variables/NPM_PUBLISH': hidden, ...rest } = staged;
    const reader = settingGaps('o/r', api({ ...rest, 'repos/o/r': repo }));
    assert.ok(reader.unknown.includes('the variable `NPM_PUBLISH`'), reader.unknown.join('\n'));
    assert.deepEqual(reader.publishing, ['`GITHUB_PACKAGES_PUBLISH` is `true`: `.github/workflows/release-please.yml` publishes a release to GitHub Packages']);
    assert.deepEqual(reader.gaps, []);
  });
});
