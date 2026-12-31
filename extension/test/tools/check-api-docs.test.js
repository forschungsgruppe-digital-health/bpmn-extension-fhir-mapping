import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkApiDocs, compareWithDeclarations, scanGeneratedApiDocs } from '../../../tools/check-api-docs.mjs';

describe('check-api-docs', () => {
  let directory, out;

  function write(files) {
    for (const [ name, content ] of Object.entries(files)) {
      const file = join(directory, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  }

  const page = title => `# ${title}\n\nA summary.\n`;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'api-docs-'));
    out = join(directory, 'out');
    write({
      'out/index.md': '# Reference\n\n## Modules\n\n- [one](one/index.md)\n',
      'out/one/index.md': '# one\n\n## Tools\n\n- [run](functions/run.md)\n\n## Types\n\n- [Options](interfaces/Options.md)\n',
      'out/one/functions/run.md': page('Function: run()'),
      'out/one/interfaces/Options.md': page('Interface: Options'),
      'package.json': JSON.stringify({ exports: { './one': { types: './one.d.ts', default: './one.js' } } }),
      'one.d.ts': 'export interface Options { a?: string }\nexport declare function run(options?: Options): void;\nexport default run;\n',
      'coverage.json': JSON.stringify({ percent: 100, expected: 2, actual: 2, notDocumented: [] }),
      'baseline.json': JSON.stringify({ percent: 100, undocumented: 0 })
    });
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  const check = () => checkApiDocs({
    coveragePath: join(directory, 'coverage.json'),
    baselinePath: join(directory, 'baseline.json'),
    outDir: out,
    packagePath: join(directory, 'package.json')
  });

  it('passes when every page is linked and the names are those of the declaration file', async () => {
    expect((await check()).regressions).toEqual([]);
  });

  it('fails on a page that the index of its entry point does not link', async () => {
    // What TypeDoc writes for a category that holds a re-export beside its own members.
    write({ 'out/one/index.md': '# one\n\n## Tools\n\n- [run](functions/run.md)\n\n## Types\n\n### Other\n\nRe-exports [Other](../two/interfaces/Other.md)\n' });

    expect(scanGeneratedApiDocs(out).unlinkedPages).toEqual([ 'one/interfaces/Options.md' ]);
    expect((await check()).regressions.join('\n')).toMatch(/not linked from the index.*one\/interfaces\/Options\.md/);
  });

  it('fails on an entry point without any @category', async () => {
    write({ 'out/one/index.md': '# one\n\n## Interfaces\n\n- [Options](interfaces/Options.md)\n\n## Functions\n\n- [run](functions/run.md)\n' });

    expect(scanGeneratedApiDocs(out).uncategorised).toEqual([ 'one/index.md' ]);
    expect((await check()).regressions.join('\n')).toMatch(/without a @category: one\/index\.md/);
  });

  it('fails when the declaration file and the pages name different things', async () => {
    write({
      'one.d.ts': 'export interface Options { a?: string }\nexport interface Limits { b?: number }\nexport declare function run(options?: Options): void;\n',
      'out/one/index.md': '# one\n\n## Tools\n\n- [run](functions/run.md)\n- [Options](interfaces/Options.md)\n- [Cache](interfaces/Cache.md)\n',
      'out/one/interfaces/Cache.md': page('Interface: Cache')
    });

    expect(await compareWithDeclarations(out, join(directory, 'package.json')))
      .toEqual({ withoutPage: [ 'one: Limits' ], notExported: [ 'one: Cache' ] });
    const regressions = (await check()).regressions.join('\n');
    expect(regressions).toMatch(/have no page: one: Limits/);
    expect(regressions).toMatch(/does not export: one: Cache/);
  });
});
