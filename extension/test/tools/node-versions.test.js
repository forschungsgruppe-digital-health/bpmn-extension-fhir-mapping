// Guard for the Node.js versions to work on this repository with.
//
// `devEngines` in the root package.json lists them, one caret range per major
// (`^22.12.0 || ^24.0.0`), with `onFail: error`: npm then stops on any other
// Node.js. CI has to test exactly these majors, in the `node-version` matrix
// of validate.yml. `engines.node` stays an open floor (`>=22`), so that a
// newer Node.js is not rejected by a rule that outlives this list.
//
// The workflow is read as text, offline, without a YAML parser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const read = file => readFileSync(join(repoRoot, file), 'utf8');

/** The majors of a `devEngines` list, or null for any other form, such as an open range. */
function devEnginesMajors(range) {
  const parts = String(range ?? '').split('||').map(part => /^\s*\^(\d+)(?:\.\d+){0,2}\s*$/.exec(part)?.[1]);
  return parts.every(Boolean) ? parts.map(Number) : null;
}

/** The majors of the one-line `node-version: [22, 24]` matrix, or null. */
function matrixMajors(workflow) {
  const found = [ ...workflow.matchAll(/^\s*node-version\s*:\s*\[([^\]]*)\]\s*(?:#.*)?$/gm) ];
  if (found.length !== 1) return null;
  const values = found[0][1].split(',').map(value => value.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean);
  return values.length > 0 && values.every(value => /^\d+$/.test(value)) ? values.map(Number) : null;
}

/** The majors of the one sentence "tested with Node.js 22 and 24" (or "22, 24 and 26") of a page, or null. */
function statedMajors(text) {
  const found = [ ...text.matchAll(/tested with Node\.js ((?:\d+, )*\d+(?: and \d+)?)/g) ];
  return found.length === 1 ? found[0][1].split(/, | and /).map(Number) : null;
}

describe('Node.js versions', () => {
  const manifest = JSON.parse(read('package.json'));
  const runtime = manifest.devEngines?.runtime;
  const supported = devEnginesMajors(runtime?.version);

  it('devEngines lists one caret range per major and makes npm stop on another Node.js', () => {
    expect(supported, 'devEngines.runtime.version, e.g. "^22.12.0 || ^24.0.0"').not.toBeNull();
    expect([ runtime.name, runtime.onFail ]).toEqual([ 'node', 'error' ]);
  });

  it('the matrix in validate.yml tests exactly the majors of devEngines', () => {
    const majors = matrixMajors(read('.github/workflows/validate.yml'));
    expect(majors, 'one line of the form "node-version: [22, 24]"').not.toBeNull();
    expect([ ...majors ].sort()).toEqual([ ...supported ].sort());
  });

  it('engines.node is the open floor of devEngines', () => {
    const floor = /^>=(\d+(?:\.\d+){0,2})$/.exec(manifest.engines?.node ?? '')?.[1];
    expect(floor, 'engines.node, e.g. ">=22"').toBeTruthy();
    const lowest = runtime.version.split('||')[0].trim().slice(1);
    expect(`${lowest}.`.startsWith(`${floor}.`), `engines.node (>=${floor}) and the first range of devEngines (^${lowest})`).toBe(true);
  });

  // The template's test asks for engine-strict; this repository needs the other line as well.
  it('.npmrc installs the same tree as the workflows, which pass --legacy-peer-deps', () => {
    expect(read('.npmrc').split('\n')).toContain('legacy-peer-deps=true');
  });

  // The statement of supported environments (NFR-07) names the same majors.
  it.each([
    'docs-site/src/content/docs/supported-environments.md',
    'extension/README.md'
  ])('%s names exactly the majors of devEngines as tested', (file) => {
    const majors = statedMajors(read(file));
    expect(majors, 'a sentence of the form "tested with Node.js 22 and 24"').not.toBeNull();
    expect([ ...majors ].sort()).toEqual([ ...supported ].sort());
  });

  it('the readers accept the documented forms and reject others', () => {
    expect(devEnginesMajors('^22.0.0 || ^24.0.0')).toEqual([ 22, 24 ]);
    expect(devEnginesMajors('^24')).toEqual([ 24 ]);
    expect(devEnginesMajors('>=22')).toBeNull();
    expect(devEnginesMajors('^22.0.0 || >=24')).toBeNull();
    expect(devEnginesMajors(undefined)).toBeNull();

    expect(matrixMajors('        node-version: [22, 24]\n')).toEqual([ 22, 24 ]);
    expect(matrixMajors('        node-version: [\'22\', "24"]  # comment\n')).toEqual([ 22, 24 ]);
    expect(matrixMajors('        node-version:\n          - 22\n')).toBeNull();
    expect(matrixMajors('        node-version: [22.x]\n')).toBeNull();
    expect(matrixMajors('        node-version: [22]\n        node-version: [24]\n')).toBeNull();
    expect(matrixMajors('          node-version: 22\n')).toBeNull();

    expect(statedMajors('It is tested with Node.js 22 and 24 in CI.')).toEqual([ 22, 24 ]);
    expect(statedMajors('tested with Node.js 22, 24 and 26')).toEqual([ 22, 24, 26 ]);
    expect(statedMajors('tested with Node.js 24')).toEqual([ 24 ]);
    expect(statedMajors('needs Node.js 22')).toBeNull();
    expect(statedMajors('tested with Node.js 22. Also tested with Node.js 24.')).toBeNull();
  });
});
