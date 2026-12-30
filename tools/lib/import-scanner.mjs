// Which modules a script imports, and which file of a package a relative import loads.
//
// Found are static imports, re-exports, import('m') and require('m'). The source is not
// parsed, only read without its comments and the text of its strings. Therefore:
// - An import is not seen if its name is not one plain string, as in require('./' + name).
// - A require is not seen if it is not called by that name alone, as in
//   module.require('m'), require.resolve('m') and (0, require)('m').
// - A function of the script's own that is called require counts like the one of Node.
// - JSX is not known: the text between its tags is read as code.
// - Only "\n" ends a line, also in "\r\n". A comment that ends at a single "\r" or at U+2028
//   hides the code after it.
// - Sometimes a division is taken for a regular expression, or a regular expression for a
//   division; see maskSource.
//
// Used by tools/check-package-conventions.mjs: every import of a published script must
// be declared, or be a file of the package.
import { posix } from 'node:path';

// After one of these tokens, or at the start, an expression or a statement can begin, so a
// "/" begins a regular expression. After any other it divides.
const REGEX_AFTER = new Set([
  '', ...'(,=:[!&|?{};+-*/%<>~^', '...',
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else',
  'default', 'yield', 'await', 'break', 'continue', 'debugger'
]);

// What stands before a "(...)" that a statement follows. Any other "(...)" is a value.
const STATEMENT_HEAD = new Set(['if', 'while', 'for', 'with']);

// A number, a word, or a punctuator, of several characters only where that matters below.
const TOKEN = /\d[\w.]*|[$\u200c\u200d\p{ID_Continue}]+|\.{3}|\+\+|--|[^]/uy;

/**
 * Blank out everything that is not code: comments, the text of strings and
 * template literals, and regular expression literals. Quotes, `${...}`
 * expressions and line breaks stay, so the result has the source's length and
 * lines. An import pattern then matches only real code (not an example in a
 * comment or a string that contains "import ... from"), and the specifier is
 * read from the source at the same offsets.
 *
 * A lexer, not a parser: it tells a regular expression from a division by the
 * token before the "/". After "}", and after `of`, `yield` and `await`, that is a
 * guess: if another "/" follows on the line, it reads a regular expression. That
 * is wrong after an object literal (`{} / 2 / a`) and after a variable of such a
 * name. After any other value it reads a division. That is wrong if a line break ends
 * a statement there and the next line starts with a regular expression, as after
 * `import 'm'` without a semicolon. A wrong guess can hide or invent imports: as a rule
 * only on that line, but up to the end of the file if there is, say, a backtick
 * between the two "/".
 * @param {string} src
 * @returns {string}
 */
export function maskSource(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  const copyTo = (end) => { out += src.slice(i, end); i = end; };
  const blankTo = (end) => { out += src.slice(i, end).replace(/[^\n]/g, ' '); i = end; };

  function quoted(quote) {
    copyTo(i + 1);
    let j = i;
    while (j < n && src[j] !== quote && src[j] !== '\n') {
      if (src[j] !== '\\') j++;
      else j += src.startsWith('\r\n', j + 1) ? 3 : 2;
    }
    blankTo(Math.min(j, n));
    if (i < n) copyTo(i + 1);
  }

  function regex() {
    let j = i + 1;
    let inClass = false;
    while (j < n && src[j] !== '\n') {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) break;
      j++;
    }
    if (src[j] !== '/') return false;
    j++;
    while (j < n && /[a-z]/i.test(src[j])) j++;
    blankTo(j);
    return true;
  }

  function template() {
    copyTo(i + 1);
    while (i < n) {
      const c = src[i];
      if (c === '\\') blankTo(Math.min(i + 2, n));
      else if (c === '`') return copyTo(i + 1);
      else if (c === '$' && src[i + 1] === '{') {
        copyTo(i + 2);
        code(true);
        if (i < n) copyTo(i + 1);
      } else blankTo(i + 1);
    }
  }

  // `prev` is the last token: '' at the start, a word, or a punctuator. ')' stands for
  // the end of any value, ';' for the end of the "(...)" of a STATEMENT_HEAD.
  function code(inTemplate) {
    let depth = 0;
    let prev = '';
    const heads = []; // for each open "(", whether it follows a STATEMENT_HEAD
    while (i < n) {
      const c = src[i];
      const d = src[i + 1];
      if (c === '/' && d === '/') {
        const end = src.indexOf('\n', i);
        blankTo(end === -1 ? n : end);
      } else if (c === '/' && d === '*') {
        const end = src.indexOf('*/', i + 2);
        blankTo(end === -1 ? n : end + 2);
      } else if (c === '"' || c === '\'') {
        quoted(c);
        prev = ')';
      } else if (c === '`') {
        template();
        prev = ')';
      } else if (c === '/' && REGEX_AFTER.has(prev) && regex()) {
        prev = ')';
      } else if (/\s/.test(c)) {
        copyTo(i + 1);
      } else {
        if (inTemplate && c === '{') depth++;
        if (inTemplate && c === '}') {
          if (depth === 0) return;
          depth--;
        }
        TOKEN.lastIndex = i;
        const [token] = TOKEN.exec(src);
        if (token === '(') heads.push(STATEMENT_HEAD.has(prev));
        if (token === ')') prev = heads.pop() ? ';' : ')';
        // The name of a property is not a keyword: a.of, this.#in.
        else if ((prev === '.' || prev === '#') && /^[\w$]/.test(token)) prev = ')';
        // "++" and "--" change nothing: "/" divides after a++, but not after x = ++. And
        // "for await (" is the head of a "for".
        else if (token !== '++' && token !== '--' && !(prev === 'for' && token === 'await')) prev = token;
        copyTo(i + token.length);
      }
    }
  }

  if (src.startsWith('#!')) {
    const end = src.indexOf('\n');
    blankTo(end === -1 ? n : end);
  }
  code(false);
  return out;
}

