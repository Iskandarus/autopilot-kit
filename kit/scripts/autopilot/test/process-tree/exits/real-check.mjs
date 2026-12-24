// A real check with one child, run under the real supervisor with a hook that holds the supervisor until both are up and lets the check exit at a chosen moment of the stand-in process list,
// until Windows itself lists it no more and outside the time the list is given, and the two limits such a check is ended at.

import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runOne, runOneAsync } from '../../../checks/run.mjs';
import { readCheckFile } from '../../../process-tree/end.mjs';
import { runEndingTree, runEndingTreeAsync } from '../../../process-tree/run.mjs';
import { TEMP } from '../../support/temp.mjs';
import { FOLDER, standInList } from './stand-in-list.mjs';

const SUPERVISOR = fileURLToPath(new URL('../../../process-tree/supervise.mjs', import.meta.url));

const HANG_GUARD_MS = 10 * 60 * 1000;
const SLOWER = 60;
export const LOCAL_LIMIT_MS = 5 * 60 * 1000;

export const ENDED = 'the tree of the check was ended on its time limit: ';
export const UNLISTED = 'the processes of the tree could not be listed before it was ended: spawnSync powershell ETIMEDOUT';
export const linesStarting = (text, start) => text.split('\n').filter((line) => line.startsWith(start));

/** The clock of a runner that waits for an ended process to go: its bound of 10 s passes in 10 min. */
export const slowClock = { now: () => Date.now() / SLOWER };

const LIFE_MS = 5 * 60 * 1000;

const CHILD = `setTimeout(() => process.exit(), ${LIFE_MS});`;

const CHECK = `import { spawn } from 'node:child_process';
import { existsSync, renameSync, writeFileSync } from 'node:fs';
const options = process.argv[2] === 'detached' ? { stdio: 'inherit', detached: true } : { stdio: 'ignore' };
const child = spawn(process.execPath, ['-e', ${JSON.stringify(CHILD)}], { ...options, windowsHide: true });
child.unref();
let gone = false;
child.on('exit', () => { gone = true; });
const starting = setInterval(() => {
  if (!gone && !existsSync(\`\${process.env.${FOLDER}}/\${child.pid}.live\`)) return;
  clearInterval(starting);
  writeFileSync('pids.part', JSON.stringify({ check: process.pid, child: child.pid }));
  renameSync('pids.part', 'pids.json');
}, 10);
setInterval(() => { if (existsSync('go')) process.exit(0); }, 10);
setTimeout(() => process.exit(1), ${LIFE_MS});
`;

const hookOf = (exits, refusesFirstEnd) => `import childProcess from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const real = childProcess.execFileSync;
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
function listed(pid) {
  const { status, stdout, stderr, error } = childProcess.spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { windowsHide: true });
  if (status !== 0) throw new Error('tasklist failed: ' + (error?.message ?? stderr));
  return String(stdout).includes('"' + pid + '"');
}
const realSpawn = childProcess.spawn;
childProcess.spawn = (...rest) => {
  const check = realSpawn(...rest);
  while (!existsSync('pids.json') && alive(check.pid)) pause();
  return check;
};
const exits = ${JSON.stringify(exits)};
let lists = 0;
const realNow = Date.now;
let waited = 0;
Date.now = () => realNow() - waited;
function letExit() {
  const asked = realNow();
  const { check } = JSON.parse(readFileSync('pids.json', 'utf8'));
  writeFileSync('go', '');
  while (listed(check)) pause();
  waited += realNow() - asked;
}
childProcess.execFileSync = (command, ...rest) => {
  if (command !== 'powershell') return real(command, ...rest);
  lists += 1;
  appendFileSync('lists', 'x');
  if (lists === 1 && exits === 'before the list') letExit();
  const out = real(command, ...rest);
  if (lists === 1 && exits === 'after the list') letExit();
  return out;
};
const refusesFirstEnd = ${JSON.stringify(refusesFirstEnd)};
let ends = 0;
function refusedEnd() {
  ends += 1;
  appendFileSync('ends', 'x');
  return refusesFirstEnd && ends === 1;
}
const realSpawnSync = childProcess.spawnSync;
childProcess.spawnSync = (command, ...rest) => {
  if (command === 'taskkill' && refusedEnd()) return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };
  return realSpawnSync(command, ...rest);
};
const realKill = process.kill;
process.kill = (pid, signal) => {
  if (pid < 0 && signal === 'SIGKILL' && refusedEnd()) throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
  return realKill.call(process, pid, signal);
};
syncBuiltinESMExports();
`;

