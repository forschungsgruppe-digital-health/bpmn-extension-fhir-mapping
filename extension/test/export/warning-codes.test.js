import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WARNING_CODES } from '../../src/export/warning-codes.js';

const read = path => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const unique = values => [ ...new Set(values) ].sort();
const codes = Object.values(WARNING_CODES).sort();

/** The codes in the first column of the table below the heading "Warnings" of a page. */
function documentedCodes(page) {
  const [ , section ] = read(page).split(/^## Warnings$/m);
  return section.split(/^## /m)[0].split('\n')
    .filter(line => line.startsWith('| `'))
    .flatMap(line => line.split('|')[1].match(/`[^`]+`/g))
    .map(code => code.slice(1, -1));
}

describe('warning codes of the export', () => {
  const sources = readdirSync(new URL('../../src/export/', import.meta.url))
    .filter(name => name.endsWith('.js') && name !== 'warning-codes.js')
    .map(name => [ name, read(`extension/src/export/${name}`) ]);

  it('names each code after its text, and lists it once', () => {
    for (const [ name, code ] of Object.entries(WARNING_CODES)) {
      expect(name).toBe(code.toUpperCase().replaceAll('-', '_'));
    }
    expect(unique(codes)).toEqual(codes);
  });

  it('are used by the export, each of them, and no other', () => {
    const used = sources.flatMap(([ , source ]) => [ ...source.matchAll(/WARNING_CODES\.(\w+)/g) ].map(([ , name ]) => name));
    expect(unique(used)).toEqual(Object.keys(WARNING_CODES).sort());
    for (const [ name, source ] of sources) {
      const [ , ...calls ] = source.split(/\bwarn\(\{/);
      for (const call of calls) expect(call.split('\n')[1], name).toMatch(/^\s*code: .*WARNING_CODES\./);
    }
  });

  it('are listed in docs/export.md, each of them once', () => {
    expect(documentedCodes('docs/export.md').sort()).toEqual(codes);
  });

  it('are the ones the documentation site gives as examples', () => {
    const examples = documentedCodes('docs-site/src/content/docs/export.md');
    expect(examples.length).toBeGreaterThan(0);
    expect(examples.filter(code => !codes.includes(code))).toEqual([]);
    expect(unique(examples)).toHaveLength(examples.length);
  });

  it('are the members of the type ExportWarningCode', () => {
    const [ , union ] = read('extension/src/types.d.ts').match(/export type ExportWarningCode =([^;]+);/);
    expect(union.match(/'[^']+'/g).map(code => code.slice(1, -1)).sort()).toEqual(codes);
  });
});
