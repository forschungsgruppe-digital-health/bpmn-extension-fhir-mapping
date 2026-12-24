// Guard for the Node.js versions (issue #23).
//
// .nvmrc names the Node.js major the repository runs on: every
// actions/setup-node step reads it (`node-version-file: .nvmrc`), except in
// the gate, validate.yml. Two places cannot read the file and name the major
// themselves: the gate, which tests every major of `engines`, and the dev
// container image. This test fails when they drift apart, so a move to
// another Node version that misses one of them stops in `npm run validate`:
//
// - .nvmrc holds a bare major version (`24`);
// - every setup-node step reads .nvmrc, except in validate.yml, where a step
//   may take a value of a one-line matrix (`${{ matrix.node }}`) or name a
//   major itself: the gate jobs are the repository's own
//   (docs/continuous-integration.md#what-a-copy-may-change);
// - `devEngines.runtime` in package.json lists the majors to work with, one
//   caret range each (`^22.12.0 || ^24.0.0`), with `onFail: error`, and the
//   .nvmrc major is one of them;
// - `engines.node`, which is published, is the open floor of that list
//   (`>=22.12`);
// - the setup-node steps of validate.yml together test exactly these majors;
// - the dev container image is javascript-node:<the .nvmrc major>.
//
// The workflows are read line by line, offline, without a YAML parser.
// See docs/continuous-integration.md#nodejs-versions.
//
// Run: npm run test:tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(join(root, file), 'utf8');

const WORKFLOWS = '.github/workflows';
const MATRIX_WORKFLOW = `${WORKFLOWS}/validate.yml`;
const MATRIX_VALUE = /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/;

// The major in .nvmrc ("24", also "v24"), or null for anything else.
function nvmrcMajor(text) {
  const m = /^v?(\d+)$/.exec(text.trim());
  return m ? Number(m[1]) : null;
}

// The majors of a `devEngines` list ("^22.12.0 || ^24.0.0" -> [22, 24]), or
// null for any other form: an open range such as ">=22" would allow a Node.js
// that no check runs on.
function enginesMajors(range) {
  const parts = String(range ?? '').split('||').map((p) => /^\s*\^(\d+)(?:\.\d+){0,2}\s*$/.exec(p)?.[1]);
  return parts.every(Boolean) ? parts.map(Number) : null;
}