/** Calls `onEnded` once the pid file says the check ended; the file is opened only after it changed, since a rename over an open file is refused. */
function onceEnded(pidFile, onEnded) {
  let seen = null;
  const polling = setInterval(() => {
    const written = statSync(pidFile, { throwIfNoEntry: false })?.mtimeMs;
    if (written === undefined || written === seen) return;
    seen = written;
    if (!readCheckFile(pidFile).ended) return;
    clearInterval(polling);
    onEnded();
  }, 10);
  return () => clearInterval(polling);
}

/** A folder with the check, its hook and the launches that start the real supervisor with it; `exits` is `before the list`, `after the list` or `never`, a `detached` child holds the output of the check, with `refusesFirstEnd` the first end of a tree the supervisor asks for fails, and with `refusesLists` every read of the process list does. */
export function realCheck({ exits, detached = false, refusesFirstEnd = false, refusesLists = false }) {
  const folder = mkdtempSync(join(TEMP, 'exits-'));
  const hook = join(folder, 'hook.mjs');
  const standIn = standInList(folder, { refused: refusesLists });
  writeFileSync(join(folder, 'check.mjs'), CHECK);
  writeFileSync(hook, hookOf(exits, refusesFirstEnd));
  const argumentsOf = (request) => ['--import', pathToFileURL(hook).href, SUPERVISOR, JSON.stringify(request)];
  const guarded = (options) => ({ ...options, env: standIn.envOf(options.env), timeout: HANG_GUARD_MS });
  const isUp = () => existsSync(join(folder, 'pids.json'));
  const countOf = (name) => (existsSync(join(folder, name)) ? readFileSync(join(folder, name), 'utf8').length : 0);
  const started = (request, options, onExit = () => {}) => {
    let supervisor;
    const answer = new Promise((resolve) => {
      supervisor = execFile(process.execPath, argumentsOf(request), guarded(options), (error, stdout, stderr) => {
        onExit();
        resolve({ status: error ? error.code : 0, stdout, stderr });
      });
    });
    return { supervisor, answer };
  };
  return {
    folder,
    args: ['check.mjs', ...(detached ? ['detached'] : [])],
    pids: () => standIn.pidsUp(JSON.parse(readFileSync(join(folder, 'pids.json'), 'utf8'))),
    lists: () => countOf('lists'),
    ends: () => countOf('ends'),
    waits: { take: standIn.take, ...slowClock },
    launch: (request, options) => spawnSync(process.execPath, argumentsOf(request), guarded(options)),
    launchAsync(request, { over, ...options }) {
      const { supervisor, answer } = started({ ...request, stopsOnInput: true }, options);
      over.addEventListener('abort', () => supervisor.stdin.end('stop'), { once: true });
      return answer;
    },
    launchCutOnceEnded(request, options) {
      let stopPolling;
      const { supervisor, answer } = started({ ...request, settleMs: HANG_GUARD_MS }, options, () => stopPolling());
      stopPolling = onceEnded(request.pidFile, () => supervisor.kill('SIGKILL'));
      return answer;
    },
    async untilUp(signal) {
      while (!isUp() && !signal?.aborted) await new Promise((resolve) => setTimeout(resolve, 20));
    },
    watched: standIn.watched,
  };
}

/** The limits a check is ended at: the line of its log, and `run`, which hands the answer of the runner to `runs`. */
export const LIMITS = {
  'its own limit': {
    outcome: '=> held timed out after',
    run: async (real, check, log, runs, waits = real.waits) => runOne({ ...check, timeoutMs: 600 }, log, { runner: (command, args, options) => runs(runEndingTree(command, args, options, { launch: real.launch, ...waits })) }),
  },
  'the limit of a run on this computer': {
    outcome: '=> held passed the limit of a run on this computer of 5 min, no verdict',
    run: (real, check, log, runs, waits = real.waits) => runOneAsync({ ...check, timeoutMs: 3 * LOCAL_LIMIT_MS }, log, {
      runner: async (command, args, options) => runs(await runEndingTreeAsync(command, args, options, { launch: real.launchAsync, ...waits })),
      here: { ms: LOCAL_LIMIT_MS, minutes: 5, sleep: (ms, signal) => real.untilUp(signal), staysAs: () => null },
    }),
  },
};
