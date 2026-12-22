/**
 * The one "run only when executed as the main module" guard of the tools.
 *
 * Node.js resolves `import.meta.url` to the real path of a module but leaves
 * `process.argv[1]` as it was typed. Comparing the two as strings therefore
 * fails for a checkout reached through a symbolic link (a linked projects
 * directory, a mounted volume, `/tmp` on macOS) when the tool is called by
 * absolute path: the guard is false, the tool does nothing and exits 0. For a
 * gate that is a pass without a check, so both sides are resolved first.
 *
 * Usage, at the end of a tool:
 *
 *   import { isMain } from './lib/is-main.mjs';
 *   if (isMain(import.meta.url)) { ... }
 *
 * `extension/src/cli/generate-fhir-index.js` keeps its own copy: published
 * sources must not import from `tools/`.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} importMetaUrl the calling module's `import.meta.url`
 * @param {string} [entry] path of the script Node.js was started with
 * @returns {boolean} whether the calling module is that script; false when
 *   either path cannot be resolved (no script, e.g. `node -e`, or a module
 *   that is not a file)
 */
export function isMain(importMetaUrl, entry = process.argv[1]) {
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(importMetaUrl));
  } catch {
    return false;
  }
}
