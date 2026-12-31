import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runNpm } from '../../tools/lib/npm.mjs';

// The package as an application gets it: packed with `npm pack`, unpacked into
// `node_modules/<name>` of an empty project outside the repository, and used
// only by its documented names. index.test.js checks that every target of
// `exports` exists; this file checks that the names for Node.js lead to the
// right module and that the command starts and reports an error with its exit
// code. The entry points for the browser are covered by the build of the demo
// and by the tests of the panel.

const extension = fileURLToPath(new URL('..', import.meta.url));
const { name, bin } = JSON.parse(readFileSync(join(extension, 'package.json'), 'utf8'));

let folder;
let app;

const run = (command, ...args) => spawnSync(command, args, { cwd: app, encoding: 'utf8' });

// POSIX only, as the link to the command is: on Windows npm writes a wrapper
// script instead.
describe.skipIf(process.platform === 'win32')(`${name} – the packed package in an application`, () => {
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'fhir-mapping-consumer-'));
    app = join(folder, 'app');
    const installed = join(app, 'node_modules', name);
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(app, 'package.json'), '{ "name": "app", "private": true, "type": "module" }\n');

    // --ignore-scripts: no script of the repository runs. The archive goes to
    // the temporary folder, so nothing stays in extension/.
    const packed = runNpm([ 'pack', '--ignore-scripts', '--pack-destination', folder ], { cwd: extension });
    expect(packed.status, String(packed.error || packed.stderr)).toBe(0);
    const archives = readdirSync(folder).filter(file => file.endsWith('.tgz'));
    expect(archives).toHaveLength(1);
    const unpacked = spawnSync('tar', [ '-xzf', join(folder, archives[0]), '-C', installed, '--strip-components=1' ], { encoding: 'utf8' });
    expect(unpacked.status, String(unpacked.error || unpacked.stderr)).toBe(0);

    // As npm does on install: the file of `bin` is made executable and linked
    // under the name of the command.
    const command = join(installed, bin['fdh-fhir-index']);
    chmodSync(command, 0o755);
    symlinkSync(command, join(app, 'fdh-fhir-index'));
  }, 60_000);

  afterAll(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  it('loads the entry points for Node.js by their documented names', () => {
    writeFileSync(join(app, 'load.mjs'), `import { addMapping } from '${name}';
      import descriptor from '${name}/moddle' with { type: 'json' };
      import { loadFhirPackageIndexes } from '${name}/fhir/node';
      import { fhirMappingVitePlugin } from '${name}/vite';
      console.log(typeof addMapping, descriptor.prefix, typeof loadFhirPackageIndexes, typeof fhirMappingVitePlugin);`);
    const { stdout, stderr } = run(process.execPath, 'load.mjs');
    expect(stdout.trim(), stderr).toBe('function fm function function');
  });

  it('runs fdh-fhir-index, and fails with exit code 1 on a wrong option', () => {
    const written = run('./fdh-fhir-index', '--out', 'index.json');
    expect(written.status, String(written.error || written.stderr)).toBe(0);
    expect(readFileSync(join(app, 'index.json'), 'utf8')).toBe('[]\n');
    const refused = run('./fdh-fhir-index', '--unknown');
    expect(refused.stderr).toContain('--unknown');
    expect(refused.status).toBe(1);
  });
});
