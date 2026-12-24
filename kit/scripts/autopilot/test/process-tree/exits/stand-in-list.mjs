// A stand-in for the process list of Windows, made only of the processes a test started: each is listed from the moment it opened a file of its own until Windows closes that file at its end, so a pid used again by another program is never listed or ended.

import { appendFileSync, closeSync, constants, existsSync, mkdirSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeCheckFile } from '../../../process-tree/end.mjs';
import { alive, realSleep, WAIT_BOUND_MS, waitUntilGone } from '../../temp/grandchild.mjs';

export const FOLDER = 'KIT_TEST_STAND_IN_FOLDER';
export const REFUSED = 'KIT_TEST_STAND_IN_REFUSED';

const HOOK = new URL('./stand-in-hook.mjs', import.meta.url).href;
const NODE = 'node.exe';
const POLL_MS = 10;
const onWindows = process.platform === 'win32';
const SHARED_WITH_NOBODY = onWindows ? 0x10000000 : 0;

const liveFile = (folder, pid) => join(folder, `${pid}.live`);

const fateFile = (folder, pid) => join(folder, `${pid}.fate`);

/** Adds a line to what is known of the end of the process `pid`. */
export function noteFate(folder, pid, line) {
  try {
    appendFileSync(fateFile(folder, pid), `${line}\n`);
  } catch {}
}

/** Opens the live file of this process so that no other process can open it until this one is gone, and notes why when it cannot. */
export function holdLiveFile(folder) {
  process.on('exit', (code) => noteFate(folder, process.pid, `exited with code ${code}`));
  try {
    openSync(liveFile(folder, process.pid), constants.O_RDWR | constants.O_CREAT | SHARED_WITH_NOBODY);
  } catch (error) {
    noteFate(folder, process.pid, `could not open its live file: ${error.message}`);
    throw error;
  }
}

export const recordStart = (folder, started) => writeCheckFile(join(folder, `${started.pid}.json`), started);

function holdsLiveFile(folder, pid) {
  try {
    closeSync(openSync(liveFile(folder, pid), 'r'));
    return !onWindows && alive(pid);
  } catch (error) {
    if (!['EBUSY', 'ENOENT'].includes(error.code)) throw error;
    return error.code === 'EBUSY';
  }
}

function lives(folder, { pid }) {
  const deadline = Date.now() + WAIT_BOUND_MS;
  while (alive(pid) && !existsSync(liveFile(folder, pid)) && Date.now() < deadline) realSleep(POLL_MS);
  return holdsLiveFile(folder, pid);
}

const startedIn = (folder) => readdirSync(folder).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')));

/** The recorded processes that still live, as rows of a process list; `refused` throws what a list that passed its bound throws. */
export function standInRows(folder, { refused = false } = {}) {
  if (refused) throw Object.assign(new Error('spawnSync powershell ETIMEDOUT'), { code: 'ETIMEDOUT' });
  return startedIn(folder).filter((row) => lives(folder, row)).map((row) => ({ ...row, name: NODE, commandLine: NODE }));
}

function endRows(folder) {
  const rows = standInRows(folder);
  for (const row of rows) {
    try {
      process.kill(row.pid, 'SIGKILL');
    } catch {}
    waitUntilGone(row.pid, { isAlive: () => lives(folder, row) });
  }
  return rows.length;
}

function endAll(folder) {
  while (endRows(folder) > 0);
}

function fateOf(folder, pid) {
  const held = existsSync(liveFile(folder, pid)) ? (holdsLiveFile(folder, pid) ? 'holds its live file' : 'let go of its live file') : 'never opened its live file';
  const noted = existsSync(fateFile(folder, pid)) ? readFileSync(fateFile(folder, pid), 'utf8').trim().replace(/\s*\n\s*/g, ', ') : 'noted no end of its own';
  return `pid ${pid} ${held}, ${noted}`;
}

const fatesOf = (folder) => ['the processes of the test:', ...startedIn(folder).map(({ pid }) => fateOf(folder, pid))].join('\n  ');

/** Runs the body of a test, adds to its failure what became of every process it started, and ends what still lives. */
async function watched(folder, body) {
  try {
    await body();
  } catch (error) {
    throw new Error(`${error.message}\n${fatesOf(folder)}`, { cause: error });
  } finally {
    endAll(folder);
  }
}

/** The stand-in of the tree run in `folder`: `envOf(env)` preloads its hook in every process of the tree, `take` reads the list for the runner, with `refused` every read throws, `pidsUp` answers the pids it is given once each has held its live file, `watched` runs the body of a test, and `endAll` ends what still lives. */
export function standInList(folder, { refused = false } = {}) {
  const records = join(folder, 'stand-in');
  mkdirSync(records, { recursive: true });
  return {
    envOf: (env = process.env) => ({ ...env, NODE_OPTIONS: `${env.NODE_OPTIONS ?? ''} --import=${HOOK}`.trim(), [FOLDER]: records, [REFUSED]: refused ? 'yes' : '' }),
    take: () => standInRows(records, { refused }),
    pidsUp(pids) {
      for (const pid of Object.values(pids)) if (!existsSync(liveFile(records, pid))) throw new Error(`the process ${pid} never came up`);
      return pids;
    },
    watched: (body) => watched(records, body),
    endAll: () => endAll(records),
  };
}
