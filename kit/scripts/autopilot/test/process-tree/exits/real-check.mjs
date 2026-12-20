// A real check with one child, run under the real supervisor with a hook around its process list, so the check exits at a chosen moment of that list.

import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TEMP } from '../../support/temp.mjs';
import { alive, waitUntilGone } from '../../temp/grandchild.mjs';

const SUPERVISOR = fileURLToPath(new URL('../../../process-tree/supervise.mjs', import.meta.url));

const CHILD = "setTimeout(() => process.exit(), 120000);";

const CHECK = `import { spawn } from 'node:child_process';
import { existsSync, renameSync, writeFileSync } from 'node:fs';
const options = process.argv[2] === 'detached' ? { stdio: 'inherit', detached: true } : { stdio: 'ignore' };
const child = spawn(process.execPath, ['-e', ${JSON.stringify(CHILD)}], { ...options, windowsHide: true });
child.unref();
writeFileSync('pids.part', JSON.stringify({ check: process.pid, child: child.pid }));
renameSync('pids.part', 'pids.json');
setInterval(() => { if (existsSync('go')) process.exit(0); }, 10);
setTimeout(() => process.exit(1), 120000);
`;

const hookOf = (exits) => `import childProcess from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const real = childProcess.execFileSync;
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const exits = ${JSON.stringify(exits)};
let lists = 0;
function letExit() {
  const { check } = JSON.parse(readFileSync('pids.json', 'utf8'));
  writeFileSync('go', '');
  while (alive(check)) pause();
}
childProcess.execFileSync = (command, ...rest) => {
  if (command !== 'powershell') return real(command, ...rest);
  lists += 1;
  appendFileSync('lists', 'x');
  while (!existsSync('pids.json')) pause();
  if (lists === 1 && exits === 'before the list') letExit();
  const out = real(command, ...rest);
  if (lists === 1 && exits === 'after the list') letExit();
  return out;
};
syncBuiltinESMExports();
`;

/** A folder with the check, its hook and the launches that start the real supervisor with it; `exits` is `before the list`, `after the list` or `never`, and a `detached` child holds the output of the check. */
export function realCheck({ exits, detached = false }) {
  const folder = mkdtempSync(join(TEMP, 'exits-'));
  const hook = join(folder, 'hook.mjs');
  writeFileSync(join(folder, 'check.mjs'), CHECK);
  writeFileSync(hook, hookOf(exits));
  const argumentsOf = (request) => ['--import', pathToFileURL(hook).href, SUPERVISOR, JSON.stringify(request)];
  const isUp = () => existsSync(join(folder, 'pids.json'));
  return {
    folder,
    args: ['check.mjs', ...(detached ? ['detached'] : [])],
    pids: () => JSON.parse(readFileSync(join(folder, 'pids.json'), 'utf8')),
    lists: () => (existsSync(join(folder, 'lists')) ? readFileSync(join(folder, 'lists'), 'utf8').length : 0),
    launch: (request, options) => spawnSync(process.execPath, argumentsOf(request), options),
    launchAsync: (request, { over, ...options }) => new Promise((resolve) => {
      const supervisor = execFile(process.execPath, argumentsOf({ ...request, stopsOnInput: true }), options, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr }));
      over.addEventListener('abort', () => supervisor.stdin.end('stop'), { once: true });
    }),
    async untilUp(signal) {
      while (!isUp() && !signal?.aborted) await new Promise((resolve) => setTimeout(resolve, 20));
    },
    endAll() {
      if (!isUp()) return;
      for (const pid of Object.values(this.pids())) {
        if (!alive(pid)) continue;
        process.kill(pid, 'SIGKILL');
        waitUntilGone(pid);
      }
    },
  };
}
