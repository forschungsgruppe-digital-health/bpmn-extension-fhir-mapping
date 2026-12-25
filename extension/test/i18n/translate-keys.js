// Finds the texts the sources hand to the bpmn-js `translate` service.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** All `.js` files below a folder. */
export function listSources(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => join(entry.parentPath, entry.name))
    .sort();
}

/** The end of a string literal that starts at `start`. */
function skipString(text, start) {
  const quote = text[start];
  let position = start + 1;
  while (position < text.length && text[position] !== quote) position += text[position] === '\\' ? 2 : 1;
  return position;
}

/**
 * The first argument of a call, as source text: from `start` (after the
 * opening parenthesis) to the comma or parenthesis that ends it.
 */
function firstArgument(text, start) {
  let depth = 0;
  for (let position = start; position < text.length; position += 1) {
    const char = text[position];
    if (char === '\'' || char === '"' || char === '`') position = skipString(text, position);
    else if ('([{'.includes(char)) depth += 1;
    else if (')]}'.includes(char) || (char === ',' && !depth)) {
      if (!depth) return text.slice(start, position);
      if (char !== ',') depth -= 1;
    }
  }
  return text.slice(start);
}

/**
 * The string literals in a piece of source text, unescaped. One that a value
 * is compared with (`kind === 'package' ? … : …`) is not a text to translate.
 */
function stringLiterals(source) {
  const literals = [];
  for (let position = 0; position < source.length; position += 1) {
    if (source[position] !== '\'' && source[position] !== '"') continue;
    const end = skipString(source, position);
    if (!/[=!]==?\s*$/.test(source.slice(0, position))) {
      literals.push(source.slice(position + 1, end).replace(/\\(.)/g, '$1'));
    }
    position = end;
  }
  return literals;
}

/**
 * Every text that is written as a literal in the first argument of a call of
 * `translate`, also as one side of a condition (`a ? 'x' : 'y'`, `b || 'z'`).
 *
 * @param {string} root - Folder with the sources.
 * @returns {Map<string, string>} The texts, each with the first file that uses it.
 */
export function findTranslateKeys(root) {
  const keys = new Map();
  for (const file of listSources(root)) {
    // Comments are not code: a JSDoc example must not count.
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '));
    for (const call of text.matchAll(/\b_?translate\(/g)) {
      for (const key of stringLiterals(firstArgument(text, call.index + call[0].length))) {
        if (!keys.has(key)) keys.set(key, relative(root, file));
      }
    }
  }
  return keys;
}