const indentOf = (line) => line.length - line.trimStart().length;
const isBlankOrComment = (line) => /^\s*(#.*)?$/.test(line);
const unquote = (value) => value.replace(/^(['"])(.*)\1$/, '$2');

// Every actions/setup-node step in a workflow's text, as
// { line, nodeVersion, nodeVersionFile } (undefined when the key is absent).
function setupNodeSteps(text) {
  const lines = text.split(/\r?\n/);
  const steps = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)(-\s+)?uses\s*:\s*['"]?actions\/setup-node@/.exec(line);
    if (!m) return;
    // Column of the step's keys (`uses`, `with`, `name`, ...).
    const keyCol = m[1].length + (m[2]?.length ?? 0);
    const inStep = (l) => isBlankOrComment(l) || indentOf(l) >= keyCol;
    // The step starts at its list item (`- ...` two columns left of its
    // keys) and ends before the next line that is less indented than them.
    let start = i;
    if (!m[2]) {
      while (start > 0 && inStep(lines[start - 1]) && !/^\s*-\s/.test(lines[start])) start--;
    }
    let end = i + 1;
    while (end < lines.length && inStep(lines[end])) end++;
    const step = { line: i + 1, nodeVersion: undefined, nodeVersionFile: undefined };
    for (const l of lines.slice(start, end)) {
      if (isBlankOrComment(l)) continue;
      const kv = /^\s*(?:-\s+)?(node-version|node-version-file)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(l);
      if (!kv) continue;
      step[kv[1] === 'node-version' ? 'nodeVersion' : 'nodeVersionFile'] = unquote(kv[2]);
    }
    steps.push(step);
  });
  return steps;
}

// The majors of the one-line matrices `<key>: ['22', '24']`, or null if there
// is no such line or a value is not a bare major.
function matrixMajors(text, key = 'node') {
  const found = [...text.matchAll(new RegExp(`^\\s*${key}\\s*:\\s*\\[([^\\]]*)\\]\\s*(?:#.*)?$`, 'gm'))];
  const values = found.flatMap((m) => m[1].split(',').map((v) => unquote(v.trim())).filter(Boolean));
  return values.length > 0 && values.every((v) => /^\d+$/.test(v)) ? [...new Set(values.map(Number))] : null;
}

// The majors the setup-node steps of the gate test: { majors, problems }. A
// step reads .nvmrc, takes a value of a matrix, or names a major.
function gateMajors(text, nvmrcMajor) {
  const majors = new Set();
  const problems = [];
  for (const step of setupNodeSteps(text)) {
    const key = MATRIX_VALUE.exec(step.nodeVersion ?? '')?.[1];
    if (step.nodeVersion === undefined && step.nodeVersionFile === '.nvmrc') majors.add(nvmrcMajor);
    else if (step.nodeVersionFile !== undefined) problems.push(`line ${step.line}: node-version-file: ${step.nodeVersionFile} next to node-version, or another file than .nvmrc`);
    else if (key) {
      const values = matrixMajors(text, key);
      if (values) values.forEach((major) => majors.add(major));
      else problems.push(`line ${step.line}: write the matrix on one line with bare majors, \`${key}: ['22', '24']\``);
    } else if (/^\d+$/.test(step.nodeVersion ?? '')) majors.add(Number(step.nodeVersion));
    else problems.push(`line ${step.line}: node-version: ${step.nodeVersion ?? '(none)'} is neither a bare major nor a value of a matrix`);
  }
  return { majors: [...majors].sort((a, b) => a - b), problems };
}

// The Node major of a devcontainers javascript-node (or typescript-node)
// image ("mcr.microsoft.com/devcontainers/javascript-node:24-bookworm" -> 24).
function imageMajor(image) {
  const m = /^mcr\.microsoft\.com\/devcontainers\/(?:java|type)script-node:(\d+)(?:-[\w.-]+)?$/.exec(image ?? '');
  return m ? Number(m[1]) : null;
}

// Without the file, the first test says so and the others compare with null.
const nvmrcText = existsSync(join(root, '.nvmrc')) ? read('.nvmrc') : null;
const nvmrc = nvmrcMajor(nvmrcText ?? '');
const manifest = JSON.parse(read('package.json'));
const runtime = manifest.devEngines?.runtime;
const supported = enginesMajors(runtime?.version);
const workflows = readdirSync(join(root, WORKFLOWS))
  .filter((f) => /\.ya?ml$/.test(f))
  .sort()
  .map((f) => `${WORKFLOWS}/${f}`);

test('.nvmrc holds a bare Node.js major version', () => {
  assert.notEqual(nvmrcText, null, 'there is no .nvmrc: the dev container, pages.yml and the pack and publish jobs of the release read the Node.js major from it');
  assert.ok(nvmrc, `.nvmrc must hold a major version such as 24, found "${nvmrcText.trim()}"`);
});

test('package.json devEngines lists the majors to work with, .nvmrc among them', () => {
  assert.ok(supported, 'devEngines.runtime.version in package.json must list one caret range per major, e.g. "^22.12.0 || ^24.0.0"');
  assert.deepEqual([runtime.name, runtime.onFail], ['node', 'error'], 'devEngines.runtime must be { name: "node", onFail: "error" }: npm then stops on another Node.js');
  assert.ok(!nvmrc || supported.includes(nvmrc), `.nvmrc (${nvmrc}) is not in devEngines (${supported.join(', ')})`);
});

test('package.json engines.node is the open floor of devEngines', () => {
  const floor = /^>=(\d+(?:\.\d+){0,2})$/.exec(manifest.engines?.node ?? '')?.[1];
  assert.ok(floor, 'engines.node must read ">=<version>", e.g. ">=22.12": it is published, and a list would warn applications on a newer Node.js');
  const lowest = runtime.version.split('||')[0].trim().slice(1);
  assert.ok(`${lowest}.`.startsWith(`${floor}.`), `engines.node (>=${floor}) and the first range of devEngines (^${lowest}) must start at the same version`);
});

// Changed in this repository; the template requires engine-strict=true here. A
// dependency of the demo declares Node.js >=24, so with the flag `npm ci` stops
// on Node.js 22, which the gate tests. devEngines (above) binds the version.
test('.npmrc installs as CI does, and does not stop on the engines of a dependency', () => {
  const npmrc = read('.npmrc').split('\n').filter((line) => !line.startsWith('#'));
  assert.ok(npmrc.includes('legacy-peer-deps=true'), '.npmrc must set legacy-peer-deps=true, as the workflows do');
  assert.ok(!npmrc.some((line) => /^engine-strict\s*=\s*true/.test(line)), '.npmrc must not set engine-strict=true while Node.js 22 is tested');
});

test('every setup-node step reads .nvmrc, except in the gate, validate.yml', () => {
  const problems = [];
  let count = 0;
  for (const file of workflows) {
    for (const step of setupNodeSteps(read(file))) {
      count++;
      if (file === MATRIX_WORKFLOW || (step.nodeVersion === undefined && step.nodeVersionFile === '.nvmrc')) continue;
      problems.push(
        `${file}:${step.line}: node-version: ${step.nodeVersion ?? '(none)'}, node-version-file: ${step.nodeVersionFile ?? '(none)'}`
      );
    }
  }
  assert.ok(count > 0, `no actions/setup-node step found under ${WORKFLOWS}/; is the pattern in this test still right?`);
  assert.deepEqual(problems, [], 'use `node-version-file: .nvmrc`');
});

test('the gate in validate.yml tests exactly the majors of devEngines', () => {
  const { majors, problems } = gateMajors(read(MATRIX_WORKFLOW), nvmrc);
  assert.deepEqual(problems, [], MATRIX_WORKFLOW);
  assert.ok(majors.includes(nvmrc), `${MATRIX_WORKFLOW}: its jobs (Node ${majors.join(', ')}) do not test the .nvmrc major ${nvmrc}`);
  assert.deepEqual(majors, [...supported].sort((a, b) => a - b), `${MATRIX_WORKFLOW}: its jobs and devEngines in package.json must name the same majors`);
});

test('the dev container image uses the .nvmrc major', () => {
  const image = /^\s*"image"\s*:\s*"([^"]*)"/m.exec(read('.devcontainer/devcontainer.json'))?.[1];
  const major = imageMajor(image);
  assert.ok(major, `.devcontainer/devcontainer.json: expected "image": "mcr.microsoft.com/devcontainers/javascript-node:<major>", found ${image ?? 'no image'}`);
  assert.equal(major, nvmrc, `.devcontainer/devcontainer.json: the image's Node major (${major}) differs from .nvmrc (${nvmrc})`);
});

