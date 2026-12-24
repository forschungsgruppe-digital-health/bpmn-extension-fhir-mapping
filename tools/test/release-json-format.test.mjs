// Release Please writes each JSON file it changes back as a whole, with
// JSON.stringify and the file's own indent. A file in another layout, for example
// with an array on one line, would change in many more lines than the version, and
// all of them would have to be merged back into `dev`. So these files must already
// have that layout: package.json, package-lock.json, the manifest and every JSON
// file in "extra-files".
//
// The XSD is not checked: Release Please changes only its marked line. A file that
// does not exist is reported by `npm run versions`. Line endings do not count,
// because Git may check the files out with CRLF on Windows.
//
// Run: npm run test:tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { ROOT } from '../lib/config.mjs';
import { releasePackage } from '../lib/versions.mjs';

const CONFIG = 'release-please-config.json';
const MANIFEST = '.release-please-manifest.json';
// Files the node release type writes back through JSON.stringify.
const NODE_FILES = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'samples/package.json'];

// How to rewrite a file in that layout (two-space indent, as in this
// repository); the data does not change.
const FIX =
  'node -e \'const fs=require("fs"),f=process.argv[1];' +
  'fs.writeFileSync(f,JSON.stringify(JSON.parse(fs.readFileSync(f,"utf8")),null,2)+"\\n")\'';

/**
 * The text Release Please writes for `text` when it leaves every value as it
 * is: the parsed data through JSON.stringify, indented with the file's indent
 * unit, with the text before the first "{" and after the last "}" kept. The
 * unit is the indentation of the first indented line, which for a file in
 * this layout is the unit Release Please detects (detect-indent), for a tab
 * and for two or more spaces. A one-space unit is not accepted: detect-indent
 * reads some such files as indented by two spaces, so the expected text then
 * uses two.
 */
function releasePleaseLayout(text) {
  const data = JSON.parse(text);
  const found = /^([ \t]+)\S/m.exec(text.trim())?.[1] ?? '';
  const indent = found === ' ' ? '  ' : found;
  return text.slice(0, text.indexOf('{')) + JSON.stringify(data, null, indent) + text.slice(text.lastIndexOf('}') + 1);
}

// The file as Release Please reads it: the committed text, which is LF.
const committedText = (text) => text.replace(/\r\n/g, '\n');

// A path in release-please-config.json, relative to the repository root. As
// Release Please resolves it: from the directory of the package, and from the
// root with a leading "/".
const releasePath = (dir, path) =>
  (dir === '.' || path.startsWith('/') ? path.replace(/^\/+/, '') : posix.join(dir, path)).replace(/\/+$/, '');

// The JSON files a release rewrites, relative to the repository root.
function rewrittenFiles(root = ROOT) {
  const config = JSON.parse(readFileSync(join(root, CONFIG), 'utf8'));
  const files = new Set([MANIFEST]);
  for (const [dir, pkg] of Object.entries(config.packages ?? {})) {
    if ((pkg?.['release-type'] ?? config['release-type'] ?? 'node') === 'node') {
      for (const file of NODE_FILES) files.add(releasePath(dir, file));
    }
    const extra = pkg?.['extra-files'] ?? config['extra-files'] ?? [];
    for (const entry of Array.isArray(extra) ? extra : []) {
      if (typeof entry === 'string' && entry.endsWith('.json')) files.add(releasePath(dir, entry));
      else if (entry && typeof entry === 'object' && entry.type === 'json' && typeof entry.path === 'string') {
        files.add(releasePath(dir, entry.path));
      }
    }
  }
  return [...files].filter((file) => existsSync(join(root, file)));
}