// Matched against the masked source, where the text of a string is blank: group 2 is the
// text of the specifier, read back from the source.
// The hexadecimal digits of an escape (\u00e9, \u{e9}) match like any other letter.
const NAME = String.raw`(?:[$\u200c\u200d\p{ID_Continue}]|\\u(?:\{\w+\})?)+`;
const STRING = String.raw`(["'])( *)\1`;
// A first argument that is no more than a string, or a template literal without ${...}.
const ARGUMENT = String.raw`\(\s*(["'\x60])( *)\1\s*[,)]`;
// The "." before the name of a member, not the last one of a spread or of a number (1.).
const MEMBER = String.raw`(?<!\.\.|(?<![.$\u200c\u200d\p{ID_Continue}])\d[\d_]*)\.\s*`;
// Not part of a longer name (importer, $require) and not a member (a.require, this.#require),
// but maybe after a spread (...require). The lookbehinds stand after the word, so that they
// run only where it occurs.
const word = (w) => String.raw`${w}(?!${NAME})(?<![$#\u200c\u200d\p{ID_Continue}]${w})(?<!${MEMBER}${w})`;

const IMPORT_PATTERNS = [
  // import x from 'm'; import { a } from 'm'; import * as ns from 'm'; import 'm'
  String.raw`${word('import')}\s*(?:(?:${NAME}\s*(?:,\s*)?)?(?:\{[^}]*\}\s*|\*\s*as\s+${NAME}\s*)?from\s*)?${STRING}`,
  // export { a } from 'm'; export * from 'm'; export * as ns from 'm'
  String.raw`${word('export')}\s*(?:\*\s*(?:as\s*(?:${NAME}|" *"|' *')\s*)?|\{[^}]*\}\s*)from\s*${STRING}`,
  // import('m')
  String.raw`${word('import')}\s*${ARGUMENT}`,
  // require('m'); require?.('m')
  String.raw`${word('require')}\s*(?:\?\.\s*)?${ARGUMENT}`
].map((pattern) => new RegExp(pattern, 'dgu'));

/**
 * The module specifiers a script imports or requires, as they are written, with their line.
 * @param {string} source
 * @returns {{ specifier: string, line: number }[]} sorted by line, from 1
 */
export function scanImports(source) {
  const masked = maskSource(source);
  const found = [];
  for (const pattern of IMPORT_PATTERNS) {
    for (const m of masked.matchAll(pattern)) {
      const [start, end] = m.indices[2];
      const specifier = source.slice(start, end);
      if (specifier) found.push({ specifier, line: masked.slice(0, start).split('\n').length });
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

/**
 * The tarball file a relative specifier in `file` loads, or null. Tries the
 * path as written, then with an extension or as a directory index, as Node's
 * require and bundlers do.
 * @param {string} file
 * @param {string} specifier
 * @param {Set<string>} files the files of the tarball; like `file`, relative to
 *   the package, with "/" as the separator
 * @returns {string | null}
 */
export function resolveRelative(file, specifier, files) {
  const target = posix.normalize(posix.join(posix.dirname(file), specifier));
  if (target.startsWith('../')) return null;
  const candidates = [target, ...['.js', '.mjs', '.cjs', '.json'].map((ext) => target + ext),
    ...['index.js', 'index.mjs', 'index.cjs', 'index.json'].map((f) => posix.join(target, f))];
  return candidates.find((c) => files.has(c)) || null;
}