test('the readers accept the documented forms and reject others', () => {
  assert.equal(nvmrcMajor('24\n'), 24);
  assert.equal(nvmrcMajor('v24'), 24);
  assert.equal(nvmrcMajor('24.11.0'), null);
  assert.equal(nvmrcMajor('lts/*'), null);

  assert.deepEqual(enginesMajors('^22.12.0 || ^24.0.0'), [22, 24]);
  assert.deepEqual(enginesMajors('^24'), [24]);
  assert.equal(enginesMajors('>=22.12'), null);
  assert.equal(enginesMajors('^22.12 || >=24'), null);
  assert.equal(enginesMajors(undefined), null);

  assert.deepEqual(matrixMajors("        node: ['22', '24']\n"), [22, 24]);
  assert.deepEqual(matrixMajors('        node: [22, "24"]  # comment\n'), [22, 24]);
  assert.equal(matrixMajors('        node:\n          - 22\n'), null);
  assert.equal(matrixMajors("        node: ['22.x']\n"), null);
  assert.deepEqual(matrixMajors("        node: ['22']\n        node: ['24', '22']\n"), [22, 24]);
  assert.deepEqual(matrixMajors('        node-version: [22, 24]\n', 'node-version'), [22, 24]);
  assert.equal(matrixMajors('        node-version: [22, 24]\n'), null);

  // A gate of several jobs: a matrix under another name, a major by itself, .nvmrc.
  const sha = '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';
  const setup = (...keys) => [`      - uses: actions/setup-node@${sha} # v7.2.0`, '        with:', ...keys.map((key) => `          ${key}`)];
  const jobs = (...steps) => ['jobs:', '  a:', '    strategy:', '      matrix:', '        node-version: [22]', '    steps:', ...steps.flat()].join('\n');
  assert.deepEqual(gateMajors(jobs(setup('node-version: ${{ matrix.node-version }}'), setup("node-version: '24'"), setup('node-version-file: .nvmrc')), 26),
    { majors: [22, 24, 26], problems: [] });
  for (const [keys, message] of [
    [['node-version: ${{ matrix.node }}'], /line 7: write the matrix on one line with bare majors, `node: /],
    [['node-version: lts/*'], /line 7: node-version: lts\/\* is neither a bare major nor a value of a matrix/],
    [['node-version: 24.1.0'], /neither a bare major/],
    [[], /node-version: \(none\)/],
    [["node-version: '24'", 'node-version-file: .nvmrc'], /node-version-file: \.nvmrc next to node-version/],
    [['node-version-file: package.json'], /another file than \.nvmrc/]
  ]) {
    const { problems } = gateMajors(jobs(setup(...keys)), 24);
    assert.equal(problems.length, 1, JSON.stringify(keys));
    assert.match(problems[0], message);
  }

  assert.equal(imageMajor('mcr.microsoft.com/devcontainers/javascript-node:24'), 24);
  assert.equal(imageMajor('mcr.microsoft.com/devcontainers/typescript-node:26-trixie'), 26);
  assert.equal(imageMajor('mcr.microsoft.com/devcontainers/javascript-node:latest'), null);
  assert.equal(imageMajor(undefined), null);
});

test('setupNodeSteps reads the keys of each step, wherever `uses` sits', () => {
  const sha = '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce';
  const text = [
    'jobs:',
    '  a:',
    '    steps:',
    `      - uses: actions/setup-node@${sha} # v7.2.0`,
    '        with:',
    '          # a comment',
    '          node-version-file: .nvmrc',
    '      - name: second',
    '        with:',
    "          node-version: '22'",
    `        uses: actions/setup-node@${sha} # v7.2.0`,
    '      - run: echo node-version: 99',
    '  b:',
    '    steps:',
    `      - uses: "actions/setup-node@${sha}"`,
    '        with:',
    '          node-version: ${{ matrix.node }}  # from the matrix',
    '          node-version-file: ".nvmrc"',
  ].join('\n');
  assert.deepEqual(setupNodeSteps(text), [
    { line: 4, nodeVersion: undefined, nodeVersionFile: '.nvmrc' },
    { line: 11, nodeVersion: '22', nodeVersionFile: undefined },
    { line: 15, nodeVersion: '${{ matrix.node }}', nodeVersionFile: '.nvmrc' },
  ]);
});
