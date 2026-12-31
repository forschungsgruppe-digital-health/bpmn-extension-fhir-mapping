// Tests for tools/lib/import-scanner.mjs, which tells check-package-conventions.mjs
// what a published script imports.
//
// An import it misses is a dependency nobody declares, so the package breaks at the
// consumer. An import it only imagines, in a comment or a string, fails a correct
// package. What the command makes of the imports is tested in
// check-package-conventions.test.mjs.
//
// Run: npm run test:tools
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { maskSource, resolveRelative, scanImports } from '../lib/import-scanner.mjs';

const lines = (...items) => items.join('\n');
const specifiers = (source) => scanImports(source).map(({ specifier }) => specifier);

describe('scanImports finds', () => {
  for (const [name, source, expected = ['m']] of [
    ['an import for its side effects', "import 'm';"],
    ['a default import', 'import x from "m";'],
    ['named imports', "import { a, b as c } from 'm';"],
    ['a name that is a string', "import { 'a-b' as c } from 'm';"],
    ['a default and named imports', "import x, { a } from 'm';"],
    ['a namespace import', "import * as ns from 'm';"],
    ['a default and a namespace import', "import x, * as ns from 'm';"],
    ['an import over several lines', lines('import {', '  a,', '  b', "} from 'm';")],
    ['minified imports', "import x,{a}from'a';import*as ns from'b';import'c';", ['a', 'b', 'c']],
    ['names that are not ASCII', "import \u00e9 from 'a'; import \u00fc, * as \u00e4 from 'b'; export * as \u00f6 from 'c';",
      ['a', 'b', 'c']],
    ['names that are written with escapes', "import \\u00e9 from 'a'; import * as a\\u{e4}b from 'b';", ['a', 'b']],
    ['an import with comments in it', "import /* x */ { a, // from 'n'\n b } from /* y */ 'm';"],

    ['a dynamic import', "const x = await import('m');"],
    ['a dynamic import over several lines', lines('import(', "  'm'", ');')],
    ['a dynamic import in an expression of a template literal', "const s = `a ${await import('m')} b`;"],
    ['a dynamic import after an object in such an expression', "const s = `a ${{ b: 1 }[await import('m')]} c`;"],
    ['a dynamic import after a spread', "const x = [...import('a'), ...await import('b')];", ['a', 'b']],
    ['a dynamic import of a template literal without an expression', 'import(`m`);'],
    ['a dynamic import with a comma after the name', "import('m',);"],

    ['a require', "const x = require('m');"],
    ['a require whose result is used at once', 'const y = require( "m" ).y;'],
    ['a require in a function', "function f() { return require('m')(1); }"],
    ['a require after a spread', "const x = [...require('a'), ... require('b')];", ['a', 'b']],
    ['a require of a template literal without an expression', 'const x = require(`m`);'],
    ['a require with a comma after the name', "const x = require('m',);"],
    ['a require with a second argument', "const x = require('m', 1);"],
    ['an optional call of require', "const x = require?.('m');"],

    ['imports after a number with a dot at its end', lines('a = 1.', "import 'a'", 'a = 1_0. // b', "export * from 'b'", 'a = 1.', "require('c')"),
      ['a', 'b', 'c']],

    ['a re-export of names', "export { a, b as c } from 'm';"],
    ['a re-export of everything', "export * from 'm';"],
    ['a re-export as a namespace', "export * as ns from 'm';"],
    ['a re-export as a namespace whose name starts with "import", once', "export * as importer from 'm';"],
    ['a re-export as a namespace whose name is a string', "export * as 'a-b' from 'm';"],
    ['minified re-exports', "export{a}from'a';export*from'b';", ['a', 'b']],

    // The value of an attribute is a string too, but not a module.
    ['a static import with attributes', "import x from './x.json' with { type: 'json' };", ['./x.json']],
    ['a side-effect import with attributes', "import './x.css' with { type: 'css' };", ['./x.css']],
    ['a re-export with attributes', "export { default } from './x.json' with { type: 'json' };", ['./x.json']],
    ['a dynamic import with attributes', "import('./x.json', { with: { type: 'json' } });", ['./x.json']],

    ['the specifier as it is written', "import '@scope/m/lib/a.js'; import 'node:fs'; import '../b';",
      ['@scope/m/lib/a.js', 'node:fs', '../b']]
  ]) {
    test(name, () => assert.deepEqual(specifiers(source), expected));
  }

  test('every kind in one script, with the line of the specifier, sorted by line', () => {
    assert.deepEqual(scanImports(lines(
      '#!/usr/bin/env node',
      "const a = require('a');",
      '/* two',
      '   lines */ const b = `',
      "${await import('b')}`;",
      "export * from 'c';",
      'import {',
      '  d',
      "} from 'd';"
    )), [
      { specifier: 'a', line: 2 },
      { specifier: 'b', line: 5 },
      { specifier: 'c', line: 6 },
      { specifier: 'd', line: 9 }
    ]);
  });

  test('nothing in an empty script', () => assert.deepEqual(scanImports(''), []));
});