test('releasePleaseLayout matches what Release Please writes', () => {
  const canonical = '{\n  "version": "0.1.0",\n  "list": [\n    "a"\n  ],\n  "empty": []\n}\n';
  assert.equal(releasePleaseLayout(canonical), canonical);
  // an array kept on one line comes back expanded
  const inline = '{\n  "version": "0.1.0",\n  "list": ["a"]\n}\n';
  assert.notEqual(releasePleaseLayout(inline), inline);
  assert.equal(releasePleaseLayout(inline), '{\n  "version": "0.1.0",\n  "list": [\n    "a"\n  ]\n}\n');
  // the file's own indent unit is kept: a tab, four spaces
  const tabs = '{\n\t"version": "0.1.0",\n\t"o": {\n\t\t"k": 1\n\t}\n}';
  assert.equal(releasePleaseLayout(tabs), tabs);
  const four = '{\n    "version": "0.1.0"\n}\n';
  assert.equal(releasePleaseLayout(four), four);
  // a one-space unit is not accepted (detect-indent may read it as two)
  const one = '{\n "version": "0.1.0",\n "o": {\n  "k": 1\n }\n}\n';
  assert.notEqual(releasePleaseLayout(one), one);
  // a file on one line stays on one line, spaces after ":" are dropped
  assert.equal(releasePleaseLayout('{"a":1}\n'), '{"a":1}\n');
  assert.notEqual(releasePleaseLayout('{ "a": 1 }\n'), '{ "a": 1 }\n');
  // a CRLF checkout of a file in this layout is not a layout problem
  const crlf = canonical.replace(/\n/g, '\r\n');
  assert.notEqual(releasePleaseLayout(crlf), crlf);
  assert.equal(releasePleaseLayout(committedText(crlf)), committedText(crlf));
});

// The files that must be among them: the package.json of the released package,
// the lockfile next to it if there is one, the manifest and each JSON
// extra-file that exists.
function expectedFiles(root = ROOT) {
  const config = JSON.parse(readFileSync(join(root, CONFIG), 'utf8'));
  const { path: dir, problem } = releasePackage(config);
  assert.equal(problem, undefined);
  const extra = config.packages[dir]?.['extra-files'] ?? config['extra-files'] ?? [];
  const jsonExtras = extra.filter((e) => e?.type === 'json' || (typeof e === 'string' && e.endsWith('.json')));
  assert.ok(jsonExtras.length > 0, `${CONFIG} lists no JSON extra-files entry`);
  return [
    MANIFEST, posix.join(dir, 'package.json'), posix.join(dir, 'package-lock.json'),
    ...jsonExtras.map((e) => releasePath(dir, typeof e === 'string' ? e : e.path))
  ].filter((file, i) => i < 2 || existsSync(join(root, file)));
}

test(`the JSON files a release rewrites include the released package and every JSON extra-file of ${CONFIG}`, () => {
  const files = rewrittenFiles();
  for (const file of expectedFiles()) assert.ok(files.includes(file), `${file} is missing from ${files.join(', ')}`);
});

test('a package in a workspace: its files count from its directory, a leading "/" from the root', () => {
  const root = mkdtempSync(join(tmpdir(), 'release-json-'));
  try {
    const write = (file, data) => {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), `${JSON.stringify(data, null, 2)}\n`);
    };
    write(CONFIG, {
      packages: {
        extension: {
          'release-type': 'node',
          'extra-files': [
            { type: 'json', path: 'model/acme.json', jsonpath: '$.version' },
            { type: 'json', path: '/package-lock.json', jsonpath: '$.packages.extension.version' },
            '/codemeta.json',
            { type: 'generic', path: 'model/acme.xsd' }
          ]
        }
      }
    });
    for (const file of [MANIFEST, 'package.json', 'package-lock.json', 'codemeta.json', 'extension/package.json', 'extension/model/acme.json']) {
      write(file, { version: '1.2.3' });
    }
    const files = [MANIFEST, 'extension/package.json', 'extension/model/acme.json', 'package-lock.json', 'codemeta.json'];
    assert.deepEqual(rewrittenFiles(root).sort(), [...files].sort());
    assert.deepEqual(expectedFiles(root).sort(), [...files].sort());
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

for (const file of rewrittenFiles()) {
  test(`${file} is in the JSON layout Release Please writes`, () => {
    const text = committedText(readFileSync(join(ROOT, file), 'utf8'));
    assert.equal(
      text,
      releasePleaseLayout(text),
      `${file} is not in the layout Release Please writes it in, so the next release PR would reformat ` +
        'the whole file instead of changing only its version. ' +
        `Rewrite it in that layout, which keeps the data:\n  ${FIX} ${file}`
    );
  });
}
