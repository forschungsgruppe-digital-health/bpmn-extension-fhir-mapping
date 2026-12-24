// Guard for the names GitHub reserves.
//
// GitHub refuses a repository variable or secret whose name starts with
// GITHUB_ ("the variable name cannot use the GITHUB_ prefix", HTTP 422), and it
// ignores an environment variable a workflow sets under one of its own names.
// A switch with such a name can be written into a workflow and its documents,
// but never be turned on. So
//   - every GITHUB_... name in a tracked text file must be one that GitHub
//     itself sets (its default environment variables and GITHUB_TOKEN);
//   - a workflow may read no `vars.GITHUB_...`, no `secrets.GITHUB_...` other
//     than `secrets.GITHUB_TOKEN`, and may set no environment variable that
//     starts with GITHUB_, except GITHUB_TOKEN from `secrets.GITHUB_TOKEN`,
//     which some actions ask for;
//   - the variables, secrets and environments an owner creates have names
//     GitHub accepts.
//
// The prefix alone, as in a sentence about this rule, is no name.
// CHANGELOG.md is history and keeps the names it had. This file spells the
// names it refuses in parts, as the placeholders are spelled elsewhere.
//
// The rules: "Naming conventions for configuration variables" and "Naming your
// secrets" in the GitHub Actions reference (alphanumeric characters and
// underscores, no GITHUB_ prefix, no digit first), and "Creating an
// environment" (at most 255 characters).
//
// Run: npm run test:tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SELF = 'tools/test/reserved-names.test.mjs';
const PREFIX = ['GITHUB', ''].join('_');

// What GitHub sets itself: the default environment variables of a run, and
// the token of the workflow.
const OWN = new Set(['ACTION', 'ACTION_PATH', 'ACTION_REPOSITORY', 'ACTIONS', 'ACTOR', 'ACTOR_ID', 'API_URL',
  'BASE_REF', 'ENV', 'EVENT_NAME', 'EVENT_PATH', 'GRAPHQL_URL', 'HEAD_REF', 'JOB', 'OUTPUT', 'PATH', 'REF',
  'REF_NAME', 'REF_PROTECTED', 'REF_TYPE', 'REPOSITORY', 'REPOSITORY_ID', 'REPOSITORY_OWNER',
  'REPOSITORY_OWNER_ID', 'RETENTION_DAYS', 'RUN_ATTEMPT', 'RUN_ID', 'RUN_NUMBER', 'SERVER_URL', 'SHA', 'STATE',
  'STEP_SUMMARY', 'TOKEN', 'TRIGGERING_ACTOR', 'WORKFLOW', 'WORKFLOW_REF', 'WORKFLOW_SHA', 'WORKSPACE'
].map((name) => PREFIX + name));

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'coverage']);

// The tracked files, links left out; without git (a tarball of the repository), every file.
function files() {
  const git = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  let list;
  if (git.status === 0 && git.stdout) {
    list = git.stdout.split('\0').filter(Boolean);
  } else {
    list = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) walk(path);
        } else if (entry.isFile()) {
          list.push(relative(ROOT, path).split(sep).join('/'));
        }
      }
    };
    walk(ROOT);
  }
  return list.filter((file) => file !== 'CHANGELOG.md' && file !== 'package-lock.json' && file !== SELF &&
    existsSync(join(ROOT, file)) && lstatSync(join(ROOT, file)).isFile());
}

// The text of a file, or undefined for a binary one.
function textOf(file) {
  const raw = readFileSync(join(ROOT, file));
  return raw.includes(0) ? undefined : raw.toString('utf8');
}

/** The names with the reserved prefix that GitHub does not set itself: [{ line, name }]. */
function reservedNames(text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    for (const [name] of line.matchAll(new RegExp(`(?<![A-Za-z0-9_])${PREFIX}[A-Za-z0-9_]+`, 'gi'))) {
      if (!OWN.has(name)) found.push({ line: i + 1, name });
    }
  });
  return found;
}