describe('scanImports ignores', () => {
  for (const [name, source] of [
    ['a line comment', "// import x from 'n';"],
    ['a block comment', "/* const x = require('n'); */"],
    ['an example in a doc comment', lines('/**', " * import x from 'n';", " * export * from 'n';", ' */')],
    ['a #! line', "#!/usr/bin/env -S node --import 'n'"],
    ['a string in double quotes', 'const s = "import x from \'n\'";'],
    ['a string in single quotes', "const s = 'require(\"n\")';"],
    ['a string with an escaped quote', "const s = '\\' import \"n\"';"],
    ['a template literal', "const s = `import x from 'n'`;"],
    ['a template literal over several lines', lines('const s = `', "import x from 'n';", "\\` require('n')", '`;')],
    ['a template literal around an expression', "const s = `require('n') ${{ a: `import 'n'` }.a} import 'n'`;"],
    ['a regular expression', "const re = /import x from 'n'/g;"],
    ['a regular expression with "/" in a class', "const re = /[/]import 'n'/;"],
    ['a regular expression with an escaped "/"', "const re = /\\/ import 'n'/;"],
    ['a regular expression at the start', "/import 'n'/.test(s);"],
    ['a regular expression after a keyword', "function f() { return /require('n')/; }"],

    ['a name that is built at run time', 'import(name); require(name); import(`./${name}.js`);'],
    ['a name that starts with a string', "require('./' + name); require('./' + name + '.js');"],
    ['a dynamic import of such a name', "import('./' + name); import('./' + name + '.js', {});"],
    ['a template literal with an expression as the name', 'import(`n${a}`); require(`${a}n`); require(`n` + a);'],
    ['an empty name', "import ''; require('');"],
    ['import.meta', "const url = import.meta.resolve('n');"],
    ['a method or a function of another name', "loader.require('n'); loader.import('n'); $require('n'); reimport('n');"],
    ['a method whose "." stands apart', lines("loader. require('n'); loader", '  .', "  import('n'); loader./* a */require('n');")],
    ['a method of a number, or of a name that ends in a digit', lines("a1.require('n'); a1", "  .require('n'); a1.", "  require('n'); 1..require('n'); 1.5.require('n');")],
    ['a method of an optional object', "loader?.require('n'); loader?.import('n');"],
    ['a private method', "class A { #require(a) {} b() { this.#require('n'); } }"],
    ['a function or a variable whose name only contains the word',
      "f(importer, 'n'); f(imports, 'n'); \u00e9require('n'); \u00e9import('n'); require\u00e9('n');"],
    ['an export of its own', "export const a = 'n'; export { a as b }; export default 'n';"]
  ]) {
    // The import after it must still be found: ignoring the rest would hide it.
    test(name, () => assert.deepEqual(specifiers(`${source}\nimport 'm';`), ['m']));
  }

  for (const [name, source] of [
    ['an apostrophe in a comment', "// don't\nimport 'm';"],
    ['"//" in a string', "const url = 'https://a'; require('m');"],
    ['"/*" in a string', "const glob = 'a/*'; require('m');"],
    ['an escaped quote in a string', "const s = 'it\\'s'; require('m');"],
    ['an escaped backslash at the end of a string', "const s = '\\\\'; require('m');"],
    ['a quote in a regular expression', "const re = /['\"`]/; require('m');"],
    ['a division, which starts no regular expression', "const a = b / 2, c = f(1) / 2, d = e[0] / 2; require('m'); a / 3;"],
    ['a division after "}"', "const a = {} / 2\nimport 'm';"],
    // One "/" opens a regular expression only if another closes it on the same line.
    ['a division after "}", with another on a later line', "const a = {} / 2\nimport 'm';\na / 3;"],
    // Read as a regular expression, "/ 2 + '/" would leave the quotes unpaired.
    ['a division after a string', "const a = '4' / 2 + '/'; require('m');"],
    ['a division after a template literal', "const a = `4` / 2 + '/'; require('m');"],
    ['a division after a regular expression', "const a = /4/ / 2 + '/'; require('m');"],
    // Read as a division, its quote would open a string.
    ['a regular expression after typeof', "const a = typeof /'/; require('m');"],
    ['a regular expression after case', "switch (a) { case /'/: require('m'); }"],
    ['a regular expression after "}"', "if (a) {} /'/.test(a); require('m');"],
    ['a regular expression after "&&"', "const a = b && /'/; require('m');"],
    ['a regular expression after "||"', "const a = b || /'/; require('m');"],
    ['a regular expression after "=>"', "const a = () => /'/; require('m');"],
    ['a regular expression after ":"', "const a = { b: /'/ }; require('m');"],
    ['a regular expression after the head of an if', "if (f(a)) /'/.test(b); require('m');"],
    ['a regular expression after the head of a while', "while (a) /'/.test(b); require('m');"],
    ['a regular expression after the head of a for', "for (a of b) /'/.test(a); require('m');"],
    ['a regular expression after the head of a for await', "for await (a of b) /'/.test(a); require('m');"],
    ['a regular expression after the head of a with', "with (a) /'/.test(b); require('m');"],
    ['a backtick in such a regular expression', lines('if (a) /`/.test(b);', "require('m');", '`c`;')],
    ['a regular expression after "..."', "const a = [.../'/.exec(b)]; require('m');"],
    ['a regular expression after "/"', "const a = b / /'/.lastIndex; require('m');"],
    ['a regular expression after "++" and no value', "++/'/.lastIndex; require('m');"],
    ['a regular expression after a number with a dot at its end and "in"', "1. in /'/; require('m');"],
    ['a regular expression after default', "export default /'/; require('m');"],
    ['a regular expression after break', lines('for (;;) if (a) break', "/'/.test(b); require('m');")],
    ['a regular expression after continue', lines('for (;;) if (a) continue', "/'/.test(b); require('m');")],
    ['a regular expression after debugger', lines('debugger', "/'/.test(b); require('m');")],
    ['a division after "(...)" in the head of an if', "if ((a) / 2 + '/') require('m');"],
    ['a division after a call of a method named "if"', "const a = b.if(c) / 2 + '/'; require('m');"],
    ['a division after a property named like a keyword', "const a = b.in / 2 + '/'; require('m');"],
    ['a division after a private name like a keyword', "class A { #in = 4; b = this.#in / 2 + '/'; c = require('m'); }"],
    ['a division after a name that ends in a keyword', "const a = \u00e9of / 2 + '/'; require('m');"],
    ['a division after "a++" and "a--"', "const a = b++ / 2 + '/' + c-- / 2 + '/'; require('m');"],
    ['a string that is not closed', "const s = 'a\nrequire('m');"],
    ['a string that continues on the next line', "const s = 'a\\\n'; require('m');"],
    ['a string that continues after a Windows line break', "const s = 'a\\\r\n'; require('m');"]
  ]) {
    test(`${name}, but not the import that follows`, () => assert.deepEqual(specifiers(source), ['m']));
  }
});

