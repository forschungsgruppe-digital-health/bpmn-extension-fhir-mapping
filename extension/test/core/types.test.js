// The shared contracts are written down twice, as JSDoc for the API documentation
// and in `types.d.ts` for TypeScript, and `index.js` names those of
// `core/types.js` once more. Nothing but these tests compares them.

import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readTypes } from '../helpers/compare-types.js';

const getPath = file => fileURLToPath(new URL(`../../src/${file}`, import.meta.url));

describe('types of the main entry point', () => {
  const [ core, index, declarations ] = [ 'core/types.js', 'index.js', 'types.d.ts' ].map(getPath);
  const { getTypes, compareModules } = readTypes([ core, index, declarations ]);

  it('index.js passes on every type of core/types.js under its name', () => {
    expect([ ...getTypes(core).keys() ]).toContain('FhirCatalog');
    expect(compareModules(core, index)).toEqual([]);
  });

  it('types.d.ts declares every type of index.js with the same fields', () => {
    expect(compareModules(index, declarations)).toEqual([]);
  });
});

describe('the comparison behind it', () => {
  const [ jsdoc, declarations ] = [ 'example.js', 'example.d.ts' ].map(getPath);

  it('finds a difference at any depth, and nothing else', () => {
    const { compareModules } = readTypes([ jsdoc, declarations ], {
      [jsdoc]: `
        /**
         * @typedef {object} Same
         * @property {string} name
         * @property {'a'|'b'|null} [kind]
         * @property {ReadonlyArray<Same|string>} content
         * @property {(first: string, options?: { limit?: number }) => Promise<Same|undefined>} find
         */
        /**
         * @typedef {object} Different
         * @property {string} added
         * @property {string} [optional]
         * @property {string} type
         * @property {'a'|'b'} narrower
         * @property {string[]} mutable
         * @property {object} unspecified
         * @property {import('./missing.js').Missing} unresolved
         * @property {{ inner: { deep?: string } }} nested
         * @property {(first: string, options?: { limit?: number }) => Promise<{ id: string }>} find
         */
        /** @typedef {string} OnlyHere */
        export {};`,
      [declarations]: `
        export type Kind = 'a' | 'b';
        export interface Same {
          readonly name: string;
          kind?: Kind | null;
          content: readonly (string | Same)[];
          find(other: string, options?: { limit?: number }): Promise<Same | undefined>;
          [key: string]: unknown;
        }
        export interface Different {
          optional: string;
          type: number;
          narrower: Kind | (string & {});
          mutable: readonly string[];
          unspecified: { id?: string };
          unresolved: string;
          nested: { inner: {} };
          find(first: string, options?: { limit?: number; signal?: AbortSignal }): Promise<{ id?: string }>;
        }`
    });
    expect(compareModules(jsdoc, declarations)).toEqual([
      'Different.added: only in the first',
      'Different.optional: optional only in the first',
      'Different.type: string / number',
      'Different.narrower: "a" | "b" / Kind | (string & {})',
      'Different.mutable: string[] / readonly string[]',
      'Different.unspecified: object / { id?: string | undefined; }',
      'Different.unresolved: any / string',
      'Different.nested.inner.deep: only in the first',
      'Different.find(1).signal: only in the second',
      'Different.find()<0>.id: optional only in the second',
      'OnlyHere: only in the first'
    ]);
  });
});
