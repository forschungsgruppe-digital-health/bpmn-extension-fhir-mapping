// Guard for the GitHub Actions pins.
//
// A tag such as `actions/checkout@v7` can be moved to other code at any time,
// and the next run executes that code with the job's token. Every action and
// remote reusable workflow under .github/ is therefore referenced by a full
// commit SHA with its release in a comment
// (`uses: actions/checkout@<sha> # v7.0.1`). Dependabot updates both.
//
// Only the form is checked, offline. How to look up the commit of a release is
// described in CONTRIBUTING.md, "Dependency updates and pinned actions".
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const githubDir = join(repoRoot, '.github');

// A `uses:` key, also as the first key of a list item.
const USES_KEY = /^\s*(?:-\s+)?uses\s*:/;
// `uses` in any other spelling YAML allows: quoted, or in a flow mapping
// (`- { uses: ... }`). Reported as unreadable instead of being skipped.
const USES_ELSEWHERE = /(?:^|[\s{,])(['"]?)uses\1\s*:/;
// The whole line: key, optionally quoted value, optional comment.
const USES_LINE = /^\s*(?:-\s+)?uses\s*:\s*(['"]?)([^\s'"#]+)\1\s*(?:#\s*(.*?))?\s*$/;
const SHA = /^[0-9a-f]{40}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const VERSION = /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/** Every `uses:` line as { at, ref, comment }, or { at, raw } if it cannot be read. */
function usesLines(files) {
  return files.flatMap(path => readFileSync(path, 'utf8').split(/\r?\n/).flatMap((text, i) => {
    const at = `${relative(repoRoot, path)}:${i + 1}`;
    if (/^\s*#/.test(text)) return [];
    if (!USES_KEY.test(text)) return USES_ELSEWHERE.test(text) ? [ { at, raw: text.trim() } ] : [];
    const match = USES_LINE.exec(text);
    return [ match ? { at, ref: match[2], comment: match[3] ?? '' } : { at, raw: text.trim() } ];
  }));
}

/** What is wrong with one reference, or null. */
function pinProblem({ ref, comment }) {
  if (ref.startsWith('./')) return null; // runs the checked-out code
  const at = ref.lastIndexOf('@');
  if (ref.startsWith('docker://')) {
    return at > 0 && DIGEST.test(ref.slice(at + 1)) ? null : 'pin the image by its sha256 digest';
  }
  if (at <= 0 || !SHA.test(ref.slice(at + 1))) return 'pin a full commit SHA: <owner>/<repo>@<sha> # vX.Y.Z';
  return VERSION.test(comment.split(/\s+/)[0]) ? null : 'name the release in a comment after the SHA: # vX.Y.Z';
}

describe('GitHub Actions pins', () => {
  const files = readdirSync(githubDir, { recursive: true })
    .filter(name => /\.ya?ml$/.test(name)).map(name => join(githubDir, name)).sort();
  const uses = usesLines(files);

  it('finds the actions of the workflows, each on a line it can read', () => {
    expect(uses.some(use => use.ref?.startsWith('actions/checkout@'))).toBe(true);
    expect(uses.filter(use => use.raw)).toEqual([]);
  });

  it('pins every action to a full commit SHA with its release', () => {
    expect(uses.filter(use => use.ref && pinProblem(use)).map(use => `${use.at}: ${use.ref}: ${pinProblem(use)}`))
      .toEqual([]);
  });

  it('pins an action to the same commit and release everywhere', () => {
    const pins = new Map();
    for (const { at, ref, comment } of uses.filter(use => use.ref && !use.ref.startsWith('./'))) {
      const action = ref.slice(0, ref.lastIndexOf('@'));
      const pin = `${ref.slice(ref.lastIndexOf('@') + 1)} # ${comment}`;
      pins.set(action, { ...pins.get(action), [pin]: at });
    }
    expect([ ...pins ].filter(([ , found ]) => Object.keys(found).length > 1)).toEqual([]);
  });

  it('tells a pin from a tag, a short SHA and a missing release', () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    for (const [ ref, comment ] of [
      [ `actions/checkout@${sha}`, 'v7.0.1' ],
      [ `owner/repo/.github/workflows/x.yml@${sha}`, '1.2.3-rc.1' ],
      [ './.github/workflows/validate.yml', '' ],
      [ `docker://alpine@sha256:${'a'.repeat(64)}`, '' ]
    ]) expect(pinProblem({ ref, comment }), ref).toBeNull();
    for (const [ ref, comment ] of [
      [ 'actions/checkout', '' ],
      [ 'actions/checkout@v7.0.1', 'v7.0.1' ],
      [ `actions/checkout@${sha.slice(0, 7)}`, 'v7.0.1' ],
      [ `actions/checkout@${sha}`, '' ],
      [ `actions/checkout@${sha}`, 'v7' ],
      [ 'docker://alpine:3.20', '' ]
    ]) expect(pinProblem({ ref, comment }), `${ref} # ${comment}`).toEqual(expect.any(String));
  });

  it('reads list items and quoted values, and reports other spellings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-pins-'));
    try {
      const file = join(dir, 'workflow.yml');
      const read = text => {
        writeFileSync(file, text);
        return usesLines([ file ]).map(({ at, ...use }) => use);
      };
      expect(read('      - uses: a/b@c # v1.0.0\n        uses: \'a/b@c\'  #v1.0.0  \n'))
        .toEqual([ { ref: 'a/b@c', comment: 'v1.0.0' }, { ref: 'a/b@c', comment: 'v1.0.0' } ]);
      for (const line of [ '- { uses: a/b@v7 }', '- { name: x, uses: a/b@v7 }', '- "uses": a/b@v7', '- uses: a/b@v7 extra' ]) {
        expect(read(`      ${line}\n`)).toEqual([ { raw: line } ]);
      }
      expect(read('# reuses the event\n      # uses: a/b@v7\n      run: echo reuses:x\n')).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