// The guesses that maskSource describes. A parser would get these right, so a change that
// does too may drop the case together with that sentence.
describe('known limit: a division that is read as a regular expression', () => {
  for (const [name, source, expected] of [
    ['after an object literal: hides an import', "const a = {} / 2 + '/'; require('m');", []],
    ['after an object literal: invents an import', "const a = {} / 2 + '/ import \"n\"';", ['n']],
    ['after a variable named like a keyword: hides an import', "const a = of / 2 + '/'; require('m');", []],
    ['with a backtick: hides an import on a later line', lines('const a = {} / 2 + `/`;', "require('m');"), []],
    ['without a backtick: finds the import on the next line', "const a = {} / 2 + '/';\nrequire('m');", ['m']],
    ['not if no other "/" follows on the line', "const a = {} / 2 + 'b'; require('m');", ['m']]
  ]) {
    test(name, () => assert.deepEqual(specifiers(source), expected));
  }
});

describe('known limit: a regular expression that is read as a division', () => {
  for (const [name, source, expected] of [
    ['after an import without a semicolon', lines("import 'm'", "/'/.test(a); require('n');"), ['m']],
    ['after a break with a label', lines('a: for (;;) break a', "/'/.test(b); require('m');"), []],
    ['not after an import with a semicolon', lines("import 'm';", "/'/.test(a); require('n');"), ['m', 'n']]
  ]) {
    test(name, () => assert.deepEqual(specifiers(source), expected));
  }
});

