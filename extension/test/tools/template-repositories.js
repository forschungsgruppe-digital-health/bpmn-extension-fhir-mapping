// Sample repositories for the tests of the template commands
// (template-status.test.js, template-update.test.js, template-issue.test.js).
//
// Each case builds a small template with its own history and a repository made
// from an earlier commit of it, the way GitHub does it: one first commit with
// the same files. The names in them are the tests' own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, vi } from 'vitest';
import { FILES, namesOf, renamer } from '../../../tools/lib/template-changes.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const TOOLS = join(ROOT, 'tools');
// Never the contributor's repository or configuration.
export const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_NOSYSTEM: '1'
};

export let scratch;
let temporary;
/** Gives the cases of a test file a scratch directory. Call it once per file. */
export function useScratch() {
  // The cases start many git processes.
  vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
  beforeAll(createScratch);
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));
}
function createScratch() {
  scratch = mkdtempSync(join(tmpdir(), 'template-changes-'));
  // Settings of a contributor that change what git prints, allows or stages.
  env.GIT_CONFIG_GLOBAL = join(scratch, 'gitconfig');
  writeFileSync(env.GIT_CONFIG_GLOBAL, [
    '[safe]', 'bareRepository = explicit', '[log]', 'showSignature = true', '[status]', 'showUntrackedFiles = no',
    '[rerere]', 'enabled = true', 'autoupdate = true', ''
  ].join('\n'));
  // The tools' own temporary directory: they must leave nothing behind in it.
  temporary = join(scratch, 'tmp');
  mkdirSync(temporary);
}

export function git(dir, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trimEnd();
}
export function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    const file = join(dir, path);
    if (content === null) rmSync(file, { recursive: true });
    else {
      mkdirSync(dirname(file), { recursive: true });
      if (typeof content === 'string') writeFileSync(file, content);
      else symlinkSync(content.link, file);
    }
  }
}
export function commit(dir, message, files = {}) {
  write(dir, files);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}
export const init = (name) => {
  const dir = join(scratch, name);
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  return dir;
};
export const read = (dir, path) => readFileSync(join(dir, path), 'utf8');
export const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
export const lines = (...items) => `${items.join('\n')}\n`;

export const manifest = (name, extra = {}) => json({
  name, version: '0.1.0', scripts: { lint: `lint ${name}`, old: 'old', test: 'test' }, devDependencies: { moddle: '^1.0.0' }, ...extra
});
// The files of the sample extension that carry its names.
export const extension = ({ name, prefix, file, title, Identifier, uri }) => ({
  '.bpmnlintrc': json({ moddleExtensions: { other: 'other-moddle/other.json', [prefix]: `./extension/model/${file}.json` } }),
  [`extension/model/${file}.json`]: json({ version: '0.1.0', name: title, prefix, uri }),
  [`extension/lint/bpmnlint-plugin-${prefix}/package.json`]: json({ name: `bpmnlint-plugin-${prefix}`, version: '0.1.0' }),
  [`extension/src/${Identifier}PropertiesProvider.js`]: `export function ${Identifier}PropertiesProvider() {}\n`,
  'package.json': manifest(name)
});
export const SAMPLE = { name: 'bpmn-js-tpl-ext', prefix: 'tplx', file: 'tplExtension', title: 'TplExtension', Identifier: 'TplExt', uri: 'http://example.com/schema/tpl-ext/1.0' };
export const ACME = { name: 'bpmn-js-acme', prefix: 'acme', file: 'acmeModel', title: 'AcmeModel', Identifier: 'AcmeFlow', uri: 'https://schemas.acme.org/acme-flow/1.0' };
export const KEPT = FILES.notRenamed[0];

