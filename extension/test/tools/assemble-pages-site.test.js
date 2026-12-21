import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../../tools/assemble-pages-site.sh', import.meta.url));

describe('assemble-pages-site.sh', () => {
  let root;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fhir-mapping-pages-'));
    // Stands in for build-site-tree.sh: <source> is the exit status to simulate.
    writeFileSync(join(root, 'build-tree.sh'), [
      '#!/usr/bin/env bash',
      'status="$(basename "$1")"',
      'if [ "$status" = "0" ]; then mkdir -p "$3"; echo "site of $2" > "$3/index.html"; fi',
      'exit "$status"',
      ''
    ].join('\n'));
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function assemble(release, preview, required) {
    const env = { ...process.env, ASSEMBLE_PAGES_BUILD_TREE: join(root, 'build-tree.sh'), SITE_BASE: '/base' };
    delete env.GITHUB_ACTIONS;
    delete env.GITHUB_STEP_SUMMARY;
    const result = spawnSync('bash', [
      script, '--release', release, '--preview', preview, '--required', required, '--out', join(root, 'out')
    ], { cwd: root, env, encoding: 'utf8' });
    const read = file => (existsSync(join(root, 'out', file)) ? readFileSync(join(root, 'out', file), 'utf8') : undefined);
    return { ...result, root: read('index.html'), preview: read('preview/dev/index.html') };
  }

  it('assembles both trees', () => {
    const result = assemble('0', '0', 'release');
    expect(result.status).toBe(0);
    expect(result.root).toBe('site of /base\n');
    expect(result.preview).toBe('site of /base/preview/dev\n');
  });

  it('puts a placeholder in place of a branch without a documentation site', () => {
    const result = assemble('3', '0', 'preview');
    expect(result.status).toBe(0);
    expect(result.root).toContain('No release of the documentation has been published yet.');
    expect(result.preview).toBe('site of /base/preview/dev\n');
    expect(result.stderr).toContain('WARNING');
  });

  it.each([
    [ 'release', 'preview', '1', '0' ],
    [ 'preview', 'release', '0', '1' ]
  ])('fails instead of replacing the live %s site by a placeholder when its build fails', (failing, required, release, preview) => {
    const result = assemble(release, preview, required);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`The ${failing} tree has a documentation site and did not build`);
    expect(existsSync(join(root, 'out'))).toBe(false);
  });

  it('fails when the required tree has no documentation site', () => {
    const result = assemble('3', '0', 'release');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('The release tree is required and did not build');
  });
});