// The limits that the header of the scanner names. The first, a name that is not one plain
// string, is under "scanImports ignores".
describe('known limit', () => {
  for (const [name, source, expected] of [
    ['a require that is not called by that name alone is not seen',
      "module.require('m'); require.resolve('m'); (0, require)('m'); const load = require; load('m');", []],
    ['a function of its own that is called require counts', 'function require(a) {} require("m");', ['m']],
    ['a single "\\r" or U+2028 ends no line', "// a\rrequire('m');\u2028import 'm';", []],
    ['text in JSX is read as code', "const a = <p>It's {require('m')}</p>;", []],
    ['an escape in a name is not resolved', "require('\\x6d');", ['\\x6d']]
  ]) {
    test(name, () => assert.deepEqual(specifiers(source), expected));
  }
});

describe('maskSource', () => {
  test('blanks what is not code, and keeps quotes, ${...} and every offset', () => {
    assert.equal(
      maskSource("a('bc'); // d\n/* e\n*/ `f${g}h` + /i/u;"),
      "a('  ');     \n    \n   ` ${g} ` +     ;"
    );
  });

  for (const source of ["'a", "'a\\", '`a', '`a\\', '`a${b', '`a${', '/* a\nb', '// a', '/a', '#!a', '']) {
    test(`keeps the length and the lines of ${JSON.stringify(source)}, which ends early`, () => {
      const masked = maskSource(source);
      assert.equal(masked.length, source.length);
      assert.equal(masked.split('\n').length, source.split('\n').length);
    });
  }
});

describe('resolveRelative', () => {
  const files = new Set([
    'index.js', 'src/a.js', 'src/b.mjs', 'src/c.cjs', 'src/d.json', 'src/e.css', 'src/f', 'src/f.js',
    'src/both.js', 'src/both.cjs', 'src/both/index.js',
    'src/js/index.js', 'src/mjs/index.mjs', 'src/cjs/index.cjs', 'src/json/index.json', 'src/other/main.js'
  ]);
  for (const [name, specifier, expected, from = 'src/a.js'] of [
    ['a file with its extension', './b.mjs', 'src/b.mjs'],
    ['a file of any kind', './e.css', 'src/e.css'],
    ['a file without its extension: .js', './a', 'src/a.js'],
    ['a file without its extension: .mjs', './b', 'src/b.mjs'],
    ['a file without its extension: .cjs', './c', 'src/c.cjs'],
    ['a file without its extension: .json', './d', 'src/d.json'],
    ['the path as written before one with an extension', './f', 'src/f'],
    ['a file before a directory, and .js before .cjs', './both', 'src/both.js'],
    ['a directory with an index.js', './js', 'src/js/index.js'],
    ['a directory with an index.mjs', './mjs', 'src/mjs/index.mjs'],
    ['a directory with an index.cjs', './cjs', 'src/cjs/index.cjs'],
    ['a directory with an index.json', './json', 'src/json/index.json'],
    ['a directory with "/" at the end', './both/', 'src/both/index.js'],
    ['the directory of the package', '..', 'index.js'],
    ['a path through another directory', '../src/./js/../b.mjs', 'src/b.mjs'],
    ['a path from the root of the package', './src/a.js', 'src/a.js', 'index.js'],

    ['not a file that is missing', './missing.js', null],
    ['not an extension that is not tried', './e', null],
    ['not a directory without an index', './other', null],
    ['not a file outside the package', '../../src/a.js', null],
    ['not the directory above the package', '..', null, 'index.js']
  ]) {
    test(`${name}: ${specifier}`, () => assert.equal(resolveRelative(from, specifier, files), expected));
  }
});