/** What a workflow reads or sets under a reserved name: [{ line, problem }]. */
function workflowProblems(text) {
  const found = [];
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/^\s*#.*$/, '');
    for (const [, context, name] of line.matchAll(/\b(vars|secrets)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)/g)) {
      if (!name.toUpperCase().startsWith(PREFIX)) continue;
      if (context === 'secrets' && name === `${PREFIX}TOKEN`) continue;
      found.push({ line: i + 1, problem: `reads ${context}.${name}, a name GitHub refuses` });
    }
    for (const [, context, name] of line.matchAll(/\b(vars|secrets)\s*\[\s*['"]([^'"]+)['"]\s*\]/g)) {
      if (!name.toUpperCase().startsWith(PREFIX)) continue;
      if (context === 'secrets' && name === `${PREFIX}TOKEN`) continue;
      found.push({ line: i + 1, problem: `reads ${context}['${name}'], a name GitHub refuses` });
    }
    // A key of a mapping: an environment variable, an input or a secret that is set here.
    const key = /^\s*(?:-\s+)?['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?\s*:(?:\s+(.*))?$/.exec(line);
    if (key && key[1].toUpperCase().startsWith(PREFIX)) {
      const token = key[1] === `${PREFIX}TOKEN` &&
        new RegExp(`^\\$\\{\\{\\s*secrets\\.${PREFIX}TOKEN\\s*\\}\\}$`).test((key[2] ?? '').trim());
      if (!token) found.push({ line: i + 1, problem: `sets ${key[1]}, a name GitHub reserves` });
    }
  });
  return found;
}

/** Why GitHub refuses a name for a variable or secret, or undefined. */
function refusedName(name) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) return 'only letters, digits and underscores are allowed';
  if (/^[0-9]/.test(name)) return 'it must not start with a digit';
  if (name.toUpperCase().startsWith(PREFIX)) return `it must not start with ${PREFIX}`;
  return undefined;
}

const workflowDir = join(ROOT, '.github', 'workflows');
const workflows = readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f)).sort();

test('the guard finds the names GitHub refuses, and leaves its own', () => {
  const bad = `${PREFIX}PACKAGES_PUBLISH`;
  assert.deepEqual(reservedNames(`Set \`${bad}\` to \`true\`.\nuse $${PREFIX}OUTPUT and ${PREFIX}TOKEN`),
    [{ line: 1, name: bad }]);
  assert.deepEqual(reservedNames(`const ${PREFIX}DIR = 1;`).map((f) => f.name), [`${PREFIX}DIR`]);
  assert.deepEqual(reservedNames(`never start a name with \`${PREFIX}\` (${PREFIX}*)`), [], 'the prefix alone is no name');
  assert.deepEqual(reservedNames(`MY_${PREFIX}THING, HAS_${PREFIX}TOKEN`), [], 'a name that only contains the prefix');
  assert.deepEqual(reservedNames(`${PREFIX.toLowerCase()}packages_publish`).length, 1, 'names are case insensitive');

  const problems = (text) => workflowProblems(text).map((p) => p.problem);
  assert.deepEqual(problems(`    if: \${{ vars.${bad} == 'true' }}`), [`reads vars.${bad}, a name GitHub refuses`]);
  assert.deepEqual(problems(`    if: \${{ vars['${bad}'] == 'true' }}`), [`reads vars['${bad}'], a name GitHub refuses`]);
  assert.deepEqual(problems(`          X: \${{ secrets.${PREFIX}PACKAGES_TOKEN }}`),
    [`reads secrets.${PREFIX}PACKAGES_TOKEN, a name GitHub refuses`]);
  assert.deepEqual(problems(`          ${bad}: \${{ vars.GH_PACKAGES_PUBLISH }}`), [`sets ${bad}, a name GitHub reserves`]);
  assert.deepEqual(problems(`          ${PREFIX}REPOSITORY: o/r`), [`sets ${PREFIX}REPOSITORY, a name GitHub reserves`]);
  assert.deepEqual(problems(`          ${PREFIX}TOKEN: \${{ secrets.NPM_TOKEN }}`), [`sets ${PREFIX}TOKEN, a name GitHub reserves`]);
  assert.deepEqual(problems([
    `          ${PREFIX}TOKEN: \${{ secrets.${PREFIX}TOKEN }}`,
    `          GH_TOKEN: \${{ secrets.${PREFIX}TOKEN }}`,
    `          echo "pr=$pr" >> "$${PREFIX}OUTPUT"`,
    `          const { ${PREFIX}SHA: sha } = process.env;`,
    `          # vars.${bad} is only named in this comment`
  ].join('\n')), []);

  assert.equal(refusedName('GH_PACKAGES_PUBLISH'), undefined);
  assert.match(refusedName(bad), /must not start with/);
  assert.match(refusedName(bad.toLowerCase()), /must not start with/);
  assert.match(refusedName('2FA_TOKEN'), /digit/);
  assert.match(refusedName('NPM-TOKEN'), /only letters/);
});

