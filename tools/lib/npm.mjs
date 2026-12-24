// Run npm from the scripts in tools/, the same way in each of them.
//
// Under `npm run`, npm_execpath names the npm CLI that runs the script. It is
// run with this Node, so the checks use that same npm, and the .cmd shim of
// Windows is never needed. Run directly (node tools/<script>.mjs), they take
// npm from PATH; on Windows that is npm.cmd, which Node starts only through a
// shell, so there every argument is quoted for cmd.exe (a path with a space
// stays one argument) and the command goes to the shell as one string.
//
// Used by check-package-conventions.mjs (npm pack --dry-run), check-publish.mjs
// (npm pack) and package-smoke.mjs (pack, install).
import { spawnSync } from 'node:child_process';

const PLAIN = /^[\w@%+=:,./\\-]+$/;

/**
 * @param {string[]} args the arguments after `npm`
 * @param {{ cwd?: string, stdio?: import('node:child_process').StdioOptions }} [options]
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
export function runNpm(args, { cwd, stdio } = {}) {
  const cli = process.env.npm_execpath;
  if (cli && /npm-cli\.[cm]?js$/.test(cli)) {
    return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', stdio });
  }
  if (process.platform === 'win32') {
    const command = ['npm', ...args.map((a) => (PLAIN.test(a) ? a : `"${a.replace(/"/g, '""')}"`))].join(' ');
    return spawnSync(command, { cwd, encoding: 'utf8', stdio, shell: true });
  }
  return spawnSync('npm', args, { cwd, encoding: 'utf8', stdio });
}
