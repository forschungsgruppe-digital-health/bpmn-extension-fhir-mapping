import { readFileSync, readdirSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// `sideEffects` promises a bundler that it may leave out every other module nothing is imported from.
describe('sideEffects in package.json', () => {
  const isListed = file => (packageJson.sideEffects ?? []).some(pattern => matchesGlob(`./${file}`, pattern));

  /** What a module does when it is loaded, other than declare, import, export and complete its own functions. */
  function findEffects(file) {
    const source = ts.createSourceFile(file, readFileSync(`${PACKAGE}/${file}`, 'utf8'), ts.ScriptTarget.Latest, true);
    const functions = new Set(source.statements.filter(ts.isFunctionDeclaration).map(({ name }) => name?.text));
    return source.statements.filter(statement => {
      if (ts.isImportDeclaration(statement)) return !statement.importClause; // import './module.js'
      if (ts.isExpressionStatement(statement)) {
        // Constructor.$inject = …, Constructor.prototype.method = …
        const [ , owner ] = /^(\w+)\.(?:\$inject|prototype\.\w+) = /.exec(statement.getText()) ?? [];
        return !functions.has(owner);
      }
      return !(ts.isExportDeclaration(statement) || ts.isExportAssignment(statement) || ts.isVariableStatement(statement)
        || ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement));
    }).map(statement => `${file}: ${statement.getText().split('\n')[0]}`);
  }

  it('lists every file that does something when it is loaded', () => {
    const files = readdirSync(`${PACKAGE}/src`, { recursive: true }).map(file => `src/${file.replaceAll('\\', '/')}`);
    expect(files.filter(file => file.endsWith('.css') && !isListed(file))).toEqual([]);
    expect(files.filter(file => /\.m?js$/.test(file) && !isListed(file)).flatMap(findEffects)).toEqual([]);
  });

  /** Bundle a module that imports from the package, as an application does. */
  async function bundle(code) {
    const { output } = /** @type {any} */ (await build({
      root: PACKAGE,
      configFile: false,
      logLevel: 'error',
      build: { write: false, minify: false, rollupOptions: { input: 'virtual:application' } },
      plugins: [ {
        name: 'application',
        resolveId: id => (id === 'virtual:application' ? '\0application' : undefined),
        load: id => (id === '\0application' ? code : undefined)
      } ]
    }));
    return output.map(file => file.code ?? String(file.source)).join('\n');
  }

  it('lets a bundler leave out what an application does not use, but not the stylesheet', async () => {
    const one = await bundle(`import { getMappings } from '${packageJson.name}'; console.log(getMappings);`);
    expect(one).toContain('getMappings');
    expect(one).not.toContain('packages2.fhir.org');
    expect(await bundle(`import '${packageJson.name}/properties-panel.css';`)).toContain('.fm-mapping');
  });
});