/** A template, and a repository made from it and renamed. */
export function pair(name) {
  // Built once and copied: it takes many git processes.
  original ??= build();
  const [template, repository] = ['template', 'repository'].map((part) => join(scratch, `${name}-${part}`));
  cpSync(original.template, template, { recursive: true, verbatimSymlinks: true });
  cpSync(original.repository, repository, { recursive: true, verbatimSymlinks: true });
  return { template, repository, start: original.start };
}
let original;
function build() {
  const template = init('template');
  const start = commit(template, 'chore: scaffold', {
    ...extension(SAMPLE),
    'README.md': '# Template\n',
    'tools/check.mjs': lines('// checks tplx', 'const a = 1;', '', '', '', 'const z = 26;'),
    'tools/both.mjs': lines('one', 'two', 'three'),
    'tools/mine.mjs': 'template\n',
    'tools/gone.mjs': 'removed by the template\n',
    'tools/run.sh': 'echo 1\n',
    'demo/old.js': 'old\n',
    [KEPT]: 'the placeholder is tplx\n'
  });
  const repository = init('repository');
  const files = Object.fromEntries(git(template, 'ls-files').split('\n').map((path) => [path, read(template, path)]));
  commit(repository, 'Initial commit', files);
  const [from, to] = [extension(SAMPLE), extension(ACME)].map((f) => namesOf(tree(f)));
  const rename = renamer(new Map(Object.entries(from).map(([key, name]) => [name, to[key]])));
  commit(repository, 'chore: make the template our own', {
    ...Object.fromEntries(Object.keys(files).filter((path) => path.startsWith('extension/')).map((path) => [path, null])),
    ...extension(ACME),
    'tools/check.mjs': rename(files['tools/check.mjs']),
    'README.md': '# Acme\n'
  });
  return { template, repository, start };
}
/** The changes the template makes after the repository was created. */
export function advance(template) {
  chmodSync(join(template, 'tools/run.sh'), 0o755);
  return commit(template, 'fix: better checks, thanks @someone (#7)', {
    'README.md': '# Template, new\n',
    'tools/check.mjs': lines('// checks tplx', 'const a = 2; // TplExt, tplExt, TPLX, bpmn-js-tpl-ext, tpl-ext/1.1', '', '', '', 'const z = 26;'),
    'tools/both.mjs': lines('one', 'two, by the template', 'three'),
    'tools/new.mjs': '// new for bpmnlint-plugin-tplx\n',
    'tools/gone.mjs': null,
    'demo/old.js': 'new\n',
    '.claude/skills/x': { link: '../../skills/x' },
    'skills/x/SKILL.md': 'tplx\n',
    [KEPT]: 'the placeholder is still tplx\n',
    'package.json': manifest(SAMPLE.name, {
      version: '0.2.0', scripts: { lint: `lint2 ${SAMPLE.name}`, test: 'test2', added: 'added' }, devDependencies: { moddle: '^2.0.0' }, overrides: { tar: '^7.0.0' }
    }),
    'extension/model/tplExtension.json': json({ version: '0.2.0', name: SAMPLE.title, prefix: SAMPLE.prefix, uri: SAMPLE.uri, types: [] }),
    'extension/src/more.js': '// TplExt\n',
    'extension/lint/bpmnlint-plugin-tplx/package.json': json({ name: 'bpmnlint-plugin-tplx', version: '0.2.0' })
  });
}
/** Files as snapshot() returns them. */
export const tree = (files) => ({
  files: new Map(Object.keys(files).map((path) => [path, { mode: '100644', id: '' }])),
  text: (path) => files[path] ?? null,
  json: (path) => { try { return JSON.parse(files[path]); } catch { return null; } }
});

function run(tool, { template, repository }, ...args) {
  const r = spawnSync(process.execPath, [join(TOOLS, tool), '--root', repository, '--template', template, ...args], {
    env: { ...env, TMPDIR: temporary, TEMP: temporary, TMP: temporary }, encoding: 'utf8'
  });
  if (r.error) throw r.error;
  assert.deepEqual(readdirSync(temporary), [], 'left in the temporary directory');
  return { code: r.status, out: r.stdout + r.stderr };
}
export const status = (p, ...args) => run('template-status.mjs', p, ...args);
export const update = (p, ...args) => run('template-update.mjs', p, ...args);