test('no file names a variable or secret that starts with the prefix GitHub reserves', () => {
  const list = files();
  assert.ok(list.length > 20, `only ${list.length} files were read`);
  for (const must of ['AGENTS.md', 'docs/publishing.md', 'tools/check-publish.mjs', 'tools/lib/repository-baseline.mjs',
    '.github/workflows/release-please.yml', 'skills/bpmn-naming-publishing/SKILL.md']) {
    assert.ok(list.includes(must), `${must} was not read`);
  }
  const found = list.flatMap((file) => reservedNames(textOf(file) ?? '')
    .map(({ line, name }) => `${file}:${line}: ${name}`));
  assert.deepEqual(found, [], 'GitHub refuses a variable or secret with this prefix, and sets no such name itself; ' +
    'choose another name (GH_... for example)');
});

test('no workflow reads or sets a name GitHub reserves', () => {
  assert.ok(workflows.length > 0, 'no workflow was read');
  const found = workflows.flatMap((file) => workflowProblems(readFileSync(join(workflowDir, file), 'utf8'))
    .map(({ line, problem }) => `.github/workflows/${file}:${line}: ${problem}`));
  assert.deepEqual(found, []);
});

test('GitHub accepts the names of the variables, secrets and environments the workflows use', () => {
  const names = { vars: new Set(), secrets: new Set(), environments: new Set() };
  for (const file of workflows) {
    const text = readFileSync(join(workflowDir, file), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    for (const [, context, name] of text.matchAll(/\b(vars|secrets)\.([A-Za-z_][A-Za-z0-9_]*)/g)) names[context].add(name);
    for (const [, name] of text.matchAll(/^ {4}environment:\s*(\S+)\s*$/gm)) names.environments.add(name);
    for (const [, name] of text.matchAll(/^ {4}environment:\s*\n {6}name:\s*(\S+)\s*$/gm)) names.environments.add(name);
  }
  // GitHub makes this one itself.
  names.secrets.delete(`${PREFIX}TOKEN`);
  for (const context of ['vars', 'secrets']) {
    for (const name of names[context]) assert.equal(refusedName(name), undefined, `${context}.${name}: ${refusedName(name)}`);
  }
  for (const name of names.environments) {
    if (name.includes('${{')) continue;
    assert.ok(name.length <= 255 && !/[\s'"]/.test(name), `the environment ${name} has a name GitHub may refuse`);
  }
  // The template's own names: a rename must keep this test in step.
  for (const name of ['NPM_PUBLISH', 'GH_PACKAGES_PUBLISH']) assert.ok(names.vars.has(name), `no workflow reads vars.${name}`);
  for (const name of ['NPM_TOKEN', 'RELEASE_PLEASE_TOKEN']) assert.ok(names.secrets.has(name), `no workflow reads secrets.${name}`);
  for (const name of ['npm', 'github-packages']) assert.ok(names.environments.has(name), `no job runs in the environment ${name}`);
});
