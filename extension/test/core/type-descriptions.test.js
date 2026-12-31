// Editors show what the `.d.ts` files say, not the JSDoc of the `.js` files. These
// tests fail when a function a declaration file exports has no description.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PACKAGE = fileURLToPath(new URL('../../', import.meta.url));

/** The declaration file of every entry of `exports` that has one, by entry point. */
function getDeclarationFiles() {
  const { exports } = JSON.parse(readFileSync(`${PACKAGE}package.json`, 'utf8'));
  return new Map(Object.entries(exports)
    .map(([ entry, target ]) => [ entry, typeof target === 'string' ? target : target.types ])
    .filter(([ , file ]) => file?.endsWith('.d.ts'))
    .map(([ entry, file ]) => [ entry, `${PACKAGE}${file.replace(/^\.\//, '')}` ]));
}

/**
 * The exported functions of declaration files that have no description.
 *
 * @param {string[]} files - Absolute paths.
 * @param {Record<string, string>} [contents] - Content of files that are not on disk.
 * @returns {Map<string, string[]>} Per file the names of all exported functions and of those without a description.
 */
function readFunctions(files, contents = {}) {
  const { config } = ts.readConfigFile(`${ROOT}tsconfig.docs.json`, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, ROOT);
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile } = host;
  host.fileExists = file => file in contents || fileExists(file);
  host.readFile = file => contents[file] ?? readFile(file);
  const program = ts.createProgram(files, options, host);
  const checker = program.getTypeChecker();

  return new Map(files.map(file => {
    const module = checker.getSymbolAtLocation(program.getSourceFile(file));
    const functions = (module ? checker.getExportsOfModule(module) : [])
      .map(symbol => [ symbol.name, symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol ])
      .filter(([ , symbol ]) => symbol.flags & ts.SymbolFlags.Function);
    const undescribed = functions
      .filter(([ , symbol ]) => !ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim())
      .map(([ name ]) => name);
    return [ file, { all: functions.map(([ name ]) => name), undescribed } ];
  }));
}

describe('descriptions in the declaration files', () => {
  const declarations = getDeclarationFiles();
  const functions = readFunctions([ ...declarations.values() ]);

  it('covers the declaration file of every entry point', () => {
    expect([ ...declarations.keys() ]).toEqual(expect.arrayContaining([
      '.', './properties-panel', './diagram', './modeler', './export', './fhir', './fhir/node', './vite', './i18n'
    ]));
    expect(functions.get(declarations.get('.')).all).toContain('getMappings');
    expect(functions.get(declarations.get('./export')).all).toContain('exportFhirXml');
    expect(functions.get(declarations.get('./vite')).all).toEqual(expect.arrayContaining([ 'fhirMappingVitePlugin', 'default' ]));
  });

  it.each([ ...declarations ])('every function of %s has a description', (entry, file) => {
    expect(functions.get(file).undescribed).toEqual([]);
  });

  it('finds a function without a description, also behind a re-export', () => {
    const [ own, other ] = [ 'example.d.ts', 'other.d.ts' ].map(name => `${PACKAGE}src/${name}`);
    const found = readFunctions([ own ], {
      [own]: `
        /** Described. */
        export declare function described(): void;
        export declare function plain(): void;
        // Not a description.
        export declare function commented(): void;
        /** @throws {TypeError} Always. */
        export declare function tagsOnly(): void;
        /** Described once. */
        export declare function overloaded(value: string): void;
        export declare function overloaded(value: number): void;
        export declare const value: string;
        export interface Shape { name: string }
        export { passedOn, passedOnDescribed } from './other.js';
        declare function hidden(): void;
        export default hidden;`,
      [other]: `
        export declare function passedOn(): void;
        /** Described. */
        export declare function passedOnDescribed(): void;`
    }).get(own);
    expect(found.all).toHaveLength(8);
    expect(found.undescribed).toEqual([ 'plain', 'commented', 'tagsOnly', 'passedOn', 'default' ]);
  });
});
